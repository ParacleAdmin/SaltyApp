import { useState } from 'react';
import { BookOpen, ExternalLink, NotebookPen, Pencil, Plus, Trash2, Video } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, fmtDate, today, useApi } from '../../lib.js';
import { Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Segmented, confirmDialog, toast } from '../../components/ui.jsx';
import { ShareTabs } from './Board.jsx';

/** 설교: the 영상 링크 and 말씀 요약 that 교역자 and 관리자 post, and each member's own 설교 노트 on it. */
export default function Sermons() {
  const { base, me } = useCommunity();
  const writer = me.isAdmin || me.isPastor;
  const [view, setView] = useState('sermons'); // 'sermons' | 'notes'
  const { data: list, error, loading, reload } = useApi(`${base}/sermons`);
  const { data: notes, reload: reloadNotes } = useApi(view === 'notes' ? `${base}/sermon-notes` : null);
  const [open, setOpen] = useState(null); // a sermon id
  const [editing, setEditing] = useState(null); // {} for a new one, or a sermon

  const refresh = () => {
    reload();
    reloadNotes?.();
  };

  return (
    <div className="page">
      <ShareTabs />
      <PageHeader
        title="설교"
        sub="설교 영상과 말씀 요약을 보고, 내 노트를 적어요."
        actions={
          writer && (
            <Button size="sm" icon={Plus} onClick={() => setEditing({ date: today() })}>
              설교 올리기
            </Button>
          )
        }
      />
      <div className="mb-12">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'sermons', label: '설교' },
            { value: 'notes', label: '내 노트' },
          ]}
        />
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !list ? (
        <Loading />
      ) : view === 'sermons' ? (
        !list?.length ? (
          <Empty icon={BookOpen} title="아직 올라온 설교가 없어요">
            {writer ? '오른쪽 위 "설교 올리기"로 영상 링크와 말씀 요약을 올려 보세요.' : '교역자나 관리자가 올리면 여기에 나와요.'}
          </Empty>
        ) : (
          <div className="list">
            {list.map((s) => (
              <button key={s.id} type="button" className="list-item" onClick={() => setOpen(s.id)}>
                <div className="grow">
                  <div className="list-title">{s.title}</div>
                  <div className="list-sub">{[fmtDate(s.date), s.passage, s.preacher].filter(Boolean).join(' · ')}</div>
                </div>
                {s.video_url && <Video size={17} color="var(--text-3)" aria-label="영상 있음" />}
                {s.has_note ? <NotebookPen size={17} color="var(--primary)" aria-label="내 노트 있음" /> : null}
              </button>
            ))}
          </div>
        )
      ) : !notes?.length ? (
        <Empty icon={NotebookPen} title="아직 쓴 노트가 없어요">설교를 열어 아래 "내 노트"에 적으면 여기에 모여요. 노트는 나만 볼 수 있어요.</Empty>
      ) : (
        <div className="list">
          {notes.map((n) => (
            <button key={n.sermon_id} type="button" className="list-item" onClick={() => setOpen(n.sermon_id)}>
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
      {open && (
        <SermonModal
          id={open}
          writer={writer}
          onClose={() => setOpen(null)}
          onChanged={refresh}
          onEdit={(s) => {
            setOpen(null);
            setEditing(s);
          }}
        />
      )}
      {editing && <SermonForm sermon={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}

function SermonModal({ id, writer, onClose, onChanged, onEdit }) {
  const { base } = useCommunity();
  const { data, error, loading } = useApi(`${base}/sermons/${id}`);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const s = data?.sermon;
  const text = note ?? data?.mine?.body ?? '';

  const save = async () => {
    setBusy(true);
    try {
      await api(`${base}/sermons/${id}/note`, { method: 'PUT', body: { body: text } });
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
    if (!(await confirmDialog('이 설교를 지울까요?', { okText: '지우기', danger: true, detail: '모두의 화면에서 사라지고, 다른 사람이 쓴 노트도 함께 지워져요.' }))) return;
    try {
      await api(`${base}/sermons/${id}`, { method: 'DELETE' });
      toast('지웠어요.');
      onChanged();
      onClose();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <Modal title={s?.title || '설교'} onClose={onClose}>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : s ? (
        <>
          <p className="muted small">{[fmtDate(s.date), s.passage, s.preacher].filter(Boolean).join(' · ')}</p>
          {s.video_url && (
            <a className="btn btn-secondary btn-block mt-12" href={s.video_url} target="_blank" rel="noopener noreferrer">
              <Video size={17} /> 설교 영상 보기 <ExternalLink size={14} />
            </a>
          )}
          {s.summary && (
            <div className="mt-16">
              <span className="label-sm">말씀 요약</span>
              <p className="pre mt-4">{s.summary}</p>
            </div>
          )}
          <div className="mt-16">
            <span className="label-sm">내 노트 · 나만 볼 수 있어요</span>
            <textarea
              className="textarea mt-4"
              rows={7}
              maxLength={20000}
              value={text}
              onChange={(e) => setNote(e.target.value)}
              placeholder="들은 말씀과 느낀 점을 적어 보세요."
            />
            <Button className="mt-8" block loading={busy} disabled={note === null} onClick={save}>
              노트 저장
            </Button>
          </div>
          {writer && (
            <div className="row between mt-16">
              <Button variant="ghost" icon={Pencil} onClick={() => onEdit(s)}>
                수정
              </Button>
              <Button variant="ghost" icon={Trash2} onClick={remove} style={{ color: 'var(--danger)' }}>
                삭제
              </Button>
            </div>
          )}
        </>
      ) : null}
    </Modal>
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
        <Field label="날짜" required>
          <input className="input" type="date" value={f.date} onChange={set('date')} required />
        </Field>
        <Field label="제목" required>
          <input className="input" value={f.title} onChange={set('title')} maxLength={100} required />
        </Field>
        <div className="grid-2">
          <Field label="본문">
            <input className="input" value={f.passage} onChange={set('passage')} maxLength={100} placeholder="요한복음 3:16" />
          </Field>
          <Field label="설교자">
            <input className="input" value={f.preacher} onChange={set('preacher')} maxLength={50} />
          </Field>
        </div>
        <Field label="영상 링크" hint="유튜브 같은 주소를 붙여 넣어 주세요. 누르면 새 창에서 열려요.">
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
