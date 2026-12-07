// A stand-in for supabase-js over PGlite, for the admin and report tests. It turns the query-builder
// calls the domain code makes (select / insert / upsert / update / delete with eq, neq, in, order,
// limit, single, maybeSingle, and rpc) into SQL and runs each request in its own transaction as the
// signed-in user (role "authenticated" with request.jwt.claim.sub set) or as "anon", so Row Level
// Security, column grants and triggers apply as they do behind PostgREST. Rows come back as
// to_json() JSON in column order, like PostgREST (numeric columns as JSON numbers). Selects may embed
// one-to-many relations of zone_units the way the core data source does ("*, zone_hazard_data!inner(*)").
import type { PGlite, Transaction } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";

type PgError = { message: string; code: string; details: string | null; hint: string | null };
type Result = { data: unknown; error: PgError | null; count: number | null; status: number; statusText: string };
type Filter = { op: "=" | "<>" | "in"; column: string; value: unknown };

function ident(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
    throw new Error(`Unsupported identifier in the PGlite Supabase stub: ${name}`);
  }
  return `"${name}"`;
}

function columnList(columns: string, alias = ""): string {
  const trimmed = columns.trim();
  const prefix = alias ? `${alias}.` : "";
  if (trimmed === "*" || trimmed === "") {
    return `${prefix}*`;
  }
  return trimmed
    .split(",")
    .map((c) => `${prefix}${ident(c.trim())}`)
    .join(", ");
}

/** The column that links an embedded table to its parent (PostgREST finds it from the foreign key). */
const EMBED_KEYS: Record<string, string> = { zone_units: "zone_unit_id" };

type Embed = { table: string; inner: boolean; columns: string };

/** Splits "*, a, rel!inner(*), rel2(id)" into plain columns and embeds (commas inside parentheses kept). */
function parseSelect(select: string): { columns: string; embeds: Embed[] } {
  const items: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of select) {
    if (ch === "," && depth === 0) {
      items.push(current.trim());
      current = "";
      continue;
    }
    depth += ch === "(" ? 1 : ch === ")" ? -1 : 0;
    current += ch;
  }
  items.push(current.trim());

  const columns: string[] = [];
  const embeds: Embed[] = [];
  for (const item of items) {
    const match = /^([a-z_][a-z0-9_]*)(!inner)?\((.*)\)$/.exec(item);
    if (match) {
      embeds.push({ table: match[1], inner: match[2] !== undefined, columns: match[3] });
    } else {
      columns.push(item);
    }
  }
  return { columns: columns.join(", "), embeds };
}

/** JSON and json columns take objects and arrays as JSON text. */
function param(value: unknown): unknown {
  return value !== null && typeof value === "object" && !(value instanceof Date) ? JSON.stringify(value) : value;
}

function toPgError(e: unknown): PgError {
  const err = e as { message?: string; code?: string; detail?: string; hint?: string };
  return { message: err.message ?? String(e), code: err.code ?? "", details: err.detail ?? null, hint: err.hint ?? null };
}

class Query implements PromiseLike<Result> {
  private kind: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private columns = "*";
  private returning: string | null = null;
  private filters: Filter[] = [];
  private orders: { column: string; ascending: boolean }[] = [];
  private limitCount: number | null = null;
  private singleMode: "one" | "maybe" | null = null;
  private countOnly = false;
  private values: Record<string, unknown>[] = [];
  private onConflict: string | null = null;

  constructor(
    private readonly run: <T>(fn: (tx: Transaction) => Promise<T>) => Promise<T>,
    private readonly table: string,
  ) {}

