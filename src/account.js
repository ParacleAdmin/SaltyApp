/**
 * Sign-up, login, logout and passwords. The Node server and the browser demo handle these
 * under /api/auth. The Supabase build proves the e-mail with Supabase Auth in the browser (a
 * code sent by e-mail, or a social login) and then finishes sign-up with the API, which keeps
 * the 아이디 and signs in with it (/auth/complete, /auth/login).
 */
import { ApiError, api, appUrl, IS_SUPABASE } from './lib.js';

// Only the Supabase build bundles the Supabase client.
const sb = () => (import.meta.env.MODE === 'supabase' ? import('./supabase.js') : Promise.reject(new Error('Supabase build only')));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const strongEnough = (pw) => pw.length >= 8 && /[A-Za-z]/.test(pw) && /d/.test(pw);
/** Only in-app paths, never another site. */
export const safeNext = (next) => (next && next.startsWith('/') && !next.startsWith('//') ? next : null);

/** Same rule as server/accounts.js, for instant feedback. */
export const USERNAME_RULE = '영문 소문자로 시작하는 4~20자 (영문 소문자, 숫자, _)';
export const usernameLooksOk = (u) => /^[a-z][a-z0-9_]{3,19}$/.test(u);

/** `id` is the 아이디 (an e-mail address works too). → { user, communities } */
export async function login({ id, password }) {
  id = id.trim().toLowerCase();
  if (!IS_SUPABASE) return api('/auth/login', { method: 'POST', body: { id, password } });
  const { session } = await api('/auth/login', { method: 'POST', body: { id, password } });
  const { supabase, authError } = await sb();
  const { error } = await supabase.auth.setSession(session);
  if (error) throw authError(error);
  return api('/auth/me');
}

/** 아이디 중복 확인 → { ok, message } */
export const checkUsername = (username) => api(`/auth/username?u=${encodeURIComponent(username.trim().toLowerCase())}`);

/** Node server and demo: one form, the e-mail taken as typed. → { user, communities } */
export function signup({ email, username, password, name, birthday, gender, phone, agree }) {
  return api('/auth/signup', { method: 'POST', body: { email, username, password, name, birthday, gender, phone, agree } });
}

/**
 * Supabase build, sign-up step 1 (and 아이디 찾기): e-mails a one-time code. `create` makes the
 * Auth user when the address is new; without it an unknown address is an error.
 */
export async function sendEmailCode(email, { create }) {
  email = email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new ApiError(400, '이메일 형식을 확인해 주세요.');
  // Sign-up: an address that already has an account is told so, not sent a code.
  if (create && (await api('/auth/email-exists', { method: 'POST', body: { email } }).catch(() => ({}))).exists) {
    const err = new ApiError(409, '이미 가입된 이메일이에요. 로그인해 주세요.');
    err.exists = true;
    throw err;
  }
  const { supabase, authError } = await sb();
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: create } });
  if (error?.code === 'otp_disabled' && !create) throw new ApiError(404, '이 이메일로 가입한 계정을 찾지 못했어요.');
  if (error) throw authError(error);
  return email;
}

/** Signs in with the e-mailed code. → { user, communities } (user.username null until sign-up is finished) */
export async function verifyEmailCode(email, code) {
  const token = code.replace(/\D/g, '');
  if (token.length < 6) throw new ApiError(400, '메일로 받은 인증번호를 입력해 주세요.');
  const { supabase, authError } = await sb();
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
  if (error?.code === 'otp_expired') throw new ApiError(400, '인증번호가 맞지 않거나 시간이 지났어요. 다시 확인해 주세요.');
  if (error) throw authError(error);
  return api('/auth/me');
}

/** Sign-up step 2, "가입 정보 입력", for an account whose e-mail is proven. → { user, communities } */
export function completeSignup({ username, password, name, birthday, gender, phone, agree }) {
  return api('/auth/complete', { method: 'POST', body: { username, password, name, birthday, gender, phone, agree } });
}

