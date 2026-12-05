import { useEffect, useState } from 'react';
import { BookOpen, Check, ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { addDays, api, fmtDate, parseDate, timeAgo, today, toDateStr, useApi } from '../../lib.js';
import { Avatar, Button, Empty, ErrorBox, Field, IconButton, Loading, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

const WD = ['일', '월', '화', '수', '목', '금', '토'];

function weekOf(date) {
  const d = parseDate(date);
  d.setDate(d.getDate() - d.getDay());
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d);
    x.setDate(d.getDate() + i);
    return toDateStr(x);
  });
}

export default function Qt() {
  const { base, me } = useCommunity();
  const [date, setDate] = useState(today());
  const week = weekOf(date);
  const m1 = week[0].slice(0, 7);
  const m2 = week[6].slice(0, 7);
  const { data: list1, reload: reloadList1 } = useApi(`${base}/qts?month=${m1}`);
  const { data: list2, reload: reloadList2 } = useApi(m2 !== m1 ? `${base}/qts?month=${m2}` : null);
  const { data, error, loading, reload } = useApi(`${base}/qts/date/${date}`);
  const [editing, setEditing] = useState(false);

  const byDate = new Map([...(list1 || []), ...(m2 !== m1 ? list2 || [] : [])].map((q) => [q.date, q]));
  const refreshAll = () => {
    reload();
    reloadList1();
    if (m2 !== m1) reloadList2();
  };

  return (
    <div className="page">
      <PageHeader
        title="큐티"
        sub="말씀을 묵상하고 서로의 은혜를 나눠요."
        actions={
          me.isAdmin && (
            <Button size="sm" icon={data?.qt ? Pencil : Plus} variant={data?.qt ? 'secondary' : 'primary'} onClick={() => setEditing(true)}>
              {data?.qt ? '본문 수정' : '본문 올리기'}
            </Button>
          )
        }
      />

      <div className="card" style={{ padding: 12 }}>
        <div className="row between mb-12" style={{ padding: '0 4px' }}>
          <IconButton icon={ChevronLeft} label="이전 주" onClick={() => setDate(addDays(date, -7))} />
          <button className="btn btn-ghost btn-sm" onClick={() => setDate(today())}>
            {parseDate(date).getFullYear()}년 {parseDate(date).getMonth() + 1}월 · 오늘
          </button>
          <IconButton icon={ChevronRight} label="다음 주" onClick={() => setDate(addDays(date, 7))} />
        </div>
        <div className="week-strip">
          {week.map((d, i) => {
            const q = byDate.get(d);
            return (
              <button key={d} className={`day-btn ${d === date ? 'active' : ''}`} onClick={() => setDate(d)}>
                <span>{WD[i]}</span>
                <b>{parseDate(d).getDate()}</b>
                <span className={`dot ${q ? (q.done ? 'done' : 'has') : ''}`} />
              </button>
            );
          })}
        </div>
      </div>

      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !data?.qt ? (
        <div className="card mt-12">
          <Empty
            icon={BookOpen}
            title={`${fmtDate(date)} 큐티가 없어요`}
            action={
              me.isAdmin && (
                <Button icon={Plus} onClick={() => setEditing(true)}>
                  본문 올리기
                </Button>
              )
            }
          >
            {me.isAdmin ? '오늘의 본문과 묵상 질문을 올려 주세요.' : '리더가 본문을 올리면 여기에서 묵상할 수 있어요.'}
          </Empty>
        </div>
      ) : (
        <QtBody key={data.qt.id} data={data} onChanged={refreshAll} />
      )}

      {editing && <QtEditor date={date} qt={data?.qt} onClose={() => setEditing(false)} onSaved={refreshAll} />}
    </div>
  );
}

