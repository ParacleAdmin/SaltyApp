import { useState } from 'react';
import { Archive, ArchiveRestore, LayoutGrid, Plus, Search, Users } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, useApi } from '../../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';

export default function Cells() {
  const { base, cellLabel, reload: reloadCommunity } = useCommunity();
  const [archived, setArchived] = useState(false);
  const { data, error, loading, reload } = useApi(`${base}/cells${archived ? '?archived=1' : ''}`);
  const { data: members, reload: reloadMembers } = useApi(`${base}/members`);
  const [editing, setEditing] = useState(null);

  const refresh = () => {
    reload();
    reloadMembers();
    reloadCommunity();
  };

  return (
    <div className="page">
      <PageHeader
        title={`${cellLabel} 관리`}
        sub={`${cellLabel}을 만들고 리더와 구성원을 정해요. 리더는 자기 ${cellLabel}의 출석을 체크할 수 있어요.`}
        actions={
          <Button size="sm" icon={Plus} onClick={() => setEditing({})}>
            {cellLabel} 만들기
          </Button>
        }
      />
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
      ) : !data?.length ? (
        <Empty
          icon={LayoutGrid}
          title={archived ? `보관된 ${cellLabel}이 없어요` : `아직 ${cellLabel}이 없어요`}
          action={
            !archived && (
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
            <button key={c.id} className="card card-link" style={{ textAlign: 'left', border: '1px solid var(--line-2)' }} onClick={() => setEditing(c)}>
              <div className="row between">
                <p className="card-title">{c.name}</p>
                <Badge>
                  <Users size={12} /> {c.member_count}명
                </Badge>
              </div>
              <p className="muted mt-4">리더 · {c.leader_name || '미지정'}</p>
              <p className="small mt-8" style={{ color: 'var(--text-2)' }}>
                {(members || [])
                  .filter((m) => m.cell_id === c.id)
                  .map((m) => m.name)
                  .join(', ') || '구성원 없음'}
              </p>
            </button>
          ))}
        </div>
      )}
      {editing && <CellModal cell={editing} members={members || []} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}

function CellModal({ cell, members, onClose, onSaved }) {
  const { base, cellLabel } = useCommunity();
  const [name, setName] = useState(cell.name || '');
  const [leader, setLeader] = useState(cell.leader_member_id || '');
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
      if (id) await api(`${base}/cells/${id}`, { method: 'PATCH', body: { name, leader_member_id: leader || null } });
      else id = (await api(`${base}/cells`, { method: 'POST', body: { name, leader_member_id: leader || null } })).id;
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

  const filtered = members.filter((m) => !q || m.name.includes(q.trim()));

  return (
    <Modal title={cell.id ? `${cellLabel} 편집` : `${cellLabel} 만들기`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <div className="grid-2">
          <Field label="이름" required>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={30} placeholder={`예) 1${cellLabel}`} autoFocus />
          </Field>
          <Field label="리더 (교사)">
            <select className="select" value={leader} onChange={(e) => setLeader(e.target.value)}>
              <option value="">미지정</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.position ? ` (${m.position})` : ''}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label={`구성원 선택 · ${picked.size}명`} hint={`다른 ${cellLabel}에 있던 구성원을 고르면 이 ${cellLabel}으로 옮겨져요.`}>
          <div className="search mb-12">
            <Search size={16} />
            <input className="input input-sm" style={{ paddingLeft: 34 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 검색" />
          </div>
          <div className="pick-list">
            {filtered.map((m) => (
              <label key={m.id} className="pick-item">
                <input type="checkbox" checked={picked.has(m.id)} onChange={() => togglePick(m.id)} />
                <span className="grow">{m.name}</span>
                {m.cell_name && m.cell_id !== cell.id && <span className="muted small">{m.cell_name}</span>}
              </label>
            ))}
            {!filtered.length && <p className="muted small" style={{ padding: 12 }}>명부에 구성원이 없어요.</p>}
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
