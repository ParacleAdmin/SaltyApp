import { Router } from 'express';
import { q, tx } from './db.js';
import { accessOf, orgPositions, orgTree, own, requireCan } from './access.js';
import { fail, required, str } from './util.js';

/*
 * ---------- 조직도 ----------
 * 칸 (사역자, 회장단, 총무단 …) in a tree and who is in each, with an optional 직책 (회장, 총무 …)
 * that shows as a tag. The 교구·셀 and the 사역팀 hang under a 칸 of the admin's choosing; the app
 * draws those from 셀 관리 and 사역팀. A 칸's depth is its 권한 단계 (see access.js).
 * Mounted under /api/c/:cid (community already loaded).
 */
export const orgRouter = Router({ mergeParams: true });

const MAX_UNITS = 60;
const viewOrg = requireCan('org', 'view');
const editOrg = requireCan('org', 'edit');

/** The 칸 with their people, in tree order. */
export async function orgUnitsWithPeople(cid) {
  const units = await orgTree(cid);
  const people = await q.all(
    `SELECT om.unit_id, om.member_id, om.title, om.sort, m.name
     FROM org_members om JOIN members m ON m.id = om.member_id JOIN org_units u ON u.id = om.unit_id
     WHERE u.community_id = ? AND m.archived = 0 ORDER BY m.name`,
    cid,
  );
  const byUnit = new Map(units.map((u) => [u.id, []]));
  for (const p of people) byUnit.get(p.unit_id)?.push({ member_id: p.member_id, name: p.name, title: p.title || null, sort: p.sort });
  // In the order set in the 칸's window; where none was set, 직책 first, then by name.
  for (const list of byUnit.values()) {
    list.sort((a, b) => a.sort - b.sort || (!a.title === !b.title ? a.name.localeCompare(b.name, 'ko') : a.title ? -1 : 1));
    for (const p of list) delete p.sort;
  }
  return units.map((u) => ({ ...u, people: byUnit.get(u.id) }));
}

/** Each member's 칸 and 직책, in tree order: member_id → [{ unit_id, name, title }]. */
export async function orgByMember(cid) {
  const order = new Map((await orgTree(cid)).map((u, i) => [u.id, { i, name: u.name }]));
  const rows = await q.all('SELECT om.member_id, om.unit_id, om.title FROM org_members om JOIN org_units u ON u.id = om.unit_id WHERE u.community_id = ?', cid);
  const out = new Map();
  for (const r of rows) {
    const u = order.get(r.unit_id);
    if (!u) continue;
    if (!out.has(r.member_id)) out.set(r.member_id, []);
    out.get(r.member_id).push({ unit_id: r.unit_id, name: u.name, title: r.title || null, i: u.i });
  }
  for (const list of out.values()) {
    list.sort((a, b) => a.i - b.i);
    for (const x of list) delete x.i;
  }
  return out;
}

/** Puts a member in exactly these 칸: [{ unit_id, title }]. */
export async function setMemberOrg(req, memberId, list) {
  if (!Array.isArray(list)) fail(400, '조직도 칸을 다시 골라 주세요.');
  const valid = new Set((await q.all('SELECT id FROM org_units WHERE community_id = ?', req.c.id)).map((u) => u.id));
  const keep = new Map();
  for (const x of list) {
    const id = Number(x?.unit_id);
    if (!valid.has(id)) fail(400, '조직도에 없는 칸이에요.');
    keep.set(id, str(x.title, 20));
  }
  await tx(async () => {
    // A 칸 the member stays in keeps their place there; in a new one they come last.
    const was = new Map((await q.all('SELECT unit_id, sort FROM org_members WHERE member_id = ?', memberId)).map((r) => [r.unit_id, r.sort]));
    await q.run('DELETE FROM org_members WHERE member_id = ?', memberId);
    for (const [id, title] of keep) {
      const sort = was.has(id) ? was.get(id) : ((await q.get('SELECT MAX(sort) s FROM org_members WHERE unit_id = ?', id)).s ?? -1) + 1;
      await q.run('INSERT INTO org_members (unit_id, member_id, title, sort) VALUES (?, ?, ?, ?)', id, memberId, title, sort);
    }
  });
}

