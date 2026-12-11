import { Router } from 'express';
import { authRouter, loadUser, requireAuth } from './auth.js';
import { holdPlain, loadCommunity } from './access.js';
import { communityRouter, publicCommunityRouter } from './community.js';
import { attendanceRouter, checkinRouter } from './attendance.js';
import { contentRouter, publicBulletinRouter } from './content.js';
import { financeRouter } from './finance.js';
import { orgRouter } from './org.js';
import { chatRouter } from './chat.js';
import { routineRouter } from './routine.js';
import { talentRouter } from './talent.js';
import { noticeRouter } from './notices.js';
import { operatorRouter, withOperator } from './operator.js';
import { HttpError } from './util.js';

/**
 * The whole /api router. Used by the Node server (server/index.js) and by the
 * in-browser demo backend (src/demo/backend.js).
 */
export function createApi() {
  const api = Router();
  api.use((req, _res, next) => {
    if (req.body === undefined || req.body === null) req.body = {};
    next();
  });
  api.use(loadUser);
  api.use((req, _res, next) => {
    req.user = withOperator(req.user);
    next();
  });
  api.use('/auth', authRouter);
  api.use('/operator', operatorRouter);
  api.use('/checkin', checkinRouter);
  api.use('/public/bulletins', publicBulletinRouter);
  api.use(publicCommunityRouter);

  const scoped = Router({ mergeParams: true });
  scoped.use(requireAuth, loadCommunity, holdPlain);
  scoped.use(communityRouter);
  scoped.use(attendanceRouter);
  scoped.use(contentRouter);
  scoped.use(financeRouter);
  scoped.use(orgRouter);
  scoped.use(chatRouter);
  scoped.use(routineRouter);
  scoped.use(talentRouter);
  scoped.use(noticeRouter);
  api.use('/c/:cid', scoped);

  api.use((_req, _res, next) => next(new HttpError(404, '요청한 주소를 찾을 수 없어요.')));
  api.use((err, _req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? '서버에서 문제가 생겼어요. 잠시 후 다시 시도해 주세요.' : err.message });
  });
  return api;
}
