import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChartColumn, ChevronRight, ClipboardCheck, Plus, QrCode, Settings, Table2 } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, ATTENDED, fmtDate, parseDate, pct, STATUS, statusLabel, today, useApi, weekday } from '../../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, Loading, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

export default function Attendance() {
  const { me } = useCommunity();
  return me.isAdmin || me.isLeader ? <ServiceList /> : <MyAttendance />;
}

function ServiceList() {
  const { base, me, cellLabel, counts } = useCommunity();
  const { data, error, loading, reload } = useApi(`${base}/services?limit=60`);
  // 최근 예배 출석: the newest service that has already taken place (the list comes newest first).
  const last = (data || []).find((s) => s.date <= today());
  const [creating, setCreating] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="page">
      <PageHeader
        title="출석"
        sub={me.isAdmin ? '예배를 만들고 이름을 눌러 출석을 체크하세요.' : '담당 셀 구성원의 출석을 체크할 수 있어요.'}
        actions={
          <>
            <Link to={`${base}/attendance/stats`} className="btn btn-secondary btn-sm">
              <ChartColumn size={15} /> 통계
            </Link>
            <Link to={`${base}/attendance/sheet`} className="btn btn-secondary btn-sm">
              <Table2 size={15} /> 출석 시트
            </Link>
            {me.isAdmin && (
              <Button size="sm" variant="secondary" icon={Settings} onClick={() => setSettingsOpen(true)}>
                예배 설정
              </Button>
            )}
          </>
        }
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && !data.length ? (
        <Empty
          icon={ClipboardCheck}
          title="아직 예배가 없어요"
          action={
            me.isAdmin && (
              <Button icon={Plus} onClick={() => setCreating(true)}>
                첫 예배 만들기
              </Button>
            )
          }
        >
          예배를 만들면 출석부가 생겨요. 매주 드리는 예배는 '매주 반복'으로 한 번만 만들어 두면 그날마다 자동으로 생겨요.
        </Empty>
      ) : (
        <>
        {last && (
          <Link to={`${base}/attendance/${last.id}`} className="card card-link mb-12">
            <span className="label-sm">
              <ClipboardCheck size={15} /> 최근 예배 출석
            </span>
            <div className="row gap-12 mt-8" style={{ alignItems: 'flex-end' }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <p className="strong" style={{ fontSize: 17 }}>
                  {last.title}
                </p>
                <p className="muted">{fmtDate(last.date)}</p>
              </div>
              <div className="row gap-12" style={{ flexShrink: 0 }}>
                <div>
                  <div className="kpi-label">출석</div>
                  <div className="kpi-value">
                    {(last.present || 0) + (last.both || 0) + (last.late || 0) + (last.online || 0)}
                    <small>명</small>
                  </div>
                </div>
                <div>
                  <div className="kpi-label">새 얼굴</div>
                  <div className="kpi-value">
                    {last.guests || 0}
                    <small>명</small>
                  </div>
                </div>
                <div>
                  <div className="kpi-label">명부</div>
                  <div className="kpi-value">
                    {last.roster ?? counts.members}
                    <small>명</small>
                  </div>
                </div>
              </div>
            </div>
          </Link>
        )}
        <div className="list">
          {data?.map((s) => {
            const attended = (s.present || 0) + (s.both || 0) + (s.late || 0) + (s.online || 0);
            const meet = (s.both || 0) + (s.cell || 0);
            return (
              <Link key={s.id} to={`${base}/attendance/${s.id}`} className="list-item service-card">
                <div className="service-date">
                  <b>{parseDate(s.date).getDate()}</b>
                  <small>
                    {parseDate(s.date).getMonth() + 1}월 · {weekday(s.date)}
                  </small>
                </div>
                <div className="grow">
                  <div className="list-title">
                    {s.title} {s.date === today() && <Badge tone="blue">오늘</Badge>}
                  </div>
                  <div className="stat-chips">
                    <span className="stat-chip">
                      <span className="dot" style={{ background: STATUS.present.color }} />
                      출석 {attended}
                    </span>
                    {meet > 0 && (
                      <span className="stat-chip">
                        <span className="dot" style={{ background: STATUS.cell.color }} />
                        {cellLabel} 모임 {meet}
                      </span>
                    )}
                    {s.absent > 0 && (
                      <span className="stat-chip">
                        <span className="dot" style={{ background: STATUS.absent.color }} />
                        결석 {s.absent}
                      </span>
                    )}
                    {s.guests > 0 && <span className="stat-chip">새 얼굴 {s.guests}</span>}
                    {s.time && <span className="stat-chip muted">{s.time}</span>}
                  </div>
                </div>
                <ChevronRight size={18} color="var(--text-3)" />
              </Link>
            );
          })}
        </div>
        </>
      )}
      {settingsOpen && <Repeats
          onClose={() => setSettingsOpen(false)}
          onChanged={reload}
          onCreate={() => {
            setSettingsOpen(false);
            setCreating(true);
          }}
        />}
      {creating && <ServiceModal onClose={() => setCreating(false)} onSaved={() => (reload(), window.dispatchEvent(new Event('repeats-changed')))} />}
    </div>
  );
}

