'use client';

import React, { useState, useEffect, useRef, createContext, useContext } from 'react';
import { Icon, Logo, Btn, Inp } from './components.jsx';
import { useSession } from './session';
import { useNav } from './nav';
import { useMounted } from './client-only';
import { confirmNoticeFrom, withoutConfirmParam } from '@/lib/confirm-notice';

const modalBackdrop = { position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(2px)' };
const modalCard = { background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 14, width: 340, maxWidth: 'calc(100vw - 32px)', boxShadow: '0 20px 60px rgba(0,0,0,0.25)' };
const errorBox = { fontSize: 12, color: 'hsl(var(--destructive))', background: 'hsl(var(--destructive) / 0.08)', border: '1px solid hsl(var(--destructive) / 0.2)', borderRadius: 6, padding: '8px 10px' };
const noticeBox = { fontSize: 12, color: 'hsl(var(--brand))', background: 'hsl(var(--brand) / 0.08)', border: '1px solid hsl(var(--brand) / 0.2)', borderRadius: 6, padding: '8px 10px' };
const linkButton = { background: 'none', border: 'none', padding: 0, color: 'hsl(var(--brand))', fontSize: 12, fontWeight: 500, cursor: 'pointer' };

function Field({ label, inputRef, ...props }) {
  return (
    <div>
      <label style={{ fontSize: 12, fontWeight: 500, display: 'block', marginBottom: 5 }}>{label}</label>
      <input ref={inputRef} className="input" style={{ width: '100%', boxSizing: 'border-box' }} {...props}/>
    </div>
  );
}

// Opened from the account menu: the signed-in user picks a new password (Supabase updateUser) or cancels.
function ChangePasswordModal({ user, onChanged, onCancel }) {
  const { changePassword } = useSession();
  const [current, setCurrent]   = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm]   = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await changePassword(current, password, confirm);
      onChanged();
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  return (
    <div style={modalBackdrop}>
      <div style={{ ...modalCard, padding: '28px 28px', width: 360 }}>
        <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Change password</div>
        <div className="muted" style={{ fontSize: 12, marginBottom: 16 }}>
          {`Choose a new password for ${user?.email}: `}
          at least 10 characters with upper- and lowercase letters and a number.
        </div>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field label="Current password" type="password" value={current} onChange={e => setCurrent(e.target.value)} autoComplete="current-password"/>
          <Field label="New password" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password"/>
          <Field label="Confirm new password" type="password" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password"/>
          {error && <div style={errorBox}>{error}</div>}
          <div className="row" style={{ gap: 8, marginTop: 4 }}>
            <Btn type="button" variant="outline" style={{ flex: 1 }} onClick={onCancel}>Cancel</Btn>
            <Btn type="submit" variant="brand" style={{ flex: 1 }} disabled={loading}>
              {loading ? 'Saving…' : 'Save password'}
            </Btn>
          </div>
        </form>
      </div>
    </div>
  );
}

function ModalHeader({ icon, title }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20 }}>
      <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'hsl(var(--brand))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={16} style={{ color: 'white' }}/>
      </div>
      <div>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div>
        <div className="muted" style={{ fontSize: 12 }}>Panabo City · TerraSpec DSS</div>
      </div>
    </div>
  );
}

