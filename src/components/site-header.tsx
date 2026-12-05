import Link from "next/link";
import { signOut } from "@/app/auth/actions";
import { getCurrentUser } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase/config";

const ROLE_LABELS = { admin: "Admin", planner: "Planner", viewer: "Viewer" } as const;

export async function SiteHeader() {
  const user = isSupabaseConfigured ? await getCurrentUser() : null;
  const role = user?.profile?.role;

  const links = [
    { href: "/map", label: "Map" },
    { href: "/suitability", label: "Suitability" },
    ...(user ? [{ href: "/proposals", label: "Proposals" }, { href: "/chat", label: "TerraSpec AI" }] : []),
    ...(role === "admin" ? [{ href: "/admin", label: "Admin" }] : []),
  ];

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold text-brand-800">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-700 text-sm font-bold text-white">TS</span>
          TerraSpec
        </Link>
        <nav aria-label="Main" className="order-3 flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="rounded-md px-3 py-1.5 text-sm font-medium text-muted hover:bg-brand-50 hover:text-ink">
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {user ? (
            <>
              <Link href="/account" className="hidden text-right text-sm leading-tight sm:block">
                <span className="block font-medium">{user.profile?.full_name || user.email}</span>
                <span className="block text-xs text-muted">{role ? ROLE_LABELS[role] : ""}</span>
              </Link>
              <form action={signOut}>
                <button type="submit" className="btn-secondary">Sign out</button>
              </form>
            </>
          ) : (
            <>
              <Link href="/login" className="btn-secondary">Sign in</Link>
              <Link href="/signup" className="btn-primary">Sign up</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
