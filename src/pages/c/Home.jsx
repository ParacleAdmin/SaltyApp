import { useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Cake, CalendarDays, ChevronRight, ClipboardCheck, HandHeart, MessageCircle, MessageSquareWarning, Hourglass, Newspaper, UserPlus, Users } from 'lucide-react';
import { useAuth } from '../../auth.jsx';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import JoinRequests from '../../components/JoinRequests.jsx';
import { InstallCard } from '../../components/InstallApp.jsx';
import TeamRequests from '../../components/TeamRequests.jsx';
import { appUrl, eventWhen, fmtDate, parseDate, timeAgo, useApi, weekday } from '../../lib.js';
import { Badge, ErrorBox, Loading } from '../../components/ui.jsx';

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

function greeting() {
  const h = new Date().getHours();
  if (h < 11) return '좋은 아침이에요';
  if (h < 18) return '평안한 하루 보내세요';
  return '오늘 하루도 수고 많았어요';
}

export default function Home() {
  const { user } = useAuth();
  const { base, me, counts, community, cellLabel } = useCommunity();
  const { data, error, loading, reload } = useApi(`${base}/home`);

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
      <div className="greet">
        <h1>
          {user.name}님, {greeting()}
        </h1>
        <p>{fmtDate(data?.today || new Date().toISOString().slice(0, 10), { year: true })}</p>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {data && me.plain && (
        <>
          {requestCard}
          <div className="home-grid">{qtCard}</div>
        </>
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

          <div className="quick-grid mt-12">
            <Link to={`${base}/bulletins`} className="quick">
              <Newspaper size={22} />
              주보
            </Link>
            <Link to={`${base}/prayers`} className="quick">
              <HandHeart size={22} />
              기도제목{data.openPrayers > 0 && <Badge tone="blue">{data.openPrayers}</Badge>}
            </Link>
            <Link to={`${base}/calendar`} className="quick">
              <CalendarDays size={22} />
              일정
            </Link>
            <Link to={`${base}/members`} className="quick">
              <Users size={22} />
              명부
            </Link>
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
            <h2>다가오는 일정</h2>
            <Link to={`${base}/calendar`}>달력</Link>
          </div>
          <div className="card">
            {[
              ...data.birthdays.map((b) => ({ key: `b${b.id}`, date: b.date, birthday: b })),
              ...data.events.map((e) => ({ key: `e${e.id}`, date: e.start_date, event: e })),
            ]
              .sort((a, b) => a.date.localeCompare(b.date))
              .map(({ key, date, birthday: b, event: e }) => (
                <div key={key} className="event-row">
                  <div className="date-pill">
                    <b>{parseDate(date).getDate()}</b>
                    <small>{weekday(date)}</small>
                  </div>
                  <div className="grow">
                    {b ? (
                      <>
                        <p className="strong">
                          <Cake size={15} style={{ verticalAlign: -2, color: '#c2255c' }} /> {b.name} 생일
                        </p>
                        <p className="muted">{fmtDate(b.date)}</p>
                      </>
                    ) : (
                      <>
                        <p className="strong">
                          {e.title} {e.leaders_only ? <Badge tone="purple">리더</Badge> : null}
                          {e.private ? <Badge tone="gray">나만</Badge> : null}
                        </p>
                        <p className="muted">
                          {eventWhen(e)}
                          {e.location && ` · ${e.location}`}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              ))}
            {!data.events.length && !data.birthdays.length && <p className="muted">30일 안에 예정된 일정이 없어요.</p>}
          </div>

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
