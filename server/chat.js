import { Router } from 'express';
import { q } from './db.js';
import { own, requireAdmin } from './access.js';
import { fail, localStamp, removeImages, required, saveImage, str } from './util.js';

/*
 * 관리자 메신저: channels and messages only the community's 관리자 read and write (like Slack).
 * Mounted under /api/c/:cid (community already loaded). Clients poll for new messages.
 */
export const chatRouter = Router({ mergeParams: true });
chatRouter.use('/chat', requireAdmin);

const DEFAULT_CHANNEL = '일반';
const PAGE = 100;
const MAX_IMAGES = 4;
const imagesOf = (m) => {
  try {
    const list = JSON.parse(m.images || '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

/** The community's channels, with how many messages each has that I have not read; makes 일반 when there is none. */
async function channelsOf(req) {
  let rows = await q.all('SELECT * FROM chat_channels WHERE community_id = ? ORDER BY sort, id', req.c.id);
  if (!rows.length) {
    await q.run('INSERT INTO chat_channels (community_id, name, created_by) VALUES (?, ?, ?)', req.c.id, DEFAULT_CHANNEL, req.user.id);
    rows = await q.all('SELECT * FROM chat_channels WHERE community_id = ? ORDER BY sort, id', req.c.id);
  }
  const out = [];
  for (const ch of rows) {
    const read = await q.get('SELECT last_id FROM chat_reads WHERE channel_id = ? AND user_id = ?', ch.id, req.user.id);
    const unread = await q.get(
      'SELECT COUNT(*) AS n FROM chat_messages WHERE channel_id = ? AND user_id <> ? AND id > ?',
      ch.id,
      req.user.id,
      read?.last_id || 0,
    );
    const last = await q.get(
      "SELECT COALESCE(NULLIF(m.body, ''), '사진') AS body, m.created_at, u.name AS author FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.channel_id = ? ORDER BY m.id DESC LIMIT 1",
      ch.id,
    );
    out.push({ id: ch.id, name: ch.name, topic: ch.topic, unread: Number(unread.n), last: last || null });
  }
  return out;
}

const channelName = (v) => {
  const name = required(v, '채널 이름', 30).replace(/^#+/, '').trim();
  if (!name) fail(400, '채널 이름을 적어 주세요.');
  return name;
};

chatRouter.get('/chat/channels', async (req, res) => {
  res.json(await channelsOf(req));
});

/** All my unread messages in this community: the badge on the 메신저 menu. */
chatRouter.get('/chat/unread', async (req, res) => {
  const r = await q.get(
    `SELECT COUNT(*) AS n FROM chat_messages m JOIN chat_channels ch ON ch.id = m.channel_id
     LEFT JOIN chat_reads r ON r.channel_id = m.channel_id AND r.user_id = ?
     WHERE ch.community_id = ? AND m.user_id <> ? AND m.id > COALESCE(r.last_id, 0)`,
    req.user.id,
    req.c.id,
    req.user.id,
  );
  res.json({ unread: Number(r.n) });
});

chatRouter.post('/chat/channels', async (req, res) => {
  const name = channelName(req.body.name);
  if (await q.get('SELECT 1 FROM chat_channels WHERE community_id = ? AND name = ?', req.c.id, name)) fail(400, '같은 이름의 채널이 있어요.');
  const { id } = await q.run(
    'INSERT INTO chat_channels (community_id, name, topic, created_by) VALUES (?, ?, ?, ?)',
    req.c.id,
    name,
    str(req.body.topic, 100),
    req.user.id,
  );
  res.status(201).json({ id });
});

chatRouter.patch('/chat/channels/:id', async (req, res) => {
  const ch = await own(req, 'chat_channels', req.params.id);
  const name = req.body.name !== undefined ? channelName(req.body.name) : ch.name;
  if (name !== ch.name && (await q.get('SELECT 1 FROM chat_channels WHERE community_id = ? AND name = ?', req.c.id, name)))
    fail(400, '같은 이름의 채널이 있어요.');
  await q.run('UPDATE chat_channels SET name = ?, topic = ? WHERE id = ?', name, req.body.topic !== undefined ? str(req.body.topic, 100) : ch.topic, ch.id);
  res.json({ ok: true });
});

chatRouter.delete('/chat/channels/:id', async (req, res) => {
  const ch = await own(req, 'chat_channels', req.params.id);
  const { n } = await q.get('SELECT COUNT(*) AS n FROM chat_channels WHERE community_id = ?', req.c.id);
  if (Number(n) <= 1) fail(400, '채널이 하나는 있어야 해요.');
  const pics = await q.all('SELECT images FROM chat_messages WHERE channel_id = ? AND images IS NOT NULL', ch.id);
  await q.run('DELETE FROM chat_channels WHERE id = ?', ch.id); // its messages and reads go with it
  for (const p of pics) await removeImages(p.images); // then the pictures in Storage
  res.json({ ok: true });
});

/** Messages, oldest first: the latest page, or those after ?after= (new ones), or before ?before= (older ones). */
chatRouter.get('/chat/channels/:id/messages', async (req, res) => {
  const ch = await own(req, 'chat_channels', req.params.id);
  const after = Number(req.query.after) || 0;
  const before = Number(req.query.before) || 0;
  const cols = 'm.id, m.user_id, m.body, m.images, m.created_at, m.edited_at, u.name AS author';
  let rows;
  if (after)
    rows = await q.all(
      `SELECT ${cols} FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.channel_id = ? AND m.id > ? ORDER BY m.id LIMIT 500`,
      ch.id,
      after,
    );
  else
    rows = (
      await q.all(
        `SELECT ${cols} FROM chat_messages m JOIN users u ON u.id = m.user_id WHERE m.channel_id = ? ${before ? 'AND m.id < ?' : ''} ORDER BY m.id DESC LIMIT ${PAGE}`,
        ch.id,
        ...(before ? [before] : []),
      )
    ).reverse();
  res.json({ messages: rows.map((m) => ({ ...m, images: imagesOf(m), mine: m.user_id === req.user.id })), more: !after && rows.length === PAGE });
});

chatRouter.post('/chat/channels/:id/messages', async (req, res) => {
  const ch = await own(req, 'chat_channels', req.params.id);
  // Up to 4 pictures; with a picture the text may be left empty.
  const given = Array.isArray(req.body.images) ? req.body.images.slice(0, MAX_IMAGES) : [];
  const images = [];
  for (const img of given) if (typeof img === 'string' && img) images.push(await saveImage(img));
  const body = images.length ? str(req.body.body, 4000) || '' : required(req.body.body, '메시지', 4000);
  const { id } = await q.run(
    'INSERT INTO chat_messages (channel_id, user_id, body, images, created_at) VALUES (?, ?, ?, ?, ?)',
    ch.id,
    req.user.id,
    body,
    images.length ? JSON.stringify(images) : null,
    localStamp(),
  );
  await markRead(ch.id, req.user.id, id);
  res.status(201).json({ id });
});

/** A message's own writer may change or delete it. */
async function myMessage(req) {
  const m = await q.get(
    'SELECT m.* FROM chat_messages m JOIN chat_channels ch ON ch.id = m.channel_id WHERE m.id = ? AND ch.community_id = ?',
    Number(req.params.id),
    req.c.id,
  );
  if (!m) fail(404, '메시지를 찾을 수 없어요.');
  if (m.user_id !== req.user.id) fail(403, '내가 쓴 메시지만 바꿀 수 있어요.');
  return m;
}

chatRouter.patch('/chat/messages/:id', async (req, res) => {
  const m = await myMessage(req);
  await q.run('UPDATE chat_messages SET body = ?, edited_at = ? WHERE id = ?', required(req.body.body, '메시지', 4000), localStamp(), m.id);
  res.json({ ok: true });
});

chatRouter.delete('/chat/messages/:id', async (req, res) => {
  const m = await myMessage(req);
  const pics = await q.get('SELECT images FROM chat_messages WHERE id = ?', m.id);
  await q.run('DELETE FROM chat_messages WHERE id = ?', m.id);
  await removeImages(pics?.images); // the pictures too, so they stop taking up Storage
  res.json({ ok: true });
});

async function markRead(channelId, userId, lastId) {
  await q.run(
    `INSERT INTO chat_reads (channel_id, user_id, last_id) VALUES (?, ?, ?)
     ON CONFLICT (channel_id, user_id) DO UPDATE SET last_id = CASE WHEN excluded.last_id > chat_reads.last_id THEN excluded.last_id ELSE chat_reads.last_id END`,
    channelId,
    userId,
    lastId,
  );
}

chatRouter.post('/chat/channels/:id/read', async (req, res) => {
  const ch = await own(req, 'chat_channels', req.params.id);
  await markRead(ch.id, req.user.id, Number(req.body.last_id) || 0);
  res.json({ ok: true });
});
