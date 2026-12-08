'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';

/** Props a screen was opened with, e.g. go('map', { barangay: 'Cagangohan' }). */
export type ScreenProps = Record<string, unknown>;

export type NavValue = {
  /** Opens a screen ('landing', 'dashboard', 'map', …) with optional props, like app.jsx's go(). */
  go: (screen: string, props?: ScreenProps) => void;
  /** The props the current screen was opened with ({} when opened from the sidebar or a link). */
  screenProps: ScreenProps;
  /** The current screen id, from the URL ('landing' at /). */
  screen: string;
  /** Dark mode for the whole app (the map reads it from the html classes). */
  dark: boolean;
  setDark: (dark: boolean | ((current: boolean) => boolean)) => void;
};

/**
 * Everything a screen component receives from the shell (see useScreenProps in shell.jsx): app.jsx's
 * props plus the ones it was opened with. Loosely typed because the screens are untyped JavaScript.
 */
export type ShellScreenProps = {
  go: NavValue['go'];
  /** 'admin' in the LGU Admin (staff) mode, otherwise 'public'. */
  role: 'admin' | 'public';
  /** The staff member's real role ('admin' | 'planner'), null for the public view. */
  staffRole: 'admin' | 'planner' | null;
  search: string;
  setSearch: (search: string) => void;
  mapContext: unknown;
  setMapContext: (context: unknown) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [prop: string]: any;
};

type StoredScreen = { screen: string; props: ScreenProps };

const STORAGE_KEY = 'terraspec-screen';
const NavContext = createContext<NavValue | null>(null);

/** The screen id for a path: '/' is the landing page, '/map' is 'map'. */
export function screenForPath(pathname: string | null): string {
  return pathname?.split('/').filter(Boolean)[0] ?? 'landing';
}

/** The path of a screen id. */
export function pathForScreen(screen: string): string {
  return !screen || screen === 'landing' ? '/' : `/${screen}`;
}

function readStored(): StoredScreen | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed.screen === 'string' ? { screen: parsed.screen, props: parsed.props ?? {} } : null;
  } catch {
    return null;
  }
}

/** Screen navigation: each screen is a page, and go() carries its props (kept in sessionStorage). */
export function NavProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const screen = screenForPath(pathname);
  const [stored, setStored] = useState<StoredScreen | null>(readStored);
  const [dark, setDark] = useState(false);

  const go = useCallback((target: string, props: ScreenProps = {}) => {
    const next = { screen: target || 'landing', props };
    setStored(next);
    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage full or blocked */ }
    router.push(pathForScreen(next.screen));
  }, [router]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    // The map reads the theme from these classes; without "light" it would follow the OS setting
    document.documentElement.classList.toggle('light', !dark);
  }, [dark]);

  const screenProps = useMemo(() => (stored?.screen === screen ? stored.props : {}), [stored, screen]);

  const value = useMemo<NavValue>(
    () => ({ go, screenProps, screen, dark, setDark }),
    [go, screenProps, screen, dark],
  );

  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

/** { go(screen, props?), screenProps, screen, dark, setDark } */
export function useNav(): NavValue {
  const value = useContext(NavContext);
  if (!value) throw new Error('useNav() must be used inside <NavProvider>.');
  return value;
}
