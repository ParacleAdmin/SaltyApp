import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, ExternalLink, NotebookPen, Pencil, Plus, Settings, Trash2, Video } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { addDays, api, fmtDate, parseDate, today, useApi } from '../../lib.js';
import { Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';
import { ShareTabs } from './Board.jsx';

/** The YouTube video id of a watch, youtu.be, live, shorts or embed link; null for anything else. */
function youtubeId(url) {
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
const NTH = ['첫째', '둘째', '셋째', '넷째', '다섯째'];
/** '12월 첫째 주 주일 설교': the Sunday's month and which Sunday of it. */
const sundayName = (d) => `${Number(d.slice(5, 7))}월 ${NTH[Math.ceil(Number(d.slice(8, 10)) / 7) - 1]} 주 주일 설교`;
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
  const [pick, setPick] = useState(null); // which of the week's 설교 when it has several

  const load = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      setState({ loading: false, data: await api(`${base}/sermons/week`, { method: 'POST', body: { start, sermon_id: pick } }), error: null });
    } catch (error) {
      setState({ loading: false, data: null, error });
    }
  }, [base, start, pick]);
  useEffect(() => setPick(null), [start]);
  useEffect(() => {
    if (view === 'week' || view === 'members') load();
  }, [view, load]);

  const { data: notes, reload: reloadNotes } = useApi(view === 'notes' ? `${base}/sermon-notes` : null);
  const [openNote, setOpenNote] = useState(null); // a sermon id from 내 노트
  const data = state.data;
  const removeSermon = async () => {
    if (!data?.sermon) return;
    if (!(await confirmDialog('이 주의 설교를 지울까요?', { okText: '지우기', danger: true, detail: '말씀 요약과 모두의 노트가 지워져요. 라이브 영상이 있으면 다시 열 때 영상만 새로 만들어져요.' }))) return;
    try {
      await api(`${base}/sermons/${data.sermon.id}`, { method: 'DELETE' });
      toast('지웠어요.');
      load();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className="page">
      <PageHeader
        title="설교"
        sub="매주 라이브 설교와 말씀 요약을 보고, 내 노트를 적어요."
        actions={
          writer &&
          view === 'week' && (
            <SermonMenu
              sermon={data?.sermon}
              onEdit={() => setEditing(data?.sermon || { date: start })}
              onAdd={() => setEditing({ date: start })}
              onRemove={removeSermon}
            />
          )
        }
      />
      <ShareTabs />
      <div className="mb-12">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'week', label: '주별 설교' },
            { value: 'notes', label: '내 노트' },
            ...(writer ? [{ value: 'members', label: '구성원 노트' }] : []),
          ]}
        />
      </div>
      {view === 'week' || view === 'members' ? (
        <>
          <div className="week-nav">
            <button type="button" className="mini-cal-nav" onClick={() => setBack((b) => Math.min(MAX_BACK, b + 1))} disabled={back >= MAX_BACK} aria-label="이전 주">
              <ChevronLeft size={20} />
            </button>
            <div className="week-nav-title">
              <strong>{sundayName(start)}</strong>
            </div>
            <button type="button" className="mini-cal-nav" onClick={() => setBack((b) => Math.max(0, b - 1))} disabled={back === 0} aria-label="다음 주">
              <ChevronRight size={20} />
            </button>
          </div>
          {data?.list?.length > 1 && (
            <div className="chips mb-12">
              {data.list.map((s, i) => (
                <button key={s.id} type="button" className={`chip ${data.sermon?.id === s.id ? 'active' : ''}`} onClick={() => setPick(s.id)}>
                  {s.title || `설교 ${i + 1}`}
                </button>
              ))}
            </div>
          )}
          <ErrorBox error={state.error} onRetry={load} />
          {state.loading && !data ? (
            <Loading />
          ) : view === 'members' ? (
            <MemberNotes base={base} sermon={data?.sermon} />
          ) : data ? (
            <WeekSermon
              data={data}
              channel={community.sermon_channel}
              base={base}
              onChanged={load}
            />
          ) : null}
        </>
      ) : !notes?.length ? (
        <Empty icon={NotebookPen} title="아직 쓴 노트가 없어요">
          주별 설교 화면에서 "내 노트"에 적으면 여기에 모여요.
        </Empty>
      ) : (
        <div className="list">
          {notes.map((n) => (
            <button key={n.sermon_id + (n.author || '')} type="button" className="list-item" onClick={() => setOpenNote(n)}>
              <div className="grow">
                <div className="list-title">{n.author ? `${n.author} · ${n.title}` : n.title}</div>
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
        <Modal title={openNote.author ? `${openNote.author} · ${openNote.title}` : openNote.title} onClose={() => setOpenNote(null)}>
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
          onSaved={(saved) => {
            if (saved?.id) setPick(saved.id);
            else load();
            reloadNotes?.();
          }}
        />
      )}
    </div>
  );
}

/** 설교 설정 (교역자·관리자): a small menu to the right of the title with 수정, 추가 and 삭제. */
function SermonMenu({ sermon, onEdit, onAdd, onRemove }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const pick = (fn) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="sermon-menu" ref={ref}>
      <Button variant="secondary" size="sm" icon={Settings} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        설교 설정
      </Button>
      {open && (
        <div className="switcher-menu sermon-menu-list">
          {sermon && (
            <button type="button" className="switcher-item" onClick={pick(onEdit)}>
              <span>
                <Pencil size={14} style={{ verticalAlign: -2 }} /> 설교 수정
              </span>
            </button>
          )}
          <button type="button" className="switcher-item" onClick={pick(onAdd)}>
            <span>
              <Plus size={14} style={{ verticalAlign: -2 }} /> 설교 추가
            </span>
          </button>
          {sermon && (
            <button type="button" className="switcher-item" style={{ color: 'var(--danger)' }} onClick={pick(onRemove)}>
              <span>
                <Trash2 size={14} style={{ verticalAlign: -2 }} /> 설교 삭제
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 구성원 노트 (관리자·교역자): the notes members wrote on this week's 설교, a table grouped by 셀 like 출석's 기도제목. */
function MemberNotes({ base, sermon }) {
  const { data, error, loading, reload } = useApi(sermon ? `${base}/sermon-notes/all?sermon_id=${sermon.id}` : null);
  if (!sermon) return <Empty icon={NotebookPen} title="이 주의 설교가 아직 없어요">설교가 올라오면 구성원 노트도 여기에 모여요.</Empty>;
  const groups = [];
  for (const r of data || []) {
    const key = r.cell_id ?? 'none';
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, title: r.cell || '셀 미배정', rows: [] }));
    g.rows.push(r);
  }
  return (
    <>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !groups.length ? (
        <Empty icon={NotebookPen} title="아직 쓴 노트가 없어요">구성원이 이 설교에 노트를 쓰면 여기에 모여요.</Empty>
      ) : (
        <div className="table-wrap" style={{ maxHeight: 'none' }}>
          <table className="table pray-sheet">
            <thead>
              <tr>
                <th className="sticky-col">이름</th>
                <th>노트</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => [
                <tr key={`g${g.key}`} className="pray-group">
                  <td colSpan={2}>
                    <span className="pray-group-title">
                      {g.title} <span className="muted small">{g.rows.length}</span>
                    </span>
                  </td>
                </tr>,
                ...g.rows.map((r, i) => (
                  <tr key={`${g.key}-${i}`}>
                    <td className="sticky-col">{r.author}</td>
                    <td>{r.body}</td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function WeekSermon({ data, channel, base, onChanged }) {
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
      await api(sermon ? `${base}/sermons/${sermon.id}/note` : `${base}/sermons/week/note`, { method: 'PUT', body: { body: text, start: data.start } });
      toast(text.trim() ? '노트를 저장했어요.' : '노트를 지웠어요.', 'success');
      setNote(null);
      onChanged();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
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
          {live?.now && live.url === url && <span className="live-badge">● LIVE</span>}
        </a>
      ) : url ? (
        <a className="btn btn-secondary btn-block" href={url} target="_blank" rel="noopener noreferrer">
          <Video size={17} /> 설교 영상 보기 <ExternalLink size={14} />
        </a>
      ) : null}
      <div className="card mt-12">
        {(sermon?.title || live?.title) && (
          <>
            <p className="strong" style={{ fontSize: 17 }}>
              {sermon?.title || live?.title}
            </p>
            <p className="muted small mt-4">{[sermon?.passage, sermon?.preacher].filter(Boolean).join(' · ') || '본문과 설교자는 교역자가 적으면 나와요.'}</p>
          </>
        )}
        {!sermon && !url && <p className="muted small">{channel ? '그 주의 라이브가 올라오면 영상이 여기에 자동으로 나와요.' : '교역자나 관리자가 올리면 영상이 나와요.'}</p>}
        <div className="sermon-summary">
          <span className="label-sm">말씀 요약</span>
          {sermon?.summary ? <p className="pre mt-4">{sermon.summary}</p> : <p className="muted mt-4">아직 올라온 말씀 요약이 없어요.</p>}
        </div>
      </div>
      <div className="card mt-12">
        <span className="label-sm">내 노트</span>
        <textarea className="textarea mt-4" rows={7} maxLength={20000} value={text} onChange={(e) => setNote(e.target.value)} placeholder="들은 말씀과 느낀 점을 적어 보세요." />
        <Button className="mt-8" block loading={busy} disabled={note === null} onClick={saveNote}>
          노트 저장
        </Button>
      </div>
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
      const saved = await api(sermon.id ? `${base}/sermons/${sermon.id}` : `${base}/sermons`, { method: sermon.id ? 'PATCH' : 'POST', body: f });
      toast('저장했어요.', 'success');
      onSaved(saved);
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
