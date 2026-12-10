import { useState } from 'react';
import { Clock, Lock, MapPin } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { useCommunity } from './CommunityLayout.jsx';
import { api, eventWhen, fmtDuration, fromMinutes, toMinutes, useApi } from '../lib.js';
import { Badge, Button, ErrorBox, Field, Modal, confirmDialog, toast } from './ui.jsx';

export const EVENT_COLORS = ['#2b6cee', '#12a37f', '#e8890c', '#7c5cf0', '#e5484d', '#1798b5'];

const VISIBILITY = [
  ['all', '공동체 전체'],
  ['range', '선택한 범위'],
  ['private', '나만 보기'],
];
const LEGACY_LEADERS = ['leaders', '관리자 · 리더만']; // only shown for events that already have it

/** Private events belong to their author; community events are edited by admins. */
export function useCanEditEvent() {
  const { user } = useAuth();
  const { me } = useCommunity();
  return (e) => (!e.id ? true : e.private ? e.created_by === user.id : me.isAdmin);
}

export function EventBadges({ event: e }) {
  return (
    <>
      {e.leaders_only ? <Badge tone="purple">리더만</Badge> : null}
      {e.ranged ? <Badge tone="blue">선택한 범위</Badge> : null}
      {e.private ? (
        <Badge tone="gray">
          <Lock size={11} style={{ verticalAlign: -1 }} /> 나만
        </Badge>
      ) : null}
    </>
  );
}

/**
 * Add / edit form for an event, or a read-only view when the caller can't edit it.
 * `event` without an id starts a new one; pass start_time/end_time to start it as a timed event.
 */
export default function EventModal({ event, onClose, onSaved }) {
  const canEdit = useCanEditEvent()(event);
  if (!canEdit) return <EventDetail event={event} onClose={onClose} />;
  return <EventForm event={event} onClose={onClose} onSaved={onSaved} />;
}

function EventDetail({ event: e, onClose }) {
  return (
    <Modal title={e.title} onClose={onClose} small>
      <div className="col gap-8">
        <div className="row gap-8">
          <span className="dot" style={{ background: e.color || 'var(--primary)', width: 10, height: 10 }} />
          <EventBadges event={e} />
        </div>
        <p className="row gap-8">
          <Clock size={16} color="var(--text-3)" /> {eventWhen(e)}
        </p>
        {e.location && (
          <p className="row gap-8">
            <MapPin size={16} color="var(--text-3)" /> {e.location}
          </p>
        )}
        {e.memo && <p className="pre small" style={{ color: 'var(--text-2)' }}>{e.memo}</p>}
      </div>
    </Modal>
  );
}

