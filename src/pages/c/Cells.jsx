import { useEffect, useState } from 'react';
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, LayoutGrid, MapPin, Plus, Search, Users, X } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import JoinRequests from '../../components/JoinRequests.jsx';
import { api, cellTitle, josa, useApi, hasText } from '../../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';

export default function Cells() {
  const { base, cellLabel, community, me, reload: reloadCommunity } = useCommunity();
  const groupLabel = community.group_label;
  // Without 편집 권한 the page only shows (조직도 > 메뉴 권한).
  const canEdit = me.can.cells.edit;
  const open = (fn) => (canEdit ? fn : undefined);
  // 부셀장 names of a 셀
  const deputiesOf = (c) => (members || []).filter((m) => m.deputy_cell === c.id).map((m) => m.name);
  const [archived, setArchived] = useState(false);
  const { data, error, loading, reload } = useApi(`${base}/cells?mine=1${archived ? '&archived=1' : ''}`);
  const { data: members, reload: reloadMembers } = useApi(`${base}/members?mine=1`);
  const { data: groups, reload: reloadGroups } = useApi(groupLabel ? `${base}/groups?mine=1` : null);
  const [editing, setEditing] = useState(null);
  const [editingGroup, setEditingGroup] = useState(null);
  // 일괄 지정: pick several 셀 and put them in one 교구 at once (null: not picking).
  const [bulk, setBulk] = useState(null); // Set of 셀 ids
  const [bulkGroup, setBulkGroup] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const toggleBulk = (id) =>
    setBulk((b) => {
      const n = new Set(b);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const stopBulk = () => {
    setBulk(null);
    setBulkGroup('');
  };
  // Someone of a 셀 such as 총무단 who is in this 셀 too shows as '박소망(총무단)'.
  const cellName = new Map((data || []).map((c) => [c.id, c.name]));

  // 교구 shown as a card of their own: those with people but no 셀 for them, and those with no 셀 at all.
  const groupCards =
    groupLabel && !archived
      ? (groups || [])
          .map((g) => ({ ...g, people: (members || []).filter((m) => !m.cell_id && m.group_id === g.id) }))
          .filter((g) => g.people.length || !g.cell_count)
      : [];

  // People in no 셀 (and, with 교구, in no 교구 either).
  const unassigned = !archived ? (members || []).filter((m) => !m.cell_id && !(groupLabel && m.group_id)) : [];

  const applyBulk = async () => {
    const target = bulkGroup ? Number(bulkGroup) : null;
    const ids = [...bulk].filter((id) => ((data || []).find((c) => c.id === id)?.group_id || null) !== target);
    if (!ids.length) {
      toast(`이미 모두 그 ${groupLabel}에 있어요`);
      return;
    }
    setBulkBusy(true);
    let done = 0;
    try {
      for (const id of ids) {
        await api(`${base}/cells/${id}`, { method: 'PATCH', body: { group_id: target } });
        done++;
      }
      const name = target ? (groups || []).find((g) => g.id === target)?.name : `${groupLabel} 없음`;
      toast(`${cellLabel} ${done}개를 '${name}'으로 옮겼어요`);
      stopBulk();
    } catch (err) {
      toast(`${done}개까지 옮기고 멈췄어요: ${err.message}`, 'error');
    } finally {
      setBulkBusy(false);
      refresh();
    }
  };

  const refresh = () => {
    reload();
    reloadMembers();
    reloadCommunity();
    if (groupLabel) reloadGroups();
  };

  return (
    <div className="page">
      <PageHeader
        title={`${cellLabel} 관리`}
        sub={`${cellLabel}을 만들고 구성원과 ${cellLabel}장·부${cellLabel}장을 정해요. ${cellLabel}장은 자기 ${cellLabel}의 출석을 체크할 수 있어요.`}
        actions={
          canEdit && (
            <>
              {groupLabel && !archived && !!data?.length && !!groups?.length && !bulk && (
                <Button size="sm" variant="secondary" onClick={() => setBulk(new Set())}>
                  {groupLabel} 일괄 지정
                </Button>
              )}
              <Button size="sm" icon={Plus} onClick={() => setEditing({})}>
                {cellLabel} 만들기
              </Button>
            </>
          )
        }
      />
      <JoinRequests onChanged={refresh} />
      {groupLabel && !archived && (
        <div className="card mb-12">
          <div className="row between">
            <p className="card-title">{groupLabel}</p>
            {canEdit && (
              <Button size="sm" variant="secondary" icon={Plus} onClick={() => setEditingGroup({})}>
                {groupLabel} 만들기
              </Button>
            )}
          </div>
          <div className="row gap-8 wrap mt-12">
            {(groups || []).map((g) => (
              <button key={g.id} type="button" className="tag-btn" disabled={!canEdit} onClick={open(() => setEditingGroup(g))}>
                <MapPin size={12} /> {g.name} · {cellLabel} {g.cell_count}개
              </button>
            ))}
            {groups && !groups.length && (
              <p className="muted small">
                아직 {josa(groupLabel, '이/가')} 없어요. 만든 뒤 {cellLabel} 편집에서 {josa(groupLabel, '을/를')} 정해 주세요.
              </p>
            )}
          </div>
        </div>
      )}
      <div className="mb-12">
        <Segmented
          value={archived}
          onChange={setArchived}
          options={[
            { value: false, label: `활동 중` },
            { value: true, label: '보관함 (지난 편성)' },
          ]}
        />
      </div>
      {bulk && (
        <div className="card mb-12" style={{ border: '1px solid var(--primary)' }}>
          <p className="card-title">{groupLabel} 일괄 지정 · {bulk.size}개 선택</p>
          <p className="muted small mt-4">
            아래에서 {josa(cellLabel, '을/를')} 눌러 고른 뒤, 옮길 {josa(groupLabel, '을/를')} 정하고 적용해 주세요. {cellLabel}원은 그대로예요.
          </p>
          <div className="row gap-8 wrap mt-12" style={{ alignItems: 'center' }}>
            <select className="select" style={{ maxWidth: 220 }} value={bulkGroup} onChange={(e) => setBulkGroup(e.target.value)} aria-label={groupLabel}>
              <option value="">{groupLabel} 없음</option>
              {(groups || []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <Button size="sm" loading={bulkBusy} disabled={!bulk.size} onClick={applyBulk}>
              {bulk.size}개 적용
            </Button>
            <Button size="sm" variant="secondary" disabled={bulkBusy} onClick={() => setBulk(new Set((data || []).map((c) => c.id)))}>
              전체 선택
            </Button>
            <Button size="sm" variant="secondary" disabled={bulkBusy || !bulk.size} onClick={() => setBulk(new Set())}>
              선택 해제
            </Button>
            <Button size="sm" variant="secondary" disabled={bulkBusy} onClick={stopBulk}>
              그만하기
            </Button>
          </div>
        </div>
      )}
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !data?.length && !groupCards.length && !unassigned.length ? (
        <Empty
          icon={LayoutGrid}
          title={archived ? `보관된 ${cellLabel}이 없어요` : `아직 ${cellLabel}이 없어요`}
          action={
            !archived &&
            canEdit && (
              <Button icon={Plus} onClick={() => setEditing({})}>
                첫 {cellLabel} 만들기
              </Button>
            )
          }
        >
          {!archived && `예) 1${cellLabel}, 2${cellLabel} 또는 '사랑${cellLabel}'처럼 이름을 붙여 보세요.`}
        </Empty>
      ) : (
        <div className="home-grid">
          {data.map((c) => (
            <button
              key={c.id}
              className={canEdit ? 'card card-link card-top' : 'card card-top'}
              style={{
                textAlign: 'left',
                border: bulk?.has(c.id) ? '2px solid var(--primary)' : '1px solid var(--line-2)',
                background: bulk?.has(c.id) ? 'var(--primary-weak)' : undefined,
                cursor: canEdit ? undefined : 'default',
              }}
              onClick={bulk ? () => toggleBulk(c.id) : open(() => setEditing(c))}
            >
              <div className="row between">
                <p className="card-title">
                  {bulk && <input type="checkbox" readOnly checked={bulk.has(c.id)} style={{ marginRight: 8, pointerEvents: 'none' }} tabIndex={-1} />}
                  {cellTitle(c, groupLabel)}
                </p>
                <Badge>
                  <Users size={12} /> {c.member_count}명
                </Badge>
              </div>
              <p className="muted mt-4">
                {c.dual ? (
                  `관리자 ${cellLabel}`
                ) : (
                  <>
                    {cellLabel}장 · {c.leader_name || '미지정'}
                    {deputiesOf(c).length > 0 && ` · 부${cellLabel}장 ${deputiesOf(c).join(', ')}`}
                  </>
                )}
              </p>
              {community.join_pick === 'cell' && !c.join_open && <p className="muted small mt-4">참여할 때 고를 수 없음</p>}
              <p className="small mt-8" style={{ color: 'var(--text-2)' }}>
                {[
                  ...(members || []).filter((m) => m.cell_id === c.id).map((m) => m.name),
                  // 겸: in a 셀 such as 총무단 and in this one too.
                  ...(members || []).filter((m) => m.also_cell_id === c.id && m.cell_id !== c.id).map((m) => `${m.name}(${cellName.get(m.cell_id) || ''})`),
                ].join(', ') || '구성원 없음'}
              </p>
            </button>
          ))}
          {groupCards.map((g) => (
            <button
              key={`g${g.id}`}
              className={canEdit ? 'card card-link card-top' : 'card card-top'}
              style={{ textAlign: 'left', border: '1px dashed var(--line)', cursor: canEdit ? undefined : 'default' }}
              onClick={open(() => setEditingGroup(g))}
            >
              <div className="row between">
                <p className="card-title">{g.name}</p>
                <Badge>
                  <Users size={12} /> {g.people.length}명
                </Badge>
              </div>
              <p className="muted mt-4">
                {josa(cellLabel, '이/가')} 없이 {groupLabel}에 바로 속한 사람
              </p>
              <p className="small mt-8" style={{ color: 'var(--text-2)' }}>
                {g.people.map((m) => m.name).join(', ') || '구성원 없음'}
              </p>
            </button>
          ))}
          {unassigned.length > 0 && (
            <div className="card" style={{ border: '1px dashed var(--line)', background: 'var(--bg-2, transparent)' }}>
              <div className="row between">
                <p className="card-title">미지정</p>
                <Badge>
                  <Users size={12} /> {unassigned.length}명
                </Badge>
              </div>
              <p className="muted mt-4">{groupLabel ? `${groupLabel}도 ${cellLabel}도` : josa(cellLabel, '이/가')} 정해지지 않은 사람</p>
              <p className="small mt-8" style={{ color: 'var(--text-2)' }}>
                {unassigned.map((m) => m.name).join(', ')}
              </p>
            </div>
          )}
        </div>
      )}
      {editing && (
        <CellModal cell={editing} members={members || []} groups={groups || []} cells={data || []} onClose={() => setEditing(null)} onSaved={refresh} />
      )}
      {editingGroup && <GroupModal group={editingGroup} members={members || []} cells={data || []} onClose={() => setEditingGroup(null)} onSaved={refresh} />}
    </div>
  );
}

export function CellModal({ cell, members, groups, cells, onClose, onSaved }) {
  const { base, cellLabel, community } = useCommunity();
  const [name, setName] = useState(cell.name || '');
  const [leader, setLeader] = useState(cell.leader_member_id || '');
  const [groupId, setGroupId] = useState(cell.group_id || '');
  const [joinOpen, setJoinOpen] = useState(cell.join_open !== 0);
  const [dual, setDual] = useState(!!cell.dual);
  // 조직도: which 셀 hang under a 관리자 셀 (a 관리자 셀 picks its 셀; any other 셀 picks its 관리자 셀).
  const [under, setUnder] = useState(null); // { map: the saved links, kids: Set of 셀 ids, head: id or '' }
  useEffect(() => {
    if (!cell.id) {
      setUnder({ map: {}, kids: new Set(), head: '' });
      return;
    }
    let live = true;
    api(`${base}/org`)
      .then((d) => {
        const map = d.layout?.under || {};
        if (live) setUnder({ map, kids: new Set(Object.keys(map).filter((k) => map[k] === cell.id).map(Number)), head: map[cell.id] || '' });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [base, cell.id]);
  // The 셀 and 관리자 셀 this one may sit over or under.
  // With a 교구 chosen above, only the 셀 of that 교구.
  const plain = (cells || []).filter(
    (c) => !c.dual && c.id !== cell.id && !c.archived && !(community.group_label && groupId && String(c.group_id || '') !== String(groupId)),
  );
  const heads = (cells || []).filter((c) => c.dual && c.id !== cell.id && !c.archived);
  // '1교구 · 총무단': the 교구 with the name, since 총무단 can be one in each 교구.
  const headName = (c) => {
    const g = community.group_label && c.group_id ? (groups || []).find((x) => x.id === c.group_id) : null;
    return g ? `${g.name} · ${c.name}` : c.name;
  };
  // The 셀원, with the 셀장 among them when they are in no 셀 yet.
  const [picked, setPicked] = useState(
    () => new Set(members.filter((m) => (cell.id && m.cell_id === cell.id) || (m.id === cell.leader_member_id && !m.cell_id)).map((m) => m.id)),
  );
  const [deputies, setDeputies] = useState(() => new Set(members.filter((m) => cell.id && m.deputy_cell === cell.id).map((m) => m.id)));
  // 관리자 셀: member id → 직책 (총무, 회계 …), in place of 셀장·부셀장.
  const [titles, setTitles] = useState(() => Object.fromEntries(members.filter((m) => cell.id && m.cell_id === cell.id && m.cell_title).map((m) => [m.id, m.cell_title])));
  // 관리자 셀: the order they show in, by the arrows; those picked later come last.
  const [orderIds, setOrderIds] = useState(() =>
    members
      .filter((m) => cell.id && m.cell_id === cell.id)
      .sort((a, b) => (a.cell_sort ?? 1e9) - (b.cell_sort ?? 1e9) || a.name.localeCompare(b.name, 'ko'))
      .map((m) => m.id),
  );
  const ordered = [...orderIds.filter((id) => picked.has(id)), ...[...picked].filter((id) => !orderIds.includes(id))];
  const move = (id, d) => {
    const list = [...ordered];
    const i = list.indexOf(id);
    if (i + d < 0 || i + d >= list.length) return;
    [list[i], list[i + d]] = [list[i + d], list[i]];
    setOrderIds(list);
  };
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // The 셀원 as the window opened stay on top (셀장, 부셀장, then the rest), so rows do not jump while picking.
  const [rank] = useState(() => {
    const r = new Map();
    for (const id of picked) r.set(id, id === cell.leader_member_id ? 0 : deputies.has(id) ? 1 : 2);
    return r;
  });

  const roleOf = (id) => (String(leader) === String(id) ? 'leader' : deputies.has(id) ? 'deputy' : '');
  const setRole = (id, role) => {
    if (role === 'leader') setLeader(id);
    else if (String(leader) === String(id)) setLeader('');
    setDeputies((d) => {
      const n = new Set(d);
      role === 'deputy' ? n.add(id) : n.delete(id);
      return n;
    });
  };
  const togglePick = (id) => {
    if (picked.has(id)) setRole(id, '');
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
      let id = cell.id;
      // 관리자 셀: everyone in it stands alike, with no 셀장·부셀장 (a 직분 can tell them apart).
      const body = { name, leader_member_id: dual ? null : leader || null, join_open: joinOpen, dual };
      if (community.group_label) body.group_id = groupId || null;
      if (id) await api(`${base}/cells/${id}`, { method: 'PATCH', body });
      else id = (await api(`${base}/cells`, { method: 'POST', body })).id;
      await api(`${base}/cells/${id}/members`, {
        method: 'PUT',
        body: {
          member_ids: [...picked],
          deputy_ids: dual ? [] : [...deputies].filter((d) => picked.has(d) || alsoHere.some((m) => m.id === d)),
          ...(dual ? { titles: Object.fromEntries([...picked].map((id) => [id, (titles[id] || '').trim()])), order: ordered } : {}),
        },
      });
      if (under && !cell.archived) {
        const was = Object.keys(under.map).filter((k) => under.map[k] === id).map(Number);
        if (dual) {
          // Only the 셀 listed: those of another 교구 (when the 교구 was changed here) are let go.
          const now = [...under.kids].filter((k) => plain.some((c) => c.id === k));
          if (was.length !== now.length || now.some((k) => !was.includes(k))) await api(`${base}/org/layout`, { method: 'PUT', body: { under: { head: id, cells: now } } });
        } else if (String(under.map[id] || '') !== String(under.head || '')) {
          await api(`${base}/org/layout`, { method: 'PUT', body: { underCell: { cell: id, head: under.head ? Number(under.head) : null } } });
        }
      }
      toast('저장했어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const archive = async () => {
    await api(`${base}/cells/${cell.id}`, { method: 'PATCH', body: { archived: !cell.archived } });
    toast(cell.archived ? '다시 활동 중으로 옮겼어요' : '보관함으로 옮겼어요');
    onSaved();
    onClose();
  };
  const remove = async () => {
    if (!(await confirmDialog(`'${cell.name}'을 삭제할까요?`, { danger: true, okText: '삭제', detail: `구성원은 ${cellLabel} 미배정 상태가 돼요.` }))) return;
    await api(`${base}/cells/${cell.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };

  // Someone already in another 셀, or in another 교구 without a 셀, has to be taken out of there first.
  const placeOf = (m) =>
    m.cell_id
      ? cellTitle(
          cells.find((c) => c.id === m.cell_id),
          community.group_label,
        ) || m.cell_name
      : community.group_label && m.group_name
        ? `${m.group_name} · ${cellLabel} 없음`
        : '';
  const filtered = members.filter((m) => matches(m, q, placeOf));
  const lockedOut = (m) =>
    !picked.has(m.id) && (m.cell_id ? m.cell_id !== cell.id : !!(community.group_label && m.group_id && String(m.group_id) !== String(groupId)));
  const rankOf = (m) => (rank.has(m.id) ? rank.get(m.id) : lockedOut(m) ? 4 : 3);
  // Those of a 관리자 셀 who belong to this 셀 too: not 셀원 here, but one of them may be its 셀장.
  const alsoHere = cell.id && !dual ? members.filter((m) => m.also_cell_id === cell.id && m.cell_id !== cell.id) : [];
  // A 셀장 from before who is in another 셀: shown apart until changed.
  const outsideLeader =
    leader && !picked.has(Number(leader)) && !alsoHere.some((m) => String(m.id) === String(leader))
      ? members.find((m) => String(m.id) === String(leader))
      : null;

  return (
    <Modal title={cell.id ? `${cellLabel} 편집` : `${cellLabel} 만들기`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="이름" required>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={30} placeholder={`예) 1${cellLabel}`} autoFocus />
        </Field>
        {community.group_label && (
          <Field label={community.group_label}>
            <select className="select" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">없음</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <label className="pick-item mb-16" style={{ border: '1px solid var(--line)', borderRadius: 12 }}>
          <input type="checkbox" checked={joinOpen} onChange={(e) => setJoinOpen(e.target.checked)} />
          <span className="grow">
            참여할 때 고를 수 있게
            <span className="muted small"> · 초대 코드로 들어오는 사람에게 {cellLabel}장 이름으로 보여요</span>
          </span>
        </label>
        <label className="pick-item mb-16" style={{ border: '1px solid var(--line)', borderRadius: 12 }}>
          <input type="checkbox" checked={dual} onChange={(e) => setDual(e.target.checked)} />
          <span className="grow">
            관리자 {cellLabel}이에요
            <span className="muted small">
              {' '}
              · 여기 사람은 {community.group_label && groupId ? `이 ${community.group_label}의 모든 ${cellLabel}` : `모든 ${cellLabel}`}을 관리하고, 다른 {cellLabel}에도 함께 속할 수 있어요 (본인 출석은 여기서)
            </span>
          </span>
        </label>
        {under && dual && plain.length > 0 && (
          <Field label={`조직도에서 이 ${cellLabel} 아래에 둘 ${cellLabel} · ${plain.filter((c) => under.kids.has(c.id)).length}개`} hint={`고른 ${cellLabel}은 조직도에서 이 관리자 ${cellLabel} 밑에 그려져요. ${cellLabel}원이나 출석은 그대로예요.`}>
            <div className="pick-list">
              {plain.map((c) => (
                <label key={c.id} className="pick-item">
                  <input
                    type="checkbox"
                    checked={under.kids.has(c.id)}
                    onChange={(e) => {
                      const kids = new Set(under.kids);
                      if (e.target.checked) kids.add(c.id);
                      else kids.delete(c.id);
                      setUnder({ ...under, kids });
                    }}
                  />
                  <span className="grow">{c.name}</span>
                </label>
              ))}
            </div>
          </Field>
        )}
        {under && !dual && heads.length > 0 && (
          <Field label="조직도에서 위에 둘 관리자 셀" hint={`고르면 조직도에서 이 ${cellLabel}이 그 관리자 ${cellLabel} 밑에 그려져요. 고르지 않으면 원래 자리에 그려져요.`}>
            <select className="select" value={under.head} onChange={(e) => setUnder({ ...under, head: e.target.value })}>
              <option value="">정하지 않음</option>
              {heads.map((c) => (
                <option key={c.id} value={c.id}>
                  {headName(c)}
                </option>
              ))}
            </select>
          </Field>
        )}
        {alsoHere.length > 0 && (
          <Field label={`함께 속한 사람 · ${alsoHere.length}명`} hint={`관리자 ${cellLabel}에 있으면서 이 ${cellLabel}에도 속한 사람이에요. ${cellLabel}장·부${cellLabel}장으로 정할 수 있어요. 출석은 관리자 ${cellLabel}에서 체크해요.`}>
            <div className="pick-list">
              {alsoHere.map((m) => (
                <div key={m.id} className="pick-item">
                  <span className="grow">
                    {m.name}
                    <span className="muted small"> ({m.cell_name})</span>
                  </span>
                  <select
                    className={`select role-select ${roleOf(m.id) ? 'on' : ''}`}
                    value={roleOf(m.id)}
                    onChange={(e) => setRole(m.id, e.target.value)}
                    aria-label={`${m.name} 직책`}
                  >
                    <option value="">함께</option>
                    <option value="leader">{cellLabel}장</option>
                    <option value="deputy">부{cellLabel}장</option>
                  </select>
                </div>
              ))}
            </div>
          </Field>
        )}
        <Field
          label={`구성원 선택 · ${picked.size}명`}
          hint={
            dual
              ? `관리자 ${cellLabel}은 ${cellLabel}장·부${cellLabel}장 대신 직책(예: 총무, 회계)을 써요. 체크한 사람이 위에 차례로 나오고, 화살표로 조직도에 보일 순서를 바꿔요. 이미 다른 곳에 정해진 사람은 고를 수 없어요. 그곳에서 먼저 빼 주면 미지정이 되고, 그다음 여기서 고를 수 있어요.`
              : `고른 ${cellLabel}원 옆에서 ${cellLabel}장·부${cellLabel}장을 정해요. 이미 다른 곳에 정해진 사람은 고를 수 없어요. 그곳에서 먼저 빼 주면 미지정이 되고, 그다음 여기서 고를 수 있어요.`
          }
        >
          {dual && ordered.length > 0 && (
            <div className="order-list">
              {ordered.map((id, i) => {
                const name = members.find((m) => m.id === id)?.name || '?';
                return (
                  <div key={id} className="order-item">
                    <span className="order-no">{i + 1}</span>
                    <span className="grow">{name}</span>
                    <input
                      className="input input-sm"
                      style={{ width: 104 }}
                      value={titles[id] || ''}
                      onChange={(e) => setTitles({ ...titles, [id]: e.target.value })}
                      maxLength={20}
                      placeholder="직책 (선택)"
                      aria-label={`${name} 직책`}
                    />
                    <button type="button" className="icon-btn" aria-label="위로" disabled={i === 0} onClick={() => move(id, -1)}>
                      <ArrowUp size={15} />
                    </button>
                    <button type="button" className="icon-btn" aria-label="아래로" disabled={i === ordered.length - 1} onClick={() => move(id, 1)}>
                      <ArrowDown size={15} />
                    </button>
                    <button type="button" className="icon-btn" aria-label="빼기" onClick={() => togglePick(id)}>
                      <X size={15} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {outsideLeader && !dual && (
            <div className="pick-item mb-12" style={{ border: '1px solid var(--line)', borderRadius: 12 }}>
              <span className="grow">
                {cellLabel}장 · {outsideLeader.name}
                {placeOf(outsideLeader) && <span className="muted small"> ({placeOf(outsideLeader)})</span>}
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={() => setLeader('')}>
                {cellLabel}장에서 빼기
              </Button>
            </div>
          )}
          <div className="search mb-12">
            <Search size={16} />
            <input className="input input-sm" style={{ paddingLeft: 34 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름이나 소속 검색" />
          </div>
          <SelectAll list={filtered} picked={picked} setPicked={setPicked} lockedOut={lockedOut} />
          <div className="pick-list">
            {[...filtered]
              .sort((a, b) => rankOf(a) - rankOf(b))
              .map((m) => (
                <div key={m.id} className="pick-item" style={lockedOut(m) ? { opacity: 0.5 } : undefined}>
                  <label className="row gap-8 grow" style={{ alignItems: 'center', cursor: lockedOut(m) ? 'not-allowed' : 'pointer' }}>
                    <input type="checkbox" checked={picked.has(m.id)} disabled={lockedOut(m)} onChange={() => togglePick(m.id)} />
                    <span className="grow">{m.name}</span>
                    {!picked.has(m.id) && m.cell_id !== cell.id && placeOf(m) && <span className="muted small">{placeOf(m)}</span>}
                  </label>
                  {picked.has(m.id) && !dual && (
                    <select
                      className={`select role-select ${roleOf(m.id) ? 'on' : ''}`}
                      value={roleOf(m.id)}
                      onChange={(e) => setRole(m.id, e.target.value)}
                      aria-label={`${m.name} 직책`}
                    >
                      <option value="">{cellLabel}원</option>
                      <option value="leader">{cellLabel}장</option>
                      <option value="deputy">부{cellLabel}장</option>
                    </select>
                  )}
                </div>
              ))}
            {!filtered.length && (
              <p className="muted small" style={{ padding: 12 }}>
                명부에 구성원이 없어요.
              </p>
            )}
          </div>
        </Field>
        <Button type="submit" block loading={busy}>
          저장
        </Button>
        {cell.id && (
          <div className="row gap-8 mt-12">
            <Button type="button" variant="ghost" block icon={cell.archived ? ArchiveRestore : Archive} onClick={archive}>
              {cell.archived ? '다시 활동 중으로' : '보관하기'}
            </Button>
            <Button type="button" variant="danger-ghost" block onClick={remove}>
              삭제
            </Button>
          </div>
        )}
      </form>
    </Modal>
  );
}

/** Whether a member fits the search: by name, or by where they are (교구, 셀). */
export function matches(m, q, placeOf) {
  const t = q.trim();
  return !t || hasText(m.name, t) || hasText(placeOf(m), t);
}

/** 전체 선택 for the people shown (those that can be picked). */
export function SelectAll({ list, picked, setPicked, lockedOut }) {
  const open = list.filter((m) => !lockedOut(m));
  if (!open.length) return null;
  const all = open.every((m) => picked.has(m.id));
  const flip = () =>
    setPicked((s) => {
      const n = new Set(s);
      for (const m of open) all ? n.delete(m.id) : n.add(m.id);
      return n;
    });
  return (
    <label className="pick-item" style={{ border: '1px solid var(--line)', borderRadius: 12, marginBottom: 8 }}>
      <input type="checkbox" checked={all} onChange={flip} />
      <span className="grow">
        {all ? '전체 해제' : '전체 선택'} <span className="muted small">· 지금 보이는 {open.length}명</span>
      </span>
    </label>
  );
}

function GroupModal({ group, members, cells, onClose, onSaved }) {
  const { base, cellLabel, community } = useCommunity();
  const label = community.group_label;
  const [name, setName] = useState(group.name || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [picked, setPicked] = useState(() => new Set(members.filter((m) => group.id && !m.cell_id && m.group_id === group.id).map((m) => m.id)));
  const [q, setQ] = useState('');
  const togglePick = (id) =>
    setPicked((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  // Only people placed nowhere can be picked: someone in a 셀 or in another 교구 has to be taken out of there first.
  const lockedOut = (m) => !picked.has(m.id) && !!(m.cell_id || (m.group_id && m.group_id !== group.id));
  const placeOf = (m) =>
    m.cell_id
      ? cellTitle(
          cells.find((c) => c.id === m.cell_id),
          label,
        ) || m.cell_name
      : m.group_name
        ? `${m.group_name} · ${cellLabel} 없음`
        : '';
  const filtered = members.filter((m) => matches(m, q, placeOf));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let id = group.id;
      if (id) await api(`${base}/groups/${id}`, { method: 'PATCH', body: { name } });
      else id = (await api(`${base}/groups`, { method: 'POST', body: { name } })).id;
      await api(`${base}/groups/${id}/members`, { method: 'PUT', body: { member_ids: [...picked] } });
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
      !(await confirmDialog(`'${group.name}'${josa(group.name, '을/를').slice(group.name.length)} 삭제할까요?`, {
        danger: true,
        okText: '삭제',
        detail: `안에 있던 ${josa(cellLabel, '은/는')} ${label} 없음이 돼요.`,
      }))
    )
      return;
    await api(`${base}/groups/${group.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };
  return (
    <Modal title={group.id ? `${label} 편집` : `${label} 만들기`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="이름" required>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={30} placeholder={`예) 1${label}`} autoFocus />
        </Field>
        <Field
          label={`${josa(cellLabel, '이/가')} 없이 바로 속한 사람 · ${picked.size}명`}
          hint={`이미 다른 곳에 정해진 사람은 고를 수 없어요. 그곳에서 먼저 빼 주면 미지정이 되고, 그다음 여기서 고를 수 있어요. ${cellLabel}에 넣으려면 ${cellLabel} 편집에서 골라 주세요.`}
        >
          <div className="search mb-12">
            <Search size={16} />
            <input className="input input-sm" style={{ paddingLeft: 34 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름이나 소속 검색" />
          </div>
          <SelectAll list={filtered} picked={picked} setPicked={setPicked} lockedOut={lockedOut} />
          <div className="pick-list">
            {[...filtered]
              .sort((a, b) => lockedOut(a) - lockedOut(b))
              .map((m) => (
                <label key={m.id} className="pick-item" style={lockedOut(m) ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}>
                  <input type="checkbox" checked={picked.has(m.id)} disabled={lockedOut(m)} onChange={() => togglePick(m.id)} />
                  <span className="grow">{m.name}</span>
                  {!picked.has(m.id) && placeOf(m) && <span className="muted small">{placeOf(m)}</span>}
                </label>
              ))}
            {!filtered.length && (
              <p className="muted small" style={{ padding: 12 }}>
                고를 수 있는 사람이 없어요.
              </p>
            )}
          </div>
        </Field>
        <Button type="submit" block loading={busy}>
          저장
        </Button>
        {group.id && (
          <Button type="button" variant="danger-ghost" block className="mt-12" onClick={remove}>
            삭제
          </Button>
        )}
      </form>
    </Modal>
  );
}
