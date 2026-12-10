import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Cake, ChevronLeft, ChevronRight, ClipboardCheck, HandHeart, MessageCircle, MessageSquareWarning, Hourglass, Newspaper, UserPlus } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import JoinRequests from '../../components/JoinRequests.jsx';
import { InstallCard } from '../../components/InstallApp.jsx';
import TeamRequests from '../../components/TeamRequests.jsx';
import HomeRoutines from '../../components/HomeRoutines.jsx';
import { addDays, appUrl, eventWhen, fmtDate, parseDate, timeAgo, today, toDateStr, useApi } from '../../lib.js';
import { Badge, ErrorBox, Loading } from '../../components/ui.jsx';

const WD = ['일', '월', '화', '수', '목', '금', '토'];

/**
 * The Home 일정: a month where every 일정 is a coloured bar with its title in the day (a multi-day one is one bar across its days),
 * the cake with the 생일 count beside the date; the picked day is listed under it.
 */
const BAR_LANES = 3;
function weekLayout(week, events) {
  const first = week[0];
  const last = week[6];
  const segs = events
    .filter((e) => e.start_date <= last && e.end_date >= first)
    .map((e) => {
      const s = e.start_date < first ? 0 : week.indexOf(e.start_date);
      const t = e.end_date > last ? 6 : week.indexOf(e.end_date);
      return { e, s, t, cutL: e.start_date < first, cutR: e.end_date > last };
    })
    .sort((x, y) => y.t - y.s - (x.t - x.s) || x.s - y.s || (x.e.start_time || '').localeCompare(y.e.start_time || ''));
  const lanes = [];
  for (const g of segs) {
    let l = lanes.findIndex((used) => !used.some((d) => d >= g.s && d <= g.t));
    if (l < 0) l = lanes.push([]) - 1;
    for (let d = g.s; d <= g.t; d++) lanes[l].push(d);
    g.lane = l;
  }
  const hidden = Array(7).fill(0);
  for (const g of segs) if (g.lane >= BAR_LANES) for (let d = g.s; d <= g.t; d++) hidden[d]++;
  return { shown: segs.filter((g) => g.lane < BAR_LANES), hidden, laneCount: Math.max(2, Math.min(BAR_LANES, lanes.length)) };
}

