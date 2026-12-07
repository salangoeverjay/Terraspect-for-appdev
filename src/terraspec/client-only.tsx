'use client';

import { useSyncExternalStore, type ReactNode } from 'react';

const subscribe = () => () => {};

/** True once rendering in the browser (false during the server render and hydration). */
export function useMounted(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

/**
 * Renders its children in the browser only. The TerraSpec screens were written for a client-only
 * SPA (they read window, localStorage and sessionStorage while rendering), so they skip the server render.
 */
export function ClientOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return useMounted() ? children : fallback;
}
