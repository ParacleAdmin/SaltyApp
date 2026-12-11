import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, ImagePlus, Maximize2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { addDays, api, fmtDate, imageToDataUrl, parseDate, timeAgo, today, toDateStr, useApi } from '../../lib.js';
import { ShareTabs } from './Board.jsx';
import { Avatar, Button, Empty, ErrorBox, Field, IconButton, Loading, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const MAX_IMAGES = 10;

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
  // 관리자 and 교역자 write the 본문 and look ahead: everyone else sees 묵상 up to today.
  const writer = me.isAdmin || me.isPastor;
  const shut = (d) => !writer && d > today();

  const byDate = new Map([...(list1 || []), ...(m2 !== m1 ? list2 || [] : [])].map((q) => [q.date, q]));
  const refreshAll = () => {
    reload();
    reloadList1();
    if (m2 !== m1) reloadList2();
  };

  return (
    <div className="page">
      <PageHeader
        title="묵상"
        sub="말씀을 묵상하고 서로의 은혜를 나눠요."
        actions={
          writer && (
            <Button size="sm" icon={data?.qt ? Pencil : Plus} variant={data?.qt ? 'secondary' : 'primary'} onClick={() => setEditing(true)}>
              {data?.qt ? '본문 수정' : '본문 올리기'}
            </Button>
          )
        }
      />
      <ShareTabs />

      <div className="card" style={{ padding: 12 }}>
        <div className="row between mb-12" style={{ padding: '0 4px' }}>
          <IconButton icon={ChevronLeft} label="이전 주" onClick={() => setDate(addDays(date, -7))} />
          <button className="btn btn-ghost btn-sm" onClick={() => setDate(today())}>
            {parseDate(date).getFullYear()}년 {parseDate(date).getMonth() + 1}월 · 오늘
          </button>
          <IconButton icon={ChevronRight} label="다음 주" disabled={shut(addDays(week[0], 7))} onClick={() => setDate(addDays(date, 7))} />
        </div>
        <div className="week-strip">
          {week.map((d, i) => {
            const q = byDate.get(d);
            return (
              <button key={d} className={`day-btn ${d === date ? 'active' : ''}`} disabled={shut(d)} onClick={() => setDate(d)}>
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
            title={`${fmtDate(date)} 묵상이 없어요`}
            action={
              writer && (
                <Button icon={Plus} onClick={() => setEditing(true)}>
                  본문 올리기
                </Button>
              )
            }
          >
            {writer ? '오늘의 본문과 묵상 질문을 올려 주세요.' : '리더가 본문을 올리면 여기에서 묵상할 수 있어요.'}
          </Empty>
        </div>
      ) : (
        <QtBody key={data.qt.id} data={data} onChanged={refreshAll} />
      )}

      {editing && <QtEditor date={date} qt={data?.qt} onClose={() => setEditing(false)} onSaved={refreshAll} onMove={setDate} />}
    </div>
  );
}

function QtBody({ data, onChanged }) {
  const { base } = useCommunity();
  const { qt, mine, notes, doneCount } = data;
  const [body, setBody] = useState(mine?.body || '');
  const [prayer, setPrayer] = useState(mine?.prayer || '');
  const [shared, setShared] = useState(mine ? !!mine.shared : true);
  const [editingNote, setEditingNote] = useState(!mine);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBody(mine?.body || '');
    setPrayer(mine?.prayer || '');
    setShared(mine ? !!mine.shared : true);
    setEditingNote(!mine);
  }, [mine]);

  const save = async () => {
    setBusy(true);
    try {
      await api(`${base}/qts/${qt.id}/note`, { method: 'PUT', body: { body, prayer, shared } });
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
        {qt.images?.length > 0 && <Slides images={qt.images} />}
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
            <label className="label-sm mb-12" htmlFor="qt-note-body">
              묵상
            </label>
            <textarea
              id="qt-note-body"
              className="textarea mt-4"
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="오늘 말씀을 통해 하나님께서 내게 주시는 메시지는 무엇인가요?"
            />
            <label className="label-sm mt-12" htmlFor="qt-note-prayer">
              기도
            </label>
            <textarea
              id="qt-note-prayer"
              className="textarea mt-4"
              rows={3}
              value={prayer}
              onChange={(e) => setPrayer(e.target.value)}
              placeholder="오늘 말씀을 붙잡고 드리는 기도를 적어 보세요."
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
            {mine.body || mine.prayer ? <NoteText note={mine} /> : <p className="muted mt-8">기록 없이 묵상을 완료했어요.</p>}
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
                <NoteText note={n} />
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

const formOf = (qt) => ({ passage: qt?.passage || '', title: qt?.title || '', body: qt?.body || '', question: qt?.question || '' });

/**
 * Writing a day's 묵상. The arrows by the date step to the day before or after without closing, so
 * a week can be filled in one go; changes not yet saved are saved first, if the admin wants.
 */
function QtEditor({ date: firstDate, qt: firstQt, onClose, onSaved, onMove }) {
  const { base } = useCommunity();
  const [date, setDate] = useState(firstDate);
  const [qt, setQt] = useState(firstQt);
  const [form, setForm] = useState(formOf(firstQt));
  const [images, setImages] = useState(firstQt?.images || []);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const dirty = JSON.stringify([form, images]) !== JSON.stringify([formOf(qt), qt?.images || []]);
  /** Saves this day and stays on it (the window stays open). */
  const save = async () => {
    const saved = await api(`${base}/qts/date/${date}`, { method: 'PUT', body: { ...form, images } });
    setQt(saved);
    setForm(formOf(saved));
    setImages(saved.images || []);
    toast(`${fmtDate(date)} 묵상을 올렸어요`);
    onSaved();
  };
  /** Opens another day in this window. */
  const go = async (step) => {
    const next = addDays(date, step);
    const got = await api(`${base}/qts/date/${next}`);
    setDate(next);
    setQt(got.qt);
    setForm(formOf(got.qt));
    setImages(got.qt?.images || []);
    onMove(next);
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await save();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const move = async (step) => {
    if (dirty) {
      if (!form.passage.trim()) {
        if (!(await confirmDialog('저장하지 않은 내용이 있어요.', { okText: '버리고 넘어가기', detail: '본문을 적어야 저장할 수 있어요.' }))) return;
      } else if (!(await confirmDialog('바꾼 내용을 저장하고 넘어갈까요?', { okText: '저장하고 넘어가기' }))) return;
    }
    setMoving(true);
    setError(null);
    try {
      if (dirty && form.passage.trim()) await save();
      await go(step);
    } catch (err) {
      setError(err);
    } finally {
      setMoving(false);
    }
  };
  const stuck = moving || busy || uploading;
  const title = (
    <span className="qt-edit-day">
      <IconButton icon={ChevronLeft} label="전날" size={18} disabled={stuck} onClick={() => move(-1)} />
      <span>{fmtDate(date)} 묵상</span>
      <IconButton icon={ChevronRight} label="다음 날" size={18} disabled={stuck} onClick={() => move(1)} />
    </span>
  );
  const remove = async () => {
    if (!(await confirmDialog('이 날의 묵상을 삭제할까요?', { danger: true, okText: '삭제', detail: '구성원들이 적은 묵상·기도도 함께 삭제돼요.' }))) return;
    await api(`${base}/qts/${qt.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field
          label={`이미지 · ${images.length}장`}
          hint={`카드뉴스처럼 순서대로 넘겨 보여요. 파일을 여기로 끌어다 놓아도 되고, 파일 이름 순서(1, 2, 3 …)로 올라가요. 이미지를 끌어서 순서를 바꿀 수 있어요. ${MAX_IMAGES}장까지예요.`}
        >
          <ImagePicker images={images} onChange={setImages} busy={uploading} setBusy={setUploading} />
        </Field>
        <Field label="본문" required hint="홈 화면과 주간 달력에 보여요.">
          <input className="input" value={form.passage} onChange={set('passage')} placeholder="예) 호세아 9~11장, 베드로후서 2장" required />
        </Field>
        <Field label="제목">
          <input className="input" value={form.title} onChange={set('title')} placeholder="예) 세상의 소금과 빛" />
        </Field>
        <Field label="말씀 본문" hint="이미지에 담았다면 비워 둬도 돼요.">
          <textarea className="textarea" rows={6} value={form.body} onChange={set('body')} placeholder="본문 말씀을 붙여 넣어 주세요." />
        </Field>
        <Field label="묵상 질문" hint="이미지에 담았다면 비워 둬도 돼요.">
          <textarea
            className="textarea"
            rows={3}
            value={form.question}
            onChange={set('question')}
            placeholder="예) 오늘 내가 '맛을 내야 할' 자리는 어디인가요?"
          />
        </Field>
        <div className="row gap-8">
          {qt && (
            <Button type="button" variant="danger-ghost" onClick={remove}>
              삭제
            </Button>
          )}
          <Button type="submit" block loading={busy} disabled={uploading || moving}>
            저장
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** 묵상 and 기도 of a note, each under its name (a note from before 기도 has only its 묵상). */
function NoteText({ note }) {
  if (!note.prayer) return <p className="pre mt-4">{note.body}</p>;
  return (
    <div className="qt-note-text">
      {note.body && (
        <>
          <span className="label-sm mt-8">묵상</span>
          <p className="pre mt-4">{note.body}</p>
        </>
      )}
      <span className="label-sm mt-8">기도</span>
      <p className="pre mt-4">{note.prayer}</p>
    </div>
  );
}

/**
 * A 묵상's pictures, one at a time: swipe, or tap the left or right half (or the arrows) to turn back
 * or on. The corner button (or a tap, when there is only one) shows them on the whole screen.
 */
function Slides({ images, start = 0, full = false, onOpen }) {
  const ref = useRef(null);
  const [at, setAt] = useState(start);
  const [open, setOpen] = useState(null);
  useLayoutEffect(() => {
    if (ref.current && start) ref.current.scrollLeft = start * ref.current.clientWidth;
  }, [start]);
  const go = (i) => {
    const el = ref.current;
    if (el) el.scrollTo({ left: Math.max(0, Math.min(images.length - 1, i)) * el.clientWidth, behavior: 'smooth' });
  };
  useEffect(() => {
    if (!full) return;
    const key = (e) => {
      if (e.key === 'ArrowLeft') go(at - 1);
      if (e.key === 'ArrowRight') go(at + 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const atRef = useRef(at);
  atRef.current = at;
  // The picture on show stays on show when the size changes (rotating the phone, pinching in): the track would otherwise keep its old scroll offset and land on another one.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth) el.scrollLeft = atRef.current * el.clientWidth;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Full screen: pinch to zoom the picture, drag it while zoomed, double tap to zoom in and out.
  const [zoom, setZoom] = useState({ s: 1, x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const moved = useRef(false); // a pinch or drag just happened: the click after it is not a tap
  useEffect(() => setZoom({ s: 1, x: 0, y: 0 }), [at]);
  useEffect(() => {
    const el = ref.current;
    if (!full || !el) return;
    let start = null;
    let lastTap = 0;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const put = (z) => {
      const s = Math.min(5, Math.max(1, z.s));
      const lim = (s - 1) * 200; // how far it may be dragged
      const next = s === 1 ? { s: 1, x: 0, y: 0 } : { s, x: Math.max(-lim * 2, Math.min(lim * 2, z.x)), y: Math.max(-lim * 3, Math.min(lim * 3, z.y)) };
      zoomRef.current = next;
      setZoom(next);
    };
    const onStart = (e) => {
      moved.current = false;
      if (e.touches.length === 2) start = { d: dist(e.touches), ...zoomRef.current, two: true };
      else if (e.touches.length === 1) {
        start = { px: e.touches[0].clientX, py: e.touches[0].clientY, ...zoomRef.current, two: false };
        const now = Date.now();
        if (now - lastTap < 280) {
          put(zoomRef.current.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 });
          moved.current = true;
        }
        lastTap = now;
      }
    };
    const onMove = (e) => {
      if (!start) return;
      if (e.touches.length === 2 && start.two) {
        e.preventDefault();
        moved.current = true;
        put({ ...zoomRef.current, s: start.s * (dist(e.touches) / start.d) });
      } else if (e.touches.length === 1 && !start.two && zoomRef.current.s > 1) {
        e.preventDefault();
        moved.current = true;
        put({ s: zoomRef.current.s, x: start.x + e.touches[0].clientX - start.px, y: start.y + e.touches[0].clientY - start.py });
      }
    };
    const onEnd = (e) => {
      if (e.touches.length === 0) start = null;
      else if (e.touches.length === 1) start = { px: e.touches[0].clientX, py: e.touches[0].clientY, ...zoomRef.current, two: false };
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
    };
  }, [full]);
  const many = images.length > 1;
  const tap = (e) => {
    if (full && (moved.current || zoomRef.current.s > 1)) return; // pinching or dragging a zoomed picture does not turn the page
    if (!many) {
      if (!full) (onOpen || setOpen)(0);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    go(e.clientX < r.left + r.width / 2 ? at - 1 : at + 1);
  };
  return (
    <div className={`slides ${full ? 'slides-full' : ''} ${many ? 'slides-many' : ''} ${zoom.s > 1 ? 'slides-zoomed' : ''}`}>
      <div
        className="slides-track"
        ref={ref}
        onClick={tap}
        onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
      >
        {images.map((u, i) => (
          <div key={i} className="slide">
            <img
              src={u}
              alt={`${i + 1}번째 이미지`}
              loading={i && !full ? 'lazy' : undefined}
              draggable={false}
              style={full && i === at && zoom.s > 1 ? { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})` } : undefined}
            />
          </div>
        ))}
      </div>
      {!full && many && (
        <IconButton icon={Maximize2} label="크게 보기" className="slides-zoom" size={16} onClick={() => (onOpen || setOpen)(at)} />
      )}
      {images.length > 1 && (
        <>
          <IconButton icon={ChevronLeft} label="이전 이미지" className="slides-prev" size={18} disabled={at === 0} onClick={() => go(at - 1)} />
          <IconButton icon={ChevronRight} label="다음 이미지" className="slides-next" size={18} disabled={at >= images.length - 1} onClick={() => go(at + 1)} />
          <span className="slides-count">
            {at + 1} / {images.length}
          </span>
        </>
      )}
      {open != null && <Viewer images={images} start={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** The pictures on the whole screen; Esc or ✕ closes. */
function Viewer({ images, start, onClose }) {
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', key);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);
  return (
    <div className="img-viewer" role="dialog" aria-modal="true" aria-label="이미지 크게 보기">
      <IconButton icon={X} label="닫기" className="img-viewer-close" onClick={onClose} />
      <Slides images={images} start={start} full />
    </div>
  );
}

/**
 * Picking a 묵상's pictures, chosen or dropped from the computer: each goes up as soon as it comes,
 * in file name order (1.png, 2.png …). Arrows or dragging a picture onto another set the order.
 */
function ImagePicker({ images, onChange, busy, setBusy }) {
  const { base } = useCommunity();
  const fileRef = useRef(null);
  const [progress, setProgress] = useState('');
  const [fileOver, setFileOver] = useState(false); // files dragged over from the computer
  const [moving, setMoving] = useState(null); // the picture being dragged to another place
  const pick = (e) => {
    const all = [...e.target.files];
    e.target.value = '';
    add(all);
  };
  const add = async (list) => {
    const all = list.filter((f) => f.type.startsWith('image/')).sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
    if (!all.length) return toast('이미지 파일만 올릴 수 있어요.', 'error');
    const room = MAX_IMAGES - images.length;
    if (all.length > room) toast(`이미지는 ${MAX_IMAGES}장까지예요. 앞의 ${Math.max(room, 0)}장만 올려요.`, 'error');
    const files = all.slice(0, Math.max(room, 0));
    if (!files.length) return;
    setBusy(true);
    const out = [...images];
    try {
      for (let i = 0; i < files.length; i++) {
        setProgress(`${i + 1} / ${files.length}`);
        const image = await imageToDataUrl(files[i], 1600);
        const { url } = await api(`${base}/qts/images`, { method: 'POST', body: { image } });
        out.push(url);
        onChange([...out]);
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
      setProgress('');
    }
  };
  const move = (i, d) => {
    const n = [...images];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    onChange(n);
  };
  const moveTo = (from, to) => {
    if (from == null || from === to) return;
    const n = [...images];
    const [x] = n.splice(from, 1);
    n.splice(to, 0, x);
    onChange(n);
  };
  const hasFiles = (e) => [...e.dataTransfer.types].includes('Files');
  return (
    <div
      className={`img-picks ${fileOver ? 'file-over' : ''}`}
      onDragOver={(e) => {
        if (!hasFiles(e) || busy) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setFileOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setFileOver(false)}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        setFileOver(false);
        if (!busy) add([...e.dataTransfer.files]);
      }}
    >
      {images.map((u, i) => (
        <div
          key={u + i}
          className={`img-pick ${moving === i ? 'moving' : ''}`}
          draggable={!busy}
          onDragStart={(e) => {
            setMoving(i);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(i));
          }}
          onDragEnd={() => setMoving(null)}
          onDragOver={(e) => moving != null && e.preventDefault()}
          onDrop={(e) => {
            if (moving == null) return;
            e.preventDefault();
            moveTo(moving, i);
            setMoving(null);
          }}
        >
          <img src={u} alt={`${i + 1}번째 이미지`} />
          <span className="img-pick-no">{i + 1}</span>
          <div className="img-pick-tools">
            <IconButton icon={ArrowLeft} label="앞으로" size={14} disabled={busy || i === 0} onClick={() => move(i, -1)} type="button" />
            <IconButton icon={X} label="빼기" size={14} disabled={busy} onClick={() => onChange(images.filter((_, j) => j !== i))} type="button" />
            <IconButton icon={ArrowRight} label="뒤로" size={14} disabled={busy || i === images.length - 1} onClick={() => move(i, 1)} type="button" />
          </div>
        </div>
      ))}
      {images.length < MAX_IMAGES && (
        <button type="button" className="img-pick img-pick-add" onClick={() => fileRef.current?.click()} disabled={busy}>
          <ImagePlus size={22} />
          <span>{busy ? `올리는 중 ${progress}` : '이미지 추가'}</span>
          {!busy && <span className="img-pick-sub">또는 끌어다 놓기</span>}
        </button>
      )}
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={pick} />
    </div>
  );
}
