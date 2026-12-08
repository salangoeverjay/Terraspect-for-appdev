'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { SIGNED_OUT, type SessionInfo } from '@/lib/roles';
import { changePasswordError, signInError, signUpError } from '@/lib/password-rules';
import { UNAUTHENTICATED_EVENT } from './http.js';

/** Result of signUp(): either signed in now, or waiting for the confirmation email. */
export type SignUpResult = { signedIn: boolean; message: string };

export type SessionValue = SessionInfo & {
  /** Re-reads the session from GET /api/me. */
  refresh: () => Promise<SessionInfo>;
  /** Signs in with Supabase; throws an Error with Laravel's message on failure. */
  signIn: (email: string, password: string) => Promise<SessionInfo>;
  /** Creates an account (role viewer); throws an Error on failure. */
  signUp: (name: string, email: string, password: string) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
  /** Voluntary password change from the account menu; throws an Error on failure. */
  changePassword: (current: string, password: string, confirmation: string) => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

async function fetchSession(): Promise<SessionInfo> {
  try {
    const res = await fetch('/api/me', { cache: 'no-store', credentials: 'same-origin' });
    return res.ok ? ((await res.json()) as SessionInfo) : SIGNED_OUT;
  } catch {
    return SIGNED_OUT;
  }
}

function notConfigured(): Error {
  return new Error('Sign-in is not available: Supabase is not configured.');
}

/** Holds who is signed in (Supabase Auth + public.profiles.role) for the whole app. */
export function SessionProvider({ initialSession, children }: { initialSession: SessionInfo; children: ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<SessionInfo>(initialSession);

  const refresh = useCallback(async () => {
    const next = await fetchSession();
    setSession(next);
    // Server-rendered pages (staff checks) read the new session too
    router.refresh();
    return next;
  }, [router]);

  useEffect(() => {
    const supabase = createClient();
    const subscription = supabase?.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        // Outside the callback: Supabase calls made inside it can deadlock
        setTimeout(() => { void refresh(); }, 0);
      }
    }).data.subscription;

    const onUnauthenticated = () => { void refresh(); };
    window.addEventListener(UNAUTHENTICATED_EVENT, onUnauthenticated);

    return () => {
      subscription?.unsubscribe();
      window.removeEventListener(UNAUTHENTICATED_EVENT, onUnauthenticated);
    };
  }, [refresh]);

  const signIn = useCallback(async (email: string, password: string) => {
    const invalid = signInError(email, password);
    if (invalid) throw new Error(invalid);
    const supabase = createClient();
    if (!supabase) throw notConfigured();

    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      throw new Error(error.message === 'Invalid login credentials' ? 'Invalid email or password.' : error.message);
    }
    return refresh();
  }, [refresh]);

  const signUp = useCallback(async (name: string, email: string, password: string) => {
    const invalid = signUpError(name, email, password);
    if (invalid) throw new Error(invalid);
    const supabase = createClient();
    if (!supabase) throw notConfigured();

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { full_name: name.trim() },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/dashboard`,
      },
    });
    if (error) throw new Error(error.message);
    if (!data.session) {
      return { signedIn: false, message: 'Account created. Check your email and click the confirmation link, then sign in.' };
    }
    await refresh();
    return { signedIn: true, message: 'Account created.' };
  }, [refresh]);

  const signOut = useCallback(async () => {
    const supabase = createClient();
    setSession(SIGNED_OUT);
    // Only this browser's session ends, as Laravel's logout ended only the current session
    await supabase?.auth.signOut({ scope: 'local' }).catch(() => {});
    await refresh();
  }, [refresh]);

  const changePassword = useCallback(async (current: string, password: string, confirmation: string) => {
    const invalid = changePasswordError(current, password, confirmation);
    if (invalid) throw new Error(invalid);
    const supabase = createClient();
    if (!supabase) throw notConfigured();

    // The sign-in email from Supabase Auth itself (the profile's copy can be out of date)
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) throw new Error('Unauthenticated.');

    // Laravel's current_password rule: the current password must be right before it can change
    const check = await supabase.auth.signInWithPassword({ email: user.email, password: current });
    if (check.error) throw new Error('The password is incorrect.');

    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(error.message);
  }, []);

  const value = useMemo<SessionValue>(
    () => ({ ...session, refresh, signIn, signUp, signOut, changePassword }),
    [session, refresh, signIn, signUp, signOut, changePassword],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/** The signed-in user: { user, role: 'public' | 'viewer' | 'planner' | 'admin', isStaff, ...actions }. */
export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession() must be used inside <SessionProvider>.');
  return value;
}