/** The 칸 for these names, made at the top when missing (for 명부 가져오기). → { idOf, added } */
export async function importOrgUnits(req, names) {
  const idOf = new Map((await q.all('SELECT id, name FROM org_units WHERE community_id = ?', req.c.id)).map((u) => [u.name, u.id]));
  const added = [...new Set(names)].filter((n) => !idOf.has(n));
  if (idOf.size + added.length > MAX_UNITS) fail(400, `조직도 칸은 ${MAX_UNITS}개까지 만들 수 있어요. 파일에 새로운 단(소속) ${added.length}개가 있어요.`);
  let sort = (await q.get('SELECT MAX(sort) s FROM org_units WHERE community_id = ? AND parent_id IS NULL', req.c.id)).s ?? -1;
  for (const name of added) idOf.set(name, (await q.run('INSERT INTO org_units (community_id, name, sort) VALUES (?, ?, ?)', req.c.id, name, ++sort)).id);
  return { idOf, added };
}

async function unitName(req, v, exceptId) {
  const name = required(v, '칸 이름', 20);
  if (await q.get('SELECT 1 AS x FROM org_units WHERE community_id = ? AND name = ? AND id <> ?', req.c.id, name, exceptId || 0))
    fail(400, '같은 이름의 칸이 있어요.');
  return name;
}

/** A parent for a 칸: one of this community's, and never the 칸 itself or one under it. */
async function parentFor(req, v, selfId) {
  if (v === null || v === undefined || v === '') return null;
  const parent = await own(req, 'org_units', v);
  if (selfId) {
    const tree = await orgTree(req.c.id);
    const under = new Set([selfId]);
    for (const u of tree) if (under.has(u.parent_id)) under.add(u.id);
    if (under.has(parent.id)) fail(400, '자기 아래에 있는 칸 밑으로는 옮길 수 없어요.');
  }
  return parent.id;
}

/** The 교구 whose 셀 hang under a 칸 (one 칸 per 교구: another 칸 that had it lets it go). */
async function linkGroup(req, unitId, v) {
  const groupId = v ? (await own(req, 'cell_groups', v)).id : null;
  if (groupId) await q.run('UPDATE org_units SET group_id = NULL WHERE community_id = ? AND group_id = ? AND id <> ?', req.c.id, groupId, unitId);
  await q.run('UPDATE org_units SET group_id = ? WHERE id = ?', groupId, unitId);
}

async function nextSort(req, parentId) {
  const r = await q.get(
    'SELECT MAX(sort) s FROM org_units WHERE community_id = ? AND ' + (parentId ? 'parent_id = ?' : 'parent_id IS NULL'),
    ...(parentId ? [req.c.id, parentId] : [req.c.id]),
  );
  return (r.s ?? -1) + 1;
}

orgRouter.get('/org', viewOrg, async (req, res) => {
  res.json({ units: await orgUnitsWithPeople(req.c.id), layout: accessOf(req.c).layout });
});

orgRouter.post('/org/units', editOrg, async (req, res) => {
  if ((await q.get('SELECT COUNT(*) n FROM org_units WHERE community_id = ?', req.c.id)).n >= MAX_UNITS) fail(400, `칸은 ${MAX_UNITS}개까지 만들 수 있어요.`);
  const name = await unitName(req, req.body.name);
  const parentId = await parentFor(req, req.body.parent_id);
  const { id } = await q.run(
    'INSERT INTO org_units (community_id, parent_id, name, sort) VALUES (?, ?, ?, ?)',
    req.c.id,
    parentId,
    name,
    await nextSort(req, parentId),
  );
  if (req.body.group_id) await linkGroup(req, id, req.body.group_id);
  res.status(201).json({ id });
});

