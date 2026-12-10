import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { Button, Modal, toast } from './ui.jsx';

/*
 * 홈 화면에 설치: the app as an icon on the phone (or a window on a PC), opening without the
 * browser's bars. Chrome · Edge · Samsung Internet offer it themselves (beforeinstallprompt, caught
 * here as soon as the app loads); on iPhone and in KakaoTalk's browser it takes a few taps, shown
 * step by step.
 */
let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach((f) => f());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

export const isInstalled = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

/** Where the app is open: 'kakao' (or another in-app browser), 'ios', 'android' or 'desktop'. */
function where() {
  const ua = navigator.userAgent;
  if (/KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|Line\//i.test(ua)) return 'inapp';
  if (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  return 'desktop';
}
export const isPhone = () => ['inapp', 'ios', 'android'].includes(where());

function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    listeners.add(f);
    return () => listeners.delete(f);
  }, []);
  return { canPrompt: !!deferred, installed: isInstalled() };
}

/** Opens the browser's own install question when it has one, else the steps for this phone. */
export function useInstallAction() {
  const { canPrompt, installed } = useInstall();
  const [guide, setGuide] = useState(false);
  const start = async () => {
    if (deferred) {
      const e = deferred;
      deferred = null;
      e.prompt();
      const { outcome } = await e.userChoice.catch(() => ({}));
      if (outcome === 'accepted') toast('홈 화면에 설치했어요');
      return;
    }
    setGuide(true);
  };
  const modal = guide ? <InstallGuide onClose={() => setGuide(false)} /> : null;
  return { installed, canPrompt, start, modal };
}

const STEPS = {
  inapp: {
    title: '다른 브라우저에서 열어 주세요',
    steps: [
      '카카오톡 같은 앱 안의 브라우저에서는 설치할 수 없어요.',
      '화면 오른쪽 아래(또는 위)의 ⋮ 또는 ··· 메뉴를 눌러요.',
      '"다른 브라우저로 열기"를 눌러요. 아이폰은 Safari, 안드로이드는 Chrome으로 열려요.',
      '열린 화면에서 다시 "앱 설치하기"를 눌러요.',
    ],
  },
  ios: {
    title: '아이폰에 설치하기',
    steps: [
      'Safari로 열어 주세요. (다른 앱 안에서 열었다면 먼저 Safari로 열어요.)',
      '화면 아래(아이패드는 위)의 공유 버튼 □↑ 을 눌러요.',
      '목록을 내려 "홈 화면에 추가"를 눌러요.',
      '오른쪽 위 "추가"를 누르면 홈 화면에 SaltyApp 아이콘이 생겨요.',
    ],
  },
  android: {
    title: '안드로이드에 설치하기',
    steps: [
      'Chrome 또는 삼성 인터넷으로 열어 주세요.',
      'Chrome: 오른쪽 위 ⋮ 메뉴 → "앱 설치" 또는 "홈 화면에 추가"를 눌러요.',
      '삼성 인터넷: 아래 ≡ 메뉴 → "현재 페이지 추가" → "홈 화면"을 눌러요.',
      '"설치"(또는 "추가")를 누르면 홈 화면에 SaltyApp 아이콘이 생겨요.',
    ],
  },
  desktop: {
    title: '컴퓨터에 설치하기',
    steps: [
      'Chrome 또는 Edge로 열어 주세요.',
      '주소창 오른쪽 끝의 설치 아이콘(모니터에 ↓ 모양)을 누르거나, 메뉴 ⋮ → "SaltyApp 설치"를 눌러요.',
      '"설치"를 누르면 바탕화면과 시작 메뉴에서 SaltyApp을 열 수 있어요.',
    ],
  },
};

function InstallGuide({ onClose }) {
  const s = STEPS[where()];
  return (
    <Modal title={s.title} onClose={onClose}>
      <ol className="install-steps">
        {s.steps.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ol>
      <p className="muted small mt-12">설치해도 같은 계정으로 쓰고, 새 기능은 자동으로 반영돼요.</p>
      <Button block className="mt-16" onClick={onClose}>
        알겠어요
      </Button>
    </Modal>
  );
}

/** On the 홈 of a phone not yet using the installed app: an invitation, until dismissed. */
export function InstallCard() {
  const { installed, start, modal } = useInstallAction();
  const [hidden, setHidden] = useState(() => localStorage.getItem('sb:installCard') === 'off');
  if (installed || hidden || !isPhone()) return modal;
  const dismiss = () => {
    localStorage.setItem('sb:installCard', 'off');
    setHidden(true);
  };
  return (
    <>
      <div className="card card-notice mb-12 row gap-12">
        <button type="button" className="choice-icon" aria-label="앱 설치하기" onClick={start} style={{ border: 'none', cursor: 'pointer' }}>
          <Download size={20} />
        </button>
        <button type="button" className="grow install-card-body" onClick={start}>
          <p className="strong">SaltyApp을 홈 화면에 설치하세요</p>
          <p className="muted">앱처럼 아이콘을 눌러 바로 열 수 있어요.</p>
        </button>
        <button type="button" className="icon-btn" aria-label="닫기" onClick={dismiss}>
          <X size={16} />
        </button>
      </div>
      {modal}
    </>
  );
}
