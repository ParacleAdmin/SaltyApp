import { Router } from 'express';
import { q } from './db.js';
import { can, own } from './access.js';
import { fail, int, isDate, localDate, required, saveImage, str } from './util.js';

/* Mounted under /api/c/:cid (community already loaded). */
export const financeRouter = Router({ mergeParams: true });
// 재정: seeing and changing follow 조직도 > 메뉴 권한 (admins only by default).
financeRouter.use(['/finance', '/budgets'], async (req, _res, next) => {
  const action = req.method === 'GET' ? 'view' : 'edit';
  if (!(await can(req, 'finance', action))) fail(403, action === 'edit' ? '바꿀 권한이 없어요.' : '볼 권한이 없어요.');
  next();
});

financeRouter.get('/finance', async (req, res) => {
  const month = /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : null;
  const year = /^\d{4}$/.test(req.query.year) ? req.query.year : null;
  const period = month || year || localDate().slice(0, 7);
  const len = period.length;
  const entries = await q.all(
    `SELECT f.*, b.name AS budget_name FROM finance f LEFT JOIN budgets b ON b.id = f.budget_id
     WHERE f.community_id = ? AND substr(f.date, 1, ?) = ? ORDER BY f.date DESC, f.id DESC`,
    req.c.id,
    len,
    period,
  );
  const income = entries.filter((e) => e.type === 'income').reduce((a, e) => a + e.amount, 0);
  const expense = entries.filter((e) => e.type === 'expense').reduce((a, e) => a + e.amount, 0);
  const byCategory = {};
  for (const e of entries) {
    const k = `${e.type}:${e.category || '기타'}`;
    byCategory[k] = (byCategory[k] || 0) + e.amount;
  }
  const balance = (
    await q.get(
      `SELECT COALESCE(SUM(CASE type WHEN 'income' THEN amount ELSE -amount END), 0) AS v
     FROM finance WHERE community_id = ?`,
      req.c.id,
    )
  ).v;
  res.json({
    period,
    entries,
    income,
    expense,
    balance,
    categories: Object.entries(byCategory)
      .map(([k, amount]) => ({ type: k.split(':')[0], category: k.slice(k.indexOf(':') + 1), amount }))
      .sort((a, b) => b.amount - a.amount),
  });
});

async function entryInput(req) {
  const type = req.body.type === 'income' ? 'income' : 'expense';
  const amount = int(String(req.body.amount ?? '').replace(/[^\d.-]/g, ''));
  if (!amount || amount <= 0) fail(400, '금액을 입력해 주세요.');
  const budgetId = req.body.budget_id ? (await own(req, 'budgets', req.body.budget_id)).id : null;
  return {
    type,
    date: isDate(req.body.date) ? req.body.date : localDate(),
    amount,
    category: str(req.body.category, 30),
    budget_id: type === 'expense' ? budgetId : null,
    memo: str(req.body.memo, 500),
  };
}

financeRouter.post('/finance', async (req, res) => {
  const e = await entryInput(req);
  const receipt = await saveImage(req.body.receipt);
  const { id } = await q.run(
    `INSERT INTO finance (community_id, type, date, amount, category, budget_id, memo, receipt, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    req.c.id,
    e.type,
    e.date,
    e.amount,
    e.category,
    e.budget_id,
    e.memo,
    receipt,
    req.user.id,
  );
  res.status(201).json(await q.get('SELECT * FROM finance WHERE id = ?', id));
});

financeRouter.patch('/finance/:id', async (req, res) => {
  const cur = await own(req, 'finance', req.params.id);
  const e = await entryInput(req);
  const receipt = req.body.receipt === undefined ? cur.receipt : await saveImage(req.body.receipt);
  await q.run(
    'UPDATE finance SET type = ?, date = ?, amount = ?, category = ?, budget_id = ?, memo = ?, receipt = ? WHERE id = ?',
    e.type,
    e.date,
    e.amount,
    e.category,
    e.budget_id,
    e.memo,
    receipt,
    cur.id,
  );
  res.json(await q.get('SELECT * FROM finance WHERE id = ?', cur.id));
});

financeRouter.delete('/finance/:id', async (req, res) => {
  const cur = await own(req, 'finance', req.params.id);
  await q.run('DELETE FROM finance WHERE id = ?', cur.id);
  res.json({ ok: true });
});

financeRouter.get('/budgets', async (req, res) => {
  const year = Number(req.query.year) || Number(localDate().slice(0, 4));
  res.json(
    await q.all(
      `SELECT b.*, COALESCE((SELECT SUM(amount) FROM finance f WHERE f.budget_id = b.id AND f.type = 'expense'), 0) AS spent
       FROM budgets b WHERE b.community_id = ? AND b.year = ? ORDER BY b.id`,
      req.c.id,
      year,
    ),
  );
});

financeRouter.post('/budgets', async (req, res) => {
  const amount = int(String(req.body.amount ?? '').replace(/[^\d]/g, '')) || 0;
  const { id } = await q.run(
    'INSERT INTO budgets (community_id, name, amount, year) VALUES (?, ?, ?, ?)',
    req.c.id,
    required(req.body.name, '예산 이름', 40),
    amount,
    Number(req.body.year) || Number(localDate().slice(0, 4)),
  );
  res.status(201).json(await q.get('SELECT * FROM budgets WHERE id = ?', id));
});

financeRouter.patch('/budgets/:id', async (req, res) => {
  const b = await own(req, 'budgets', req.params.id);
  await q.run(
    'UPDATE budgets SET name = ?, amount = ? WHERE id = ?',
    required(req.body.name ?? b.name, '예산 이름', 40),
    int(String(req.body.amount ?? b.amount).replace(/[^\d]/g, '')) || 0,
    b.id,
  );
  res.json(await q.get('SELECT * FROM budgets WHERE id = ?', b.id));
});

financeRouter.delete('/budgets/:id', async (req, res) => {
  const b = await own(req, 'budgets', req.params.id);
  await q.run('DELETE FROM budgets WHERE id = ?', b.id);
  res.json({ ok: true });
});