function MiniCalendar({ base }) {
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [selected, setSelected] = useState(today());
  const first = parseDate(`${month}-01`);
  const gridStart = addDays(`${month}-01`, -first.getDay());
  const weeks = Math.ceil((first.getDay() + new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(gridStart, i));
  const { data } = useApi(`${base}/events?from=${days[0]}&to=${days[days.length - 1]}`);
  const eventsOn = (d) => (data?.events || []).filter((e) => e.start_date <= d && e.end_date >= d);
  const birthdaysOn = (d) => (data?.birthdays || []).filter((b) => b.date === d);
  const shift = (n) => {
    const d = new Date(first);
    d.setMonth(d.getMonth() + n);
    setMonth(toDateStr(d).slice(0, 7));
  };
  const selEvents = eventsOn(selected);
  const selBirthdays = birthdaysOn(selected);
  return (
    <div className="card mini-cal">
      <div className="mini-cal-head">
        <button type="button" className="mini-cal-nav" onClick={() => shift(-1)} aria-label="이전 달">
          <ChevronLeft size={18} />
        </button>
        <strong>
          {first.getFullYear()}년 {first.getMonth() + 1}월
        </strong>
        <button type="button" className="mini-cal-nav" onClick={() => shift(1)} aria-label="다음 달">
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="bar-cal">
        <div className="bar-cal-wds">
          {WD.map((w) => (
            <span key={w} className="mini-cal-wd">
              {w}
            </span>
          ))}
        </div>
        {Array.from({ length: weeks }, (_, wi) => {
          const week = days.slice(wi * 7, wi * 7 + 7);
          const { shown, hidden, laneCount } = weekLayout(week, data?.events || []);
          return (
            <div key={week[0]} className="bar-week" style={{ gridTemplateRows: `28px repeat(${laneCount}, 19px)` }}>
              {week.map((d, i) => {
                const bds = birthdaysOn(d);
                const dow = i;
                return (
                  <button
                    key={d}
                    type="button"
                    className={`bar-day ${d.slice(0, 7) !== month ? 'other' : ''} ${d === today() ? 'today' : ''} ${d === selected ? 'sel' : ''} ${dow === 0 ? 'sun' : dow === 6 ? 'sat' : ''}`}
                    style={{ gridColumn: i + 1, gridRow: `1 / span ${laneCount + 1}` }}
                    onClick={() => setSelected(d)}
                    aria-label={`${fmtDate(d)} 일정 ${eventsOn(d).length + bds.length}개`}
                  >
                    <span className="bar-day-top">
                      <span className="dn">{parseDate(d).getDate()}</span>
                      {bds.length > 0 && (
                        <span className="cal-bd" title={`생일 ${bds.length}명`}>
                          <Cake size={11} /> {bds.length}
                        </span>
                      )}
                    </span>
                    {hidden[i] > 0 && <span className="bar-more">+{hidden[i]}</span>}
                  </button>
                );
              })}
              {shown.map((g) => (
                <span
                  key={`${g.e.id}-${week[0]}`}
                  className={`bar-ev ${g.cutL ? 'cut-l' : ''} ${g.cutR ? 'cut-r' : ''}`}
                  style={{ gridColumn: `${g.s + 1} / ${g.t + 2}`, gridRow: g.lane + 2, background: g.e.color || 'var(--primary)' }}
                  title={g.e.title}
                >
                  {g.e.title}
                </span>
              ))}
            </div>
          );
        })}
      </div>
      <div className="mini-cal-list">
        <p className="mini-cal-date">{fmtDate(selected)}</p>
        {selBirthdays.length > 0 && (
          <p className="strong">
            <Cake size={15} style={{ verticalAlign: -2, color: '#c2255c' }} /> {selBirthdays.map((b) => b.name).join(', ')} 생일
          </p>
        )}
        {selEvents.map((e) => (
          <div key={e.id} className="mini-cal-ev">
            <span className="dot" style={{ background: e.color || 'var(--primary)' }} />
            <div className="grow">
              <p className="strong">
                {e.title} {e.leaders_only ? <Badge tone="purple">리더</Badge> : null}
                {e.private ? <Badge tone="gray">나만</Badge> : null}
              </p>
              <p className="muted">
                {eventWhen(e, { dates: false })}
                {e.location && ` · ${e.location}`}
              </p>
            </div>
          </div>
        ))}
        {!selEvents.length && !selBirthdays.length && <p className="muted">일정이 없어요.</p>}
      </div>
    </div>
  );
}

/** One line: the text shrinks (down to `min` px) until it fits its box, and is cut with … only below that. */
function FitLine({ children, max = 19, min = 13, className = '', bold }) {
  const ref = useRef(null);
  const [size, setSize] = useState(max);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const fit = () => {
      let s = max;
      el.style.fontSize = `${s}px`;
      while (el.scrollWidth > el.clientWidth && s > min) {
        s -= 1;
        el.style.fontSize = `${s}px`;
      }
      setSize(s);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children, max, min]);
  return (
    <p
      ref={ref}
      className={className}
      style={{ fontSize: size, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: bold ? 700 : undefined }}
    >
      {children}
    </p>
  );
}