// Supabase sign-in. Staff (admin, planner) enter the LGU Admin mode; a viewer stays signed in on the public view
// and the modal stays open with Laravel's "This account does not have LGU access."
function LoginModal({ onSuccess, onClose, onSignUp, notice }) {
  const { signIn } = useSession();
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const session = await signIn(email, password);
      if (!session.isStaff) {
        // Laravel's answer for a non-staff account. Unlike Laravel the viewer stays signed in
        // (public screens, account menu); the modal stays open so another account can sign in.
        setError('This account does not have LGU access.');
        setLoading(false);
        return;
      }
      onSuccess(session);
    } catch (err) {
      setError(err.message || 'Connection error. Please try again.');
      setLoading(false);
    }
  }

  return (
    <div style={modalBackdrop} onClick={onClose}>
      <div style={{ ...modalCard, padding: '32px 28px' }} onClick={e => e.stopPropagation()}>
        <ModalHeader icon="lock" title="LGU Admin Login"/>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {notice && !error && <div style={noticeBox}>{notice}</div>}
          <Field label="Email" inputRef={inputRef} type="email" placeholder="Enter email address" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email"/>
          <Field label="Password" type="password" placeholder="Enter password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password"/>

          {error && <div style={errorBox}>{error}</div>}

          <div className="row" style={{ gap: 8, marginTop: 4 }}>
            <Btn type="button" variant="outline" style={{ flex: 1 }} onClick={onClose}>Cancel</Btn>
            <Btn type="submit" variant="brand" style={{ flex: 1 }} disabled={loading}>
              {loading ? 'Signing in…' : 'Sign In'}
            </Btn>
          </div>
          <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
            No account yet? <button type="button" style={linkButton} onClick={onSignUp}>Create one</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Supabase sign-up: new accounts are viewers until an admin gives them the planner or admin role.
function SignUpModal({ onSuccess, onClose, onSignIn }) {
  const { signUp } = useSession();
  const [name, setName]         = useState('');
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');
  const [message, setMessage]   = useState('');
  const [loading, setLoading]   = useState(false);
  const inputRef = useRef(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const result = await signUp(name, email, password);
      if (result.signedIn) {
        onSuccess();
        return;
      }
      setMessage(result.message);
      setLoading(false);
    } catch (err) {
      setError(err.message || 'Connection error. Please try again.');
      setLoading(false);
    }
  }

  return (
    <div style={modalBackdrop} onClick={onClose}>
      <div style={{ ...modalCard, padding: '32px 28px', width: 360 }} onClick={e => e.stopPropagation()}>
        <ModalHeader icon="users" title="Create an account"/>

        {message ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={noticeBox}>{message}</div>
            <div className="row" style={{ gap: 8 }}>
              <Btn type="button" variant="outline" style={{ flex: 1 }} onClick={onClose}>Close</Btn>
              <Btn type="button" variant="brand" style={{ flex: 1 }} onClick={onSignIn}>Sign In</Btn>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Field label="Full name" inputRef={inputRef} type="text" placeholder="Enter your full name" value={name} onChange={e => setName(e.target.value)} autoComplete="name"/>
            <Field label="Email" type="email" placeholder="Enter email address" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email"/>
            <Field label="Password" type="password" placeholder="Choose a password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password"/>
            <div className="muted" style={{ fontSize: 11.5, marginTop: -4 }}>At least 10 characters with upper- and lowercase letters and a number.</div>

            {error && <div style={errorBox}>{error}</div>}

            <div className="row" style={{ gap: 8, marginTop: 4 }}>
              <Btn type="button" variant="outline" style={{ flex: 1 }} onClick={onClose}>Cancel</Btn>
              <Btn type="submit" variant="brand" style={{ flex: 1 }} disabled={loading}>
                {loading ? 'Creating…' : 'Create account'}
              </Btn>
            </div>
            <div className="muted" style={{ fontSize: 12, textAlign: 'center' }}>
              Already have an account? <button type="button" style={linkButton} onClick={onSignIn}>Sign in</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export const NAV = [
  { id: 'dashboard',     label: 'Dashboard',    icon: 'home',          section: 'main' },
  { id: 'map',           label: 'Map Viewer',   icon: 'map',           section: 'main' },
  { id: 'suitability',   label: 'Suitability',  icon: 'sliders',       section: 'analysis' },
  { id: 'barangays',     label: 'Barangay Profiles', icon: 'list',    section: 'analysis' },
  { id: 'environmental', label: 'Environmental', icon: 'shield',        section: 'analysis' },
  { id: 'reforestation', label: 'Reforestation', icon: 'leaf',         section: 'analysis' },
  { id: 'chat',          label: 'AI Assistant', icon: 'messageSquare', section: 'tools' },
  { id: 'reports',       label: 'Reports',      icon: 'file',          section: 'tools', adminOnly: true },
  { id: 'admin',         label: 'Admin',        icon: 'settings',      section: 'admin', adminOnly: true },
];

const ROLE_LABELS = { admin: 'Administrator', planner: 'Planner', viewer: 'Viewer' };

const ScreenPropsContext = createContext(null);

/**
 * The props app.jsx gave every screen: go, role ('admin' in the LGU Admin staff mode, else 'public'),
 * staffRole (the staff member's real role or null), search, setSearch, mapContext, setMapContext,
 * plus the props the screen was opened with through go(screen, props).
 * Shape: ShellScreenProps in nav.tsx. Returned as any because the screens are untyped JavaScript
 * whose parameter types TypeScript infers from their default values.
 * @returns {any}
 */
export function useScreenProps() {
  const value = useContext(ScreenPropsContext);
  if (!value) throw new Error('useScreenProps() must be used inside the TerraSpec shell.');
  return value;
}

// Top bar, sidebar and the page sheet around every screen (app.jsx's App, minus the screen switch:
// each screen is now its own page under src/app/(system)/<screen>).
export function Shell({ children }) {
  const { go, screen, screenProps, dark, setDark } = useNav();
  const { user, isStaff, signOut } = useSession();
  // Staff (admin, planner) use the LGU Admin mode; the screens see it as role 'admin', everyone else as 'public'
  const role = isStaff ? 'admin' : 'public';

  // Account menu in the top bar (any signed-in user) and the password change it can open
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const accountMenuRef = useRef(null);
  useEffect(() => {
    if (!showAccountMenu) return;
    const onPointer = e => { if (!accountMenuRef.current?.contains(e.target)) setShowAccountMenu(false); };
    const onKey = e => { if (e.key === 'Escape') setShowAccountMenu(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [showAccountMenu]);
  const [authModal, setAuthModal]     = useState(null); // 'login' | 'signup' | null
  // /dashboard?confirm=failed (auth callback): open the sign-in dialog with a short notice, once
  const [confirmNotice, setConfirmNotice] = useState(null);
  useEffect(() => {
    const notice = confirmNoticeFrom(window.location.search);
    if (!notice) return;
    window.history.replaceState(window.history.state, '', withoutConfirmParam(window.location.href));
    setConfirmNotice(notice);
    setAuthModal('login');
  }, []);
  const [showSidebar, setShowSidebar] = useState(false);
  const [search, setSearch]           = useState('');
  const [mapContext, setMapContext]    = useState(null); // { barangay, zone, score }

  const isAdminOnly = !!NAV.find(n => n.id === screen)?.adminOnly;
  // The staff pages redirect non-staff on the server; this lock only shows if the session ends while one is open.
  // It waits for the browser so the server render reaches the page and its redirect (a real 307).
  const mounted = useMounted();

  function handleLoginSuccess() {
    setAuthModal(null);
    setConfirmNotice(null);
  }

  async function handleLogout() {
    setShowAccountMenu(false);
    // Staff-only screens (Admin, Reports) close when signing out
    if (isAdminOnly) go('dashboard');
    await signOut();
  }

  const sections = [...new Set(NAV.map(n => n.section))];
  const sectionLabels = { main: 'Navigation', analysis: 'Analysis', tools: 'Tools', admin: 'Admin' };

  const isFullscreen = screen === 'map' || screen === 'chat';

  const props = { go, role, staffRole: isStaff ? user?.role ?? null : null, search, setSearch, mapContext, setMapContext, ...screenProps };

  return (
    <div className={`app${showSidebar ? ' mobile-sidebar-open' : ''}`}>
      {authModal === 'login' && (
        <LoginModal
          notice={confirmNotice ?? (user && !isStaff ? `${user.email} does not have LGU access. Sign in with an LGU staff account.` : null)}
          onSuccess={handleLoginSuccess}
          onClose={() => { setAuthModal(null); setConfirmNotice(null); }}
          onSignUp={() => { setAuthModal('signup'); setConfirmNotice(null); }}
        />
      )}
      {authModal === 'signup' && (
        <SignUpModal
          onSuccess={() => setAuthModal(null)}
          onClose={() => setAuthModal(null)}
          onSignIn={() => setAuthModal('login')}
        />
      )}
      {changingPassword && user && (
        <ChangePasswordModal
          user={user}
          onChanged={() => setChangingPassword(false)}
          onCancel={() => setChangingPassword(false)}
        />
      )}
      {/* Topbar */}
      <header className="topbar" style={{ gap: 0 }}>
        {/* Left section */}
        <div className="row topbar-brand" style={{ flex: 1, gap: 12, minWidth: 0 }}>
          <button className="btn btn-ghost btn-icon btn-sm btn-menu" onClick={() => setShowSidebar(s => !s)} style={{ marginRight: 8 }} aria-label="Toggle menu">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12h18M3 6h18M3 18h18"/></svg>
          </button>
          <button onClick={() => go('landing')} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}>
            <Logo/>
          </button>
          <span className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Panabo City, Davao del Norte</span>
        </div>

        {/* Center section – search (only on map screen) */}
        <div className="topbar-search" style={{ flex: '0 1 548px', maxWidth: '40%', display: 'flex', justifyContent: 'center' }}>
          {screen === 'map' && (
            <Inp icon="search" placeholder="Search barangays…" value={search} onChange={e => setSearch(e.target.value)} style={{ width: '100%' }} />
          )}
        </div>

        {/* Right section */}
        <div className="row topbar-actions" style={{ flex: 1, justifyContent: 'flex-end', gap: 8 }}>
          <div className="tabs">
            <div className={`tab${role === 'public' ? ' active' : ''}`} style={{ cursor: 'pointer' }} onClick={() => role === 'admin' ? handleLogout() : null} title={role === 'admin' ? 'Sign out and return to the public view' : undefined}>Public</div>
            <div className={`tab${role === 'admin' ? ' active' : ''}`} style={{ cursor: 'pointer' }} onClick={() => role === 'admin' ? null : setAuthModal('login')}>LGU Admin</div>
          </div>

          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setDark(d => !d)} title={dark ? 'Light mode' : 'Dark mode'}>
            <Icon name={dark ? 'sun' : 'moon'} size={14}/>
          </button>

          {user && (
            <div className="topbar-account" ref={accountMenuRef}>
              <button
                type="button"
                className="topbar-account-btn"
                onClick={() => setShowAccountMenu(o => !o)}
                aria-haspopup="menu"
                aria-expanded={showAccountMenu}
                title={`Signed in as ${user.email}`}
              >
                <span className="topbar-account-initial">{user.name.charAt(0).toUpperCase()}</span>
                <span className="topbar-account-name">{user.name}</span>
              </button>
              {showAccountMenu && (
                <div className="topbar-account-menu" role="menu">
                  <div className="topbar-account-head">
                    <div className="topbar-account-head-name">{user.name}</div>
                    <div className="topbar-account-head-email">{user.email}</div>
                    <div className="topbar-account-head-role">{ROLE_LABELS[user.role] ?? user.role}</div>
                  </div>
                  <button type="button" role="menuitem" onClick={() => { setShowAccountMenu(false); setChangingPassword(true); }}>
                    <Icon name="lock" size={14}/> Change password
                  </button>
                  <button type="button" role="menuitem" onClick={() => { setShowAccountMenu(false); handleLogout(); }}>
                    <Icon name="x" size={14}/> Sign out
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Sidebar */}
      <nav className="sidebar" onClick={() => { /* keep clicks inside */ }}>
        {sections.map(sec => {
          const items = NAV.filter(n => n.section === sec && (!n.adminOnly || role === 'admin'));
          if (!items.length) return null;
          return (
            <div key={sec}>
              <div className="nav-section">{sectionLabels[sec]}</div>
              {items.map(n => (
                <div key={n.id} className={`nav-item${screen === n.id ? ' active' : ''}`} onClick={() => { go(n.id); setShowSidebar(false); }}>
                  <Icon name={n.icon} size={15}/>
                  <span>{n.label}</span>
                </div>
              ))}
            </div>
          );
        })}
      </nav>

      {/* Content */}
      <main className="content" style={isFullscreen ? { overflow: 'hidden', padding: 0 } : {}}>
        {isAdminOnly && role !== 'admin' && mounted ? (
          <div className="page">
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '60vh', gap: 16, textAlign: 'center' }}>
              <Icon name="lock" size={48} style={{ color: 'hsl(var(--muted-foreground))' }}/>
              <h2 style={{ fontSize: 20, fontWeight: 600, margin: 0 }}>Admin Access Required</h2>
              <p className="muted">Switch to LGU Admin role to access this section.</p>
              <Btn variant="brand" onClick={() => setAuthModal('login')}>Sign In as LGU Admin</Btn>
            </div>
          </div>
        ) : (
          <ScreenPropsContext.Provider value={props}>
            {children}
          </ScreenPropsContext.Provider>
        )}
      </main>
      {showSidebar && (
        <div className="mobile-overlay" onClick={() => setShowSidebar(false)} />
      )}
    </div>
  );
}