  select(columns = "*", options: { count?: "exact"; head?: boolean } = {}): this {
    if (this.kind === "select") {
      this.columns = columns;
      this.countOnly = options.count === "exact" && options.head === true;
    } else {
      this.returning = columns;
    }
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]): this {
    this.kind = "insert";
    this.values = Array.isArray(values) ? values : [values];
    return this;
  }

  upsert(values: Record<string, unknown> | Record<string, unknown>[], options: { onConflict?: string } = {}): this {
    this.kind = "upsert";
    this.values = Array.isArray(values) ? values : [values];
    this.onConflict = options.onConflict ?? null;
    return this;
  }

  update(values: Record<string, unknown>): this {
    this.kind = "update";
    this.values = [values];
    return this;
  }

  delete(): this {
    this.kind = "delete";
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push({ op: "=", column, value });
    return this;
  }

  neq(column: string, value: unknown): this {
    this.filters.push({ op: "<>", column, value });
    return this;
  }

  in(column: string, value: unknown[]): this {
    this.filters.push({ op: "in", column, value });
    return this;
  }

  order(column: string, options: { ascending?: boolean } = {}): this {
    this.orders.push({ column, ascending: options.ascending ?? true });
    return this;
  }

  limit(count: number): this {
    this.limitCount = count;
    return this;
  }

  single(): this {
    this.singleMode = "one";
    return this;
  }

  maybeSingle(): this {
    this.singleMode = "maybe";
    return this;
  }

  then<A = Result, B = never>(onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null, onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
    return this.execute().then(onFulfilled, onRejected);
  }

  private where(params: unknown[]): string {
    if (this.filters.length === 0) {
      return "";
    }
    const parts = this.filters.map((f) => {
      params.push(f.op === "in" ? f.value : param(f.value));
      return f.op === "in" ? `${ident(f.column)} = any($${params.length})` : `${ident(f.column)} ${f.op} $${params.length}`;
    });
    return ` where ${parts.join(" and ")}`;
  }

  /** A select with embeds: each embed becomes a JSON array subquery, !inner also an exists() filter. */
  private selectWithEmbeds(table: string, params: unknown[], order: string, limit: string): string {
    const { columns, embeds } = parseSelect(this.columns);
    const key = EMBED_KEYS[this.table];
    if (!key) {
      throw new Error(`The PGlite Supabase stub cannot embed relations of ${this.table}`);
    }
    const fk = ident(key);
    const embedColumns = embeds.map(
      (e) =>
        `(select coalesce(json_agg(to_json(e)), '[]'::json) from (select ${columnList(e.columns, "x")} from public.${ident(e.table)} x where x.${fk} = base.${fk}) e) as ${ident(e.table)}`,
    );
    const conditions = this.filters.map((f) => {
      params.push(f.op === "in" ? f.value : param(f.value));
      return f.op === "in" ? `base.${ident(f.column)} = any($${params.length})` : `base.${ident(f.column)} ${f.op} $${params.length}`;
    });
    for (const e of embeds.filter((e) => e.inner)) {
      conditions.push(`exists (select 1 from public.${ident(e.table)} x where x.${fk} = base.${fk})`);
    }
    const where = conditions.length > 0 ? ` where ${conditions.join(" and ")}` : "";
    const baseOrder = order.replace(/"([a-z0-9_]+)"/g, 'base."$1"');
    const select = [columns ? columnList(columns, "base") : null, ...embedColumns].filter(Boolean).join(", ");
    return `select ${select} from ${table} base${where}${baseOrder}${limit}`;
  }

  private build(): { sql: string; params: unknown[]; returnsRows: boolean } {
    const table = `public.${ident(this.table)}`;
    const params: unknown[] = [];

    if (this.kind === "select") {
      if (this.countOnly) {
        return { sql: `select count(*)::int as count from ${table}${this.where(params)}`, params, returnsRows: false };
      }
      const order = this.orders.length > 0 ? ` order by ${this.orders.map((o) => `${ident(o.column)} ${o.ascending ? "asc" : "desc"}`).join(", ")}` : "";
      const limit = this.limitCount !== null ? ` limit ${Number(this.limitCount)}` : "";
      const inner = this.columns.includes("(")
        ? this.selectWithEmbeds(table, params, order, limit)
        : `select ${columnList(this.columns)} from ${table}${this.where(params)}${order}${limit}`;
      return { sql: `select to_json(t) as row from (${inner}) t`, params, returnsRows: true };
    }

    let statement: string;
    if (this.kind === "insert" || this.kind === "upsert") {
      const columns = [...new Set(this.values.flatMap((v) => Object.keys(v)))];
      const rows = this.values.map((v) => `(${columns.map((c) => (params.push(param(v[c] ?? null)), `$${params.length}`)).join(", ")})`);
      statement = `insert into ${table} (${columns.map(ident).join(", ")}) values ${rows.join(", ")}`;
      if (this.kind === "upsert") {
        const target = this.onConflict ?? "id";
        statement += ` on conflict (${ident(target)}) do update set ${columns.map((c) => `${ident(c)} = excluded.${ident(c)}`).join(", ")}`;
      }
    } else if (this.kind === "update") {
      const sets = Object.entries(this.values[0]).map(([c, v]) => (params.push(param(v)), `${ident(c)} = $${params.length}`));
      statement = `update ${table} set ${sets.join(", ")}${this.where(params)}`;
    } else {
      statement = `delete from ${table}${this.where(params)}`;
    }

    if (this.returning === null) {
      return { sql: statement, params, returnsRows: false };
    }
    return {
      sql: `with changed as (${statement} returning *) select to_json(t) as row from (select ${columnList(this.returning)} from changed) t`,
      params,
      returnsRows: true,
    };
  }

  private async execute(): Promise<Result> {
    let built: ReturnType<Query["build"]>;
    try {
      built = this.build();
    } catch (e) {
      return { data: null, error: toPgError(e), count: null, status: 400, statusText: "Bad Request" };
    }

    try {
      const rows = await this.run(async (tx) => (await tx.query<Record<string, unknown>>(built.sql, built.params)).rows);

      if (this.countOnly) {
        return { data: null, error: null, count: Number(rows[0]?.count ?? 0), status: 200, statusText: "OK" };
      }
      if (!built.returnsRows) {
        return { data: null, error: null, count: null, status: this.kind === "insert" ? 201 : 204, statusText: "OK" };
      }

      const data = rows.map((r) => r.row);
      if (this.singleMode !== null) {
        if (data.length === 1) {
          return { data: data[0], error: null, count: null, status: 200, statusText: "OK" };
        }
        if (data.length === 0 && this.singleMode === "maybe") {
          return { data: null, error: null, count: null, status: 200, statusText: "OK" };
        }
        return {
          data: null,
          error: { message: "JSON object requested, multiple (or no) rows returned", code: "PGRST116", details: `The result contains ${data.length} rows`, hint: null },
          count: null,
          status: 406,
          statusText: "Not Acceptable",
        };
      }
      return { data, error: null, count: null, status: 200, statusText: "OK" };
    } catch (e) {
      return { data: null, error: toPgError(e), count: null, status: 400, statusText: "Bad Request" };
    }
  }
}

