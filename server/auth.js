import { Router } from 'express';
import { q } from './db.js';
import { myCommunities } from './access.js';
import { identityRouter, loadUser, setPassword } from './identity.js';
import { withOperator } from './operator.js';
import { accountFields, birthDate, genderValue, normUsername, phoneNumber, usernameProblem } from './accounts.js';
import { fail, required } from './util.js';

export { loadUser, myCommunities };

/** Signed in, with sign-up finished (아이디 chosen). */
export function requireAuth(req, _res, next) {
  if (!req.user) fail(401, '로그인이 필요해요.');
  if (!req.user.username) fail(403, '가입 정보 입력을 먼저 마쳐 주세요.');
  next();
}

export const authRouter = Router();

authRouter.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null, communities: [] });
  res.json({ user: req.user, communities: await myCommunities(req.user.id) });
});

authRouter.patch('/me', requireAuth, async (req, res) => {
  const name = required(req.body.name, '이름', 40);
  const phone = phoneNumber(req.body.phone);
  const birthday = birthDate(req.body.birthday);
  const gender = genderValue(req.body.gender);
  await q.run('UPDATE users SET name = ?, phone = ?, birthday = ?, gender = ? WHERE id = ?', name, phone, birthday, gender, req.user.id);
  // The name follows into the 명부 of every community the account is linked to (the rest stays the community's own).
  await q.run('UPDATE members SET name = ? WHERE user_id = ?', name, req.user.id);
  res.json({ user: { ...req.user, name, phone, birthday, gender } });
});

/** 아이디 중복 확인: GET /auth/username?u=… → { ok, message } */
authRouter.get('/username', async (req, res) => {
  const message = await usernameProblem(normUsername(req.query.u));
  res.json({ ok: !message, message: message || '쓸 수 있는 아이디예요.' });
});

/**
 * "가입 정보 입력": an account that proved its e-mail (by code or a social login) but has no
 * 아이디 yet picks one with a password, confirms name and phone and accepts the terms.
 */
authRouter.post('/complete', async (req, res) => {
  if (!req.user) fail(401, '로그인이 필요해요.');
  if (req.user.username) fail(409, '이미 가입을 마쳤어요.');
  const f = await accountFields(req.body);
  await setPassword(req.user, f.password);
  try {
    await q.run(
      'UPDATE users SET username = ?, name = ?, phone = ?, birthday = ?, gender = ?, agreed_at = ? WHERE id = ? AND username IS NULL',
      f.username,
      f.name,
      f.phone,
      f.birthday,
      f.gender,
      f.agreedAt,
      req.user.id,
    );
  } catch (err) {
    // Someone took the same 아이디 a moment ago (unique index).
    if (await q.get('SELECT 1 AS x FROM users WHERE username = ?', f.username)) fail(409, '이미 쓰고 있는 아이디예요.');
    throw err;
  }
  const user = withOperator({ ...req.user, username: f.username, name: f.name, phone: f.phone, birthday: f.birthday, gender: f.gender });
  res.json({ user, communities: await myCommunities(req.user.id) });
});

authRouter.use(identityRouter);
