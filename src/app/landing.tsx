'use client';

import { LandingPage } from '@/terraspec/landing.jsx';
import { ClientOnly } from '@/terraspec/client-only';
import { useNav } from '@/terraspec/nav';

/** The public start page (landing.jsx); its buttons open the dashboard through go(). */
export function Landing() {
  const { go } = useNav();
  return (
    <ClientOnly>
      <LandingPage go={go} />
    </ClientOnly>
  );
}