export async function logout() {
  if (!IS_SUPABASE) return api('/auth/logout', { method: 'POST' });
  const { supabase } = await sb();
  await supabase.auth.signOut();
}

/**
 * Whether changing the password asks for the current one. Not after a social login (Google,
 * Kakao…) or an e-mail link: such accounts may have no password yet, and the login itself
 * proved who it is.
 */
export async function needsCurrentPassword() {
  if (!IS_SUPABASE) return true;
  const { supabase } = await sb();
  const { data } = await supabase.auth.getSession();
  try {
    const payload = JSON.parse(atob(data.session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return (payload.amr || []).some((a) => a.method === 'password');
  } catch {
    return true;
  }
}

/** `current` is left out when needsCurrentPassword() is false. */
export async function changePassword({ current, next }) {
  if (!IS_SUPABASE) return api('/auth/password', { method: 'POST', body: { current, next } });
  if (!strongEnough(next)) throw new ApiError(400, '새 비밀번호는 영문과 숫자를 포함해 8자 이상이어야 해요.');
  const { supabase, authError } = await sb();
  const { data } = await supabase.auth.getSession();
  const email = data.session?.user.email;
  if (!email) throw new ApiError(401, '로그인이 필요해요.');
  if (current) {
    const check = await supabase.auth.signInWithPassword({ email, password: current });
    if (check.error) throw new ApiError(400, '현재 비밀번호가 맞지 않아요.');
  }
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) throw authError(error);
}

/** Password reset is only offered where e-mail can be sent (the Supabase build). */
export const CAN_RESET_PASSWORD = IS_SUPABASE;

/** Sends the password reset e-mail; its link (/auth/confirm) signs in and opens /reset-password. */
export async function sendPasswordReset(email) {
  email = email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new ApiError(400, '이메일 형식을 확인해 주세요.');
  const { supabase, authError } = await sb();
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: appUrl('/reset-password') });
  if (error) throw authError(error);
}

/** Sets a new password for the user signed in by the reset link. */
export async function setNewPassword(next) {
  if (!strongEnough(next)) throw new ApiError(400, '새 비밀번호는 영문과 숫자를 포함해 8자 이상이어야 해요.');
  const { supabase, authError } = await sb();
  const { error } = await supabase.auth.updateUser({ password: next });
  if (error) throw authError(error);
}

/* ---------- e-mail links ---------- */

/**
 * /auth/confirm?token_hash=…&type=email|recovery, the link in the password reset e-mail (and in
 * sign-up e-mails sent before sign-up used codes): signs in with it → 'email' | 'recovery'. The page does this, not a plain redirect
 * link, so mail scanners that open links ahead of the user don't use the link up.
 */
export async function confirmEmailLink(params) {
  const tokenHash = params.get('token_hash');
  const type = params.get('type') === 'recovery' ? 'recovery' : 'email';
  if (!tokenHash) throw new ApiError(400, '링크가 올바르지 않아요. 메일의 링크를 다시 눌러 주세요.');
  const { supabase, authError } = await sb();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error) throw authError(error);
  return type;
}

/** An error Supabase Auth put in the URL when sending someone back (login cancelled, link expired). */
export function authErrorInUrl() {
  if (!IS_SUPABASE) return null;
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  const get = (k) => hash.get(k) || query.get(k);
  if (!get('error') && !get('error_code')) return null;
  const code = get('error_code') || get('error');
  const text = get('error_description') || '';
  let message = '로그인하지 못했어요. 다시 시도해 주세요.';
  if (code === 'otp_expired') message = '링크가 만료되었거나 이미 사용되었어요. 다시 받아 주세요.';
  else if (code === 'access_denied' && !/email/i.test(text)) message = '로그인을 취소했어요.';
  else if (/email/i.test(text)) message = '이메일 제공에 동의해야 가입할 수 있어요. 다시 로그인하면서 이메일 항목에 동의해 주세요.';
  return new ApiError(400, message);
}

/* ---------- social login (Supabase build) ---------- */

