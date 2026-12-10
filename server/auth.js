import { Router } from 'express';
import { q, tx } from './db.js';
import { myCommunities } from './access.js';
import { deleteLoginAccount, identityRouter, loadUser, setPassword } from './identity.js';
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
  // Someone who came in through Naver signs in with Naver only: Naver's review refuses a sign-up that asks for a password of its own.
  const needPassword = req.user.provider !== 'naver';
  const f = await accountFields(req.body, { needPassword });
  if (needPassword) await setPassword(req.user, f.password);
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

/**
 * 회원 탈퇴. Everything the person wrote goes with the account (기도제목, 나눔 글, 댓글, 문제 알림 …).
 * Their 명부 entry stays with the name only (연락처·생일·성별 cleared), so 출석 records keep adding up.
 * A 관리자 who is the only one in a community that has other people must hand it over first.
 */
authRouter.post('/withdraw', requireAuth, async (req, res) => {
  if (String(req.body.confirm || '').trim() !== '탈퇴') fail(400, "확인을 위해 '탈퇴'를 입력해 주세요.");
  const uid = req.user.id;
  const stuck = await q.all(
    `SELECT c.name FROM memberships m JOIN communities c ON c.id = m.community_id
     WHERE m.user_id = ? AND m.role = 'admin'
       AND NOT EXISTS (SELECT 1 FROM memberships o WHERE o.community_id = m.community_id AND o.role = 'admin' AND o.user_id <> m.user_id)
       AND EXISTS (SELECT 1 FROM memberships o WHERE o.community_id = m.community_id AND o.user_id <> m.user_id)`,
    uid,
  );
  if (stuck.length) {
    fail(400, `'${stuck.map((c) => c.name).join("', '")}'의 관리자가 나뿐이에요. 다른 사람을 관리자로 정한 뒤에 탈퇴해 주세요.`);
  }
  await tx(async () => {
    const mine = (await q.all('SELECT id FROM members WHERE user_id = ?', uid)).map((r) => r.id);
    for (const id of mine) {
      await q.run('DELETE FROM prayers WHERE member_id = ?', id); // 기도제목 others wrote about them
      await q.run(
        'UPDATE members SET user_id = NULL, phone = NULL, birthday = NULL, gender = NULL, req_group_id = NULL, req_cell_id = NULL, req_unit_id = NULL, req_pastor = 0, requested_at = NULL WHERE id = ?',
        id,
      );
    }
    // A community with nobody else in it goes with them.
    for (const m of await q.all('SELECT community_id FROM memberships WHERE user_id = ?', uid)) {
      const others = await q.get('SELECT 1 AS x FROM memberships WHERE community_id = ? AND user_id <> ?', m.community_id, uid);
      if (!others) await q.run('DELETE FROM communities WHERE id = ?', m.community_id);
    }
    await q.run('DELETE FROM reports WHERE user_id = ?', uid);
    await q.run('DELETE FROM users WHERE id = ?', uid); // memberships, posts, comments, prayers … go with it
  });
  await deleteLoginAccount(req.user);
  res.json({ ok: true });
});

authRouter.use(identityRouter);