export default function Home() {
  const { base, me, counts, community, cellLabel } = useCommunity();
  const { data, error, loading, reload } = useApi(me.plain ? null : `${base}/home`); // 준회원: nothing to load

  if (loading && !data) return <Loading />;

  // The 교구/셀 I asked for, while it waits for approval.
  const requestCard = (
    me.request && (
    <div className="card mb-12 row gap-12">
      <div className="choice-icon">
        <Hourglass size={20} />
      </div>
      <div className="grow">
        <p className="strong">
          {me.request.cell_name
            ? `${me.request.leader_name ? `${me.request.leader_name} ${cellLabel}장 · ` : ''}${me.request.cell_name}`
            : me.request.group_name}{' '}
          참여 승인을 기다리고 있어요
        </p>
        <p className="muted">리더가 승인하면 {cellLabel} 글과 기도제목을 함께 볼 수 있어요.</p>
      </div>
    </div>
    )
  );

  // 오늘의 묵상, on its own for 그냥 참여하기 and inside the grid for everyone else.
  const qtCard = data && (
      <Link to={`${base}/qt`} className={`card card-link qt-hero ${data.qt?.image ? 'has-img' : ''}`}>
        {data.qt?.image && <img className="qt-hero-img" src={data.qt.image} alt="" />}
        <span className="label-sm">
          <BookOpen size={15} /> 오늘의 묵상
        </span>
        {data.qt ? (
          <>
            <FitLine className="strong mt-8">{data.qt.title || data.qt.passage}</FitLine>
            {data.qt.title && data.qt.title.trim() !== data.qt.passage?.trim() && (
              <FitLine className="muted mt-4" max={15} min={12}>
                {data.qt.passage}
              </FitLine>
            )}
            <div className="mt-12">
              <span className="badge" style={{ background: 'rgba(255,255,255,0.2)', color: '#fff' }}>
                {data.qt.done ? '✓ 묵상 완료' : '묵상하러 가기 →'}
              </span>
            </div>
          </>
        ) : (
          <p className="mt-8" style={{ fontSize: 17, fontWeight: 700 }}>
            {me.isAdmin || me.isPastor ? '오늘의 묵상 본문을 올려 주세요 →' : '아직 오늘의 묵상이 올라오지 않았어요'}
          </p>
        )}
      </Link>
  );
  return (
    <div className="page">
      <ErrorBox error={error} onRetry={reload} />
      {me.plain && (
        <div className="card waiting-card">
          <div className="choice-icon">
            <Hourglass size={22} />
          </div>
          <h2>가입 승인을 기다리고 있어요</h2>
          {me.request && (
            <p className="strong">
              {me.request.cell_name
                ? `${me.request.leader_name ? `${me.request.leader_name} ${cellLabel}장 · ` : ''}${me.request.cell_name}`
                : me.request.group_name}{' '}
              참여를 신청했어요
            </p>
          )}
          <p className="muted">
            가입은 끝났고, 관리자나 {cellLabel}장이 소속을 정해 주면 모든 화면을 볼 수 있어요.
            <br />
            오래 걸리면 관리자나 {cellLabel}장에게 문의해 주세요.
          </p>
        </div>
      )}
      {data && !me.plain && (
        <>
          {me.isAdmin && counts.members <= 1 && (
            <Link to={`${base}/members`} className="card card-link card-notice mb-12" style={{ display: 'block' }}>
              <div className="row gap-12">
                <div className="choice-icon">
                  <UserPlus size={20} />
                </div>
                <div className="grow">
                  <p className="strong">명부부터 채워 볼까요?</p>
                  <p className="muted">구성원을 등록하면 출석체크를 시작할 수 있어요.</p>
                </div>
                <ChevronRight size={18} color="var(--text-3)" />
              </div>
            </Link>
          )}

          {(me.isAdmin || me.isPastor) && counts.prayers_pending > 0 && (
            <Link to={`${base}/prayers`} className="card card-link card-notice mb-12" style={{ display: 'block' }}>
              <div className="row gap-12">
                <div className="choice-icon">
                  <HandHeart size={20} />
                </div>
                <div className="grow">
                  <p className="strong">승인을 기다리는 기도제목이 {counts.prayers_pending}건 있어요</p>
                  <p className="muted">공동체 전체로 올라온 기도제목이에요. 눌러서 승인해 주세요.</p>
                </div>
                <ChevronRight size={18} color="var(--text-3)" />
              </div>
            </Link>
          )}

          {me.isAdmin && counts.reports > 0 && (
            <Link to={`${base}/settings#reports`} className="card card-link card-notice mb-12" style={{ display: 'block' }}>
              <div className="row gap-12">
                <div className="choice-icon">
                  <MessageSquareWarning size={20} />
                </div>
                <div className="grow">
                  <p className="strong">새 문제 알림이 {counts.reports}건 있어요</p>
                  <p className="muted">구성원이 앱을 쓰다 겪은 문제예요. 눌러서 확인해 주세요.</p>
                </div>
                <ChevronRight size={18} color="var(--text-3)" />
              </div>
            </Link>
          )}

          <InstallCard />
          <JoinRequests />
          <TeamRequests />
          {requestCard}
          <HomeRoutines />
          <div className="home-grid">
            {qtCard}

            {data.lastService ? (
              <Link to={`${base}/attendance/${data.lastService.id}`} className="card card-link">
                <span className="label-sm">
                  <ClipboardCheck size={15} /> 최근 예배 출석
                </span>
                <div className="row gap-12 mt-8" style={{ alignItems: 'flex-end' }}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <p className="strong" style={{ fontSize: 17 }}>
                      {data.lastService.title}
                    </p>
                    <p className="muted">{fmtDate(data.lastService.date)}</p>
                  </div>
                  <div className="row gap-12" style={{ flexShrink: 0 }}>
                    <div>
                      <div className="kpi-label">출석</div>
                      <div className="kpi-value">
                        {data.lastService.attended || 0}
                        <small>명</small>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-label">새 얼굴</div>
                      <div className="kpi-value">
                        {data.lastService.guests || 0}
                        <small>명</small>
                      </div>
                    </div>
                    <div>
                      <div className="kpi-label">명부</div>
                      <div className="kpi-value">
                        {counts.members}
                        <small>명</small>
                      </div>
                    </div>
                  </div>
                </div>
              </Link>
            ) : (
              <Link to={`${base}/attendance`} className="card card-link">
                <span className="label-sm">
                  <ClipboardCheck size={15} /> 출석
                </span>
                <p className="strong mt-8" style={{ fontSize: 17 }}>
                  {me.isAdmin || me.isLeader ? '첫 예배를 만들고 출석을 체크해 보세요' : '내 출석 기록 보기'}
                </p>
                <p className="muted mt-4">예배당의 QR 코드를 찍으면 직접 출석할 수도 있어요.</p>
              </Link>
            )}
          </div>

          {data.bulletin && (
            <>
              <div className="section-title">
                <h2>이번 주 주보</h2>
                <Link to={`${base}/bulletins`}>전체</Link>
              </div>
              <a href={appUrl(`/b/${data.bulletin.slug}`)} target="_blank" rel="noreferrer" className="card card-link row gap-12">
                <div className="choice-icon">
                  <Newspaper size={20} />
                </div>
                <div className="grow">
                  <p className="strong">{data.bulletin.title}</p>
                  <p className="muted">{fmtDate(data.bulletin.date)}</p>
                </div>
                <ChevronRight size={18} color="var(--text-3)" />
              </a>
            </>
          )}

          <div className="section-title">
            <h2>일정</h2>
            <Link to={`${base}/calendar`}>달력</Link>
          </div>
          <MiniCalendar base={base} />

          <div className="section-title">
            <h2>최근 나눔</h2>
            <Link to={`${base}/board`}>더보기</Link>
          </div>
          <div className="list">
            {data.posts.map((p) => (
              <Link key={p.id} to={`${base}/board`} className="list-item">
                <MessageCircle size={18} color="var(--text-3)" />
                <div className="grow">
                  <div className="ellipsis">{p.body}</div>
                  <div className="list-sub">
                    {p.author} · {timeAgo(p.created_at)}
                  </div>
                </div>
              </Link>
            ))}
            {!data.posts.length && (
              <Link to={`${base}/board`} className="list-item muted">
                {community.name}의 첫 나눔을 남겨 보세요.
              </Link>
            )}
          </div>
        </>
      )}
    </div>
  );
}
