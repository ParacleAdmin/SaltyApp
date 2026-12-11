import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Network, Plus, Search, X } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { CellModal, SelectAll, matches } from './Cells.jsx';
import { api, josa, useApi, hasText } from '../../lib.js';
import { Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

/**
 * 조직도: 칸 (사역자, 회장단, 총무단 …) in a tree with their people and 직책. The 교구·셀 and the 사역팀
 * hang under a 칸 of the admin's choosing, drawn from 셀 관리 and 사역팀. A 칸's depth is its 권한
 * 단계; admins set below the tree how far down each menu opens.
 */
export default function Org() {
  const { base, me, community, cellLabel, reload: reloadCommunity } = useCommunity();
  const groupLabel = community.group_label;
  const canSee = me.can.org.view;
  const canEdit = me.can.org.edit;
  const { data, error, loading, reload } = useApi(canSee ? `${base}/org` : null);
  const { data: members, reload: reloadMembers } = useApi(canSee ? `${base}/members` : null);
  const { data: cells, reload: reloadCells } = useApi(canSee ? `${base}/cells` : null);
  const { data: groups } = useApi(canSee && groupLabel ? `${base}/groups` : null);
  const { data: teams, reload: reloadTeams } = useApi(canSee ? `${base}/teams` : null);
  const [editing, setEditing] = useState(null);
  const [editingCell, setEditingCell] = useState(null);
  const [editingTeam, setEditingTeam] = useState(null); // 사역팀 opened from the chart (팀장, 팀원) // 셀 opened from the chart (셀장·부셀장, 구성원 …)
  // A chart wider than the screen opens at its middle, where the top 칸 is.
  const chartRef = useRef(null);
  const ready = !!(data && cells && members && teams && (groups || !groupLabel));
  const units = data?.units || [];
  const layout = data?.layout || { cells: null, teams: null, pastors: null, pos: null, admin: null, under: null };

  /*
   * 묶음: each 칸 at the top with all under it, the 교구·셀 and the 사역팀 when they hang under no 칸.
   * Each stands where the admin dragged it (layout.pos, by its top box), or else is laid out by itself
   * (placeBlocks). The chart is measured after every render and the 묶음 placed from that.
   */
  const [localPos, setLocalPos] = useState(null); // put at a drop, until the saved layout comes back
  useEffect(() => setLocalPos(null), [data]);
  const pos = localPos || layout.pos || null;
  const [place, setPlace] = useState(null); // { at: { key: anchor }, boxes: { key: { left, top } }, width, height }
  const geoRef = useRef({});
  const legendRef = useRef(null);
  const [, setTick] = useState(0);
  const roRef = useRef(null);
  useLayoutEffect(() => {
    const canvas = chartRef.current;
    if (!canvas) return;
    if (!roRef.current) roRef.current = new ResizeObserver(() => setTick((t) => t + 1));
    roRef.current.observe(canvas);
    for (const b of canvas.querySelectorAll('[data-block]')) roRef.current.observe(b);
    const geo = measureBlocks(canvas);
    geoRef.current = geo;
    const lg = legendRef.current;
    const next = placeBlocks(geo, pos || {}, canvas.clientWidth, canEdit, {
      pastors: layout.pastors ? `u${layout.pastors}` : null,
      legend: lg ? { w: lg.offsetWidth, h: lg.offsetHeight } : null,
    });
    setPlace((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
  });
  useEffect(() => () => roRef.current?.disconnect(), []);
  // A chart wider than the screen opens at its middle.
  const centered = useRef(false);
  useEffect(() => {
    const el = chartRef.current;
    if (!ready || !place || !el || centered.current) return;
    centered.current = true;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [ready, place]);
  const kids = useMemo(() => {
    const m = new Map();
    for (const u of units) {
      if (!m.has(u.parent_id)) m.set(u.parent_id, []);
      m.get(u.parent_id).push(u);
    }
    return m;
  }, [units]);

  const refresh = () => {
    reload();
    reloadCommunity();
  };
  const unitById = new Map(units.map((u) => [u.id, u]));
  const cellById = new Map((cells || []).map((c) => [c.id, c]));
  // A 셀 the admin put under a 관리자 셀: drawn there, not among the 셀 of its 교구.
  const headOf = (c) => {
    const h = !c.dual ? layout.under?.[c.id] : null;
    return h && cellById.get(h)?.dual ? h : null;
  };

  /*
   * 끌어서 옮기기 (mouse and touch alike, by pointer events): a 칸 by its handle, a 교구 by its chip or
   * box, and the 셀·사역팀 boxes. Dropped on a 칸's middle it goes under that 칸; on its left or right
   * edge (칸 only) beside it; on the bar above the chart, to the top.
   */
  const [drag, setDrag] = useState(null); // { src: { kind, id, key }, label, x, y }
  const [over, setOver] = useState(null); // { key, id, zone: 'inside' | 'before' | 'after' }
  const targetAt = (src, x, y) => {
    if (src.kind === 'person') {
      const box = document.elementFromPoint(x, y)?.closest('[data-pdrop]');
      const key = box?.dataset.pdrop;
      if (!key) return null;
      if (key === src.from) {
        // 관리자 셀: one of its people dragged among the others takes a new place in its order.
        if (!box.dataset.psort || !me.can.cells.edit) return null;
        const els = [...box.querySelectorAll('[data-pid]')];
        if (els.length < 2) return null;
        const near = els
          .map((el) => {
            const r = el.getBoundingClientRect();
            return { el, r, d: Math.abs(x - (r.left + r.width / 2)) + Math.abs(y - (r.top + r.height / 2)) * 3 };
          })
          .sort((a, b) => a.d - b.d)[0];
        const pid = Number(near.el.dataset.pid);
        if (pid === src.id) return null;
        return { key, id: Number(key.slice(1)), zone: 'sort', pid, after: x > near.r.left + near.r.width / 2 };
      }
      if (key[0] === 'c' && !me.can.cells.edit) return null;
      if (key[0] === 't' && !me.isAdmin) return null;
      return { key, id: Number(key.slice(1)), zone: 'inside' };
    }
    const el = document.elementFromPoint(x, y)?.closest('[data-drop]');
    if (!el) return null;
    const key = el.dataset.drop;
    if (key === 'top') return { key, zone: 'inside' };
    const id = Number(key.slice(1));
    if (key[0] === 'c') {
      // A 관리자 셀 takes only another 관리자 셀 under it: not itself, nor one hanging under it.
      if (src.kind !== 'admin') return null;
      for (let c = id, n = 0; c && n < 100; c = adminAt(c) < 0 ? -adminAt(c) : 0, n++) if (c === src.id) return null;
      return { key, id, zone: 'inside' };
    }
    if (src.kind !== 'unit') return { key, id, zone: 'inside' };
    // Not onto itself or one of its own.
    const mine = new Set([src.id]);
    for (const u of units) if (mine.has(u.parent_id)) mine.add(u.id);
    if (mine.has(id)) return null;
    const r = el.getBoundingClientRect();
    const f = (x - r.left) / r.width;
    return { key, id, zone: f < 0.25 ? 'before' : f > 0.75 ? 'after' : 'inside' };
  };
  const autoScroll = (x, y) => {
    const el = chartRef.current;
    if (el) {
      const r = el.getBoundingClientRect();
      if (x < r.left + 40) el.scrollLeft -= 14;
      else if (x > r.right - 40) el.scrollLeft += 14;
    }
    if (y < 60) window.scrollBy(0, -14);
    else if (y > window.innerHeight - 60) window.scrollBy(0, 14);
  };
  const startDrag = (src, label) => (e) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    // Where on its box it was grabbed, from the middle of the box's top edge.
    const cr = e.currentTarget.closest('.org-card, .org-frame-title')?.getBoundingClientRect();
    const off = cr ? { x: sx - (cr.left + cr.width / 2), y: sy - cr.top } : { x: 0, y: 0 };
    let started = false;
    let target = null;
    const onMove = (ev) => {
      if (!started) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        started = true;
        document.body.classList.add('org-dragging');
      }
      ev.preventDefault();
      autoScroll(ev.clientX, ev.clientY);
      target = targetAt(src, ev.clientX, ev.clientY);
      setDrag({ src, label, x: ev.clientX, y: ev.clientY });
      setOver(target);
    };
    const onEnd = (ev) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      document.body.classList.remove('org-dragging');
      setDrag(null);
      setOver(null);
      if (started) {
        // The click that ends a drag does not open the box it ends on.
        const stop = (ce) => {
          ce.stopPropagation();
          ce.preventDefault();
        };
        window.addEventListener('click', stop, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
      }
      if (started && ev.type === 'pointerup') {
        if (src.kind === 'person') {
          if (target?.zone === 'sort') sortInCell(src, target);
          else if (target) dropPerson(src, target, ev.ctrlKey || ev.metaKey);
          // Onto no box at all (not back onto its own): out of the 사역팀 it came from.
          else if (!document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-pdrop]')) leaveTeam(src);
        } else if (target) dropOn(src, target);
        else dropFree(src, ev.clientX, ev.clientY, off);
      }
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
  };
  const blockKey = (src) => (src.kind === 'unit' ? `u${src.id}` : src.kind === 'admin' ? `a${src.id}` : src.kind);
  /*
   * Where a 관리자 셀 the admin dragged is drawn: under 칸 (its id), on its own (0), or, not dragged
   * (undefined), above the 셀 of its 교구.
   */
  const adminAt = (cellId) => {
    const v = layout.admin?.[cellId];
    if (v < 0) return cellById.get(-v)?.dual ? v : undefined; // under another 관리자 셀
    return v === 0 || (v && unitById.has(v)) ? v : undefined;
  };
  const putAdmin = (cell, at) => api(`${base}/org/layout`, { method: 'PUT', body: { admin: { cell, at } } });
  const savePos = (next) => api(`${base}/org/layout`, { method: 'PUT', body: { pos: next && Object.keys(next).length ? next : null } });
  /*
   * Dropped on empty space in the chart: the 묶음 stands there (a 칸, 교구·셀 or 사역팀 under another 칸
   * comes loose first). Every 묶음 keeps where it stands now, and one dropped onto another moves down
   * until it is clear.
   */
  const dropFree = async (src, cx, cy, off) => {
    const canvas = chartRef.current;
    const inner = canvas?.firstElementChild;
    if (!inner || !place || src.kind === 'group') return;
    const r = canvas.getBoundingClientRect();
    if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return;
    const key = blockKey(src);
    const ir = inner.getBoundingClientRect();
    const a = { x: Math.round(cx - ir.left - place.ox - off.x), y: Math.round(cy - ir.top - place.oy - off.y) };
    const geo = geoRef.current;
    if (geo[key]) {
      const others = Object.keys(place.at)
        .filter((k) => k !== key && geo[k])
        .flatMap((k) => cardsAt(geo[k], place.at[k]));
      a.y = Math.round(lowest(geo[key], a.x, a.y, others));
    }
    const next = { ...place.at, [key]: a };
    setLocalPos(next);
    try {
      if (src.kind === 'unit' && unitById.get(src.id)?.parent_id) await api(`${base}/org/units/${src.id}`, { method: 'PATCH', body: { parent_id: null } });
      if (src.kind === 'admin') {
        if (adminAt(src.id) !== 0) await putAdmin(src.id, 0);
      } else if (src.kind !== 'unit' && layout[src.kind] != null) await api(`${base}/org/layout`, { method: 'PUT', body: { [src.kind]: null } });
      await savePos(next);
      refresh();
    } catch (err) {
      setLocalPos(null);
      toast(err.message, 'error');
    }
  };
  const resetPos = async () => {
    if (!layout.pos && !localPos) {
      toast('끌어서 옮긴 자리가 없어요. 이미 자동으로 정렬돼 있어요');
      return;
    }
    if (
      !(await confirmDialog('조직도를 자동 정렬할까요?', { okText: '자동 정렬', detail: '끌어서 놓은 자리가 모두 지워지고, 묶음이 처음처럼 저절로 놓여요.' }))
    )
      return;
    try {
      await savePos(null);
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const dropOn = async (src, t) => {
    const top = t.key === 'top';
    // Sent back to its own place, a 묶음 no longer keeps where it stood.
    if (top && pos?.[blockKey(src)]) {
      const { [blockKey(src)]: _gone, ...rest } = pos;
      try {
        await savePos(rest);
      } catch (err) {
        toast(err.message, 'error');
        return;
      }
    }
    try {
      if (src.kind === 'unit') {
        let body;
        if (top) body = { parent_id: null, index: (kids.get(null) || []).filter((x) => x.id !== src.id).length };
        else if (t.zone === 'inside') body = { parent_id: t.id };
        else {
          const tu = unitById.get(t.id);
          const sib = (kids.get(tu.parent_id) || []).filter((x) => x.id !== src.id);
          body = { parent_id: tu.parent_id, index: sib.indexOf(tu) + (t.zone === 'after' ? 1 : 0) };
        }
        await api(`${base}/org/units/${src.id}`, { method: 'PATCH', body });
      } else if (src.kind === 'group') {
        const holder = units.find((u) => u.group_id === src.id);
        if (top) {
          if (!holder) return;
          await api(`${base}/org/units/${holder.id}`, { method: 'PATCH', body: { group_id: null } });
        } else {
          if (holder?.id === t.id) return;
          await api(`${base}/org/units/${t.id}`, { method: 'PATCH', body: { group_id: src.id } });
        }
      } else if (src.kind === 'admin') {
        if (t.key?.[0] === 'c') {
          if (adminAt(src.id) === -t.id) return;
          await api(`${base}/org/layout`, { method: 'PUT', body: { admin: { cell: src.id, under: t.id } } });
        } else {
          const at = top ? null : t.id;
          if ((adminAt(src.id) ?? null) === at) return;
          await putAdmin(src.id, at);
        }
      } else {
        if ((layout[src.kind] ?? null) === (top ? null : t.id)) return;
        await api(`${base}/org/layout`, { method: 'PUT', body: { [src.kind]: top ? null : t.id } });
      }
      refresh();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  /*
   * One person dragged by their name onto a 칸, 셀 or 사역팀 box. Onto the same kind of box they came
   * from, they move (out of the old, into the new, keeping their 직책); onto another kind they are
   * added and stay where they were, as a 칸, a 셀 and a 사역팀 are apart. Someone has one 셀, so onto
   * a 셀 they always move. A 셀장 or 팀장 is changed by opening their box instead.
   */
  const dropPerson = async (src, t, copy = false) => {
    const mid = src.id;
    const all = members || [];
    const m = all.find((x) => x.id === mid);
    if (!m) return;
    const kind = t.key[0];
    const same = src.from?.[0] === kind;
    const fromId = src.from ? Number(src.from.slice(1)) : null;
    const putUnit = (id, people) => api(`${base}/org/units/${id}/members`, { method: 'PUT', body: { members: people } });
    const inTeam = (x, tid) => (x.team_ids || []).includes(tid);
    const titleIn = (x, tid) => (x.team_titles || []).find((y) => y.team_id === tid)?.title || '';
    let done;
    try {
      if (kind === 'u') {
        const tu = unitById.get(t.id);
        if (!tu) return;
        const there = tu.people.some((x) => x.member_id === mid);
        if (there && !same) return toast(`${m.name}님은 이미 ${tu.name}에 있어요`);
        let title = '';
        if (same) {
          const fu = unitById.get(fromId);
          title = fu?.people.find((x) => x.member_id === mid)?.title || '';
          if (fu)
            await putUnit(
              fu.id,
              fu.people.filter((x) => x.member_id !== mid).map((x) => ({ member_id: x.member_id, title: x.title || '' })),
            );
        }
        if (!there) await putUnit(tu.id, [...tu.people.map((x) => ({ member_id: x.member_id, title: x.title || '' })), { member_id: mid, title }]);
        done = same ? `${m.name}님을 ${tu.name}(으)로 옮겼어요` : `${m.name}님을 ${tu.name}에 넣었어요`;
      } else if (kind === 'c') {
        const tc = (cells || []).find((c) => c.id === t.id);
        if (!tc) return;
        if (m.cell_id === tc.id) return toast(`${m.name}님은 이미 ${tc.name}에 있어요`);
        const old = m.cell_id ? (cells || []).find((c) => c.id === m.cell_id) : null;
        if (old?.leader_member_id === mid) return toast(`${cellLabel}장은 ${old.name}을 눌러서 바꿔 주세요`);
        if (old) {
          const rest = all.filter((x) => x.cell_id === old.id && x.id !== mid);
          await api(`${base}/cells/${old.id}/members`, {
            method: 'PUT',
            body: {
              member_ids: rest.map((x) => x.id),
              // its 부셀장, those who belong to it as well among them
              deputy_ids: all.filter((x) => x.deputy_cell === old.id && x.id !== mid).map((x) => x.id),
            },
          });
        }
        const ids = all.filter((x) => x.cell_id === tc.id).map((x) => x.id);
        await api(`${base}/cells/${tc.id}/members`, { method: 'PUT', body: { member_ids: [...ids, mid] } });
        done = `${m.name}님을 ${tc.name}(으)로 옮겼어요`;
      } else if (kind === 't') {
        const tt = (teams || []).find((x) => x.id === t.id);
        if (!tt) return;
        if (inTeam(m, tt.id)) return toast(`${m.name}님은 이미 ${tt.name}에 있어요`);
        let title = '';
        // A copy comes in without the 직책 it has in the other team.
        if (same && !copy) {
          const ft = (teams || []).find((x) => x.id === fromId);
          if (ft?.leader_member_id === mid) return toast(`팀장은 ${ft.name}을 눌러서 바꿔 주세요`);
          title = titleIn(m, fromId);
          if (ft)
            await api(`${base}/teams/${ft.id}/members`, {
              method: 'PUT',
              body: { member_ids: all.filter((x) => inTeam(x, ft.id) && x.id !== mid).map((x) => x.id) },
            });
        }
        const keep = [...all.filter((x) => inTeam(x, tt.id)).map((x) => x.id), mid];
        const titles = Object.fromEntries(keep.map((id) => [id, id === mid ? title : titleIn(all.find((x) => x.id === id) || {}, tt.id)]));
        await api(`${base}/teams/${tt.id}/members`, { method: 'PUT', body: { member_ids: keep, titles } });
        done = same && !copy ? `${m.name}님을 ${tt.name}(으)로 옮겼어요` : `${m.name}님을 ${tt.name}에 넣었어요`;
      }
      toast(done);
    } catch (err) {
      toast(err.message, 'error');
    }
    refresh();
    reloadMembers();
    reloadCells();
    reloadTeams();
  };
  /** 관리자 셀: one of its people put before or after another, and the order saved. */
  const sortInCell = async (src, t) => {
    const cell = (cells || []).find((c) => c.id === t.id);
    if (!cell) return;
    const before = adminOrder(members || [], cell.id).map((m) => m.id);
    const ids = before.filter((id) => id !== src.id);
    const at = ids.indexOf(t.pid);
    if (at < 0) return;
    ids.splice(at + (t.after ? 1 : 0), 0, src.id);
    if (ids.join() === before.join()) return;
    try {
      await api(`${base}/cells/${cell.id}/members`, { method: 'PUT', body: { member_ids: ids, order: ids } });
    } catch (err) {
      toast(err.message, 'error');
    }
    reloadMembers();
  };
  /** A 팀원 dragged out onto empty space leaves that 사역팀 (the 팀장 is changed in the team itself). */
  const leaveTeam = async (src) => {
    if (src.from?.[0] !== 't' || !me.isAdmin) return;
    const ft = (teams || []).find((x) => x.id === Number(src.from.slice(1)));
    const all = members || [];
    const m = all.find((x) => x.id === src.id);
    if (!ft || !m) return;
    if (ft.leader_member_id === m.id) return toast(`팀장은 ${ft.name}을 눌러서 바꿔 주세요`);
    if (!(await confirmDialog(`${m.name}님을 ${ft.name}에서 뺄까요?`, { danger: true, okText: '빼기' }))) return;
    try {
      const keep = all.filter((x) => (x.team_ids || []).includes(ft.id) && x.id !== m.id).map((x) => x.id);
      await api(`${base}/teams/${ft.id}/members`, { method: 'PUT', body: { member_ids: keep } });
      toast(`${m.name}님을 ${ft.name}에서 뺐어요`);
    } catch (err) {
      toast(err.message, 'error');
    }
    reloadMembers();
    reloadTeams();
  };
  /** What a name needs to be dragged: from is the box it sits in (u1, c2, t3) or null. */
  const personDrag = (p, from) =>
    canEdit
      ? {
          className: 'org-person',
          title: '끌어서 다른 칸·셀·팀으로 옮기기',
          onPointerDown: startDrag({ kind: 'person', id: p.id, from, key: `p${from}-${p.id}` }, p.name),
        }
      : {};
  // The classes a box gets while something is dragged: the one dragged, and where it would land.
  const dragCls = (key) => [drag?.src.key === key ? 'dragging' : '', over && over.key === key ? `drop-${over.zone}` : ''].join(' ');
  const grip = (src, label) =>
    canEdit && (
      <span
        className="org-grip"
        role="button"
        aria-label={`${label} 끌어서 옮기기`}
        title="끌어서 옮기기"
        onPointerDown={startDrag(src, label)}
        onClick={(e) => e.stopPropagation()}
      >
        <GripVertical size={16} />
      </span>
    );

  if (!canSee)
    return (
      <div className="page">
        <PageHeader title="조직도" />
        <Empty icon={Network} title="볼 권한이 없어요">
          관리자가 정한 사람에게만 열려 있는 화면이에요.
        </Empty>
      </div>
    );

  const groupById = new Map((groups || []).map((g) => [g.id, g]));
  const linked = new Set(units.map((u) => u.group_id).filter(Boolean));
  const cellItem = (c) => ({
    key: `c${c.id}`,
    box: (
      <CellBox
        cell={c}
        members={members || []}
        onOpen={me.can.cells.edit ? () => setEditingCell(c) : null}
        personDrag={personDrag}
        sortAt={over?.zone === 'sort' && over.key === `c${c.id}` ? over : null}
        grip={c.dual ? grip({ kind: 'admin', id: c.id, key: `a${c.id}` }, c.name) : null}
        className={`${dragCls(`c${c.id}`)} ${c.dual ? dragCls(`a${c.id}`) : ''}`}
      />
    ),
    children: c.dual ? heldBy(c) : [],
  });
  // A 관리자 셀 dragged elsewhere: drawn there, on its own, and no longer above the 셀 of its 교구.
  const moved = (c) => c.dual && adminAt(c.id) !== undefined;
  const adminCells = (cells || []).filter(moved);
  const freeCells = (cells || []).filter((c) => !headOf(c));
  const cellsOf = (gid) => freeCells.filter((c) => (gid === null ? !c.group_id : c.group_id === gid));
  // The 셀 a 관리자 셀 stands over: those of its 교구 (with no 교구 level: all the others).
  const scopeOf = (gid) => (groupLabel ? cellsOf(gid) : freeCells);
  // A 관리자 셀 the admin moved takes its 셀 along: they hang under it, wherever it stands.
  // (Not one that hangs under another 관리자 셀, unless it has a 교구: then it is that 교구's head.)
  const movedHead = (gid) => scopeOf(gid).find((c) => c.dual && moved(c) && (adminAt(c.id) >= 0 || (groupLabel && gid !== null)));
  // Under a 교구, after its 셀: those in the 교구 but in no 셀 of it.
  const inCell = new Set((cells || []).map((c) => c.id));
  const looseOf = (gid) => {
    const list = (members || []).filter((m) => m.group_id === gid && !inCell.has(m.cell_id));
    return list.length ? [{ key: `go${gid}`, box: <LooseBox title={`${cellLabel} 미배정`} people={list} personDrag={personDrag} />, children: [] }] : [];
  };
  // 관리자 셀 the admin put under this 관리자 셀.
  const subAdmins = (c) => adminCells.filter((x) => adminAt(x.id) === -c.id).map(adminItem);
  // Under a 관리자 셀: the 관리자 셀 and the 셀 put there.
  const heldBy = (c) => [...subAdmins(c), ...(cells || []).filter((x) => headOf(x) === c.id).map(cellItem)];
  function adminItem(c) {
    const gid = groupLabel ? c.group_id || null : null;
    const own = movedHead(gid) === c;
    const item = {
      ...cellItem(c),
      key: `a${c.id}`,
      children: [...heldBy(c), ...(own ? [...scopeOf(gid).filter((x) => x !== c && !moved(x)).map(cellItem), ...(groupLabel && gid ? looseOf(gid) : [])] : [])],
    };
    // A 관리자 셀 of a 교구 stands under that 교구's box, wherever it is put (a 교구 held by a 칸 is drawn there).
    const g = own && gid && !linked.has(gid) ? groupById.get(gid) : null;
    if (!g) return item;
    return {
      key: `a${c.id}`,
      frame: true,
      box: <FrameTitle title={g.name} sub={`${cellLabel} ${allOf(g.id)}개`} grip={grip({ kind: 'admin', id: c.id, key: `a${c.id}` }, c.name)} className={dragCls(`a${c.id}`)} />,
      children: [{ ...item, key: `ai${c.id}` }],
    };
  }
  /*
   * 관리자 셀 (총무단): drawn above the rest of its 교구 (with no 교구: above every other 셀 of the box),
   * as it looks after them, rather than in the row of 셀.
   */
  const underAdminCell = (list, rest = []) => {
    const head = list.find((c) => c.dual && !moved(c));
    const items = [...list.filter((c) => c !== head && !moved(c)).map(cellItem), ...rest];
    return head ? [{ ...cellItem(head), children: [...heldBy(head), ...items] }] : items;
  };
  // How many 셀 a 교구 has in 셀 관리, wherever they are drawn.
  const allOf = (gid) => (cells || []).filter((c) => c.group_id === gid).length;
  const groupKids = (gid) => (movedHead(gid) ? [] : underAdminCell(cellsOf(gid), looseOf(gid)));
  // 교구·셀 not held by a 칸, under one box where the admin put them.
  const restTitle = `${groupLabel ? `${groupLabel}·` : ''}${cellLabel}`;
  const restItems = () => {
    let parts = groupLabel
      ? [
          ...(groups || [])
            // A 교구 whose 셀 are all drawn elsewhere (under a 관리자 셀) would stand there empty: left out.
            .filter((g) => !linked.has(g.id) && !movedHead(g.id) && !(allOf(g.id) > 0 && !groupKids(g.id).length))
            .map((g) => ({
              key: `g${g.id}`,
              frame: true,
              box: (
                <FrameTitle
                  title={g.name}
                  sub={`${cellLabel} ${allOf(g.id)}개`}
                  grip={grip({ kind: 'group', id: g.id, key: `g${g.id}` }, g.name)}
                  className={dragCls(`g${g.id}`)}
                />
              ),
              children: groupKids(g.id),
            })),
        ]
      : [];
    // 셀 outside any 교구 (or no 교구 level): a 관리자 셀 among them stands above the whole box.
    const loose = movedHead(null) ? [] : (groupLabel ? cellsOf(null) : freeCells).filter((c) => !moved(c));
    const head = loose.find((c) => c.dual);
    parts = head
      ? [{ ...cellItem(head), children: [...heldBy(head), ...parts, ...loose.filter((c) => c !== head).map(cellItem)] }]
      : [...parts, ...loose.map(cellItem)];
    if (!parts.length) return [];
    return [
      {
        key: 'cells',
        box: (
          <AutoBox
            title={restTitle}
            sub={`${cellLabel} 관리에 있는 그대로`}
            grip={grip({ kind: 'cells', key: 'cells' }, restTitle)}
            className={dragCls('cells')}
          />
        ),
        children: parts,
      },
    ];
  };
  const teamsItem = () => ({
    key: 'teams',
    frame: true,
    box: <FrameTitle title="사역팀" sub={`${(teams || []).length}개 팀`} grip={grip({ kind: 'teams', key: 'teams' }, '사역팀')} className={dragCls('teams')} />,
    children: (teams || []).map((t) => ({
      key: `t${t.id}`,
      box: (
        <TeamBox
          team={t}
          members={members || []}
          onOpen={me.isAdmin ? () => setEditingTeam(t) : null}
          personDrag={personDrag}
          className={dragCls(`t${t.id}`)}
        />
      ),
      children: [],
    })),
  });
  const unitItem = (u) => {
    const group = u.group_id ? groupById.get(u.group_id) : null;
    return {
      key: `u${u.id}`,
      box: (
        <div
          className={`org-card ${canEdit ? 'org-clickable' : ''} ${dragCls(`u${u.id}`)}`}
          data-drop={`u${u.id}`}
          data-pdrop={`u${u.id}`}
          role={canEdit ? 'button' : undefined}
          tabIndex={canEdit ? 0 : undefined}
          title={canEdit ? '눌러서 이름·사람·직책 정하기' : undefined}
          onClick={canEdit ? () => setEditing(u) : undefined}
          onKeyDown={(e) => canEdit && e.key === 'Enter' && e.target === e.currentTarget && setEditing(u)}
        >
          {grip({ kind: 'unit', id: u.id, key: `u${u.id}` }, u.name)}
          <p className="org-card-title">{u.name}</p>
          <div className="org-people">
            {u.people.map((p) => (
              <span key={p.member_id} {...personDrag({ id: p.member_id, name: p.name }, `u${u.id}`)}>
                {p.title && <b>{p.title} </b>}
                {p.name}
              </span>
            ))}
            {!u.people.length && <span className="muted">사람 없음</span>}
          </div>
        </div>
      ),
      children: [
        ...(kids.get(u.id) || []).map(unitItem),
        ...(group ? groupKids(group.id) : []),
        ...(layout.cells === u.id ? restItems() : []),
        ...(layout.teams === u.id ? [teamsItem()] : []),
        ...adminCells.filter((c) => adminAt(c.id) === u.id).map(adminItem),
      ],
    };
  };
  const blocks = [
    ...(kids.get(null) || []).map(unitItem),
    ...(layout.cells == null ? restItems() : []),
    ...(layout.teams == null && (teams || []).length ? [teamsItem()] : []),
    ...adminCells.filter((c) => adminAt(c.id) === 0).map(adminItem),
  ];

  return (
    <div className="page page-wide" style={{ maxWidth: 1600 }}>
      <PageHeader
        title="조직도"
        sub={
          canEdit
            ? '칸을 누르면 사람과 직책을 정해요. ⠿ 손잡이를 끌어 칸 가운데에 놓으면 그 아래로, 왼쪽·오른쪽 끝에 놓으면 옆으로 들어가고, 빈 곳에 놓으면 그 자리에 놓여요. 이름을 끌어 다른 칸·셀·팀에 놓으면 그 사람만 옮겨요.'
            : '칸에 있는 사람과 직책이에요.'
        }
        actions={
          canEdit && (
            <>
              <Button size="sm" variant="secondary" onClick={resetPos}>
                자동 정렬
              </Button>
              <Button size="sm" icon={Plus} onClick={() => setEditing({ parent_id: null })}>
                칸 만들기
              </Button>
            </>
          )
        }
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : (
        <>
          {/* While dragging, a bar floats near the top: dropped there a box goes back to its own place. */}
          {drag && drag.src.kind !== 'person' && (
            <div className={`org-topdrop ${over?.key === 'top' ? 'on' : ''}`} data-drop="top">
              {drag.src.kind === 'group'
                ? `여기에 놓으면 ${josa(groupLabel || '', '과/와')} 칸의 연결을 풀어요`
                : drag.src.kind === 'teams'
                  ? '여기에 놓으면 맨 아래(셀 밑)로 옮겨요'
                  : drag.src.kind === 'admin'
                  ? `여기에 놓으면 원래 자리(${groupLabel || cellLabel} 아래)로 돌아가요`
                  : '여기에 놓으면 맨 위로 옮겨요'}
            </div>
          )}
          {drag && (
            <div className="org-ghost" style={{ left: drag.x, top: drag.y }}>
              {drag.label}
              {drag.src.kind === 'person' && drag.src.from?.[0] === 't' && me.isAdmin && (
                <span className="org-ghost-sub">
                  {over?.key?.[0] === 't' ? 'Ctrl을 누른 채 놓으면 원래 팀에도 남아요' : !over ? '빈 곳에 놓으면 팀에서 빠져요' : ''}
                </span>
              )}
            </div>
          )}
          <div className="orgchart org-canvas" ref={chartRef}>
            <div className="org-canvas-inner" style={{ width: place?.width, height: place?.height ?? 0 }}>
              {(cells || []).length > 0 && (
                <p
                  className="org-legend small"
                  ref={legendRef}
                  style={place?.legend ? { left: place.legend.left, top: place.legend.top } : { visibility: 'hidden' }}
                >
                  <span className="org-role org-role-leader">
                    {cellLabel}장{(teams || []).length ? '·팀장' : ''}
                  </span>
                  <span className="org-role org-role-deputy">부{cellLabel}장</span>
                </p>
              )}
              {blocks.map((b) => (
                <div
                  key={b.key}
                  data-block={b.key}
                  className="org-block"
                  style={place?.boxes[b.key] ? { left: place.boxes[b.key].left, top: place.boxes[b.key].top } : { visibility: 'hidden' }}
                >
                  <div className="orgchart-inner">
                    <Chart items={[b]} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          {!units.length && canEdit && <p className="muted small mt-8">칸 만들기로 회장단, 총무단 같은 칸을 만들어 보세요.</p>}
          {members && cells && teams && (
            <Unplaced
              members={members}
              cells={cells}
              groups={groupLabel ? groups || [] : []}
              cellLabel={cellLabel}
              groupLabel={groupLabel}
              personDrag={personDrag}
            />
          )}
        </>
      )}
      {me.isAdmin && <AccessCard key={JSON.stringify(community.access?.menus)} units={units} />}
      {editingTeam && (
        <TeamModal
          team={editingTeam}
          members={members || []}
          onClose={() => setEditingTeam(null)}
          onSaved={() => {
            reloadTeams();
            reloadMembers();
          }}
        />
      )}
      {editingCell && (
        <CellModal
          cell={editingCell}
          members={members || []}
          groups={groups || []}
          cells={cells || []}
          onClose={() => setEditingCell(null)}
          onSaved={() => {
            reloadCells();
            reloadMembers();
            reload();
          }}
        />
      )}
      {editing && (
        <UnitModal
          unit={editing}
          pastors={editing.id != null && editing.id === layout.pastors}
          units={units}
          members={members || []}
          groups={groupLabel ? groups || [] : []}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}

function UnitSelect({ units, value, onChange, exclude, topLabel = '맨 위' }) {
  return (
    <select className="select" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">{topLabel}</option>
      {units
        .filter((u) => !exclude?.has(u.id))
        .map((u) => (
          <option key={u.id} value={u.id}>
            {'  '.repeat(u.depth - 1)}
            {u.depth > 1 ? '└ ' : ''}
            {u.name} 아래
          </option>
        ))}
    </select>
  );
}

/** A tree drawn top-down: each item is { key, box, children }. */
const GAP = 24; // between 묶음 side by side
const MX = 20; // the least room beside a box of another 묶음
const MY = 28; // and above or below it

/** Each 묶음 as drawn: its size, its boxes, and its anchor (the middle of the top box's top edge). */
function measureBlocks(canvas) {
  const geo = {};
  for (const b of canvas.querySelectorAll('[data-block]')) {
    const br = b.getBoundingClientRect();
    // A 교구's or the 사역팀's frame counts as a box too (it comes first, so it is the top box of its 묶음).
    const cards = [...b.querySelectorAll('.org-card, .org-frame')].map((c) => {
      const r = c.getBoundingClientRect();
      return { x: r.left - br.left, y: r.top - br.top, w: r.width, h: r.height };
    });
    if (!cards.length) continue;
    geo[b.dataset.block] = { w: br.width, h: br.height, ax: cards[0].x + cards[0].w / 2, ay: cards[0].y, cards };
  }
  return geo;
}

/** The boxes of a 묶음 standing at anchor a, as { l, t, r, b }. */
function cardsAt(g, a) {
  return g.cards.map((c) => {
    const l = a.x - g.ax + c.x;
    const t = a.y - g.ay + c.y;
    return { l, t, r: l + c.w, b: t + c.h };
  });
}

/** The highest anchor y, from y on, where a 묶음 at x touches none of the given boxes. */
function lowest(g, x, y, others) {
  const hits = (yy) => cardsAt(g, { x, y: yy }).some((c) => others.some((o) => c.l < o.r + MX && c.r > o.l - MX && c.t < o.b + MY && c.b > o.t - MY));
  const tries = [y, ...others.map((o) => o.b + MY).filter((v) => v > y)].sort((p, q) => p - q);
  for (const t of tries) if (!hits(t)) return t;
  return Math.max(y, ...others.map((o) => o.b + MY));
}

/**
 * Where each 묶음 stands. Those the admin placed stand there; the rest go side by side along the top
 * (right of the placed ones), and the 사역팀 below them in the middle, as high as the boxes above
 * allow. The whole is centred when narrower than the screen.
 */
function placeBlocks(geo, pos, width, room, extra = {}) {
  const keys = Object.keys(geo);
  const at = {};
  const boxes = [];
  const put = (k, a) => {
    at[k] = { x: Math.round(a.x), y: Math.round(a.y) };
    boxes.push(...cardsAt(geo[k], at[k]));
  };
  for (const k of keys) if (pos[k]) put(k, pos[k]);
  const placed = Object.keys(at);
  let x = placed.length ? Math.max(...placed.map((k) => at[k].x - geo[k].ax + geo[k].w)) + GAP : 0;
  const top = placed.length ? Math.min(...placed.map((k) => at[k].y)) : 0;
  for (const k of keys) {
    if (at[k] || k === 'teams' || k === extra.pastors) continue;
    const ax = x + geo[k].ax;
    put(k, { x: ax, y: lowest(geo[k], ax, top, boxes) });
    x += geo[k].w + GAP;
  }
  // 교역자: above the left end of the others, on the row of the top 칸 (회장단).
  const pk = extra.pastors;
  if (pk && geo[pk] && !at[pk]) {
    const ks = Object.keys(at);
    const l = ks.length ? Math.min(...ks.map((k) => at[k].x - geo[k].ax)) : 0;
    const ax = l + geo[pk].ax;
    put(pk, { x: ax, y: lowest(geo[pk], ax, top, boxes) });
  }
  if (geo.teams && !at.teams) {
    const ks = Object.keys(at);
    const l = ks.length ? Math.min(...ks.map((k) => at[k].x - geo[k].ax)) : 0;
    const r = ks.length ? Math.max(...ks.map((k) => at[k].x - geo[k].ax + geo[k].w)) : geo.teams.w;
    const below = ks.length ? Math.max(...ks.map((k) => at[k].y + geo[k].cards[0].h)) + 40 : 0;
    const ax = (l + r) / 2;
    put('teams', { x: ax, y: lowest(geo.teams, ax, below, boxes) });
  }
  const ks = Object.keys(at);
  if (!ks.length) return { at, boxes: {}, ox: 0, oy: 0, width, height: 0 };
  const lefts = ks.map((k) => at[k].x - geo[k].ax);
  const tops = ks.map((k) => at[k].y - geo[k].ay);
  const minL = Math.min(...lefts);
  const minT = Math.min(...tops);
  const span = Math.max(...ks.map((k, i) => lefts[i] + geo[k].w)) - minL;
  const ox = Math.round(-minL + Math.max(0, (width - span) / 2));
  const oy = Math.round(-minT);
  const out = {};
  // 셀장·팀장 / 부셀장 colours: on the top row too, at the right end of the chart.
  let legend = null;
  if (extra.legend) {
    const right = Math.max(...ks.map((k, i) => lefts[i] + geo[k].w));
    legend = { left: Math.round(right - extra.legend.w + ox), top: Math.round(Math.min(...ks.map((k) => at[k].y)) + oy) };
    // Where it would cover a box (a narrow chart, on a phone), it goes above the chart instead.
    const l = { l: legend.left - 8, t: legend.top, r: legend.left + extra.legend.w, b: legend.top + extra.legend.h + 8 };
    const covers = ks.some((k) => cardsAt(geo[k], at[k]).some((c) => c.l + ox < l.r && c.r + ox > l.l && c.t + oy < l.b && c.b + oy > l.t));
    if (covers) {
      const down = extra.legend.h + 12;
      ks.forEach((k, i) => (tops[i] += down));
      legend.top = 0;
    }
  }
  ks.forEach((k, i) => (out[k] = { left: Math.round(lefts[i] + ox), top: Math.round(tops[i] + oy) }));
  const bottom = Math.max(...ks.map((k, i) => tops[i] + geo[k].h)) - minT;
  return { at, boxes: out, legend, ox, oy, width: Math.round(Math.max(width, span)), height: Math.round(bottom + (room ? 120 : 0)) };
}

function Chart({ items }) {
  return (
    <ul>
      {items.map((it) => (
        <li key={it.key}>
          {it.frame ? (
            // A 교구: its box, and everything under it, inside one frame.
            <div className="org-frame">
              {it.box}
              {it.children.length > 0 && <Chart items={it.children} />}
            </div>
          ) : (
            <>
              {it.box}
              {it.children.length > 0 && <Chart items={it.children} />}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** A 교구's name as the title of the frame around it, not a box of its own. */
function FrameTitle({ title, sub, grip, className = '' }) {
  return (
    <div className={`org-frame-title ${className}`}>
      {grip}
      <h3>{title}</h3>
      {sub && <span className="muted small">{sub}</span>}
    </div>
  );
}

function AutoBox({ title, sub, grip, className = '' }) {
  return (
    <div className={`org-card org-auto ${className}`}>
      {grip}
      <p className="org-card-title">{title}</p>
      {sub && <p className="muted small">{sub}</p>}
    </div>
  );
}

/**
 * Everyone with no place in the chart's 교구·셀 side, at the bottom: in no 교구, no 셀 and no 칸.
 * A 칸 (회장단, 총무단 …) is where those who look after the 셀 stand, so it counts; a 사역팀 alone
 * does not, so someone only in a 사역팀 shows here. One who leads a 셀 counts as in it.
 */
function Unplaced({ members, cells, groups, cellLabel, groupLabel, personDrag }) {
  const inCell = new Set(cells.map((c) => c.id));
  const leads = new Set(cells.map((c) => c.leader_member_id).filter(Boolean));
  const inGroup = new Set(groups.map((g) => g.id));
  const left = members.filter((m) => !inCell.has(m.cell_id) && !inGroup.has(m.group_id) && !leads.has(m.id) && !(m.org || []).length);
  if (!left.length) return null;
  const where = groupLabel ? `${groupLabel}·${cellLabel}` : cellLabel;
  return (
    <div className="card mt-16">
      <p className="card-title">
        {where}·임원에 없는 사람 · {left.length}명
      </p>
      <p className="muted small mt-4">어느 {where}에도, 회장단·총무단 같은 칸에도 들어 있지 않은 사람이에요. 사역팀에만 있는 사람도 여기에 보여요.</p>
      <div className="org-unplaced">
        <div className="org-card org-auto org-unplaced-box">
          <div className="org-people">
            {left.map((m) => (
              <span key={m.id} {...personDrag(m, null)}>
                {m.name}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function LooseBox({ title, people, personDrag }) {
  return (
    <div className="org-card org-auto org-leaf org-loose">
      <p className="org-card-title">{title}</p>
      <p className="muted small">{people.length}명</p>
      <div className="org-people">
        {people.map((m) => (
          <span key={m.id} {...personDrag(m, null)}>
            {m.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A 관리자 셀's people in their order: as set (cell_sort), then those with a 직책. */
function adminOrder(members, cellId) {
  return members
    .filter((m) => m.cell_id === cellId)
    .sort((a, b) => (a.cell_sort ?? 1e9) - (b.cell_sort ?? 1e9) || (a.cell_title ? 0 : 1) - (b.cell_title ? 0 : 1));
}

function CellBox({ cell, members, onOpen, personDrag, sortAt, grip = null, className = '' }) {
  const { cellLabel } = useCommunity();
  // The 셀장 and 부셀장 on their own coloured lines; the rest of the 셀원 below.
  const mine = members.filter((m) => m.cell_id === cell.id && m.id !== cell.leader_member_id);
  // Someone of a 관리자 셀 who is in this 셀 too ('다른 셀에도 속해요'): as 부셀장, or after the 셀원 with that 관리자 셀.
  const alsoAll = members.filter((m) => m.also_cell_id === cell.id && m.cell_id !== cell.id && m.id !== cell.leader_member_id);
  const deputies = [...mine, ...alsoAll].filter((m) => m.deputy_cell === cell.id);
  const people = mine.filter((m) => m.deputy_cell !== cell.id);
  const also = alsoAll.filter((m) => m.deputy_cell !== cell.id);
  return (
    <div
      className={`org-card ${cell.dual ? '' : 'org-auto org-leaf'} ${onOpen ? 'org-clickable' : ''} ${className}`}
      data-pdrop={`c${cell.id}`}
      data-psort={cell.dual ? '1' : undefined}
      data-drop={cell.dual ? `c${cell.id}` : undefined}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      title={onOpen ? `눌러서 구성원과 ${cellLabel}장·부${cellLabel}장 정하기` : undefined}
      onClick={onOpen || undefined}
      onKeyDown={(e) => onOpen && e.key === 'Enter' && onOpen()}
    >
      {grip}
      <p className="org-card-title">{cell.name}</p>
      {cell.dual ? (
        // 관리자 셀: its people with their 직책, like a 칸.
        <div className="org-people">
          {adminOrder(members, cell.id).map((m) => {
            const drag = personDrag(m, `c${cell.id}`);
            const mark = sortAt?.pid === m.id ? (sortAt.after ? 'sort-after' : 'sort-before') : '';
            return (
              <span
                key={m.id}
                data-pid={m.id}
                {...drag}
                className={`${drag.className || ''} ${mark}`}
                title={drag.title && '끌어서 순서를 바꾸거나, 다른 칸·셀·팀으로 옮기기'}
              >
                {m.cell_title && <b>{m.cell_title} </b>}
                {m.name}
              </span>
            );
          })}
          {!members.some((m) => m.cell_id === cell.id) && <span className="muted">구성원 없음</span>}
        </div>
      ) : cell.leader_name ? (
        <p className="org-role org-role-leader" title={`${cellLabel}장`}>
          {cell.leader_name}
        </p>
      ) : (
        <p className="muted small">{cellLabel}장 미지정</p>
      )}
      {!cell.dual && deputies.map((m) => (
        <p key={m.id} {...personDrag(m, `c${cell.id}`)} className={`org-role org-role-deputy ${personDrag(m, '').className || ''}`}>
          {m.name}
        </p>
      ))}
      {!cell.dual && (
        <div className="org-people">
          {people.length || also.length ? (
            <>
              {people.map((m) => (
                <span key={m.id} {...personDrag(m, `c${cell.id}`)}>
                  {m.name}
                </span>
              ))}
              {also.map((m) => (
                <span key={`a${m.id}`} title={`${m.cell_name || ''}에 있으면서 이 ${cellLabel}에도 속해요`}>
                  {m.name}
                  <span className="muted small"> ({m.cell_name})</span>
                </span>
              ))}
            </>
          ) : (
            <span className="muted">{deputies.length ? '' : '구성원 없음'}</span>
          )}
        </div>
      )}
    </div>
  );
}

function TeamBox({ team, members, onOpen, personDrag, className = '' }) {
  const titleOf = (m) => (m.team_titles || []).find((x) => x.team_id === team.id)?.title || '';
  // 직책 holders first, then the rest by name.
  const people = members
    .filter((m) => (m.team_ids || []).includes(team.id) && m.id !== team.leader_member_id)
    .sort((a, b) => (titleOf(a) ? 0 : 1) - (titleOf(b) ? 0 : 1));
  return (
    <div
      className={`org-card org-auto org-leaf ${onOpen ? 'org-clickable' : ''} ${className}`}
      data-pdrop={`t${team.id}`}
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      title={onOpen ? '눌러서 팀원·팀장·직책 정하기' : undefined}
      onClick={onOpen || undefined}
      onKeyDown={(e) => onOpen && e.key === 'Enter' && onOpen()}
    >
      <p className="org-card-title">{team.name}</p>
      {team.leader_name ? (
        <p className="org-role org-role-leader" title="팀장">
          {team.leader_name}
        </p>
      ) : (
        <p className="muted small">팀장 미지정</p>
      )}
      <div className="org-people">
        {people.length ? (
          people.map((m) => (
            <span key={m.id} {...personDrag(m, `t${team.id}`)}>
              {titleOf(m) && <b>{titleOf(m)} </b>}
              {m.name}
            </span>
          ))
        ) : (
          <span className="muted">팀원 없음</span>
        )}
      </div>
    </div>
  );
}

/** 사역팀 from the chart: its people (팀원 first), and which of them is the 팀장. */
function TeamModal({ team, members, onClose, onSaved }) {
  const { base } = useCommunity();
  const [leader, setLeader] = useState(team.leader_member_id || '');
  const [picked, setPicked] = useState(
    () => new Set(members.filter((m) => (m.team_ids || []).includes(team.id) || m.id === team.leader_member_id).map((m) => m.id)),
  );
  // Those in the team as the window opened stay on top (팀장 first), so rows do not jump while picking.
  const [rank] = useState(() => new Map([...picked].map((id) => [id, id === team.leader_member_id ? 0 : 1])));
  // member id → 직책 in this team (총무, 서기 …)
  const [titles, setTitles] = useState(
    () => new Map(members.map((m) => [m.id, (m.team_titles || []).find((x) => x.team_id === team.id)?.title || '']).filter(([, t]) => t)),
  );
  const setTitle = (id, v) => setTitles((t) => new Map(t).set(id, v));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const placeOf = (m) => ((m.team_ids || []).filter((id) => id !== team.id).length ? '다른 팀에도 있음' : '');
  const list = members.filter((m) => matches(m, q, () => '')).sort((a, b) => (rank.get(a.id) ?? 2) - (rank.get(b.id) ?? 2));
  const toggle = (id) => {
    if (picked.has(id) && String(leader) === String(id)) setLeader('');
    setPicked((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/teams/${team.id}`, { method: 'PATCH', body: { leader_member_id: leader ? Number(leader) : null } });
      await api(`${base}/teams/${team.id}/members`, {
        method: 'PUT',
        body: { member_ids: [...picked], titles: Object.fromEntries([...picked].map((id) => [id, (titles.get(id) || '').trim()])) },
      });
      toast('저장했어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Modal title={`${team.name} 편집`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field
          label={`팀원 선택 · ${picked.size}명`}
          hint="직책(예: 총무, 서기)을 쓰면 조직도와 태그에 보여요. 팀장은 한 명이에요. 팀장을 누르면 정해지고, 다른 사람을 누르면 바뀌어요. 팀장이 가입 신청을 승인해요."
        >
          <div className="search mb-12">
            <Search size={16} />
            <input className="input input-sm" style={{ paddingLeft: 34 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 검색" />
          </div>
          <SelectAll list={list} picked={picked} setPicked={setPicked} lockedOut={() => false} />
          <div className="pick-list">
            {list.map((m) => (
              <div key={m.id} className="pick-item">
                <label className="row gap-8 grow" style={{ alignItems: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={picked.has(m.id)} onChange={() => toggle(m.id)} />
                  <span className="grow">{m.name}</span>
                  {!picked.has(m.id) && placeOf(m) && <span className="muted small">{placeOf(m)}</span>}
                </label>
                {picked.has(m.id) && (
                  <input
                    className="input input-sm"
                    style={{ width: 96 }}
                    value={titles.get(m.id) || ''}
                    onChange={(e) => setTitle(m.id, e.target.value)}
                    maxLength={20}
                    placeholder="직책 (선택)"
                    aria-label={`${m.name} 직책`}
                  />
                )}
                {picked.has(m.id) && (
                  <button
                    type="button"
                    className={`role-pick ${String(leader) === String(m.id) ? 'on' : ''}`}
                    aria-pressed={String(leader) === String(m.id)}
                    onClick={() => setLeader(String(leader) === String(m.id) ? '' : m.id)}
                    title={String(leader) === String(m.id) ? '다시 누르면 팀장에서 빠져요' : '눌러서 팀장으로 정하기'}
                  >
                    {String(leader) === String(m.id) ? '✓ 팀장' : '팀장'}
                  </button>
                )}
              </div>
            ))}
            {!list.length && (
              <p className="muted small" style={{ padding: 12 }}>
                찾는 사람이 없어요.
              </p>
            )}
          </div>
        </Field>
        <Button type="submit" block loading={busy}>
          저장
        </Button>
      </form>
    </Modal>
  );
}

/** pastors: the 교역자 칸, whose people follow 권한 교역자: only their 직책 and order are set here. */
function UnitModal({ unit, pastors, units, members, groups, onClose, onSaved }) {
  const { base } = useCommunity();
  const [name, setName] = useState(unit.name || '');
  const [parentId, setParentId] = useState(unit.parent_id ?? '');
  const [groupId, setGroupId] = useState(unit.group_id ?? '');
  const { community, cellLabel } = useCommunity();
  // member_id → 직책 ('' for none), in the order they show in the 칸
  const [picked, setPicked] = useState(() => new Map((unit.people || []).map((p) => [p.member_id, p.title || ''])));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // A 칸 cannot move under itself or one of its own.
  const under = useMemo(() => {
    const s = new Set(unit.id ? [unit.id] : []);
    for (const u of units) if (s.has(u.parent_id)) s.add(u.id);
    return s;
  }, [unit.id, units]);
  const toggle = (id) =>
    setPicked((m) => {
      const n = new Map(m);
      n.has(id) ? n.delete(id) : n.set(id, '');
      return n;
    });
  const setTitle = (id, t) => setPicked((m) => new Map(m).set(id, t));
  const move = (id, d) =>
    setPicked((m) => {
      const a = [...m];
      const i = a.findIndex(([k]) => k === id);
      if (i + d < 0 || i + d >= a.length) return m;
      [a[i], a[i + d]] = [a[i + d], a[i]];
      return new Map(a);
    });
  const nameOf = new Map(members.map((m) => [m.id, m.name]));
  const list = members.filter((m) => !q || hasText(m.name, q));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let id = unit.id;
      const parent_id = parentId ? Number(parentId) : null;
      const body = { name, parent_id, ...(groups.length ? { group_id: groupId ? Number(groupId) : null } : {}) };
      if (id) await api(`${base}/org/units/${id}`, { method: 'PATCH', body });
      else id = (await api(`${base}/org/units`, { method: 'POST', body })).id;
      await api(`${base}/org/units/${id}/members`, {
        method: 'PUT',
        body: { members: [...picked].map(([member_id, title]) => ({ member_id, title: title.trim() || null })) },
      });
      toast('저장했어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const remove = async () => {
    if (
      !(await confirmDialog(`'${unit.name}' 칸을 지울까요?`, {
        danger: true,
        okText: '지우기',
        detail: '아래에 있던 칸은 한 칸 위로 올라가고, 사람들은 이 칸에서만 빠져요.',
      }))
    )
      return;
    try {
      await api(`${base}/org/units/${unit.id}`, { method: 'DELETE' });
      onSaved();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <Modal title={unit.id ? `칸 편집${unit.depth ? ` · ${unit.depth}단계` : ''}` : '칸 만들기'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <div className="grid-2">
          <Field label="이름" required>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={20} placeholder="예) 회장단" autoFocus />
          </Field>
          <Field label="위치">
            <UnitSelect units={units} value={parentId} onChange={setParentId} exclude={under} />
          </Field>
        </div>
        {groups.length > 0 && !pastors && (
          <Field
            label={`연결할 ${community.group_label}`}
            hint={`고른 ${community.group_label}의 ${josa(cellLabel, '이/가')} 이 칸 아래에 보여요. 예) 1교구 총무단 → 1교구`}
          >
            <select className="select" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">연결 안 함</option>
              {groups.map((g) => {
                const holder = units.find((u) => u.group_id === g.id && u.id !== unit.id);
                return (
                  <option key={g.id} value={g.id}>
                    {g.name}
                    {holder ? ` (지금 ${holder.name}에 연결됨)` : ''}
                  </option>
                );
              })}
            </select>
          </Field>
        )}
        <Field
          label={`사람 · ${picked.size}명`}
          hint={
            pastors
              ? '공동체 설정의 권한에서 교역자로 정한 사람이 저절로 들어와요. 직책(예: 담임목사, 전도사)을 쓰고 화살표로 순서를 바꿔요.'
              : undefined
          }
        >
        {!pastors && <p className="muted small mb-8">이 칸의 사람들은 조직도에서 이 칸 아래에 있는 셀을 관리해요(출석 체크, 기도제목·연락처 보기, 가입 승인). 칸에는 이 순서대로 보여요. 화살표로 순서를 바꾸고, 직책(예: 회장, 총무)을 쓰면 태그로도 보여요.</p>}
          {picked.size > 0 && (
            <div className="order-list">
              {[...picked].map(([id, title], i) => (
                <div key={id} className="order-item">
                  <span className="order-no">{i + 1}</span>
                  <span className="grow">{nameOf.get(id) || '?'}</span>
                  <input
                    className="input input-sm"
                    style={{ width: 104 }}
                    value={title}
                    onChange={(e) => setTitle(id, e.target.value)}
                    maxLength={20}
                    placeholder="직책 (선택)"
                    aria-label={`${nameOf.get(id)} 직책`}
                  />
                  <button type="button" className="icon-btn" aria-label="위로" disabled={i === 0} onClick={() => move(id, -1)}>
                    <ArrowUp size={15} />
                  </button>
                  <button type="button" className="icon-btn" aria-label="아래로" disabled={i === picked.size - 1} onClick={() => move(id, 1)}>
                    <ArrowDown size={15} />
                  </button>
                  {!pastors && (
                    <button type="button" className="icon-btn" aria-label="빼기" onClick={() => toggle(id)}>
                      <X size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!pastors && (
          <>
          <div className="search mb-12">
            <Search size={16} />
            <input className="input input-sm" style={{ paddingLeft: 34 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 검색" />
          </div>
          <div className="pick-list">
            {list.map((m) => (
              <div key={m.id} className="pick-item">
                <label className="row gap-8 grow" style={{ alignItems: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={picked.has(m.id)} onChange={() => toggle(m.id)} />
                  <span className="grow">{m.name}</span>
                </label>
              </div>
            ))}
            {!list.length && (
              <p className="muted small" style={{ padding: 12 }}>
                명부에 사람이 없어요.
              </p>
            )}
          </div>
          </>
          )}
        </Field>
        <Button type="submit" block loading={busy}>
          저장
        </Button>
        {unit.id && !pastors && (
          <Button type="button" variant="danger-ghost" block className="mt-12" onClick={remove}>
            칸 지우기
          </Button>
        )}
      </form>
    </Modal>
  );
}

/** 메뉴 권한: for each menu, down to which 단계 of the 조직도 people may see it and edit it. */
function AccessCard({ units }) {
  const { base, cellLabel, community, reload } = useCommunity();
  const [menus, setMenus] = useState(() => JSON.parse(JSON.stringify(community.access.menus)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const depths = [...new Set(units.map((u) => u.depth))].sort((a, b) => a - b);
  const rungs = [
    ...depths.map((d) => ({
      value: `d${d}`,
      label: `${d}단계 (${units
        .filter((u) => u.depth === d)
        .map((u) => u.name)
        .join(', ')})까지`,
    })),
    { value: 'leaders', label: `${cellLabel}리더·팀장까지` },
  ];
  const rows = [
    { key: 'members', label: '명부', actions: ['view', 'edit'] },
    { key: 'people', label: '구성원', actions: ['view'] },
    { key: 'cells', label: `${cellLabel} 관리`, actions: ['view', 'edit'] },
    { key: 'finance', label: '재정', actions: ['view', 'edit'] },
    { key: 'org', label: '조직도', actions: ['view', 'edit'] },
  ];
  const optionsFor = (menu, action, cur) => {
    const opts = [{ value: 'admin', label: '관리자만' }, { value: 'pastor', label: '관리자·교역자만' }, ...rungs];
    if (action === 'view') opts.push({ value: 'all', label: menu === 'members' ? '모든 구성원 (간단한 정보만)' : '모든 구성원' });
    // A 단계 that no longer exists (its 칸 were moved or removed) still shows until changed.
    if (!opts.some((o) => o.value === cur)) opts.splice(1, 0, { value: cur, label: `${cur.slice(1)}단계까지 (지금은 칸 없음)` });
    return opts;
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/access`, { method: 'PUT', body: { menus } });
      toast('저장했어요');
      reload();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <div className="card mt-16">
      <p className="card-title">메뉴 권한</p>
      <p className="muted mt-4">
        조직도에서 위에 있는 칸일수록 높은 단계예요. 메뉴마다 어느 단계까지 보고 바꿀 수 있는지 정해요. 관리자는 언제나 모든 메뉴를 보고 바꿀 수 있고, 바꿀 수
        있는 사람은 볼 수도 있어요. 교역자는 1단계와 같아서 '1단계까지'부터는 다 쓸 수 있고, '관리자·교역자만'은 교역자에게만 열어요.
      </p>
      <ErrorBox error={error} />
      {rows.map((r) => (
        <div key={r.key} className="row gap-8 mt-12 wrap" style={{ alignItems: 'center' }}>
          <span style={{ width: 72, fontWeight: 600 }}>{r.label}</span>
          {r.actions.map((a) => (
            <label key={a} className="row gap-8 grow" style={{ alignItems: 'center', minWidth: 220 }}>
              <span className="muted small">{a === 'view' ? '보기' : '편집'}</span>
              <select
                className="select grow"
                value={menus[r.key][a]}
                onChange={(e) => setMenus({ ...menus, [r.key]: { ...menus[r.key], [a]: e.target.value } })}
              >
                {optionsFor(r.key, a, menus[r.key][a]).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ))}
      <Button className="mt-16" onClick={save} loading={busy}>
        저장
      </Button>
    </div>
  );
}
