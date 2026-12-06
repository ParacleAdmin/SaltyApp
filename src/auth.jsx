import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, IS_SUPABASE } from './lib.js';
import { dropSessionWithoutEmail, logout as signOut, onSessionChange } from './account.js';
import { Loading } from './components/ui.jsx';

const AuthCtx = createContext(null);
const LAST_KEY = 'sb:lastCommunity';

export function AuthProvider({ children }) {
  const [state, setState] = useState({ user: null, communities: [], ready: false });
  // Why a social login didn't sign in (it gave no e-mail); the login page shows it.
  const [notice, setNotice] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const data = await api('/auth/me');
      if (!data.user && IS_SUPABASE) {
        const why = await dropSessionWithoutEmail();
        if (why) setNotice(why);
      }
      setState({ user: data.user, communities: data.communities, ready: true });
      return data;
    } catch {
      setState((s) => ({ ...s, ready: true }));
      return null;
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Supabase build: follow sign-ins from an e-mail link or another tab, and sign-outs.
  const signedIn = useRef(false);
  signedIn.current = !!state.user;
  // logout() below clears the state itself (and the caller navigates away), so the
  // SIGNED_OUT event of our own sign-out is skipped.
  const ownSignOut = useRef(false);
  useEffect(
    () =>
      onSessionChange((event) => {
        if (event === 'SIGNED_OUT') {
          if (ownSignOut.current) ownSignOut.current = false;
          else setState({ user: null, communities: [], ready: true });
        } else if (!signedIn.current) refresh();
      }),
    [refresh],
  );

  const value = {
    ...state,
    notice,
    refresh,
    setSession: (data) => setState({ user: data.user, communities: data.communities || [], ready: true }),
    setUser: (user) => setState((s) => ({ ...s, user })),
    logout: async () => {
      ownSignOut.current = IS_SUPABASE;
      await signOut().catch(() => {});
      localStorage.removeItem(LAST_KEY);
      setState({ user: null, communities: [], ready: true });
    },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);

export const rememberCommunity = (id) => localStorage.setItem(LAST_KEY, String(id));

/** Where a signed-in user should land: their last community, the first one, or onboarding. */
export function homePath(communities) {
  const last = Number(localStorage.getItem(LAST_KEY));
  const c = communities.find((x) => x.id === last) || communities[0];
  return c ? `/c/${c.id}` : '/start';
}

/** "가입 정보 입력", for a signed-in account that has no 아이디 yet; then on to `next`. */
export const completePath = (next) => (next ? `/signup/complete?next=${encodeURIComponent(next)}` : '/signup/complete');

/** Signed in with sign-up finished; `allowIncomplete` lets accounts without a 아이디 in too. */
export function RequireAuth({ children, allowIncomplete }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!user.username && !allowIncomplete) return <Navigate to={completePath(loc.pathname + loc.search)} replace />;
  return children;
}

/**
 * /logout: signs out, then goes to the start page once the user is gone. Logging out from a
 * protected page directly would make that page redirect to /login first.
 */
export function Logout() {
  const { user, ready, logout } = useAuth();
  const started = useRef(false);
  useEffect(() => {
    // Opened directly: let the first /auth/me finish, or it could sign the user back in afterwards.
    if (!ready || started.current) return;
    started.current = true;
    logout();
  }, [ready, logout]);
  return !ready || user ? <Loading /> : <Navigate to="/" replace />;
}
