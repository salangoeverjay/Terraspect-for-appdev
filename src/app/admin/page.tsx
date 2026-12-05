import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Alert } from "@/components/alert";
import { LandUseTabs } from "@/components/land-use-tabs";
import { SubmitButton } from "@/components/submit-button";
import { getCurrentUser, type Profile } from "@/lib/data";
import { LAND_USE_LABELS, parseLandUse } from "@/lib/land-uses";
import { createClient } from "@/lib/supabase/server";
import { updateRole } from "./actions";
import { WeightsForm } from "./weights-form";

export const metadata: Metadata = { title: "Admin" };

const MESSAGES: Record<string, { tone: "success" | "error"; text: string }> = {
  role: { tone: "success", text: "Role updated." },
  "error-role": { tone: "error", text: "That role change was not saved." },
  "error-self": { tone: "error", text: "You can't remove your own admin role." },
};

export default async function AdminPage({ searchParams }: PageProps<"/admin">) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login?next=/admin");
  }
  if (user.profile?.role !== "admin") {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <Alert tone="error">This page is for admins only.</Alert>
      </div>
    );
  }

  const { use, saved, error } = await searchParams;
  const landUse = parseLandUse(use);
  const supabase = await createClient();
  const [{ data: weights }, { data: profiles }] = await Promise.all([
    supabase.from("criterion_weights").select("criterion_id, weight, criteria(name, description)").eq("land_use", landUse).order("criterion_id"),
    supabase.from("profiles").select("id, full_name, email, role, created_at").order("created_at"),
  ]);
  const message = typeof saved === "string" ? MESSAGES[saved] : typeof error === "string" ? MESSAGES[`error-${error}`] : undefined;

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-8">
      <section>
        <h1 className="text-2xl font-semibold">Admin</h1>
        <p className="mt-1 text-sm text-muted">Tune the AHP weights and manage who can do what.</p>
      </section>

      <section className="card p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">AHP weights · {LAND_USE_LABELS[landUse]}</h2>
            <p className="mt-1 text-sm text-muted">How much each criterion counts for this land use. Saving updates every score at once.</p>
          </div>
          <LandUseTabs active={landUse} basePath="/admin" />
        </div>
        <div className="mt-5">
          <WeightsForm
            key={landUse}
            landUse={landUse}
            rows={(weights ?? []).map((w) => {
              const criterion = w.criteria as unknown as { name: string; description: string };
              return { criterionId: w.criterion_id, name: criterion.name, description: criterion.description, weight: Number(w.weight) };
            })}
          />
        </div>
      </section>

      <section className="card p-6">
        <h2 className="text-lg font-semibold">Users and roles</h2>
        <p className="mt-1 text-sm text-muted">Viewers file proposals. Planners also review every proposal. Admins also change weights and roles.</p>
        {message && (
          <div className="mt-4">
            <Alert tone={message.tone}>{message.text}</Alert>
          </div>
        )}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-2 font-medium">Name</th>
                <th className="py-2 font-medium">Email</th>
                <th className="py-2 font-medium">Role</th>
              </tr>
            </thead>
            <tbody>
              {((profiles ?? []) as Profile[]).map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <td className="py-2.5">{p.full_name || "—"}{p.id === user.id && <span className="ml-1 text-xs text-muted">(you)</span>}</td>
                  <td className="py-2.5">{p.email}</td>
                  <td className="py-2.5">
                    <form action={updateRole.bind(null, p.id)} className="flex items-center gap-2">
                      <label htmlFor={`role-${p.id}`} className="sr-only">Role for {p.email}</label>
                      <select id={`role-${p.id}`} name="role" defaultValue={p.role} className="field w-32 py-1.5">
                        <option value="viewer">Viewer</option>
                        <option value="planner">Planner</option>
                        <option value="admin">Admin</option>
                      </select>
                      <SubmitButton className="btn-secondary py-1.5" pendingLabel="…">Save</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
