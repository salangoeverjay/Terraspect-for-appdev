'use client';

import type { ReactNode } from 'react';
import type { SessionInfo } from '@/lib/roles';
import { SessionProvider } from './session';
import { NavProvider } from './nav';

/** App-wide state: the Supabase session and screen navigation (rendered by the root layout). */
export function Providers({ initialSession, children }: { initialSession: SessionInfo; children: ReactNode }) {
  return (
    <SessionProvider initialSession={initialSession}>
      <NavProvider>{children}</NavProvider>
    </SessionProvider>
  );
}
