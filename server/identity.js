/**
 * Who is calling: 아이디 + password accounts with a session cookie.
 * Used by the Node server and the browser demo. The Supabase build swaps this file for
 * server/edge/identity.js, where Supabase Auth handles sign-up and login.
 */
import { Router } from 'express';
import { q } from './db.js';
import { myCommunities } from './access.js';
import { withOperator } from './operator.js';
import { cookieSecure, hashPassword, verifyPassword } from './platform.js';
import { WRONG_LOGIN, accountFields, assertNotLocked, findLoginUser, loginFailed, loginSucceeded, publicUser } from './accounts.js';
import { fail, randomToken, required } from './util.js';

const SESSION_DAYS = 30;
const COOKIE = 'sid';

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function startSession(res, userId) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await q.run('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', token, userId, expires.toISOString());
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: cookieSecure,
    expires,
    path: '/',
  });
}

/** Attaches req.user when a valid session cookie is present. */
export async function loadUser(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) {
    const row = await q.get(
      `SELECT u.id, u.email, u.username, u.name, u.phone, u.birthday, u.gender, u.login_provider, s.expires_at FROM sessions s
       JOIN users u ON u.id = s.user_id WHERE s.token = ?`,
      token,
    );
    if (row && new Date(row.expires_at) > new Date()) {
      req.user = publicUser(row);
      req.sessionToken = token;
    }
  }
  next();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Sign-up, login, logout and password change, mounted under /api/auth. */
export const identityRouter = Router();

/** No e-mail can be sent here, so sign-up takes the address as given, together with the 아이디. */
identityRouter.post('/signup', async (req, res) => {
  const email = required(req.body.email, '이메일', 120).toLowerCase();
  if (!EMAIL_RE.test(email)) fail(400, '이메일 형식을 확인해 주세요.');
  const f = await accountFields(req.body);
  if (await q.get('SELECT id FROM users WHERE email = ?', email)) fail(409, '이미 가입된 이메일이에요. 로그인해 주세요.');
  const { id } = await q.run(
    `INSERT INTO users (email, username, password_hash, name, phone, birthday, gender, agreed_at, login_provider)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'email')`,
    email,
    f.username,
    await hashPassword(f.password),
    f.name,
    f.phone,
    f.birthday,
    f.gender,
    f.agreedAt,
  );
  await startSession(res, id);
  const user = { id, email, username: f.username, name: f.name, phone: f.phone, birthday: f.birthday, gender: f.gender };
  res.status(201).json({ user: withOperator(user), communities: [] });
});

/** `id` is the 아이디, or the e-mail address. */
identityRouter.post('/login', async (req, res) => {
  const id = String(req.body.id ?? req.body.email ?? '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const row = await findLoginUser(id);
  if (!row) fail(401, WRONG_LOGIN);
  assertNotLocked(row);
  if (!(await verifyPassword(password, row.password_hash))) {
    await loginFailed(row);
    fail(401, WRONG_LOGIN);
  }
  await loginSucceeded(row);
  await startSession(res, row.id);
  res.json({ user: withOperator(publicUser(row)), communities: await myCommunities(row.id) });
});

/** Used by "가입 정보 입력" (server/auth.js) for accounts made before the 아이디 existed. */
/** Used by 회원 탈퇴 (server/auth.js): nothing outside the users row here; its sessions go with it. */
export async function deleteLoginAccount() {}

export async function setPassword(user, password) {
  await q.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(password), user.id);
}

identityRouter.post('/logout', async (req, res) => {
  if (req.sessionToken) await q.run('DELETE FROM sessions WHERE token = ?', req.sessionToken);
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
});

identityRouter.post('/password', async (req, res) => {
  if (!req.user) fail(401, '로그인이 필요해요.');
  const row = await q.get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  if (!(await verifyPassword(String(req.body.current || ''), row.password_hash))) fail(400, '현재 비밀번호가 맞지 않아요.');
  const next = String(req.body.next || '');
  if (next.length < 8 || !/[A-Za-z]/.test(next) || !/\d/.test(next))
    fail(400, '새 비밀번호는 영문과 숫자를 포함해 8자 이상이어야 해요.');
  await q.run('UPDATE users SET password_hash = ? WHERE id = ?', await hashPassword(next), req.user.id);
  await q.run('DELETE FROM sessions WHERE user_id = ? AND token != ?', req.user.id, req.sessionToken);
  res.json({ ok: true });
});
