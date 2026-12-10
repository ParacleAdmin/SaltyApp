import { Sparkles } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { useCommunity } from './CommunityLayout.jsx';
import { addDays, parseDate, today, useApi } from '../lib.js';

/** 시간대별 인사: 아침·점심·오후·저녁·밤. */
function timeGreeting(hour) {
  if (hour >= 5 && hour < 11) return { hello: '좋은 아침이에요', icon: '🌅' };
  if (hour >= 11 && hour < 14) return { hello: '점심 맛있게 드셨나요', icon: '☀️' };
  if (hour >= 14 && hour < 18) return { hello: '활기찬 오후예요', icon: '🌤️' };
  if (hour >= 18 && hour < 22) return { hello: '오늘 하루도 수고했어요', icon: '🌆' };
  return { hello: '편안한 밤이에요', icon: '🌙' };
}

/** 루틴 이름에서 알아낸 가벼운 제안. */
const TIPS = [
  [/일어나|기상|새벽|아침/, '아침에 조금 일찍 일어나 보는 건 어떨까요?'],
  [/운동|걷기|산책|러닝|조깅|헬스|스트레칭/, '오늘은 가볍게 10분만 몸을 움직여 볼까요?'],
  [/말씀|성경|큐티|묵상/, '짧게 한 구절만 읽어도 하루가 달라져요.'],
  [/기도/, '잠깐 눈을 감고 감사한 것 하나로 기도를 시작해 봐요.'],
  [/일기|감사/, '오늘 감사했던 일 한 줄만 적어 볼까요?'],
  [/독서|책|읽기/, '딱 다섯 쪽만 읽어 보는 건 어때요?'],
  [/물|수분/, '지금 물 한 잔 마시고 시작해 봐요.'],
  [/암송/, '한 절만 소리 내어 외워 봐요.'],
];
const tipFor = (name) => TIPS.find(([re]) => re.test(name))?.[1] || '작게라도 오늘 다시 시작해 봐요.';

/** 루틴 기록으로 만든 한마디 (없으면 null). `rs` are my routines with the last 7 days of checks. */
function routineLine(rs, now) {
  if (!rs?.length) return null;
  const wd = parseDate(now).getDay();
  const dueToday = rs.filter((r) => r.days.includes(wd));
  if (dueToday.length && dueToday.every((r) => r.done.includes(now))) return '오늘 루틴을 모두 마쳤어요. 정말 잘했어요! 🎉';
  // This week's check-in rate per routine (days before it was made don't count).
  const week = rs
    .map((r) => {
      const from = r.created_at ? r.created_at.slice(0, 10) : addDays(now, -6);
      let planned = 0;
      for (let i = 0; i < 7; i++) {
        const d = addDays(now, -i);
        if (d >= from && r.days.includes(parseDate(d).getDay())) planned++;
      }
      return { r, planned, done: r.done.length };
    })
    .filter((x) => x.planned >= 3);
  const slipping = week.filter((x) => x.done / x.planned < 0.5 && x.r.days.includes(wd) && !x.r.done.includes(now)).sort((a, b) => a.done / a.planned - b.done / b.planned)[0];
  if (slipping) return `'${slipping.r.name}' 루틴을 이번 주에 ${slipping.planned}번 중 ${slipping.done}번 했어요. ${tipFor(slipping.r.name)}`;
  const streak = dueToday.filter((r) => r.streak >= 3 && !r.done.includes(now)).sort((a, b) => b.streak - a.streak)[0];
  if (streak) return `'${streak.name}' ${streak.streak}일 연속 중이에요. 오늘도 이어 가 볼까요?`;
  const hot = rs.filter((r) => r.streak >= 3).sort((a, b) => b.streak - a.streak)[0];
  if (hot) return `'${hot.name}' ${hot.streak}일째 이어 가고 있어요. 멋져요! 🔥`;
  return null;
}

/** 교회 기록(출석·생일·가입)으로 만든 한마디 (없으면 null). */
function churchLine(f, now, communityName) {
  if (!f) return null;
  if (f.birthdayToday) return '생일 진심으로 축하해요! 🎂 오늘 하루 복된 날 되세요.';
  if (f.joinedDays !== null && f.joinedDays <= 7) return `${communityName}에 오신 걸 환영해요. 천천히 둘러봐 주세요.`;
  if (f.linked && f.lastAttended) {
    const gap = Math.round((Date.parse(now) - Date.parse(f.lastAttended)) / 86400000);
    if (gap >= 21) return '오랜만에 오셨네요. 다시 뵙게 되어 정말 반가워요!';
    if (f.attended28 >= 4) return '이번 달 예배를 한 번도 빠지지 않고 함께했어요. 감사해요.';
  }
  return null;
}

/** 홈's left card: a greeting that follows the time of day and what the app knows about me. */
export default function HomeWelcome({ facts }) {
  const { base, community } = useCommunity();
  const { user } = useAuth();
  const now = today();
  const { data } = useApi(`${base}/routines?from=${addDays(now, -6)}&to=${now}`);
  const hour = new Date().getHours();
  const t = timeGreeting(hour);
  const lines = [churchLine(facts, now, community.name), routineLine(data?.routines, now)].filter(Boolean);

  return (
    <div className="card welcome-card">
      <span className="label-sm">
        <Sparkles size={15} /> 안내
      </span>
      <h2 className="welcome-title">
        {t.icon} {user?.name}님, {t.hello}
      </h2>
      {lines.length ? (
        lines.map((l) => (
          <p key={l} className="welcome-text">
            {l}
          </p>
        ))
      ) : (
        <p className="muted welcome-text">{community.name}에 함께해 주셔서 감사해요.</p>
      )}
    </div>
  );
}
