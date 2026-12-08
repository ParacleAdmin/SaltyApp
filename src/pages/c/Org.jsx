import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Network, Pencil, Plus, Search } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, josa, useApi } from '../../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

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
  const { data: members } = useApi(canSee ? `${base}/members` : null);
  const { data: cells } = useApi(canSee ? `${base}/cells` : null);
  const { data: groups } = useApi(canSee && groupLabel ? `${base}/groups` : null);
  const { data: teams } = useApi(canSee ? `${base}/teams` : null);
  const [editing, setEditing] = useState(null);

  const units = data?.units || [];
  const layout = data?.layout || { cells: null, teams: null };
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
  const move = async (u, d) => {
    try {
      await api(`${base}/org/units/${u.id}`, { method: 'PATCH', body: { move: d } });
      refresh();
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const setLayout = async (k, v) => {
    try {
      await api(`${base}/org/layout`, { method: 'PUT', body: { [k]: v ? Number(v) : null } });
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (!canSee)
    return (
      <div className="page">
        <PageHeader title="조직도" />
        <Empty icon={Network} title="볼 권한이 없어요">
          관리자가 정한 사람에게만 열려 있는 화면이에요.
        </Empty>
      </div>
    );

  const cellsBranch = <CellsBranch cells={cells || []} groups={groups || []} members={members || []} groupLabel={groupLabel} cellLabel={cellLabel} />;
  const teamsBranch = <TeamsBranch teams={teams || []} members={members || []} />;
  const siblingsOf = (u) => kids.get(u.parent_id) || [];

  const node = (u) => {
    const sib = siblingsOf(u);
    const i = sib.indexOf(u);
    return (
      <div key={u.id} className="org-node">
        <div className="org-box">
          <div className="row between gap-8">
            <p className="card-title">
              {u.name} <Badge>{u.depth}단계</Badge>
            </p>
            {canEdit && (
              <div className="row gap-4">
                <button type="button" className="icon-btn" aria-label="위로" disabled={i === 0} onClick={() => move(u, -1)}>
                  <ArrowUp size={15} />
                </button>
                <button type="button" className="icon-btn" aria-label="아래로" disabled={i === sib.length - 1} onClick={() => move(u, 1)}>
                  <ArrowDown size={15} />
                </button>
                <button type="button" className="icon-btn" aria-label="아래 칸 만들기" onClick={() => setEditing({ parent_id: u.id })}>
                  <Plus size={15} />
                </button>
                <button type="button" className="icon-btn" aria-label="편집" onClick={() => setEditing(u)}>
                  <Pencil size={15} />
                </button>
              </div>
            )}
          </div>
          <div className="row gap-6 wrap mt-8">
            {u.people.map((p) => (
              <span key={p.member_id} className="org-person">
                {p.title && <b>{p.title}</b>} {p.name}
              </span>
            ))}
            {!u.people.length && <span className="muted small">아직 사람이 없어요</span>}
          </div>
        </div>
        {(kids.get(u.id)?.length > 0 || layout.cells === u.id || layout.teams === u.id) && (
          <div className="org-children">
            {(kids.get(u.id) || []).map(node)}
            {layout.cells === u.id && cellsBranch}
            {layout.teams === u.id && teamsBranch}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="page">
      <PageHeader
        title="조직도"
        sub="위에 있는 칸일수록 높은 단계예요. 칸에 사람을 넣고 직책을 정하면 태그로도 보여요."
        actions={
          canEdit && (
            <Button size="sm" icon={Plus} onClick={() => setEditing({ parent_id: null })}>
              칸 만들기
            </Button>
          )
        }
      />
      <ErrorBox error={error} onRetry={reload} />
      {canEdit && (
        <div className="card mb-12">
          <div className="grid-2">
            <Field label={`${groupLabel ? `${groupLabel}·` : ''}${cellLabel}을 놓을 곳`}>
              <UnitSelect units={units} value={layout.cells} onChange={(v) => setLayout('cells', v)} />
            </Field>
            <Field label="사역팀을 놓을 곳">
              <UnitSelect units={units} value={layout.teams} onChange={(v) => setLayout('teams', v)} />
            </Field>
          </div>
        </div>
      )}
      {loading && !data ? (
        <Loading />
      ) : (
        <div className="org-tree">
          {(kids.get(null) || []).map(node)}
          {layout.cells == null && cellsBranch}
          {layout.teams == null && teamsBranch}
          {!units.length && canEdit && <p className="muted small mt-8">칸 만들기로 사역자, 회장단, 총무단 같은 칸을 만들어 보세요.</p>}
        </div>
      )}
      {me.isAdmin && <AccessCard key={JSON.stringify(community.access?.menus)} units={units} />}
      {editing && <UnitModal unit={editing} units={units} members={members || []} onClose={() => setEditing(null)} onSaved={refresh} />}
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

function CellsBranch({ cells, groups, members, groupLabel, cellLabel }) {
  const namesIn = (cell) =>
    members
      .filter((m) => m.cell_id === cell.id && m.id !== cell.leader_member_id)
      .map((m) => m.name)
      .join(', ');
  const cellBox = (c) => (
    <div key={c.id} className="org-node">
      <div className="org-box org-auto">
        <p className="card-title">
          {c.name} <span className="muted small">· 리더 {c.leader_name || '미지정'}</span>
        </p>
        <p className="small mt-4" style={{ color: 'var(--text-2)' }}>
          {namesIn(c) || '구성원 없음'}
        </p>
      </div>
    </div>
  );
  const sections = groupLabel
    ? [
        ...groups.map((g) => ({ key: g.id, title: g.name, cells: cells.filter((c) => c.group_id === g.id) })),
        { key: 'none', title: `${groupLabel} 없음`, cells: cells.filter((c) => !c.group_id) },
      ].filter((s) => s.cells.length)
    : null;
  return (
    <div className="org-node">
      <div className="org-box org-auto">
        <p className="card-title">
          {groupLabel ? `${groupLabel}·` : ''}
          {cellLabel}
        </p>
        <p className="muted small mt-4">{cellLabel} 관리에 있는 그대로 보여요.</p>
      </div>
      <div className="org-children">
        {sections
          ? sections.map((s) => (
              <div key={s.key} className="org-node">
                <div className="org-box org-auto">
                  <p className="card-title">{s.title}</p>
                </div>
                <div className="org-children">{s.cells.map(cellBox)}</div>
              </div>
            ))
          : cells.map(cellBox)}
        {!cells.length && <p className="muted small">아직 {josa(cellLabel, '이/가')} 없어요.</p>}
      </div>
    </div>
  );
}

function TeamsBranch({ teams, members }) {
  return (
    <div className="org-node">
      <div className="org-box org-auto">
        <p className="card-title">사역팀</p>
        <p className="muted small mt-4">공동체 설정의 사역팀에 있는 그대로 보여요.</p>
      </div>
      <div className="org-children">
        {teams.map((t) => (
          <div key={t.id} className="org-node">
            <div className="org-box org-auto">
              <p className="card-title">
                {t.name} <span className="muted small">· 팀장 {t.leader_name || '미지정'}</span>
              </p>
              <p className="small mt-4" style={{ color: 'var(--text-2)' }}>
                {members
                  .filter((m) => (m.team_ids || []).includes(t.id) && m.id !== t.leader_member_id)
                  .map((m) => m.name)
                  .join(', ') || '팀원 없음'}
              </p>
            </div>
          </div>
        ))}
        {!teams.length && <p className="muted small">아직 사역팀이 없어요.</p>}
      </div>
    </div>
  );
}

function UnitModal({ unit, units, members, onClose, onSaved }) {
  const { base } = useCommunity();
  const [name, setName] = useState(unit.name || '');
  const [parentId, setParentId] = useState(unit.parent_id ?? '');
  // member_id → 직책 ('' for none)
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
  // Those already in the 칸 first (as when the window opened, so rows do not jump while picking).
  const [first] = useState(() => new Set((unit.people || []).map((p) => p.member_id)));
  const list = members.filter((m) => !q || m.name.includes(q.trim())).sort((a, b) => first.has(b.id) - first.has(a.id));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let id = unit.id;
      const parent_id = parentId ? Number(parentId) : null;
      if (id) await api(`${base}/org/units/${id}`, { method: 'PATCH', body: { name, parent_id } });
      else id = (await api(`${base}/org/units`, { method: 'POST', body: { name, parent_id } })).id;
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
    <Modal title={unit.id ? '칸 편집' : '칸 만들기'} onClose={onClose}>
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
        <Field label={`사람 · ${picked.size}명`} hint="고른 사람 옆에 직책(예: 회장, 총무)을 쓰면 태그로도 보여요. 비워 두면 직책 없이 들어가요.">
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
                {picked.has(m.id) && (
                  <input
                    className="input input-sm"
                    style={{ width: 120 }}
                    value={picked.get(m.id)}
                    onChange={(e) => setTitle(m.id, e.target.value)}
                    maxLength={20}
                    placeholder="직책 (선택)"
                    aria-label={`${m.name} 직책`}
                  />
                )}
              </div>
            ))}
            {!list.length && (
              <p className="muted small" style={{ padding: 12 }}>
                명부에 사람이 없어요.
              </p>
            )}
          </div>
        </Field>
        <Button type="submit" block loading={busy}>
          저장
        </Button>
        {unit.id && (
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
    const opts = [{ value: 'admin', label: '관리자만' }, ...rungs];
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
        있는 사람은 볼 수도 있어요.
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
