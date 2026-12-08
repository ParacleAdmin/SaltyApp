import { useState } from 'react';
import { Archive, ArchiveRestore, LayoutGrid, MapPin, Plus, Search, Users, X } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import JoinRequests from '../../components/JoinRequests.jsx';
import { api, cellTitle, josa, useApi } from '../../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';

export default function Cells() {
  const { base, cellLabel, community, me, reload: reloadCommunity } = useCommunity();
  const groupLabel = community.group_label;
  // Without 편집 권한 the page only shows (조직도 > 메뉴 권한).
  const canEdit = me.can.cells.edit;
  const open = (fn) => (canEdit ? fn : undefined);
  const [archived, setArchived] = useState(false);
  const { data, error, loading, reload } = useApi(`${base}/cells${archived ? '?archived=1' : ''}`);
  const { data: members, reload: reloadMembers } = useApi(`${base}/members`);
  const { data: groups, reload: reloadGroups } = useApi(groupLabel ? `${base}/groups` : null);
  const [editing, setEditing] = useState(null);
  const [editingGroup, setEditingGroup] = useState(null);

  // 교구 shown as a card of their own: those with people but no 셀 for them, and those with no 셀 at all.
  const groupCards =
    groupLabel && !archived
      ? (groups || [])
          .map((g) => ({ ...g, people: (members || []).filter((m) => !m.cell_id && m.group_id === g.id) }))
          .filter((g) => g.people.length || !g.cell_count)
      : [];

  // People in no 셀 (and, with 교구, in no 교구 either).
  const unassigned = !archived ? (members || []).filter((m) => !m.cell_id && !(groupLabel && m.group_id)) : [];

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
        sub={`${cellLabel}을 만들고 리더와 구성원을 정해요. 리더는 자기 ${cellLabel}의 출석을 체크할 수 있어요.`}
        actions={
          canEdit && (
            <Button size="sm" icon={Plus} onClick={() => setEditing({})}>
              {cellLabel} 만들기
            </Button>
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
              className={canEdit ? 'card card-link' : 'card'}
              style={{ textAlign: 'left', border: '1px solid var(--line-2)', cursor: canEdit ? undefined : 'default' }}
              onClick={open(() => setEditing(c))}
            >
              <div className="row between">
                <p className="card-title">{cellTitle(c, groupLabel)}</p>
                <Badge>
                  <Users size={12} /> {c.member_count}명
                </Badge>
              </div>
              <p className="muted mt-4">리더 · {c.leader_name || '미지정'}</p>
              {community.join_pick === 'cell' && !c.join_open && <p className="muted small mt-4">참여할 때 고를 수 없음</p>}
              <p className="small mt-8" style={{ color: 'var(--text-2)' }}>
                {(members || [])
                  .filter((m) => m.cell_id === c.id)
                  .map((m) => m.name)
                  .join(', ') || '구성원 없음'}
              </p>
            </button>
          ))}
          {groupCards.map((g) => (
            <button
              key={`g${g.id}`}
              className={canEdit ? 'card card-link' : 'card'}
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
  const [picked, setPicked] = useState(() => new Set(members.filter((m) => cell.id && m.cell_id === cell.id).map((m) => m.id)));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const togglePick = (id) =>
    setPicked((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let id = cell.id;
      const body = { name, leader_member_id: leader || null, join_open: joinOpen };
      if (community.group_label) body.group_id = groupId || null;
      if (id) await api(`${base}/cells/${id}`, { method: 'PATCH', body });
      else id = (await api(`${base}/cells`, { method: 'POST', body })).id;
      await api(`${base}/cells/${id}/members`, { method: 'PUT', body: { member_ids: [...picked] } });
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

  return (
    <Modal title={cell.id ? `${cellLabel} 편집` : `${cellLabel} 만들기`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <div className="grid-2">
          <Field label="이름" required>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={30}
              placeholder={`예) 1${cellLabel}`}
              autoFocus
            />
          </Field>
          <Field label="리더 (교사)">
            <MemberPicker
              members={members}
              value={leader}
              onChange={setLeader}
              first={(m) => picked.has(m.id)}
              placeOf={(m) => (picked.has(m.id) ? `이 ${cellLabel}` : placeOf(m))}
            />
          </Field>
        </div>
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
            <span className="muted small"> · 초대 코드로 들어오는 사람에게 리더 이름으로 보여요</span>
          </span>
        </label>
        <Field
          label={`구성원 선택 · ${picked.size}명`}
          hint={`이미 다른 곳에 정해진 사람은 고를 수 없어요. 그곳에서 먼저 빼 주면 미지정이 되고, 그다음 여기서 고를 수 있어요.`}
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
                  {m.cell_id !== cell.id && placeOf(m) && <span className="muted small">{placeOf(m)}</span>}
                </label>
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

/**
 * A person picked by typing: the name box shows suggestions as you type (those first() first, such
 * as this 셀's own people); arrows and Enter pick, the X clears to 미지정.
 */
function MemberPicker({ members, value, onChange, first, placeOf, placeholder = '이름을 입력해 고르기 (미지정)' }) {
  const chosen = members.find((m) => String(m.id) === String(value));
  const [text, setText] = useState(chosen?.name || '');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const t = text.trim();
  const typing = t && t !== chosen?.name;
  const list = members
    .filter((m) => !typing || m.name.includes(t) || (m.position || '').includes(t))
    .sort((a, b) => first(b) - first(a))
    .slice(0, 30);
  const pick = (m) => {
    onChange(m ? m.id : '');
    setText(m ? m.name : '');
    setOpen(false);
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      setAt((i) => Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' && open && list[at]) {
      e.preventDefault();
      pick(list[at]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };
  return (
    <div className="combo">
      <input
        className="input"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setAt(0);
          if (!e.target.value.trim()) onChange('');
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setText(chosen?.name || '');
        }}
        onKeyDown={onKey}
        role="combobox"
        aria-expanded={open}
        autoComplete="off"
      />
      {chosen && (
        <button type="button" className="icon-btn combo-clear" aria-label="미지정으로" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(null)}>
          <X size={15} />
        </button>
      )}
      {open && (
        <div className="combo-list" role="listbox">
          {list.map((m, i) => (
            <button
              key={m.id}
              type="button"
              role="option"
              aria-selected={String(m.id) === String(value)}
              className={`combo-item ${i === at ? 'active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setAt(i)}
              onClick={() => pick(m)}
            >
              <span className="grow">
                {m.name}
                {m.position && <span className="muted small"> · {m.position}</span>}
              </span>
              {placeOf(m) && <span className="muted small">{placeOf(m)}</span>}
            </button>
          ))}
          {!list.length && (
            <p className="muted small" style={{ padding: '10px 12px' }}>
              찾는 사람이 없어요.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Whether a member fits the search: by name, or by where they are (교구, 셀). */
function matches(m, q, placeOf) {
  const t = q.trim();
  return !t || m.name.includes(t) || placeOf(m).includes(t);
}

/** 전체 선택 for the people shown (those that can be picked). */
function SelectAll({ list, picked, setPicked, lockedOut }) {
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