function QtBody({ data, onChanged }) {
  const { base } = useCommunity();
  const { qt, mine, notes, doneCount } = data;
  const [body, setBody] = useState(mine?.body || '');
  const [shared, setShared] = useState(mine ? !!mine.shared : true);
  const [editingNote, setEditingNote] = useState(!mine);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBody(mine?.body || '');
    setShared(mine ? !!mine.shared : true);
    setEditingNote(!mine);
  }, [mine]);

  const save = async () => {
    setBusy(true);
    try {
      await api(`${base}/qts/${qt.id}/note`, { method: 'PUT', body: { body, shared } });
      toast('묵상을 완료했어요 🙏');
      onChanged();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="card mt-12">
        <span className="passage">
          <BookOpen size={15} /> {qt.passage}
        </span>
        {qt.title && (
          <h2 className="mt-8" style={{ fontSize: 21, fontWeight: 800, letterSpacing: '-0.02em' }}>
            {qt.title}
          </h2>
        )}
        {qt.body && <p className="scripture mt-12">{qt.body}</p>}
        {qt.question && (
          <div className="question mt-16">
            <span className="label-sm mb-12" style={{ color: 'var(--primary)' }}>
              묵상 질문
            </span>
            <p className="pre mt-4">{qt.question}</p>
          </div>
        )}
      </div>

      <div className="section-title">
        <h2>나의 묵상</h2>
        <span className="muted small">{doneCount}명 묵상 완료</span>
      </div>
      <div className="card">
        {editingNote ? (
          <>
            <textarea
              className="textarea"
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="오늘 말씀에서 받은 은혜, 적용할 점을 적어 보세요."
            />
            <div className="row between mt-12 wrap gap-8">
              <label className="check">
                <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />
                공동체에 나누기
              </label>
              <div className="row gap-8">
                {mine && (
                  <Button variant="ghost" onClick={() => setEditingNote(false)}>
                    취소
                  </Button>
                )}
                <Button icon={Check} loading={busy} onClick={save}>
                  묵상 완료
                </Button>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="row between">
              <span className="badge badge-green">
                <Check size={13} /> 묵상 완료
              </span>
              <div className="row">
                <IconButton icon={Pencil} label="수정" size={17} onClick={() => setEditingNote(true)} />
                <IconButton
                  icon={Trash2}
                  label="삭제"
                  size={17}
                  onClick={async () => {
                    if (!(await confirmDialog('묵상 기록을 삭제할까요?', { danger: true, okText: '삭제' }))) return;
                    await api(`${base}/qts/${qt.id}/note`, { method: 'DELETE' });
                    onChanged();
                  }}
                />
              </div>
            </div>
            {mine.body ? <p className="pre mt-8">{mine.body}</p> : <p className="muted mt-8">기록 없이 묵상을 완료했어요.</p>}
            {!mine.shared && <p className="muted small mt-8">🔒 나만 볼 수 있어요</p>}
          </>
        )}
      </div>

      <div className="section-title">
        <h2>함께 나눈 묵상 {notes.length > 0 && <span className="muted">{notes.length}</span>}</h2>
      </div>
      <div className="card">
        {notes.length ? (
          notes.map((n) => (
            <div key={n.id} className="note">
              <Avatar name={n.author} size={34} />
              <div className="grow">
                <p>
                  <b>{n.author}</b> <span className="muted small">{timeAgo(n.updated_at)}</span>
                </p>
                <p className="pre mt-4">{n.body}</p>
              </div>
            </div>
          ))
        ) : (
          <p className="muted">아직 나눈 묵상이 없어요. 첫 나눔을 남겨 보세요.</p>
        )}
      </div>
    </>
  );
}

function QtEditor({ date, qt, onClose, onSaved }) {
  const { base } = useCommunity();
  const [form, setForm] = useState({
    passage: qt?.passage || '',
    title: qt?.title || '',
    body: qt?.body || '',
    question: qt?.question || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/qts/date/${date}`, { method: 'PUT', body: form });
      toast('큐티를 올렸어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirmDialog('이 날의 큐티를 삭제할까요?', { danger: true, okText: '삭제', detail: '구성원들의 묵상 기록도 함께 삭제돼요.' }))) return;
    await api(`${base}/qts/${qt.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };
  return (
    <Modal title={`${fmtDate(date)} 큐티`} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="본문" required>
          <input className="input" value={form.passage} onChange={set('passage')} placeholder="예) 마태복음 5:13-16" required />
        </Field>
        <Field label="제목">
          <input className="input" value={form.title} onChange={set('title')} placeholder="예) 세상의 소금과 빛" />
        </Field>
        <Field label="말씀 본문">
          <textarea className="textarea" rows={6} value={form.body} onChange={set('body')} placeholder="본문 말씀을 붙여 넣어 주세요." />
        </Field>
        <Field label="묵상 질문">
          <textarea className="textarea" rows={3} value={form.question} onChange={set('question')} placeholder="예) 오늘 내가 '맛을 내야 할' 자리는 어디인가요?" />
        </Field>
        <div className="row gap-8">
          {qt && (
            <Button type="button" variant="danger-ghost" onClick={remove}>
              삭제
            </Button>
          )}
          <Button type="submit" block loading={busy}>
            저장
          </Button>
        </div>
      </form>
    </Modal>
  );
}