/**
 * { name?, parent_id?, index? (its place among the new siblings, 0 first), group_id? (교구 whose 셀 hang
 * under it), move?: -1 | 1 (up or down among its siblings) }
 */
orgRouter.patch('/org/units/:id', editOrg, async (req, res) => {
  const u = await own(req, 'org_units', req.params.id);
  await tx(async () => {
    if (req.body.name !== undefined) await q.run('UPDATE org_units SET name = ? WHERE id = ?', await unitName(req, req.body.name, u.id), u.id);
    if (req.body.index !== undefined) {
      // Put it at this place among the children of parent_id (or of its own parent): 0 is the first.
      const parentId = req.body.parent_id !== undefined ? await parentFor(req, req.body.parent_id, u.id) : u.parent_id;
      const siblings = (await orgTree(req.c.id)).filter((x) => x.parent_id === parentId && x.id !== u.id);
      const at = Math.max(0, Math.min(siblings.length, Number.isInteger(req.body.index) ? req.body.index : siblings.length));
      siblings.splice(at, 0, u);
      await q.run('UPDATE org_units SET parent_id = ? WHERE id = ?', parentId, u.id);
      for (const [k, s] of siblings.entries()) await q.run('UPDATE org_units SET sort = ? WHERE id = ?', k, s.id);
    } else if (req.body.parent_id !== undefined) {
      const parentId = await parentFor(req, req.body.parent_id, u.id);
      if (parentId !== u.parent_id) await q.run('UPDATE org_units SET parent_id = ?, sort = ? WHERE id = ?', parentId, await nextSort(req, parentId), u.id);
    }
    if (req.body.group_id !== undefined) await linkGroup(req, u.id, req.body.group_id);
    if (req.body.move === 1 || req.body.move === -1) {
      const me = (await orgTree(req.c.id)).find((x) => x.id === u.id);
      const siblings = (await orgTree(req.c.id)).filter((x) => x.parent_id === me.parent_id);
      const i = siblings.findIndex((x) => x.id === u.id);
      const j = i + req.body.move;
      if (j >= 0 && j < siblings.length) {
        [siblings[i], siblings[j]] = [siblings[j], siblings[i]];
        for (const [k, s] of siblings.entries()) await q.run('UPDATE org_units SET sort = ? WHERE id = ?', k, s.id);
      }
    }
  });
  res.json({ ok: true });
});

/** Removes a 칸: the 칸 under it move up to its place, and its people leave it. */
orgRouter.delete('/org/units/:id', editOrg, async (req, res) => {
  const u = await own(req, 'org_units', req.params.id);
  await tx(async () => {
    await q.run('UPDATE org_units SET parent_id = ? WHERE parent_id = ?', u.parent_id, u.id);
    await q.run('DELETE FROM org_units WHERE id = ?', u.id);
  });
  const access = accessOf(req.c);
  // A 관리자 셀 under it moves up with the rest.
  const admin = Object.entries(access.layout.admin || {}).filter(([, at]) => at === u.id);
  for (const [cell] of admin) access.layout.admin[cell] = u.parent_id || 0;
  if (access.layout.cells === u.id || access.layout.teams === u.id || admin.length) {
    if (access.layout.cells === u.id) access.layout.cells = u.parent_id;
    if (access.layout.teams === u.id) access.layout.teams = u.parent_id;
    await q.run('UPDATE communities SET access = ? WHERE id = ?', JSON.stringify(access), req.c.id);
  }
  res.json({ ok: true });
});