function EventForm({ event, onClose, onSaved }) {
  const { base, me } = useCommunity();
  const [form, setForm] = useState(() => ({
    title: event.title || '',
    start_date: event.start_date,
    end_date: event.end_date || event.start_date,
    allDay: !event.start_time,
    start_time: event.start_time || '09:00',
    end_time: event.end_time || '10:00',
    location: event.location || '',
    memo: event.memo || '',
    color: event.color || EVENT_COLORS[0],
    visibility: !me.isAdmin || event.private ? 'private' : event.leaders_only ? 'leaders' : event.ranged ? 'range' : 'all',
    audience: (event.audience || []).map((a) => `${a.kind}:${a.id}`), // 'cell:1' …
  }));
  const targets = useApi(me.isAdmin && form.visibility === 'range' ? `${base}/events/targets` : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const oneDay = form.end_date === form.start_date;
  const duration = !form.allDay && oneDay ? toMinutes(form.end_time) - toMinutes(form.start_time) : null;

  /** Moving the start keeps the length of a one-day event. */
  const setStart = (e) => {
    const start = e.target.value;
    if (!start) return;
    let end = form.end_time;
    if (oneDay && duration > 0) end = fromMinutes(Math.min(toMinutes(start) + duration, 23 * 60 + 59));
    setForm({ ...form, start_time: start, end_time: end });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (form.visibility === 'range' && !form.audience.length) return setError(new Error('공유할 범위를 하나 이상 골라 주세요.'));
    if (duration !== null && duration <= 0) return setError(new Error('끝나는 시간이 시작 시간보다 늦어야 해요.'));
    setBusy(true);
    setError(null);
    const body = {
      title: form.title,
      start_date: form.start_date,
      end_date: form.end_date < form.start_date ? form.start_date : form.end_date,
      time: event.time || null,
      start_time: form.allDay ? null : form.start_time,
      end_time: form.allDay ? null : form.end_time,
      location: form.location,
      memo: form.memo,
      color: form.color,
      leaders_only: form.visibility === 'leaders',
      private: form.visibility === 'private',
      ranged: form.visibility === 'range',
      audience: form.audience.map((k) => ({ kind: k.split(':')[0], id: Number(k.split(':')[1]) })),
    };
    try {
      if (event.id) await api(`${base}/events/${event.id}`, { method: 'PATCH', body });
      else await api(`${base}/events`, { method: 'POST', body });
      toast('저장했어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await confirmDialog('일정을 삭제할까요?', { danger: true, okText: '삭제' }))) return;
    try {
      await api(`${base}/events/${event.id}`, { method: 'DELETE' });
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Modal title={event.id ? '일정 수정' : '일정 추가'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="일정 이름" required>
          <input className="input" value={form.title} onChange={set('title')} placeholder="예) 셀 모임, 찬양팀 연습" required autoFocus />
        </Field>
        <div className="grid-2">
          <Field label="시작일" required>
            <input className="input" type="date" value={form.start_date} onChange={set('start_date')} required />
          </Field>
          <Field label="종료일">
            <input className="input" type="date" value={form.end_date} min={form.start_date} onChange={set('end_date')} />
          </Field>
        </div>
        <label className="check mb-12">
          <input type="checkbox" checked={form.allDay} onChange={(e) => setForm({ ...form, allDay: e.target.checked })} />
          하루 종일
        </label>
        {!form.allDay && (
          <>
            <div className="grid-2">
              <Field label={oneDay ? '시작 시간' : '시작 시간 (첫날)'} required>
                <input className="input" type="time" step={300} value={form.start_time} onChange={setStart} required />
              </Field>
              <Field label={oneDay ? '끝나는 시간' : '끝나는 시간 (마지막 날)'} required>
                <input className="input" type="time" step={300} value={form.end_time} onChange={set('end_time')} required />
              </Field>
            </div>
            {duration !== null && (
              <p className={`small mb-12 ${duration > 0 ? 'muted' : 'text-danger'}`}>
                {duration > 0 ? `${fmtDuration(duration)} 동안` : '끝나는 시간이 시작 시간보다 늦어야 해요.'}
              </p>
            )}
          </>
        )}
        <Field label="장소">
          <input className="input" value={form.location} onChange={set('location')} placeholder="예) 본당 3층" />
        </Field>
        <Field label="메모">
          <textarea className="textarea" rows={3} value={form.memo} onChange={set('memo')} />
        </Field>
        <Field label="색상">
          <div className="color-dots">
            {EVENT_COLORS.map((c) => (
              <span
                key={c}
                role="button"
                tabIndex={0}
                aria-label={`색상 ${c}`}
                className={`color-dot ${form.color === c ? 'active' : ''}`}
                style={{ background: c }}
                onClick={() => setForm({ ...form, color: c })}
                onKeyDown={(e) => e.key === 'Enter' && setForm({ ...form, color: c })}
              />
            ))}
          </div>
        </Field>
        {me.isAdmin ? (
          <Field label="공개 범위">
            <div className="chips">
              {[...VISIBILITY, ...(event.leaders_only ? [LEGACY_LEADERS] : [])].map(([v, l]) => (
                <button
                  key={v}
                  type="button"
                  className={`chip ${form.visibility === v ? 'active' : ''}`}
                  onClick={() => setForm({ ...form, visibility: v })}
                >
                  {l}
                </button>
              ))}
            </div>
            {form.visibility === 'range' && (
              <AudiencePicker targets={targets} value={form.audience} onChange={(audience) => setForm({ ...form, audience })} />
            )}
          </Field>
        ) : (
          <p className="muted small mb-16">
            <Lock size={12} style={{ verticalAlign: -1 }} /> 나만 보는 일정이에요. 공동체 일정은 관리자가 올릴 수 있어요.
          </p>
        )}
        <div className="row gap-8">
          {event.id && (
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

/** Pick who a "선택한 범위" event is shared with: 교구, 셀, 조직도 칸, 팀 (any number; anyone in one sees it). */
function AudiencePicker({ targets, value, onChange }) {
  const { community, cellLabel } = useCommunity();
  const { data, loading, error } = targets;
  const toggle = (key) => onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  if (loading && !data) return <p className="muted small mt-8">불러오는 중…</p>;
  if (error) return <p className="muted small mt-8">범위 목록을 불러오지 못했어요.</p>;
  if (!data) return null;
  // Cells with the same name in different 교구 (1교구의 1셀, 2교구의 1셀) are told apart by their 교구.
  const groupName = new Map(data.groups.map((g) => [g.id, g.name]));
  const groupOrder = (c) => (c.group_id == null ? 1e9 : data.groups.findIndex((g) => g.id === c.group_id));
  const cells = [...data.cells]
    .sort((a, b) => groupOrder(a) - groupOrder(b))
    .map((c) => ({ ...c, name: groupName.has(c.group_id) ? `${groupName.get(c.group_id)} › ${c.name}` : c.name }));
  const sections = [
    [community.group_label || '교구', 'group', data.groups],
    [cellLabel, 'cell', cells],
    ['조직도', 'unit', data.units],
    ['팀', 'team', data.teams],
  ].filter(([, , list]) => list.length);
  return (
    <div className="audience mt-8">
      {sections.map(([label, kind, list]) => (
        <div key={kind} className="audience-sec">
          <span className="audience-label">{label}</span>
          <div className="chips">
            {list.map((t) => {
              const key = `${kind}:${t.id}`;
              return (
                <button key={key} type="button" className={`chip ${value.includes(key) ? 'active' : ''}`} onClick={() => toggle(key)} aria-pressed={value.includes(key)}>
                  {t.name}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {!sections.length && <p className="muted small">고를 수 있는 교구 · 셀 · 조직도 · 팀이 아직 없어요.</p>}
      <p className="muted small mt-8">{value.length ? `${value.length}곳에 공유해요. 그곳에 속한 사람이 이 일정을 봐요.` : '공유할 곳을 눌러 골라 주세요. 여러 곳도 괜찮아요.'}</p>
    </div>
  );
}
