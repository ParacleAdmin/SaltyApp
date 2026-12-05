import { Link } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  HandHeart,
  Newspaper,
  QrCode,
  Users,
  Wallet,
  ChartColumn,
} from 'lucide-react';
import { APP_NAME, Logo } from '../components/ui.jsx';
import { IS_DEMO } from '../lib.js';

const FEATURES = [
  { icon: Users, title: '명부 · 셀 관리', body: '구성원을 셀(반)별로 정리하고, 엑셀에서 저장한 CSV로 한 번에 가져와요. 앱을 쓰지 않는 아이들도 이름만으로 관리할 수 있어요.' },
  { icon: ClipboardCheck, title: '이름만 눌러 출석', body: '예배를 만들고 이름 카드를 누르면 출석. 길게 누르면 지각·온라인·셀 모임만·결석을 고를 수 있어요.' },
  { icon: QrCode, title: 'QR 셀프 체크인', body: '예배당 입구에 QR을 띄워 두면 구성원이 직접 찍고 출석이 기록돼요. 시작 10분 뒤부터는 지각으로 남아요.' },
  { icon: ChartColumn, title: '출석 통계', body: '기간별 평균 출석률, 예배별 추이, 연속 결석자와 성실 출석자를 자동으로 보여줘요.' },
  { icon: Newspaper, title: '모바일 주보', body: '말씀·예배 순서·찬양 콘티·광고 블록을 조립해 발행하고, 링크와 QR로 바로 나눠요. 지난주 주보 복사도 한 번에.' },
  { icon: BookOpen, title: '큐티 나눔', body: '리더가 오늘의 본문을 올리면 구성원이 묵상을 적고 서로의 나눔을 읽어요.' },
  { icon: HandHeart, title: '기도제목', body: '공동체 전체, 우리 셀, 셀 리더만, 사역자만 — 공개 범위를 고르고 익명으로도 나눌 수 있어요.' },
  { icon: CalendarDays, title: '연간 일정', body: '수련회·행사 일정과 구성원 생일을 한 달력에서. 리더만 보는 일정도 따로 둘 수 있어요.' },
  { icon: Wallet, title: '재정 · 예산', body: '수입과 지출을 영수증 사진과 함께 기록하고, 예산별 사용률을 한눈에 확인해요.' },
];

export default function Landing() {
  return (
    <div className="landing">
      <nav className="landing-nav">
        <Logo />
        <div className="row gap-8">
          <Link to="/login" className="btn btn-ghost btn-sm">
            로그인
          </Link>
          <Link to="/signup" className="btn btn-primary btn-sm">
            무료로 시작하기
          </Link>
        </div>
      </nav>

      <section className="landing-hero">
        <div>
          <span className="eyebrow">교회 교육부 · 청년부 · 셀 공동체를 위한 앱</span>
          <h1>
            출석부터 주보까지,
            <br />
            <em>공동체 운영을 한 곳에서</em>
          </h1>
          <p className="lead">
            매주 엑셀 출석부를 복사하고, 단톡방에 주보 사진을 올리던 일을 줄여 보세요. 명부·출석·주보·큐티·기도제목·일정·재정을 {APP_NAME} 하나로 관리할 수 있어요.
          </p>
          <div className="hero-cta">
            <Link to="/signup" className="btn btn-primary btn-lg">
              무료로 시작하기
            </Link>
            <Link to="/login" className="btn btn-secondary btn-lg">
              {IS_DEMO ? '데모 계정으로 둘러보기' : '로그인'}
            </Link>
          </div>
        </div>
        <div className="hero-mock" aria-hidden="true">
          <div className="phone">
            <div className="row between">
              <span className="phone-title">주일 예배 · 출석</span>
              <span className="badge badge-green">출석 7/9</span>
            </div>
            <div className="summary-bar">
              <span style={{ width: '66%', background: 'var(--st-present)' }} />
              <span style={{ width: '11%', background: 'var(--st-late)' }} />
            </div>
            <div className="mock-names">
              {['김하늘', '이소망', '박은혜', '최믿음', '정사랑', '한기쁨', '윤평안', '강온유', '서충성'].map((n, i) => (
                <div key={n} className={`mock-name ${i === 3 ? 'late' : i === 5 || i === 8 ? '' : 'on'}`}>
                  {n}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="landing-section">
        <h2>공동체에 필요한 기능을 모두 담았어요</h2>
        <p>관리자에게는 운영 도구를, 구성원에게는 신앙과 교제의 공간을.</p>
        <div className="feature-grid">
          {FEATURES.map((f) => (
            <div className="feature" key={f.title}>
              <div className="feature-icon">
                <f.icon size={22} />
              </div>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="landing-section">
        <h2>3단계면 첫 출석체크 끝</h2>
        <div className="steps">
          <div className="step">
            <div className="step-num">STEP 1</div>
            <h3>공동체 만들기</h3>
            <p>교회와 부서 이름을 입력하면 초대 코드가 생겨요.</p>
          </div>
          <div className="step">
            <div className="step-num">STEP 2</div>
            <h3>명부 등록</h3>
            <p>한 명씩 추가하거나 CSV 파일로 한 번에 가져와요.</p>
          </div>
          <div className="step">
            <div className="step-num">STEP 3</div>
            <h3>예배 만들고 이름 톡톡</h3>
            <p>이름 카드를 누르면 출석, 통계는 자동으로 쌓여요.</p>
          </div>
        </div>
      </section>

      <section className="landing-cta">
        <h2>지금 바로 시작해 보세요</h2>
        <p>모든 기능을 무료로 사용할 수 있어요.</p>
        <Link to="/signup" className="btn btn-lg">
          무료로 시작하기
        </Link>
      </section>

      <footer className="landing-footer">
        © {new Date().getFullYear()} {APP_NAME} · <Link to="/terms">이용약관</Link> · <Link to="/privacy">개인정보처리방침</Link>
      </footer>
    </div>
  );
}