/** The people in a 칸, in order: [{ member_id, title }]. */
orgRouter.put('/org/units/:id/members', editOrg, async (req, res) => {
  const u = await own(req, 'org_units', req.params.id);
  const list = Array.isArray(req.body.members) ? req.body.members : fail(400, '사람을 다시 골라 주세요.');
  const valid = new Set((await q.all('SELECT id FROM members WHERE community_id = ?', req.c.id)).map((m) => m.id));
  const keep = new Map();
  for (const x of list) {
    const id = Number(x?.member_id);
    if (!valid.has(id)) fail(400, '명부에 없는 사람이에요.');
    keep.set(id, str(x.title, 20));
  }
  await tx(async () => {
    await q.run('DELETE FROM org_members WHERE unit_id = ?', u.id);
    let sort = 0;
    for (const [id, title] of keep) await q.run('INSERT INTO org_members (unit_id, member_id, title, sort) VALUES (?, ?, ?, ?)', u.id, id, title, sort++);
  });
  res.json({ ok: true });
});

/**
 * Under which 칸 the 교구·셀 and the 사역팀 hang: { cells, teams } (null: at the top), and pos, where
 * each 묶음 stands (null: laid out by itself again).
 */
orgRouter.put('/org/layout', editOrg, async (req, res) => {
  const access = accessOf(req.c);
  for (const k of ['cells', 'teams']) {
    if (req.body[k] === undefined) continue;
    access.layout[k] = req.body[k] ? (await own(req, 'org_units', req.body[k])).id : null;
  }
  // admin: { cell, at } puts a 관리자 셀 under 칸 at, on its own (0), or back above its 교구 (null).
  if (req.body.admin !== undefined) {
    const cell = await own(req, 'cells', req.body.admin?.cell);
    if (!cell.dual) fail(400, '관리자 셀만 따로 옮길 수 있어요.');
    const at = req.body.admin?.at;
    const under = req.body.admin?.under;
    const map = { ...(access.layout.admin || {}) };
    if (under != null) {
      // Under another 관리자 셀, kept as its negative id: never itself or one that hangs under it.
      const head = await own(req, 'cells', under);
      if (!head.dual) fail(400, '관리자 셀 밑으로만 넣을 수 있어요.');
      for (let c = head.id, n = 0; c; c = -(map[c] < 0 ? map[c] : 0), n++) {
        if (c === cell.id || n > 100) fail(400, '자기 아래에 있는 셀 밑으로는 옮길 수 없어요.');
      }
      map[cell.id] = -head.id;
    } else if (at == null) delete map[cell.id];
    else map[cell.id] = at ? (await own(req, 'org_units', at)).id : 0;
    access.layout.admin = Object.keys(map).length ? map : null;
  }
  // under: { head, cells } sets which 셀 hang under a 관리자 셀; underCell: { cell, head } puts one 셀 under it (head null: away).
  if (req.body.under !== undefined || req.body.underCell !== undefined) {
    const map = { ...(access.layout.under || {}) };
    if (req.body.under !== undefined) {
      const head = await own(req, 'cells', req.body.under?.head);
      if (!head.dual) fail(400, '관리자 셀 아래로만 둘 수 있어요.');
      for (const [k, v] of Object.entries(map)) if (v === head.id) delete map[k];
      for (const id of Array.isArray(req.body.under.cells) ? req.body.under.cells.slice(0, 500) : []) {
        const c = await own(req, 'cells', id);
        if (c.dual) fail(400, '관리자 셀은 셀 밑이 아니라, 관리자 셀을 끌어서 옮겨 주세요.');
        map[c.id] = head.id;
      }
    } else {
      const c = await own(req, 'cells', req.body.underCell?.cell);
      if (c.dual) fail(400, '관리자 셀은 셀 밑이 아니라, 관리자 셀을 끌어서 옮겨 주세요.');
      const to = req.body.underCell?.head;
      if (to == null || to === '') delete map[c.id];
      else {
        const head = await own(req, 'cells', to);
        if (!head.dual) fail(400, '관리자 셀 아래로만 둘 수 있어요.');
        map[c.id] = head.id;
      }
    }
    access.layout.under = Object.keys(map).length ? map : null;
  }
  if (req.body.pos !== undefined) access.layout.pos = orgPositions(req.body.pos);
  await q.run('UPDATE communities SET access = ? WHERE id = ?', JSON.stringify(access), req.c.id);
  res.json(access.layout);
});
