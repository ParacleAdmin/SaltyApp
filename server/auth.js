import { Router } from 'express';
import { q } from './db.js';
import { myCommunities } from './access.js';
import { identityRouter, loadUser } from './identity.js';
import { fail, required, str } from './util.js';

export { loadUser, myCommunities };

export function requireAuth(req, _res, next) {
  if (!req.user) fail(401, '로그인이 필요해요.');
  next();
}

export const authRouter = Router();

authRouter.get('/me', async (req, res) => {
  if (!req.user) return res.json({ user: null, communities: [] });
  res.json({ user: req.user, communities: await myCommunities(req.user.id) });
});

authRouter.patch('/me', requireAuth, async (req, res) => {
  const name = required(req.body.name, '이름', 40);
  const phone = str(req.body.phone, 30);
  await q.run('UPDATE users SET name = ?, phone = ? WHERE id = ?', name, phone, req.user.id);
  res.json({ user: { ...req.user, name, phone } });
});

authRouter.use(identityRouter);