const DEFAULT_TEMPLATES = [
  { title: '주일 예배', time: '11:00', day: 0 },
  { title: '수요 예배', time: '19:30', day: 3 },
  { title: '금요 기도회', time: '21:00', day: 5 },
  { title: '셀 모임', time: '' },
];
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const dayOf = (dateStr) => parseDate(dateStr).getDay();
/** '03' → '일 · 수' */
const daysText = (weekdays) => [...String(weekdays)].map((d) => WEEKDAYS[d]).join(' · ');

/** 일 … 토 to pick from; `value` is a Set of 0–6. */
function WeekdayPicker({ value, onChange }) {
  const toggle = (d) => {
    const n = new Set(value);
    n.has(d) ? n.delete(d) : n.add(d);
    onChange(n);
  };
  return (
    <div className="chips wrap">
      {WEEKDAYS.map((w, d) => (
        <button type="button" key={w} className={`chip ${value.has(d) ? 'active' : ''}`} onClick={() => toggle(d)} aria-pressed={value.has(d)}>
          {w}
        </button>
      ))}
    </div>
  );
}

/** 예배 설정 (관리자): the weekly 반복 예배 rules, with when each makes its next service. */
function Repeats({ onClose, onChanged, onCreate }) {
  const { base } = useCommunity();
  const { data, reload } = useApi(`${base}/service-repeats`);
  const [editing, setEditing] = useState(null);
  useEffect(() => {
    window.addEventListener('repeats-changed', reload);
    return () => window.removeEventListener('repeats-changed', reload);
  }, [reload]);
  const stop = async (r) => {
    if (
      !(await confirmDialog(`'${r.title}' 반복을 멈출까요?`, {
        okText: '반복 멈추기',
        detail: '앞으로 자동으로 생기지 않아요. 이미 만든 예배와 출석 기록은 그대로 남아요.',
      }))
    )
      return;
    await api(`${base}/service-repeats/${r.id}`, { method: 'DELETE' });
    toast('반복을 멈췄어요');
    reload();
    onChanged?.();
  };
  return (
    <Modal
      title="예배 설정"
      onClose={onClose}
      actions={
        <Button size="sm" icon={Plus} onClick={onCreate}>
          예배 만들기
        </Button>
      }
    >
      <p className="strong">반복 예배</p>
      <p className="muted small mt-4">고른 요일이 되면 그날 예배가 자동으로 생겨요.</p>
      {!data ? (
        <Loading />
      ) : !data.length ? (
        <p className="muted mt-12">반복하는 예배가 없어요. '예배 만들기'에서 '매주 반복'을 켜면 여기서 관리할 수 있어요.</p>
      ) : (
        <div className="mt-8">
          {data.map((r) => (
            <div key={r.id} className="row between gap-8 wrap" style={{ padding: '10px 0', borderTop: '1px solid var(--line-2)' }}>
              <div className="grow">
                <p className="strong">{r.title}</p>
                <p className="muted small">
                  매주 {daysText(r.weekdays)}
                  {r.time ? ` · ${r.time}` : ''}
                  {r.next_date ? ` · 다음 ${fmtDate(r.next_date)}` : ''}
                </p>
              </div>
              <div className="row gap-8">
                <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>
                  수정
                </Button>
                <Button size="sm" variant="ghost" onClick={() => stop(r)}>
                  멈추기
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <RepeatModal repeat={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </Modal>
  );
}

function RepeatModal({ repeat, onClose, onSaved }) {
  const { base } = useCommunity();
  const [form, setForm] = useState({
    title: repeat.title,
    time: repeat.time || '',
    memo: repeat.memo || '',
  });
  const [days, setDays] = useState(() => new Set([...repeat.weekdays].map(Number)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/service-repeats/${repeat.id}`, {
        method: 'PATCH',
        body: { ...form, weekdays: [...days] },
      });
      toast('저장했어요. 다음 예배부터 적용돼요.');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Modal title="반복 예배 수정" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <Field label="예배 이름" required>
          <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={40} />
        </Field>
        <Field label="반복 요일" required>
          <WeekdayPicker value={days} onChange={setDays} />
        </Field>
        <Field label="시작 시간">
          <input className="input" type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
        </Field>
        <Field label="메모">
          <input className="input" value={form.memo} onChange={(e) => setForm({ ...form, memo: e.target.value })} />
        </Field>
        <p className="muted small mb-12">이미 만들어진 예배는 바뀌지 않아요.</p>
        <Button type="submit" block size="lg" loading={busy} disabled={!days.size}>
          저장
        </Button>
      </form>
    </Modal>
  );
}

/** How many services a weekly rule starting on `start` makes before today (the server fills at most 400 days back). */
function pastServiceCount(start, days) {
  const end = parseDate(today());
  const from = parseDate(start);
  const oldest = new Date(end);
  oldest.setDate(oldest.getDate() - 400);
  let n = 0;
  for (const d = from < oldest ? oldest : from; d < end; d.setDate(d.getDate() + 1)) if (days.has(d.getDay())) n++;
  return n;
}

export function ServiceModal({ onClose, service, onSaved }) {
  const { base } = useCommunity();
  const navigate = useNavigate();
  const { data: templates } = useApi(service ? null : `${base}/services/templates`);
  const [form, setForm] = useState({
    title: service?.title || '주일 예배',
    date: service?.date || today(),
    time: service?.time || '11:00',
    memo: service?.memo || '',
  });
  // 반복: a weekly rule instead of one service.
  const [repeat, setRepeat] = useState(false);
  const [days, setDays] = useState(() => new Set([0]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const tpl = [...(templates || []), ...DEFAULT_TEMPLATES].filter((t, i, arr) => arr.findIndex((x) => x.title === t.title) === i).slice(0, 6);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (service) {
        const s = await api(`${base}/services/${service.id}`, { method: 'PATCH', body: form });
        onSaved?.(s);
        onClose();
      } else {
        if (repeat) {
          const past = pastServiceCount(form.date, days);
          if (
            past &&
            !(await confirmDialog(`지난 예배 ${past}개가 한꺼번에 만들어져요`, {
              okText: '만들기',
              detail: `시작 날짜(${fmtDate(form.date)})부터 어제까지 고른 요일마다 예배가 생겨요. 지난 출석을 기록하려는 게 아니면 시작 날짜를 오늘 이후로 바꿔 주세요.`,
            }))
          ) {
            setBusy(false);
            return;
          }
          const r = await api(`${base}/services`, {
            method: 'POST',
            body: { ...form, weekdays: [...days] },
          });
          onSaved?.();
          if (r.service) return navigate(`${base}/attendance/${r.service.id}`);
          toast(`매주 ${daysText(r.repeat.weekdays)} 반복을 저장했어요. ${fmtDate(r.repeat.next_date)}에 첫 예배가 생겨요.`);
          return onClose();
        }
        const s = await api(`${base}/services`, { method: 'POST', body: form });
        navigate(`${base}/attendance/${s.id}`);
      }
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <Modal title={service ? '예배 정보 수정' : '예배 만들기'} onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        {!service && (
          <Field label="자주 쓰는 예배">
            <div className="chips wrap">
              {tpl.map((t) => (
                <button
                  type="button"
                  key={t.title}
                  className={`chip ${form.title === t.title ? 'active' : ''}`}
                  onClick={() => {
                    setForm({ ...form, title: t.title, time: t.time || '' });
                    setDays(new Set([t.day ?? dayOf(form.date)]));
                  }}
                >
                  {t.title}
                </button>
              ))}
            </div>
          </Field>
        )}
        <Field label="예배 이름" required>
          <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={40} />
        </Field>
        {!service && (
          <Field label="반복">
            <div className="segmented seg-full" role="radiogroup" aria-label="반복">
              {[
                [false, '한 번만'],
                [true, '매주 반복'],
              ].map(([v, label]) => (
                <button
                  key={label}
                  type="button"
                  role="radio"
                  aria-checked={repeat === v}
                  className={repeat === v ? 'active' : ''}
                  onClick={() => {
                    setRepeat(v);
                    if (v) setDays(new Set([DEFAULT_TEMPLATES.find((t) => t.title === form.title)?.day ?? dayOf(form.date)]));
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>
        )}
        {repeat && (
          <Field label="반복 요일" required hint="고른 요일이 되면 그날 예배가 자동으로 생겨요.">
            <WeekdayPicker value={days} onChange={setDays} />
          </Field>
        )}
        <div className="grid-2">
          <Field label={repeat ? '시작 날짜' : '날짜'} required>
            <input className="input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />
          </Field>
          <Field label="시작 시간">
            <input className="input" type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
          </Field>
        </div>
        <Field label="메모">
          <input className="input" value={form.memo} onChange={(e) => setForm({ ...form, memo: e.target.value })} placeholder="예) 연합 예배, 장소 변경" />
        </Field>
        <Button type="submit" block size="lg" loading={busy} disabled={repeat && !days.size}>
          {service ? '저장' : repeat ? '반복 예배 저장하기' : '만들고 출석 체크하기'}
        </Button>
      </form>
    </Modal>
  );
}

function MyAttendance() {
  const { base, cellLabel } = useCommunity();
  const { data, error, loading } = useApi(`${base}/my-attendance`);
  if (loading && !data) return <Loading />;
  const items = data?.items || [];
  const counted = items.filter((i) => i.status);
  const rate = counted.length ? counted.filter((i) => ATTENDED.has(i.status)).length / items.length : null;
  return (
    <div className="page">
      <PageHeader title="내 출석" sub="최근 예배 출석 기록이에요." />
      <ErrorBox error={error} />
      <div className="card mb-12 row gap-12">
        <div className="choice-icon">
          <QrCode size={20} />
        </div>
        <p className="grow">예배당에 있는 QR 코드를 휴대폰 카메라로 찍으면 바로 출석할 수 있어요.</p>
      </div>
      {data && !data.linked ? (
        <Empty icon={ClipboardCheck} title="명부와 연결되지 않았어요">
          관리자에게 내 계정을 명부와 연결해 달라고 요청해 주세요.
        </Empty>
      ) : (
        <>
          <div className="kpis mb-12">
            <div className="kpi">
              <div className="kpi-label">출석률</div>
              <div className="kpi-value">{pct(rate)}</div>
            </div>
            <div className="kpi">
              <div className="kpi-label">출석</div>
              <div className="kpi-value">
                {items.filter((i) => ATTENDED.has(i.status)).length}
                <small>회</small>
              </div>
            </div>
            <div className="kpi">
              <div className="kpi-label">예배</div>
              <div className="kpi-value">
                {items.length}
                <small>회</small>
              </div>
            </div>
          </div>
          <div className="list">
            {items.map((i) => (
              <div key={i.id} className="list-item">
                <div className="grow">
                  <div className="list-title">{i.title}</div>
                  <div className="list-sub">{fmtDate(i.date)}</div>
                </div>
                {i.status ? (
                  <span className="badge" style={{ background: STATUS[i.status].color, color: '#fff' }}>
                    {statusLabel(i.status, cellLabel)}
                  </span>
                ) : (
                  <Badge>기록 없음</Badge>
                )}
              </div>
            ))}
            {!items.length && <div className="list-item muted">아직 출석 기록이 없어요.</div>}
          </div>
        </>
      )}
    </div>
  );
}
