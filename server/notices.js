import { Router } from 'express';
import { q } from './db.js';
import { own, requireAdmin } from './access.js';
import { fail, required, str } from './util.js';

/* 공지사항: what a 관리자 announces to everyone. Mounted under /api/c/:cid (community already loaded). */
export const noticeRouter = Router({ mergeParams: true });

const MAX_NOTICES = 500;

noticeRouter.get('/notices', async (req, res) => {
  const [notices, bulletins] = await Promise.all([
    q.all(
      `SELECT n.id, n.title, n.body, n.pinned, n.created_at, u.name AS author FROM notices n LEFT JOIN users u ON u.id = n.created_by
       WHERE n.community_id = ? ORDER BY n.pinned DESC, n.created_at DESC, n.id DESC LIMIT ${MAX_NOTICES}`,
      req.c.id,
    ),
    q.all('SELECT id, title, date, slug, created_at FROM bulletins WHERE community_id = ? AND published = 1 ORDER BY date DESC, id DESC LIMIT 50', req.c.id),
  ]);
  res.json({ notices, bulletins });
});

function input(req) {
  return {
    title: required(req.body.title, '제목', 80),
    body: str(req.body.body, 4000) || null,
    pinned: req.body.pinned ? 1 : 0,
  };
}

noticeRouter.post('/notices', requireAdmin, async (req, res) => {
  const n = input(req);
  const count = await q.get('SELECT COUNT(*) AS n FROM notices WHERE community_id = ?', req.c.id);
  if (Number(count?.n) >= MAX_NOTICES) fail(400, '공지사항이 너무 많아요. 오래된 공지를 지워 주세요.');
  const { id } = await q.run('INSERT INTO notices (community_id, title, body, pinned, created_by) VALUES (?, ?, ?, ?, ?)', req.c.id, n.title, n.body, n.pinned, req.user.id);
  res.status(201).json({ id });
});

noticeRouter.patch('/notices/:id', requireAdmin, async (req, res) => {
  const row = await own(req, 'notices', req.params.id);
  const n = input(req);
  await q.run('UPDATE notices SET title = ?, body = ?, pinned = ? WHERE id = ?', n.title, n.body, n.pinned, row.id);
  res.json({ ok: true });
});

noticeRouter.delete('/notices/:id', requireAdmin, async (req, res) => {
  const row = await own(req, 'notices', req.params.id);
  await q.run('DELETE FROM notices WHERE id = ?', row.id);
  res.json({ ok: true });
});
