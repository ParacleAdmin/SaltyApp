/**
 * Supabase replacement for server/identity.js. Sign-up, login, logout and password changes
 * happen in the browser with Supabase Auth; each API request carries the user's access token
 * (Authorization: Bearer …). The first request of a new Auth user creates their app account.
 */
import { Router } from 'express';
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'npm:jose@6.2.19';
import { q } from './db.js';
import { env, serviceHeaders, supabaseKey } from './env.js';
import { WRONG_LOGIN, assertNotLocked, findLoginUser, loginFailed, loginSucceeded, publicUser } from '../accounts.js';
import { fail, str } from '../util.js';

const SUPABASE_URL = env('SUPABASE_URL');
const jwks = createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`));

/** Projects still on the legacy shared JWT secret: ask the Auth server, briefly cached. */
const userCache = new Map();
async function fetchAuthUser(token) {
  const hit = userCache.get(token);
  if (hit && hit.until > Date.now()) return hit.user;
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: supabaseKey('publishable'), Authorization: `Bearer ${token}` },
  });
  const u = res.ok ? await res.json() : null;
  const user = u?.id && u.email ? { id: u.id, email: u.email, meta: u.user_metadata || {}, provider: providerOf(u.app_metadata) } : null;
  if (userCache.size > 1000) userCache.clear();
  userCache.set(token, { user, until: Date.now() + 60_000 });
  return user;
}

/** How an account signs in: naver (our own login, marked in app_metadata), else Supabase's provider (email, google, kakao, apple). */
const PROVIDERS = ['email', 'google', 'kakao', 'apple', 'naver'];
function providerOf(app) {
  if (app?.naver_id) return 'naver';
  return PROVIDERS.includes(app?.provider) ? app.provider : null;
}

/** The Supabase Auth user an access token belongs to, or null. */
async function authUser(token) {
  let header;
  try {
    header = decodeProtectedHeader(token);
  } catch {
    return null;
  }
  if (header.alg === 'HS256') return fetchAuthUser(token);
  try {
    const { payload } = await jwtVerify(token, jwks, { audience: 'authenticated' });
    if (!payload.sub || !payload.email) return null;
    return { id: payload.sub, email: payload.email, meta: payload.user_metadata || {}, provider: providerOf(payload.app_metadata) };
  } catch {
    return null;
  }
}

/** The name the sign-up form or a social login left in user_metadata. */
const metaName = (meta) => str(meta.name || meta.full_name || meta.nickname || meta.user_name || meta.preferred_username, 40);

/** The app account of an Auth user, created on first use from the name given at sign-up. */
async function appUser(au) {
  const email = au.email.toLowerCase();
  const row = await q.get('SELECT id, auth_id, email, username, name, phone, birthday, gender, login_provider FROM users WHERE auth_id = ?', au.id);
  if (row) {
    if (row.email !== email) {
      await q.run('UPDATE users SET email = ? WHERE id = ?', email, row.id);
      row.email = email;
    }
    if (au.provider && row.login_provider !== au.provider) {
      await q.run('UPDATE users SET login_provider = ? WHERE id = ?', au.provider, row.id);
      row.login_provider = au.provider;
    }
    return row;
  }
  // Birthday and gender come from a Naver login (see /naver); the sign-up form shows them filled in.
  const birthday = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(au.meta.birthday || '') ? au.meta.birthday : null;
  const gender = au.meta.gender === '남' || au.meta.gender === '여' ? au.meta.gender : null;
  return await q.get(
    `INSERT INTO users (auth_id, email, name, phone, birthday, gender, login_provider) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (email) DO UPDATE SET auth_id = excluded.auth_id, login_provider = COALESCE(excluded.login_provider, users.login_provider)
     RETURNING id, auth_id, email, username, name, phone, birthday, gender, login_provider`,
    au.id,
    email,
    metaName(au.meta) || email.split('@')[0].slice(0, 40),
    str(au.meta.phone, 30),
    birthday,
    gender,
    au.provider,
  );
}

/** Attaches req.user when the request carries a valid Supabase access token. */
export async function loadUser(req, _res, next) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const au = m ? await authUser(m[1]) : null;
  if (au) {
    let row = null;
    try {
      row = await appUser(au);
    } catch (err) {
      // A sign-in token of an Auth user that has been deleted (23503 on users.auth_id): the person is signed out, not an error for every request.
      if (err?.code !== '23503') throw err;
    }
    if (row) req.user = { ...publicUser(row), authId: row.auth_id };
  }
  next();
}

/**
 * Sign-up happens in the browser with Supabase Auth (an e-mail code or a social login). The API
 * lists the social logins that are turned on, signs in with Naver, which Supabase Auth has no
 * provider for, and with a 아이디, which Supabase Auth doesn't know either.
 */
export const identityRouter = Router();

const SOCIAL = ['kakao', 'naver', 'google', 'apple'];
const naverConfig = () => {
  const id = env('NAVER_CLIENT_ID');
  const secret = env('NAVER_CLIENT_SECRET');
  return id && secret ? { id, secret } : null;
};

/** Social logins turned on: Kakao, Google and Apple in the Auth settings, Naver by its function secrets. */
let providerCache = null;
async function enabledProviders() {
  if (providerCache && providerCache.until > Date.now()) return providerCache.list;
  let external = null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: supabaseKey('publishable') } });
    if (res.ok) external = (await res.json()).external;
  } catch {
    /* Auth unreachable: offer only Naver for now */
  }
  const list = SOCIAL.filter((p) => (p === 'naver' ? !!naverConfig() : external?.[p] === true));
  providerCache = { list, until: Date.now() + (external ? 60_000 : 5_000) };
  return list;
}

identityRouter.get('/providers', async (_req, res) => {
  res.json({ providers: await enabledProviders(), naver_client_id: naverConfig()?.id || null });
});

/** Sign-up asks first whether an e-mail already has a finished account, to say so before sending a code. */
identityRouter.post('/email-exists', async (req, res) => {
  const email = (str(req.body.email, 200) || '').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.json({ exists: false });
  const row = await q.get('SELECT 1 AS ok FROM users WHERE email = ? AND username IS NOT NULL', email);
  res.json({ exists: !!row });
});

async function authAdmin(path, body) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin${path}`, {
    method: 'POST',
    headers: { ...serviceHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Naver's birthyear ("1990") and birthday ("03-15") as 1990-03-15, when both were shared and make a real date. */
function naverBirthday(me) {
  const date = /^[0-9]{4}$/.test(me.birthyear || '') && /^[0-9]{2}-[0-9]{2}$/.test(me.birthday || '') ? `${me.birthyear}-${me.birthday}` : null;
  const d = date && new Date(`${date}T00:00:00Z`);
  return d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date ? date : null;
}

/**
 * Naver login: the browser comes back from Naver with a code; this trades it for the Naver
 * profile, makes sure a Supabase Auth user with that e-mail exists (an account that already
 * uses the e-mail is the same person), and returns a one-time token the browser turns into a
 * Supabase session (auth.verifyOtp).
 */
identityRouter.post('/naver', async (req, res) => {
  const naver = naverConfig();
  if (!naver) fail(404, '네이버 로그인이 아직 준비되지 않았어요.');
  const code = str(req.body.code, 512);
  const state = str(req.body.state, 128);
  if (!code || !state) fail(400, '네이버 로그인 정보가 올바르지 않아요. 다시 시도해 주세요.');

  const tokenUrl = `https://nid.naver.com/oauth2.0/token?${new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: naver.id,
    client_secret: naver.secret,
    code,
    state,
  })}`;
  const token = await (await fetch(tokenUrl)).json().catch(() => ({}));
  if (!token.access_token) fail(400, '네이버 로그인이 만료되었어요. 다시 시도해 주세요.');
  const profile = await (await fetch('https://openapi.naver.com/v1/nid/me', { headers: { Authorization: `Bearer ${token.access_token}` } }))
    .json()
    .catch(() => ({}));
  const me = profile.response;
  if (profile.resultcode !== '00' || !me?.id) fail(502, '네이버에서 회원 정보를 받지 못했어요. 다시 시도해 주세요.');
  const email = (str(me.email, 200) || '').toLowerCase();
  if (!EMAIL_RE.test(email)) fail(400, '네이버 로그인에서 이메일 제공에 동의해야 가입할 수 있어요.');

  const created = await authAdmin('/users', {
    email,
    email_confirm: true,
    user_metadata: {
      name: str(me.name || me.nickname, 40) || undefined,
      phone: str(me.mobile, 30) || undefined,
      birthday: naverBirthday(me) || undefined,
      gender: me.gender === 'M' ? '남' : me.gender === 'F' ? '여' : undefined,
    },
    app_metadata: { naver_id: me.id },
  });
  // 422 email_exists: the e-mail already has an account, which this login opens.
  if (created.status >= 300 && created.status !== 422) throw new Error(`auth admin users ${created.status}: ${JSON.stringify(created.data)}`);
  const link = await authAdmin('/generate_link', { type: 'magiclink', email });
  const tokenHash = link.data.properties?.hashed_token ?? link.data.hashed_token;
  if (!tokenHash) throw new Error(`auth admin generate_link ${link.status}: ${JSON.stringify(link.data)}`);
  res.json({ token_hash: tokenHash });
});

/** The caller's address as Supabase's gateway saw it, for Auth's per-address rate limits. */
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();

/**
 * 아이디 login: finds the account's e-mail here, so the browser never learns whose it is, and
 * asks Supabase Auth to sign in with it. → { session: { access_token, refresh_token } }, which
 * the browser hands to its Supabase client (auth.setSession).
 */
identityRouter.post('/login', async (req, res) => {
  const id = String(req.body.id ?? '').trim().toLowerCase();
  const password = String(req.body.password ?? '');
  if (!id || !password) fail(400, '아이디와 비밀번호를 입력해 주세요.');
  const row = await findLoginUser(id);
  if (!row?.auth_id) fail(401, WRONG_LOGIN);
  assertNotLocked(row);
  const ip = clientIp(req);
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    // With a secret key Auth counts its limits per end-user address (Sb-Forwarded-For), once
    // "IP address forwarding" is on in its rate limit settings; otherwise per this function.
    headers: { apikey: supabaseKey('secret'), 'Content-Type': 'application/json', ...(ip ? { 'Sb-Forwarded-For': ip } : {}) },
    body: JSON.stringify({ email: row.email, password }),
  });
  const data = await r.json().catch(() => ({}));
  if (r.ok && data.access_token) {
    await loginSucceeded(row);
    return res.json({ session: { access_token: data.access_token, refresh_token: data.refresh_token } });
  }
  const code = data.error_code || data.code;
  if (code === 'invalid_credentials') {
    await loginFailed(row);
    fail(401, WRONG_LOGIN);
  }
  if (r.status === 429) fail(429, '로그인 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.');
  if (code === 'user_banned') fail(403, '사용이 중지된 계정이에요. 관리자에게 문의해 주세요.');
  if (code === 'email_not_confirmed') fail(403, '이메일 확인이 끝나지 않은 계정이에요. 회원가입을 다시 해 주세요.');
  throw new Error(`auth token ${r.status}: ${JSON.stringify(data)}`);
});

/** Used by 회원 탈퇴 (server/auth.js): removes the Supabase Auth user, so the e-mail is no longer kept. */
export async function deleteLoginAccount(user) {
  if (!user.authId) return;
  const del = () => fetch(`${SUPABASE_URL}/auth/v1/admin/users/${user.authId}`, { method: 'DELETE', headers: serviceHeaders() });
  let res = await del();
  if (!res.ok && res.status !== 404) res = await del();
  if (!res.ok && res.status !== 404) throw new Error(`auth admin delete user ${res.status}: ${await res.text()}`);
}

/** Used by "가입 정보 입력" (server/auth.js): the 아이디 login's password. */
export async function setPassword(user, password) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${user.authId}`, {
    method: 'PUT',
    headers: { ...serviceHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (res.ok) return;
  const data = await res.json().catch(() => ({}));
  if ((data.error_code || data.code) === 'weak_password') fail(400, '비밀번호가 너무 쉬워요. 다른 비밀번호를 정해 주세요.');
  throw new Error(`auth admin users ${res.status}: ${JSON.stringify(data)}`);
}