/** A Supabase client acting as `userId` (null: signed out, role anon) on the PGlite database. */
export function pgliteSupabase(db: PGlite, userId: string | null): SupabaseClient {
  const run = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId ?? ""]);
      await tx.exec(userId ? "set local role authenticated" : "set local role anon");
      return fn(tx);
    });

  const client = {
    from: (table: string) => new Query(run, table),
    async rpc(fn: string, args: Record<string, unknown> = {}): Promise<Result> {
      try {
        const params: unknown[] = [];
        // Arrays stay arrays (PostgREST turns a JSON array argument into a Postgres array)
        const named = Object.entries(args).map(([k, v]) => (params.push(Array.isArray(v) ? v : param(v)),`${ident(k)} => $${params.length}`));
        const call = `public.${ident(fn)}(${named.join(", ")})`;
        const data = await run(async (tx) => {
          const { rows: kind } = await tx.query<{ proretset: boolean }>(
            "select proretset from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace",
            [fn],
          );
          if (kind[0]?.proretset) {
            // A set-returning function answers with an array of rows, as PostgREST does
            return (await tx.query<{ row: unknown }>(`select to_json(r) as row from ${call} r`, params)).rows.map((r) => r.row);
          }
          const result = (await tx.query<{ result: unknown }>(`select ${call} as result`, params)).rows[0]?.result;
          // A void function answers with an empty value, which supabase-js reports as null
          return result === "" || result === undefined ? null : result;
        });
        return { data, error: null, count: null, status: 200, statusText: "OK" };
      } catch (e) {
        return { data: null, error: toPgError(e), count: null, status: 400, statusText: "Bad Request" };
      }
    },
  };

  return client as unknown as SupabaseClient;
}
