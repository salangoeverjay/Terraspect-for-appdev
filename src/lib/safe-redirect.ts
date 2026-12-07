/**
 * Where to send the browser after an auth callback: the `next` path when it stays on this site,
 * otherwise the fallback. Resolving against the origin catches tricks such as "/\evil.com" or
 * "//evil.com" that a startsWith("/") check lets through.
 */
export function safeRedirectUrl(next: string | null, origin: string, fallback = "/dashboard"): URL {
  if (next) {
    try {
      const target = new URL(next, origin);
      if (target.origin === origin) {
        return target;
      }
    } catch {
      // Not a URL at all: use the fallback
    }
  }

  return new URL(fallback, origin);
}
