import { useState } from 'react';
import { CheckCircle2, HandHeart, Lock, Send, Trash2 } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, timeAgo, useApi } from '../../lib.js';
import { Avatar, Badge, Button, Empty, ErrorBox, IconButton, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';
import { ShareTabs } from './Board.jsx';

/** Who may see a 기도제목. 교역자만 is only for those written from 출석 for someone without a 셀. */
const scopesOf = (cellLabel) => [
  { value: 'cell', label: `${cellLabel} 공유`, tone: 'green', needCell: true },
  { value: 'leader', label: '리더 공유', tone: 'orange', needCell: true },
  { value: 'all', label: '공동체 전체', tone: 'blue' },
  { value: 'pastor', label: '교역자만', tone: 'purple', memberOnly: true },
];

export default function Prayers() {
  const { base, me, cellLabel } = useCommunity();
  const { data, error, loading, reload, setData } = useApi(`${base}/prayers`);
  const [tab, setTab] = useState('all');
  const SCOPES = scopesOf(cellLabel);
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
  const approve = async (p) => {
    await api(`${base}/prayers/${p.id}/approve`, { method: 'POST' });
    toast('승인했어요. 이제 모두에게 보여요.');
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
      <PrayerComposer scopes={SCOPES.filter((s) => !s.memberOnly && (!s.needCell || me.cellId))} onPosted={reload} />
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
              <Avatar name={p.member_name || p.author} size={34} />
              <div className="grow">
                <p className="strong">
                  {p.member_name || p.author}
                  {p.cell_name && (p.scope !== 'all' || p.member_name) && <span className="muted small"> · {p.cell_name}</span>}
                </p>
                <p className="muted small">
                  {timeAgo(p.created_at)}
                  {p.member_name && ` · ${p.author} 작성`}
                </p>
              </div>
              {p.scope === 'all' && p.approved === 0 && <Badge tone="orange">승인 대기</Badge>}
              {!!p.anonymous && !p.mine && me.isAdmin && <Badge tone="gray">익명 · 관리자만 보여요</Badge>}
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
              {p.scope === 'all' && p.approved === 0 && (me.isAdmin || me.isPastor) && (
                <Button size="sm" icon={CheckCircle2} onClick={() => approve(p)}>
                  승인
                </Button>
              )}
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

/**
 * 기도제목 for someone on the 명부, written by their leader (from 출석). It belongs to that person's 셀;
 * it starts as 셀 리더만 when they have a 셀, else 교역자만.
 */
export function MemberPrayerModal({ member, onClose }) {
  const { base, cellLabel } = useCommunity();
  const scopes = scopesOf(cellLabel).filter((s) => !s.needCell || member.cell_id);
  const [body, setBody] = useState('');
  const [scope, setScope] = useState(member.cell_id ? 'leader' : 'pastor');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api(`${base}/prayers`, { method: 'POST', body: { body, scope, member_id: member.id } });
      toast(`${member.name}님의 기도제목을 적었어요`);
      onClose();
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title={`${member.name}님의 기도제목`} onClose={onClose} small>
      <form onSubmit={submit}>
        <textarea className="textarea" rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="기도제목을 적어 주세요" autoFocus />
        <div className="row between gap-8 mt-12">
          <select className="select input-sm" style={{ width: 'auto' }} value={scope} onChange={(e) => setScope(e.target.value)} aria-label="공개 범위">
            {scopes.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" icon={Send} loading={busy} disabled={!body.trim()}>
            저장
          </Button>
        </div>
        <p className="muted small mt-8">기도제목 메뉴에서 {member.name}님의 기도제목으로 보여요.</p>
      </form>
    </Modal>
  );
}

function PrayerComposer({ scopes, onPosted }) {
  const { base, me } = useCommunity();
  const [body, setBody] = useState('');
  const [scope, setScope] = useState('all');
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      const r = await api(`${base}/prayers`, { method: 'POST', body: { body, scope, anonymous } });
      setBody('');
      setAnonymous(false);
      toast(r.pending ? '올렸어요. 관리자나 교역자가 승인하면 모두에게 보여요.' : '기도제목을 나눴어요');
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
        {scope === 'all' && !me.isAdmin && !me.isPastor && (
          <p className="muted small" style={{ width: '100%' }}>
            관리자나 교역자가 승인하면 모두에게 보여요. 그 전에는 나와 관리자·교역자만 볼 수 있어요.
          </p>
        )}
        <Button size="sm" icon={Send} loading={busy} disabled={!body.trim()} onClick={submit}>
          나누기
        </Button>
      </div>
    </div>
  );
}
