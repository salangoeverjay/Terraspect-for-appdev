'use client';

import { AdminScreen } from '@/terraspec/admin.jsx';
import { useScreenProps } from '@/terraspec/shell.jsx';
import { ClientOnly } from '@/terraspec/client-only';

/** AdminScreen with the props the shell gives every screen (go, role, staffRole, search, mapContext, …). */
export function Screen() {
  const props = useScreenProps();
  // Browser only: the screen reads window and storage while rendering, as it did in the Laravel SPA
  return (
    <ClientOnly>
      <AdminScreen {...props} />
    </ClientOnly>
  );
}
