/**
 * Who is calling: e-mail + password accounts with a session cookie.
 * Used by the Node server and the browser demo. The Supabase build swaps this file for
 * server/edge/identity.js, where Supabase Auth handles sign-up and login.
 */
import { Router } from 'express';
import { q } from './db.js';
import { myCommunities } from './access.js';
import { withOperator } from './operator.js';
import { cookieSecure, hashPassword, verifyPassword } from './platform.js';
import { fail, randomToken, required, str } from './util.js';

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
      `SELECT u.id, u.email, u.name, u.phone, s.expires_at FROM sessions s
       JOIN users u ON u.id = s.user_id WHERE s.token = ?`,
      token,
    );
    if (row && new Date(row.expires_at) > new Date()) {
      req.user = { id: row.id, email: row.email, name: row.name, phone: row.phone };
      req.sessionToken = token;
    }
  }
  next();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Sign-up, login, logout and password change, mounted under /api/auth. */
export const identityRouter = Router();

identityRouter.post('/signup', async (req, res) => {
  const name = required(req.body.name, '이름', 40);
  const email = required(req.body.email, '이메일', 120).toLowerCase();
  const password = String(req.body.password || '');
  const phone = str(req.body.phone, 30);
  if (!EMAIL_RE.test(email)) fail(400, '이메일 형식을 확인해 주세요.');
  if (password.length < 8) fail(400, '비밀번호는 8자 이상이어야 해요.');
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) fail(400, '비밀번호에 영문과 숫자를 함께 넣어 주세요.');
  if (!req.body.agree) fail(400, '이용약관과 개인정보 처리방침에 동의해 주세요.');
  if (await q.get('SELECT id FROM users WHERE email = ?', email)) fail(409, '이미 가입된 이메일이에요. 로그인해 주세요.');
  const { id } = await q.run(
    'INSERT INTO users (email, password_hash, name, phone) VALUES (?, ?, ?, ?)',
    email,
    await hashPassword(password),
    name,
    phone,
  );
  await startSession(res, id);
  res.status(201).json({ user: withOperator({ id, email, name, phone }), communities: [] });
});

identityRouter.post('/login', async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const row = await q.get('SELECT * FROM users WHERE email = ?', email);
  if (!row || !(await verifyPassword(password, row.password_hash))) fail(401, '이메일 또는 비밀번호가 맞지 않아요.');
  await startSession(res, row.id);
  res.json({
    user: withOperator({ id: row.id, email: row.email, name: row.name, phone: row.phone }),
    communities: await myCommunities(row.id),
  });
});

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
