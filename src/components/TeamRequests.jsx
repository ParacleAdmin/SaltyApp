import { useState } from 'react';
import { UsersRound } from 'lucide-react';
import { useCommunity } from './CommunityLayout.jsx';
import { api, useApi } from '../lib.js';
import { Button, confirmDialog, toast } from './ui.jsx';

/**
 * 사역팀 가입 신청 waiting for me: a 팀장 sees those of their teams, admins see all of them.
 * Shows nothing when there are none.
 */
export default function TeamRequests() {
  const { base } = useCommunity();
  const { data, reload } = useApi(`${base}/team-requests`);
  if (!data?.length) return null;
  return (
    <div className="card mb-12" style={{ borderColor: '#c4d7fb' }}>
      <p className="card-title row gap-8">
        <UsersRound size={18} color="var(--primary)" /> 사역팀 가입 신청 · {data.length}명
      </p>
      <p className="muted small mt-4">승인하면 그 사역팀에 들어가요.</p>
      <div className="mt-12">
        {data.map((r) => (
          <RequestRow key={`${r.team_id}:${r.member_id}`} r={r} base={base} onDone={reload} />
        ))}
      </div>
    </div>
  );
}

function RequestRow({ r, base, onDone }) {
  const [busy, setBusy] = useState(false);
  const act = async (what) => {
    if (what === 'reject' && !(await confirmDialog(`${r.name}님의 ${r.team_name} 가입 신청을 거절할까요?`))) return;
    setBusy(true);
    try {
      await api(`${base}/team-requests/${r.team_id}/${r.member_id}/${what}`, { method: 'POST' });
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
        <p className="muted small">신청 · {r.team_name}</p>
      </div>
      <div className="row gap-8">
        <Button size="sm" loading={busy} onClick={() => act('approve')}>
          승인
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => act('reject')}>
          거절
        </Button>
      </div>
    </div>
  );
}
