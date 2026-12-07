/**
 * The auth callback sends the browser to /dashboard?confirm=failed when an email confirmation link
 * cannot be finished (for example, it was opened on another device than the one that signed up).
 * The shell then shows this notice in the sign-in dialog.
 */
export const CONFIRM_FAILED_NOTICE =
  "We couldn't finish confirming your email on this device. Your email may already be confirmed — try signing in.";

/** Where the auth callback sends a failed confirmation. */
export function confirmFailedUrl(origin: string): URL {
  return new URL("/dashboard?confirm=failed", origin);
}

/** The notice for this address's query string (location.search), or null. */
export function confirmNoticeFrom(search: string): string | null {
  return new URLSearchParams(search).get("confirm") === "failed" ? CONFIRM_FAILED_NOTICE : null;
}

/** The path, query and hash of `href` without the confirm parameter, for history.replaceState. */
export function withoutConfirmParam(href: string): string {
  const url = new URL(href);
  url.searchParams.delete("confirm");

  return `${url.pathname}${url.search}${url.hash}`;
}