let providersPromise = null;
/** → { providers: ['kakao', 'naver', 'google', 'apple'] (those turned on), naver_client_id } */
export function socialProviders() {
  if (!IS_SUPABASE) return Promise.resolve({ providers: [] });
  providersPromise ??= api('/auth/providers').catch(() => {
    providersPromise = null;
    return null; // not answered (asleep or offline): the caller asks again
  });
  return providersPromise.then((d) => d || { providers: [], failed: true });
}

const NAVER_STATE = 'sb:naverLogin';
const NAVER_REAUTH = 'sb:naverReauth';

/** "다른 계정으로 가입하기": the next Naver login asks for the Naver account again instead of reusing the one still signed in at Naver. */
export const askNaverAgain = () => localStorage.setItem(NAVER_REAUTH, '1');

/** Leaves for the provider's login page; the browser comes back signed in. */
export async function socialLogin(provider, next) {
  next = safeNext(next);
  if (provider === 'naver') {
    const { naver_client_id: clientId } = await socialProviders();
    if (!clientId) throw new ApiError(404, '네이버 로그인이 아직 준비되지 않았어요.');
    const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem(NAVER_STATE, JSON.stringify({ state, next }));
    const params = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: appUrl('/oauth/naver'), state });
    if (localStorage.getItem(NAVER_REAUTH)) {
      localStorage.removeItem(NAVER_REAUTH);
      params.set('auth_type', 'reauthenticate');
    }
    location.assign(`https://nid.naver.com/oauth2.0/authorize?${params}`);
    return;
  }
  const { supabase, authError } = await sb();
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: {
      // Back to /login, which moves on once the session from the URL is in.
      redirectTo: appUrl(`/login${next ? `?next=${encodeURIComponent(next)}` : ''}`),
      // Shared church computers: let people pick the Google account each time.
      ...(provider === 'google' ? { queryParams: { prompt: 'select_account' } } : {}),
    },
  });
  if (error) throw authError(error);
}

/** /oauth/naver?code=…&state=…: finishes a Naver login → { user, communities, next } */
export async function finishNaverLogin(params) {
  const saved = JSON.parse(sessionStorage.getItem(NAVER_STATE) || 'null');
  sessionStorage.removeItem(NAVER_STATE);
  if (params.get('error')) {
    throw new ApiError(400, params.get('error') === 'access_denied' ? '네이버 로그인을 취소했어요.' : '네이버 로그인을 하지 못했어요. 다시 시도해 주세요.');
  }
  const code = params.get('code');
  const state = params.get('state');
  if (!code || !saved || saved.state !== state) throw new ApiError(400, '네이버 로그인 정보가 맞지 않아요. 다시 시도해 주세요.');
  const { token_hash: tokenHash } = await api('/auth/naver', { method: 'POST', body: { code, state } });
  const { supabase, authError } = await sb();
  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
  if (error) throw authError(error);
  return { ...(await api('/auth/me')), next: safeNext(saved.next) };
}

/**
 * A social login that gave no e-mail (Kakao without the e-mail consent) can't become an app
 * account: sign it out again and say why. → the message, or null when that isn't the case.
 */
export async function dropSessionWithoutEmail() {
  if (!IS_SUPABASE) return null;
  const { supabase } = await sb();
  const { data } = await supabase.auth.getSession();
  if (!data.session || data.session.user.email) return null;
  await supabase.auth.signOut();
  return '이메일 제공에 동의해야 가입할 수 있어요. 다시 로그인하면서 이메일 항목에 동의해 주세요.';
}

/** Calls `fn` when the Supabase session changes in this or another tab (sign-in by e-mail link, sign-out). */
export function onSessionChange(fn) {
  if (!IS_SUPABASE) return () => {};
  let sub;
  let stopped = false;
  sb().then(({ supabase }) => {
    if (stopped) return;
    sub = supabase.auth.onAuthStateChange((event) => {
      // Supabase asks not to call it back from inside this callback.
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTimeout(() => fn(event), 0);
    }).data.subscription;
  });
  return () => {
    stopped = true;
    sub?.unsubscribe();
  };
}
