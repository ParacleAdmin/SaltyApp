import { useCallback, useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, ExternalLink, NotebookPen, Pencil, Plus, Trash2, Video } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { addDays, api, fmtDate, parseDate, today, useApi } from '../../lib.js';
import { Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';
import { ShareTabs } from './Board.jsx';

/** The YouTube video id of a watch, youtu.be, live, shorts or embed link; null for anything else. */
export function youtubeId(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|m)[.]/, '');
    if (host === 'youtu.be') return u.pathname.split('/')[1] || null;
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/^[/](?:live|shorts|embed)[/]([\w-]{6,})/);
      return m ? m[1] : null;
    }
  } catch {
    /* not a link */
  }
  return null;
}

const sundayOf = (d) => addDays(d, -parseDate(d).getDay());
const md = (d) => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일`;
const weekName = (n) => (n === 0 ? '이번 주 설교' : n === 1 ? '지난 주 설교' : `${n}주 전 설교`);
const MAX_BACK = 52;

/** 설교: one a week (this week's, last week's …) with its 라이브 thumbnail, 말씀 요약 and your own 노트. */
export default function Sermons() {
  const { base, me, community } = useCommunity();
  const writer = me.isAdmin || me.isPastor;
  const [view, setView] = useState('week'); // 'week' | 'notes'
  const [back, setBack] = useState(0); // weeks before this one
  const start = addDays(sundayOf(today()), -7 * back);
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      setState({ loading: false, data: await api(`${base}/sermons/week`, { method: 'POST', body: { start } }), error: null });
    } catch (error) {
      setState({ loading: false, data: null, error });
    }
  }, [base, start]);
  useEffect(() => {
    if (view === 'week') load();
  }, [view, load]);

  const { data: notes, reload: reloadNotes } = useApi(view === 'notes' ? `${base}/sermon-notes` : null);
  const [openNote, setOpenNote] = useState(null); // a sermon id from 내 노트
  const data = state.data;

  return (
    <div className="page">
      <PageHeader title="설교" sub="매주 라이브 설교와 말씀 요약을 보고, 내 노트를 적어요." />
      <ShareTabs />
      <div className="mb-12">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'week', label: '주별 설교' },
            { value: 'notes', label: '내 노트' },
          ]}
        />
      </div>
      {view === 'week' ? (
        <>
          <div className="week-nav">
            <button type="button" className="mini-cal-nav" onClick={() => setBack((b) => Math.min(MAX_BACK, b + 1))} disabled={back >= MAX_BACK} aria-label="이전 주">
              <ChevronLeft size={20} />
            </button>
            <div className="week-nav-title">
              <strong>{weekName(back)}</strong>
              <small>
                {md(start)} ~ {md(addDays(start, 6))}
              </small>
            </div>
            <button type="button" className="mini-cal-nav" onClick={() => setBack((b) => Math.max(0, b - 1))} disabled={back === 0} aria-label="다음 주">
              <ChevronRight size={20} />
            </button>
          </div>
          <ErrorBox error={state.error} onRetry={load} />
          {state.loading && !data ? (
            <Loading />
          ) : data ? (
            <WeekSermon
              data={data}
              channel={community.sermon_channel}
              writer={writer}
              base={base}
              onChanged={load}
              onEdit={() => setEditing(data.sermon || { date: start })}
            />
          ) : null}
        </>
      ) : !notes?.length ? (
        <Empty icon={NotebookPen} title="아직 쓴 노트가 없어요">주별 설교 화면에서 "내 노트"에 적으면 여기에 모여요. 노트는 나만 볼 수 있어요.</Empty>
      ) : (
        <div className="list">
          {notes.map((n) => (
            <button key={n.sermon_id} type="button" className="list-item" onClick={() => setOpenNote(n)}>
              <div className="grow">
                <div className="list-title">{n.title}</div>
                <div className="list-sub">{[fmtDate(n.date), n.passage].filter(Boolean).join(' · ')}</div>
                <p className="small mt-4 pre" style={{ color: 'var(--text-2)' }}>
                  {n.body.length > 120 ? `${n.body.slice(0, 120)}…` : n.body}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
      {openNote && (
        <Modal title={openNote.title} onClose={() => setOpenNote(null)}>
          <p className="muted small">{[fmtDate(openNote.date), openNote.passage].filter(Boolean).join(' · ')}</p>
          <p className="pre mt-12">{openNote.body}</p>
          <Button
            variant="secondary"
            block
            className="mt-16"
            onClick={() => {
              const target = sundayOf(openNote.date);
              setOpenNote(null);
              setBack(Math.max(0, Math.round((parseDate(sundayOf(today())) - parseDate(target)) / (7 * 86400000))));
              setView('week');
            }}
          >
            그 주 설교로 가기
          </Button>
        </Modal>
      )}
      {editing && (
        <SermonForm
          sermon={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            load();
            reloadNotes?.();
          }}
        />
      )}
    </div>
  );
}

function WeekSermon({ data, channel, writer, base, onChanged, onEdit }) {
  const { sermon, live } = data;
  const url = sermon?.video_url || live?.url || null;
  const id = url ? youtubeId(url) : null;
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setNote(null), [sermon?.id]);
  const text = note ?? data.mine?.body ?? '';

  const saveNote = async () => {
    setBusy(true);
    try {
      await api(`${base}/sermons/${sermon.id}/note`, { method: 'PUT', body: { body: text } });
      toast(text.trim() ? '노트를 저장했어요.' : '노트를 지웠어요.', 'success');
      setNote(null);
      onChanged();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirmDialog('이 주의 설교를 지울까요?', { okText: '지우기', danger: true, detail: '말씀 요약과 모두의 노트가 지워져요. 라이브 영상이 있으면 다시 열 때 영상만 새로 만들어져요.' }))) return;
    try {
      await api(`${base}/sermons/${sermon.id}`, { method: 'DELETE' });
      toast('지웠어요.');
      onChanged();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (!sermon && !url)
    return (
      <Empty icon={BookOpen} title="이 주의 설교가 아직 없어요" action={writer && <Button icon={Plus} onClick={onEdit}>설교 올리기</Button>}>
        {channel ? '그 주의 라이브가 올라오면 여기에 자동으로 나와요.' : writer ? '공동체 설정에서 설교 영상 채널을 적으면 라이브가 자동으로 나와요.' : '교역자나 관리자가 올리면 여기에 나와요.'}
      </Empty>
    );

  return (
    <>
      {id ? (
        <a className="week-thumb" href={url} target="_blank" rel="noopener noreferrer">
          <img
            src={`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`}
            alt=""
            onLoad={(e) => e.currentTarget.naturalWidth <= 120 && (e.currentTarget.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`)}
            onError={(e) => (e.currentTarget.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`)}
          />
          <span className="thumb-play">
            <Video size={22} />
          </span>
        </a>
      ) : url ? (
        <a className="btn btn-secondary btn-block" href={url} target="_blank" rel="noopener noreferrer">
          <Video size={17} /> 설교 영상 보기 <ExternalLink size={14} />
        </a>
      ) : null}
      <div className="card mt-12">
        <p className="strong" style={{ fontSize: 17 }}>
          {sermon?.title || live?.title}
        </p>
        <p className="muted small mt-4">{[sermon?.passage, sermon?.preacher].filter(Boolean).join(' · ') || '본문과 설교자는 교역자가 적으면 나와요.'}</p>
        {channel && (
          <a className="btn btn-secondary btn-sm mt-12" href={channel} target="_blank" rel="noopener noreferrer">
            <Video size={15} /> 라이브 보기 <ExternalLink size={13} />
          </a>
        )}
      </div>
      <div className="card mt-12">
        <span className="label-sm">말씀 요약</span>
        {sermon?.summary ? <p className="pre mt-4">{sermon.summary}</p> : <p className="muted mt-4">아직 올라온 말씀 요약이 없어요.</p>}
        {writer && (
          <div className="row between mt-12">
            <Button variant="secondary" size="sm" icon={Pencil} onClick={onEdit}>
              {sermon?.summary ? '수정' : '말씀 요약 쓰기'}
            </Button>
            {sermon && (
              <Button variant="ghost" size="sm" icon={Trash2} onClick={remove} style={{ color: 'var(--danger)' }}>
                삭제
              </Button>
            )}
          </div>
        )}
      </div>
      {sermon && (
        <div className="card mt-12">
          <span className="label-sm">내 노트 · 나만 볼 수 있어요</span>
          <textarea className="textarea mt-4" rows={7} maxLength={20000} value={text} onChange={(e) => setNote(e.target.value)} placeholder="들은 말씀과 느낀 점을 적어 보세요." />
          <Button className="mt-8" block loading={busy} disabled={note === null} onClick={saveNote}>
            노트 저장
          </Button>
        </div>
      )}
    </>
  );
}

function SermonForm({ sermon, onClose, onSaved }) {
  const { base } = useCommunity();
  const [f, setF] = useState({
    date: sermon.date || today(),
    title: sermon.title || '',
    passage: sermon.passage || '',
    preacher: sermon.preacher || '',
    video_url: sermon.video_url || '',
    summary: sermon.summary || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(sermon.id ? `${base}/sermons/${sermon.id}` : `${base}/sermons`, { method: sermon.id ? 'PATCH' : 'POST', body: f });
      toast('저장했어요.', 'success');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={sermon.id ? '설교 수정' : '설교 올리기'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="날짜" required hint="이 날짜가 속한 주(일요일~토요일)의 설교가 돼요.">
          <input className="input" type="date" value={f.date} onChange={set('date')} required />
        </Field>
        <Field label="제목" hint="비워 두면 '12월 6일 설교'처럼 날짜로 정해져요.">
          <input className="input" value={f.title} onChange={set('title')} maxLength={100} />
        </Field>
        <div className="grid-2">
          <Field label="본문">
            <input className="input" value={f.passage} onChange={set('passage')} maxLength={100} placeholder="요한복음 3:16" />
          </Field>
          <Field label="설교자">
            <input className="input" value={f.preacher} onChange={set('preacher')} maxLength={50} />
          </Field>
        </div>
        <Field label="영상 링크" hint="비워 두면 그 주의 채널 라이브가 자동으로 나와요. 다른 영상을 쓰려면 주소를 붙여 넣어 주세요.">
          <input className="input" type="url" value={f.video_url} onChange={set('video_url')} placeholder="https://" />
        </Field>
        <Field label="말씀 요약">
          <textarea className="textarea" rows={8} maxLength={20000} value={f.summary} onChange={set('summary')} />
        </Field>
        <Button type="submit" block loading={busy}>
          저장
        </Button>
      </form>
    </Modal>
  );
}
