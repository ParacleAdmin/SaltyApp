/**
 * UI shown only in the GitHub Pages demo build (IS_DEMO): a notice bar with a reset button,
 * and one-tap logins for the seeded demo accounts.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FlaskConical, RotateCcw, X } from 'lucide-react';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '../../server/demoAccounts.js';
import { homePath, useAuth } from '../auth.jsx';
import { api } from '../lib.js';
import { ErrorBox, confirmDialog } from '../components/ui.jsx';

const HIDE_KEY = 'sb:demo:bar-hidden';

export function DemoBar() {
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(HIDE_KEY) === '1');
  if (hidden) return null;

  const reset = async () => {
    const ok = await confirmDialog('데모 데이터를 처음 상태로 되돌릴까요?', {
      danger: true,
      okText: '초기화',
      detail: '이 브라우저에서 만든 공동체·출석·글이 모두 지워지고 예시 데이터로 다시 시작해요.',
    });
    if (!ok || import.meta.env.MODE !== 'demo') return; // keeps the demo backend out of other builds
    const { resetDemo } = await import('./backend.js');
    await resetDemo();
    location.href = import.meta.env.BASE_URL;
  };

  return (
    <div className="demo-bar" role="note">
      <FlaskConical size={15} className="demo-bar-icon" />
      <span className="grow">
        <b>체험용 데모</b>
        <span className="demo-bar-detail"> · 데이터는 이 브라우저에만 저장되고 서버로 전송되지 않아요.</span>
      </span>
      <button type="button" className="demo-bar-btn" onClick={reset}>
        <RotateCcw size={13} /> 초기화
      </button>
      <button
        type="button"
        className="demo-bar-btn"
        aria-label="안내 닫기"
        onClick={() => {
          sessionStorage.setItem(HIDE_KEY, '1');
          setHidden(true);
        }}
      >
        <X size={14} />
      </button>
    </div>
  );
}

export function DemoLogin({ next }) {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const login = async (email) => {
    setBusy(email);
    setError(null);
    try {
      const data = await api('/auth/login', { method: 'POST', body: { email, password: DEMO_PASSWORD } });
      setSession(data);
      navigate(next || homePath(data.communities), { replace: true });
    } catch (err) {
      setError(err);
      setBusy(null);
    }
  };

  return (
    <div className="demo-login">
      <p className="strong">데모 계정으로 바로 둘러보기</p>
      <p className="muted small mb-12">예시 공동체 ‘소금교회 청년부’에 역할별로 들어가 볼 수 있어요.</p>
      <ErrorBox error={error} />
      <div className="demo-login-grid">
        {DEMO_ACCOUNTS.map((a) => (
          <button key={a.email} type="button" className="demo-login-btn" disabled={!!busy} onClick={() => login(a.email)}>
            <strong>{busy === a.email ? '들어가는 중…' : a.role}</strong>
            <small>{a.desc}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
