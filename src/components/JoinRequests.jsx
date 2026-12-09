import { useState } from 'react';
import { UserCheck } from 'lucide-react';
import { useCommunity } from './CommunityLayout.jsx';
import { api, useApi } from '../lib.js';
import { Button, confirmDialog, toast } from './ui.jsx';

/**
 * People who joined by invite and chose a 교구/셀, waiting for approval. Leaders see the
 * requests for their own 셀; admins see all of them and can pick a 셀 for a 교구-only request.
 * Shows nothing when there are none.
 */
export default function JoinRequests({ onChanged }) {
  const { base, me, cellLabel, community } = useCommunity();
  const staff = me.isAdmin || me.isLeader;
  const { data, reload } = useApi(staff ? `${base}/join-requests` : null);
  const needsCells = me.isAdmin && data?.some((r) => !r.req_cell_id && !r.req_pastor && !r.req_unit_id);
  const { data: cells } = useApi(needsCells ? `${base}/cells` : null);
  if (!data?.length) return null;

  const done = () => {
    reload();
    onChanged?.();
  };
  return (
    <div className="card card-notice mb-12">
      <p className="card-title row gap-8">
        <UserCheck size={18} color="var(--primary)" /> 참여 승인 대기 · {data.length}명
      </p>
      <p className="muted small mt-4">승인하면 그 {cellLabel}에 들어가고 {cellLabel} 글을 볼 수 있어요.</p>
      <div className="mt-12">
        {data.map((r) => (
          <RequestRow key={r.id} r={r} base={base} cellLabel={cellLabel} groupLabel={community.group_label} cells={cells || []} onDone={done} />
        ))}
      </div>
    </div>
  );
}

function RequestRow({ r, base, cellLabel, groupLabel, cells, onDone }) {
  const [cellId, setCellId] = useState('');
  const [busy, setBusy] = useState(false);
  // 교역자 and 총무단 need no 셀 picked.
  const placed = !!(r.req_cell_id || r.req_pastor || r.req_unit_id);
  const wanted = r.req_pastor
    ? '교역자'
    : [
        r.group_name && groupLabel && !(r.unit_name || '').startsWith(r.group_name) ? r.group_name : null,
        r.unit_name || null,
        r.cell_name ? (r.leader_name ? `${r.leader_name} ${cellLabel}장 (${r.cell_name})` : r.cell_name) : null,
      ]
        .filter(Boolean)
        .join(' · ');
  const options = cells.filter((c) => !r.req_group_id || c.group_id === r.req_group_id);

  const act = async (what) => {
    if (
      what === 'reject' &&
      !(await confirmDialog(`${r.name}님의 요청을 거절할까요?`, {
        detail: r.req_pastor ? '공동체에는 구성원으로 남아요.' : `공동체에는 남고 ${r.req_unit_id ? r.unit_name : cellLabel}만 정해지지 않아요.`,
      }))
    )
      return;
    setBusy(true);
    try {
      await api(`${base}/join-requests/${r.id}/${what}`, { method: 'POST', body: cellId ? { cell_id: Number(cellId) } : {} });
      toast(what === 'approve' ? '승인했어요' : '거절했어요');
      onDone();
    } catch (e) {
      toast(e.message, 'error');
      setBusy(false);
    }
  };

  return (
    <div className="row between gap-8 wrap" style={{ padding: '10px 0', borderTop: '1px solid var(--line-2)' }}>
      <div className="grow">
        <p className="strong">{r.name}</p>
        <p className="muted small">희망 · {wanted || '-'}</p>
      </div>
      <div className="row gap-8">
        {!placed && (
          <select className="select input-sm" value={cellId} onChange={(e) => setCellId(e.target.value)} aria-label={`배정할 ${cellLabel}`}>
            <option value="">{cellLabel} 고르기</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.leader_name ? `${c.leader_name} ${cellLabel}장 · ${c.name}` : c.name}
              </option>
            ))}
          </select>
        )}
        <Button size="sm" loading={busy} disabled={!placed && !cellId} onClick={() => act('approve')}>
          승인
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => act('reject')}>
          거절
        </Button>
      </div>
    </div>
  );
}
