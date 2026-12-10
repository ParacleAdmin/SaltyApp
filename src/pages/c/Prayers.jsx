import { useState } from 'react';
import { CheckCircle2, HandHeart, Send, Trash2 } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, timeAgo, useApi } from '../../lib.js';
import { Avatar, Badge, Button, Empty, ErrorBox, IconButton, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';
import { ShareTabs } from './Board.jsx';

export default function Prayers() {
  const { base, me } = useCommunity();
  const { data, error, loading, reload, setData } = useApi(`${base}/prayers`);
  const [tab, setTab] = useState('all');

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
      <PageHeader title="기도제목" sub="기도제목을 공유해요." />
      <ShareTabs />
      <PrayerComposer onPosted={reload} />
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
                </p>
                <p className="muted small">
                  {timeAgo(p.created_at)}
                </p>
              </div>
              {p.scope === 'all' && p.approved === 0 && <Badge tone="orange">승인 대기</Badge>}
              {!!p.anonymous && !p.mine && me.isAdmin && <Badge tone="gray">익명 · 관리자만 보여요</Badge>}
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
 * 기도제목 for someone on the 명부, written from 출석. It stays inside that person's 셀 (교역자 only when they
 * have none) and is not shown in the 나눔 기도제목 menu; the ones already written for them are listed here.
 */
export function MemberPrayerModal({ member, onClose }) {
  const { base } = useCommunity();
  const { data: past, reload } = useApi(`${base}/prayers?member_id=${member.id}`);
  const [news, setNews] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!body.trim() && !news.trim()) return;
    setBusy(true);
    try {
      await api(`${base}/prayers`, { method: 'POST', body: { news, body, member_id: member.id } });
      toast(`${member.name}님의 근황·기도제목을 적었어요`);
      setNews('');
      setBody('');
      setBusy(false);
      reload();
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title={`${member.name}님의 기도제목`} onClose={onClose} small>
      <form onSubmit={submit}>
        <label className="label-sm" htmlFor="member-news">
          근황
        </label>
        <textarea id="member-news" className="textarea mt-4" rows={3} value={news} onChange={(e) => setNews(e.target.value)} placeholder="요즘 어떻게 지내는지 적어 주세요" autoFocus />
        <label className="label-sm mt-12" htmlFor="member-prayer">
          기도제목
        </label>
        <textarea id="member-prayer" className="textarea mt-4" rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="기도제목을 적어 주세요" />
        <div className="row mt-12" style={{ justifyContent: 'flex-end' }}>
          <Button type="submit" size="sm" icon={Send} loading={busy} disabled={!body.trim() && !news.trim()}>
            저장
          </Button>
        </div>
        <p className="muted small mt-8">{member.cell_id ? '이 셀 안에서만 보여요.' : '교역자만 볼 수 있어요.'}</p>
        {past?.length > 0 && (
          <div className="mt-12">
            {past.map((p) => (
              <div key={p.id} className="sermon-summary">
                <p className="muted small">
                  {timeAgo(p.created_at)} · {p.author} 작성
                </p>
                {p.news && (
                  <p className="pre mt-4">
                    <strong>근황</strong> {p.news}
                  </p>
                )}
                {p.body && (
                  <p className="pre mt-4">
                    <strong>기도제목</strong> {p.body}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </form>
    </Modal>
  );
}

function PrayerComposer({ onPosted }) {
  const { base, me } = useCommunity();
  const [body, setBody] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      const r = await api(`${base}/prayers`, { method: 'POST', body: { body, anonymous } });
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
          <label className="check">
            <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
            익명
          </label>
        </div>
        {!me.isAdmin && !me.isPastor && (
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
