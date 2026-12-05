import { useState } from 'react';
import { CheckCircle2, HandHeart, Lock, Send, Trash2 } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, timeAgo, useApi } from '../../lib.js';
import { Avatar, Badge, Button, Empty, ErrorBox, IconButton, Loading, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';
import { ShareTabs } from './Board.jsx';

export default function Prayers() {
  const { base, me, cellLabel } = useCommunity();
  const { data, error, loading, reload, setData } = useApi(`${base}/prayers`);
  const [tab, setTab] = useState('all');
  const SCOPES = [
    { value: 'all', label: '공동체 전체', tone: 'blue' },
    { value: 'cell', label: `우리 ${cellLabel}`, tone: 'green', needCell: true },
    { value: 'leader', label: `${cellLabel} 리더만`, tone: 'orange', needCell: true },
    { value: 'pastor', label: '사역자(관리자)만', tone: 'purple' },
  ];
  const scopeInfo = Object.fromEntries(SCOPES.map((s) => [s.value, s]));

  const list = (data || []).filter((p) => (tab === 'mine' ? p.mine : tab === 'answered' ? p.answered : true));

  const toggle = async (p) => {
    const r = await api(`${base}/prayers/${p.id}/pray`, { method: 'POST' });
    setData((d) => d.map((x) => (x.id === p.id ? { ...x, ...r } : x)));
    if (r.iprayed) toast('함께 기도했어요 🙏');
  };
  const markAnswered = async (p) => {
    await api(`${base}/prayers/${p.id}`, { method: 'PATCH', body: { answered: !p.answered } });
    reload();
  };
  const remove = async (p) => {
    if (!(await confirmDialog('기도제목을 삭제할까요?', { danger: true, okText: '삭제' }))) return;
    await api(`${base}/prayers/${p.id}`, { method: 'DELETE' });
    setData((d) => d.filter((x) => x.id !== p.id));
  };

  return (
    <div className="page">
      <PageHeader title="기도제목" sub="공개 범위를 골라 마음 편히 나눠요." />
      <ShareTabs />
      <PrayerComposer scopes={SCOPES.filter((s) => !s.needCell || me.cellId)} onPosted={reload} />
      <div className="row between mb-12 mt-16">
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'all', label: '전체' },
            { value: 'mine', label: '내 기도제목' },
            { value: 'answered', label: '응답' },
          ]}
        />
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !list.length ? (
        <Empty icon={HandHeart} title="기도제목이 없어요">
          서로의 기도제목을 나누고 함께 기도해요.
        </Empty>
      ) : (
        list.map((p) => (
          <div key={p.id} className={`card prayer-card ${p.answered ? 'answered' : ''}`}>
            <div className="post-head">
              <Avatar name={p.author} size={34} />
              <div className="grow">
                <p className="strong">
                  {p.author}
                  {p.cell_name && p.scope !== 'all' && <span className="muted small"> · {p.cell_name}</span>}
                </p>
                <p className="muted small">{timeAgo(p.created_at)}</p>
              </div>
              {p.scope !== 'all' && (
                <Badge tone={scopeInfo[p.scope]?.tone}>
                  <Lock size={11} /> {scopeInfo[p.scope]?.label}
                </Badge>
              )}
              {!!p.answered && <Badge tone="green">응답</Badge>}
            </div>
            <p className="prayer-body">{p.body}</p>
            <div className="post-actions" style={{ alignItems: 'center' }}>
              <button className={`react-btn ${p.iprayed ? 'on' : ''}`} onClick={() => toggle(p)}>
                <HandHeart size={15} /> {p.iprayed ? '함께 기도했어요' : '함께 기도하기'} {p.prayed > 0 && p.prayed}
              </button>
              <span className="grow" />
              {p.mine && (
                <Button size="sm" variant="ghost" icon={CheckCircle2} onClick={() => markAnswered(p)}>
                  {p.answered ? '응답 취소' : '응답됨'}
                </Button>
              )}
              {(p.mine || me.isAdmin) && <IconButton icon={Trash2} label="삭제" size={17} onClick={() => remove(p)} />}
            </div>
            {p.mine && p.prayers?.length > 0 && (
              <p className="muted small mt-8">🙏 {p.prayers.join(', ')}님이 함께 기도했어요</p>
            )}
          </div>
        ))
      )}
    </div>
  );
}

function PrayerComposer({ scopes, onPosted }) {
  const { base } = useCommunity();
  const [body, setBody] = useState('');
  const [scope, setScope] = useState('all');
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api(`${base}/prayers`, { method: 'POST', body: { body, scope, anonymous } });
      setBody('');
      setAnonymous(false);
      toast('기도제목을 나눴어요');
      onPosted();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card composer">
      <textarea className="textarea" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="기도제목을 적어 주세요" />
      <div className="composer-foot">
        <div className="row gap-8 wrap">
          <select className="select input-sm" style={{ width: 'auto' }} value={scope} onChange={(e) => setScope(e.target.value)} aria-label="공개 범위">
            {scopes.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
            익명
          </label>
        </div>
        <Button size="sm" icon={Send} loading={busy} disabled={!body.trim()} onClick={submit}>
          나누기
        </Button>
      </div>
    </div>
  );
}
