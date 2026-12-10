import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, MailCheck } from 'lucide-react';
import { completePath, homePath, useAuth } from '../auth.jsx';
import { IS_DEMO, IS_SUPABASE, formatPhone } from '../lib.js';
import {
  CAN_RESET_PASSWORD,
  USERNAME_RULE,
  authErrorInUrl,
  checkUsername,
  completeSignup,
  confirmEmailLink,
  finishNaverLogin,
  login,
  safeNext,
  sendEmailCode,
  sendPasswordReset,
  setNewPassword,
  signup,
  socialLogin,
  socialProviders,
  usernameLooksOk,
  verifyEmailCode,
  askNaverAgain,
} from '../account.js';
import { DemoLogin } from '../demo/DemoUi.jsx';
import { Button, ErrorBox, Field, Loading, Logo, Modal, toast } from '../components/ui.jsx';

const withNext = (path, next) => (next ? `${path}?next=${encodeURIComponent(next)}` : path);
/** Where a signed-in user goes from the login and sign-up pages. */
const afterSignIn = (user, next) => (user.username ? next || '/' : completePath(next));

/** The card every page here sits in. */
function AuthCard({ title, sub, children }) {
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <Link to="/">
          <Logo />
        </Link>
        <div className="auth-head">
          <h1>{title}</h1>
          {sub && <p>{sub}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Login() {
  const { user, ready, setSession, notice } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));
  const [form, setForm] = useState({ id: '', password: '' });
  // Coming back from a cancelled social login or an expired e-mail link.
  const [error, setError] = useState(() => authErrorInUrl());
  const [busy, setBusy] = useState(false);

  if (!ready) return <Loading />;
  if (user) return <Navigate to={afterSignIn(user, next)} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const data = await login(form);
      setSession(data);
      navigate(next || homePath(data.communities), { replace: true });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <AuthCard title="다시 만나서 반가워요" sub="아이디와 비밀번호로 로그인해 주세요.">
      <ErrorBox error={error || (notice && new Error(notice))} />
      <SocialLogin next={next} divider="또는 아이디로" />
      <form onSubmit={submit}>
        <Field label="아이디">
          <input
            className="input"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={form.id}
            onChange={(e) => setForm({ ...form, id: e.target.value })}
            required
            autoFocus
          />
        </Field>
        <Field label="비밀번호">
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
        </Field>
        <Button type="submit" block size="lg" loading={busy}>
          로그인
        </Button>
        {CAN_RESET_PASSWORD && (
          <p className="small mt-12 auth-links">
            <Link to="/find-id">아이디 찾기</Link>
            <span aria-hidden="true">·</span>
            <Link to="/forgot-password">비밀번호 찾기</Link>
          </p>
        )}
      </form>
      {IS_DEMO && <DemoLogin next={next} />}
      <p className="auth-foot">
        아직 계정이 없나요? <Link to={withNext('/signup', next)}>회원가입</Link>
      </p>
    </AuthCard>
  );
}

/* ---------- social login ---------- */

const SOCIAL_NAMES = { kakao: '카카오', naver: '네이버', google: 'Google', apple: 'Apple' };

function SocialIcon({ provider }) {
  if (provider === 'kakao')
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#000"
          d="M12 3.2c-5.3 0-9.6 3.4-9.6 7.6 0 2.7 1.8 5.1 4.5 6.4-.2.7-.7 2.6-.8 3-.1.5.2.5.4.4.2-.1 2.6-1.8 3.7-2.5.6.1 1.2.1 1.8.1 5.3 0 9.6-3.4 9.6-7.6S17.3 3.2 12 3.2z"
        />
      </svg>
    );
  if (provider === 'naver')
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#fff" d="M14.9 12.4 8.8 3.6H3.6v16.8h5.5v-8.8l6.1 8.8h5.2V3.6h-5.5z" />
      </svg>
    );
  if (provider === 'google')
    return (
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#fff"
        d="M16.4 12.7c0-2.5 2-3.7 2.1-3.8-1.2-1.7-3-1.9-3.6-2-1.5-.2-3 .9-3.8.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.3.8 1.4 0 2.3-1.2 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.8-1.1-2.8-4.1zM13.9 5.2c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.5-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.4z"
      />
    </svg>
  );
}

/**
 * Buttons for the social logins turned on in Supabase (nothing in the Node and demo builds),
 * with a divider before the form that follows.
 */
function SocialLogin({ next, divider }) {
  const [providers, setProviders] = useState([]);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    let timer;
    // The server may still be waking up: ask again a few times before giving up.
    const load = (left) =>
      socialProviders().then((d) => {
        if (!alive) return;
        if (d.failed && left > 0) timer = setTimeout(() => load(left - 1), 2000);
        else setProviders(d.providers || []);
      });
    load(4);
    // Coming back with the browser's back button from the provider's page.
    const reset = (e) => e.persisted && setBusy(null);
    window.addEventListener('pageshow', reset);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener('pageshow', reset);
    };
  }, []);
  if (!providers.length) return null;

  const go = async (provider) => {
    setBusy(provider);
    setError(null);
    try {
      await socialLogin(provider, next);
    } catch (err) {
      setError(err);
      setBusy(null);
    }
  };
  return (
    <div className="social">
      <ErrorBox error={error} />
      {providers.map((p) => (
        <button key={p} type="button" className={`social-btn social-${p}`} onClick={() => go(p)} disabled={!!busy}>
          <SocialIcon provider={p} />
          {busy === p ? '이동하는 중…' : `${SOCIAL_NAMES[p]}로 계속하기`}
        </button>
      ))}
      <div className="divider-or">{divider}</div>
    </div>
  );
}

const TERMS = `1. 서비스는 교회 공동체의 명부, 출석, 주보, 묵상, 기도제목, 일정, 재정 관리를 돕기 위해 제공됩니다.
2. 이용자는 본인의 정보를 정확하게 입력해야 하며, 타인의 정보를 등록할 때에는 해당 공동체 운영 목적에 한해 사용해야 합니다.
3. 공동체 관리자는 구성원의 개인정보를 공동체 운영 외의 목적으로 사용하거나 외부에 공개해서는 안 됩니다.
4. 이용자는 언제든지 공동체에서 나가거나 계정 정보를 수정할 수 있습니다.`;
const PRIVACY = `수집 항목: 아이디, 이름, 이메일, 비밀번호(암호화 저장), 생년월일, 성별, 휴대폰 번호
간편 가입(카카오 · 네이버 · Google · Apple) 시: 해당 서비스가 제공하는 이름(별명), 이메일, 휴대폰 번호(제공에 동의한 경우)
수집 목적: 회원 식별, 공동체 가입 및 명부 연결, 서비스 이용
간편 가입으로 받은 정보도 위 목적으로만 쓰며, 다른 곳에 제공하거나 판매하지 않습니다.
보관 기간: 회원 탈퇴 시까지 (관계 법령에 따라 보관이 필요한 경우 해당 기간)
공동체 관리자는 구성원의 이름과 연락처를 공동체 운영 목적으로만 열람할 수 있습니다.
서비스 운영자는 서비스 관리를 위해 공동체 목록(이름, 인원 수, 관리자 이름과 이메일, 최근 활동 시기)을 봅니다. 공동체 안의 내용(명부, 출석, 나눔, 기도제목, 재정)은 장애 대응이나 문의 처리에 꼭 필요한 경우에만 열람합니다.`;

const POLICIES = {
  terms: { title: '이용약관', text: TERMS },
  privacy: { title: '개인정보처리방침', text: PRIVACY },
};

/** /terms and /privacy: the policies as pages of their own, for links such as Google's consent screen. */
export function PolicyPage({ kind }) {
  const other = kind === 'terms' ? 'privacy' : 'terms';
  return (
    <AuthCard title={POLICIES[kind].title}>
      <p className="pre small" style={{ color: 'var(--text-2)' }}>
        {POLICIES[kind].text}
      </p>
      <p className="auth-foot">
        <Link to={`/${other}`}>{POLICIES[other].title}</Link> · <Link to="/">처음으로</Link>
      </p>
    </AuthCard>
  );
}

/* ---------- sign-up ---------- */

/**
 * /signup. The Supabase build first proves who is signing up, with a social login or a code
 * sent by e-mail, then asks for the rest on /signup/complete. The Node server and the demo
 * can't send e-mail and take everything on one form.
 */
export function Signup() {
  const { user, ready } = useAuth();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  if (!ready) return <Loading />;
  if (user) return <Navigate to={afterSignIn(user, next)} replace />;
  return IS_SUPABASE ? <SignupCheck next={next} /> : <SignupForm next={next} />;
}

/** Sign-up step 1 (Supabase build): 본인 확인. */
function SignupCheck({ next }) {
  const { setSession } = useAuth();
  return (
    <AuthCard title="회원가입" sub="먼저 본인 확인을 해 주세요. 확인한 이메일은 아이디나 비밀번호를 찾을 때 쓰여요.">
      <p className="signup-steps">
        <b>1. 본인 확인</b> <span aria-hidden="true">›</span> 2. 가입 정보 입력
      </p>
      <SocialLogin next={next} divider="또는 이메일로 확인" />
      <EmailCodeForm
        create
        onVerified={(data) => {
          if (data.user?.username) toast('이미 가입한 계정이라 로그인했어요');
          setSession(data); // Signup above then moves on to /signup/complete (or home).
        }}
      />
      <p className="auth-foot">
        이미 계정이 있나요? <Link to={withNext('/login', next)}>로그인</Link>
      </p>
    </AuthCard>
  );
}

/** Seconds left before another code may be sent (Supabase allows one a minute per address). */
function useCooldown(seconds) {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!left) return;
    const t = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, () => setLeft(seconds)];
}

/**
 * E-mail → code → signed in. `create` makes the account when the address is new (sign-up);
 * without it only existing accounts get a code (아이디 찾기).
 */
function EmailCodeForm({ create, onVerified }) {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [left, restart] = useCooldown(60);

  const send = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setSentTo(await sendEmailCode(email, { create }));
      setCode('');
      restart();
      toast('인증번호를 보냈어요');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const verify = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onVerified(await verifyEmailCode(sentTo, code));
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  if (!sentTo) {
    return (
      <form onSubmit={send}>
        <ErrorBox error={error} />
        <Field label="이메일">
          <input
            className="input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            required
          />
        </Field>
        <Button type="submit" block size="lg" loading={busy} icon={MailCheck}>
          인증번호 받기
        </Button>
      </form>
    );
  }
  return (
    <form onSubmit={verify}>
      <ErrorBox error={error} />
      <p className="muted small mb-12">
        <b>{sentTo}</b>로 인증번호를 보냈어요. 메일이 안 보이면 스팸함도 확인해 주세요.
      </p>
      <Field label="인증번호">
        <input
          className="input code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={8}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          placeholder="메일로 받은 숫자"
          required
          autoFocus
        />
      </Field>
      <Button type="submit" block size="lg" loading={busy}>
        확인
      </Button>
      <p className="row between small mt-12">
        <button
          type="button"
          className="link-btn"
          onClick={() => {
            setSentTo(null);
            setError(null);
          }}
        >
          이메일 바꾸기
        </button>
        <button type="button" className="link-btn" onClick={send} disabled={left > 0 || busy}>
          {left > 0 ? `인증번호 다시 받기 (${left}초)` : '인증번호 다시 받기'}
        </button>
      </p>
    </form>
  );
}

/** Sign-up step 2 (/signup/complete): 아이디, 비밀번호, 이름, 휴대폰 and the terms, once the e-mail is proven. */
export function CompleteSignup() {
  const { user, setSession } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const next = safeNext(params.get('next'));
  if (user.username) return <Navigate to={next || '/'} replace />;
  const naver = user.provider === 'naver';
  return (
    <AuthCard
      title="가입 정보 입력"
      sub={
        naver
          ? '아이디를 정하고 정보를 확인하면 가입이 끝나요. 다음부터는 네이버로 로그인해요.'
          : '아이디와 비밀번호를 정하면 가입이 끝나요. 다음부터는 아이디로도, 방금 확인한 방법으로도 로그인할 수 있어요.'
      }
    >
      <p className="signup-steps">
        1. 본인 확인 <span aria-hidden="true">›</span> <b>2. 가입 정보 입력</b>
      </p>
      <p className="verified-email">
        <MailCheck size={16} /> <span className="grow">{user.email}</span> <span className="ok">확인됨</span>
      </p>
      <AccountForm
        initial={{
          phone: user.phone || '',
          birthday: user.birthday || '',
          gender: user.gender || '',
          // Not the e-mail's first part, which is only the stand-in when no name was shared.
          name: user.name && user.name !== user.email.split('@')[0].slice(0, 40) ? user.name : '',
        }}
        noPassword={naver}
        submitLabel="가입 완료"
        onSubmit={async (f) => {
          setSession(await completeSignup(f));
          toast('가입을 마쳤어요');
        }}
      />
      <p className="auth-foot">
        <button type="button" className="link-btn" onClick={() => {
            askNaverAgain();
            navigate('/logout');
          }}
        >
          다른 계정으로 가입하기
        </button>
      </p>
    </AuthCard>
  );
}

/** Node server and demo: the whole sign-up on one form. */
function SignupForm({ next }) {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  return (
    <AuthCard title="회원가입" sub="가입 후 공동체를 만들거나 초대 코드로 참여할 수 있어요.">
      <AccountForm
        withEmail
        submitLabel="가입하기"
        onSubmit={async (f) => {
          setSession(await signup(f));
          navigate(next || '/start', { replace: true });
        }}
      />
      <p className="auth-foot">
        이미 계정이 있나요? <Link to={withNext('/login', next)}>로그인</Link>
      </p>
    </AuthCard>
  );
}

/** The account fields of either sign-up form; `onSubmit(fields)` throws to show an error. */
function AccountForm({ initial, withEmail, noPassword, submitLabel, onSubmit }) {
  const [form, setForm] = useState({
    email: '',
    username: '',
    password: '',
    password2: '',
    name: initial?.name || '',
    birthday: initial?.birthday || '',
    gender: initial?.gender || '',
    phone: formatPhone(initial?.phone || ''),
  });
  const [agree, setAgree] = useState({ terms: false, privacy: false });
  const [idCheck, setIdCheck] = useState(null); // { for, ok, message }
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const username = form.username.trim().toLowerCase();
  const idState = idCheck?.for === username ? idCheck : null;
  const checkId = async () => {
    if (!username) return;
    if (!usernameLooksOk(username)) return setIdCheck({ for: username, ok: false, message: `아이디는 ${USERNAME_RULE}로 정해 주세요.` });
    try {
      setIdCheck({ for: username, ...(await checkUsername(username)) });
    } catch (err) {
      setIdCheck({ for: username, ok: false, message: err.message });
    }
  };
  const rules = [
    { ok: form.password.length >= 8, label: '8자 이상' },
    { ok: /[A-Za-z]/.test(form.password), label: '영문' },
    { ok: /\d/.test(form.password), label: '숫자' },
  ];
  const mismatch = form.password2 && form.password !== form.password2;
  const allAgree = agree.terms && agree.privacy;

  const submit = async (e) => {
    e.preventDefault();
    if (idState && !idState.ok) return setError(new Error(idState.message));
    if (!noPassword && form.password !== form.password2) return setError(new Error('비밀번호가 서로 달라요.'));
    if (!form.gender) return setError(new Error('성별을 골라 주세요.'));
    if (!allAgree) return setError(new Error('필수 약관에 동의해 주세요.'));
    setBusy(true);
    setError(null);
    try {
      const { email, password, name, birthday, gender, phone } = form;
      await onSubmit({ ...(withEmail ? { email } : {}), username, password, name, birthday, gender, phone, agree: true });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <ErrorBox error={error} />
      <Field
        label="아이디"
        required
        error={idState && !idState.ok ? idState.message : null}
        hint={idState?.ok ? <span className="field-ok">✓ {idState.message}</span> : USERNAME_RULE}
      >
        <div className="row gap-8">
          <input
            className="input grow"
            value={form.username}
            onChange={set('username')}
            onBlur={checkId}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={20}
            required
            autoFocus
          />
          <Button type="button" variant="secondary" onClick={checkId}>
            중복 확인
          </Button>
        </div>
      </Field>
      {!noPassword && (
        <>
          <Field label="비밀번호" required>
            <input className="input" type="password" value={form.password} onChange={set('password')} autoComplete="new-password" required />
          </Field>
          <div className="pw-rules">
            {rules.map((r) => (
              <span key={r.label} className={r.ok ? 'ok' : ''}>
                {r.ok ? '✓' : '·'} {r.label}
              </span>
            ))}
          </div>
          <Field label="비밀번호 확인" required error={mismatch ? '비밀번호가 서로 달라요.' : null}>
            <input className="input" type="password" value={form.password2} onChange={set('password2')} autoComplete="new-password" required />
          </Field>
        </>
      )}
      <Field label="이름" required hint="공동체 명부에 표시되는 이름이에요.">
        <input className="input" value={form.name} onChange={set('name')} autoComplete="name" placeholder="홍길동" required maxLength={40} />
      </Field>
      <Field label="생년월일" required hint="공동체 명부와 생일 알림에 쓰여요.">
        <BirthdayInput value={form.birthday} onChange={set('birthday')} required />
      </Field>
      <Field label="성별" required>
        <GenderInput value={form.gender} onChange={(gender) => setForm({ ...form, gender })} />
      </Field>
      {withEmail && (
        <Field label="이메일" required>
          <input className="input" type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="name@example.com" required />
        </Field>
      )}
      <Field label="휴대폰 번호" required hint="명부에 이미 등록된 경우 자동으로 연결하는 데 쓰여요.">
        <input className="input" type="tel" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: formatPhone(e.target.value) })} autoComplete="tel" placeholder="010-0000-0000" required />
      </Field>

      <div className="agree-box">
        <label className="check strong" style={{ color: 'var(--text)' }}>
          <input type="checkbox" checked={allAgree} onChange={(e) => setAgree({ terms: e.target.checked, privacy: e.target.checked })} />
          전체 동의
        </label>
        <div className="col gap-6 mt-8">
          <div className="row between">
            <label className="check">
              <input type="checkbox" checked={agree.terms} onChange={(e) => setAgree({ ...agree, terms: e.target.checked })} />
              (필수) 이용약관 동의
            </label>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDoc('terms')}>
              보기
            </button>
          </div>
          <div className="row between">
            <label className="check">
              <input type="checkbox" checked={agree.privacy} onChange={(e) => setAgree({ ...agree, privacy: e.target.checked })} />
              (필수) 개인정보 수집 · 이용 동의
            </label>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDoc('privacy')}>
              보기
            </button>
          </div>
        </div>
      </div>

      <Button type="submit" block size="lg" loading={busy} icon={Check}>
        {submitLabel}
      </Button>
      {doc && (
        <Modal title={doc === 'terms' ? '이용약관' : '개인정보 수집 · 이용'} onClose={() => setDoc(null)}>
          <p className="pre small" style={{ color: 'var(--text-2)' }}>
            {doc === 'terms' ? TERMS : PRIVACY}
          </p>
        </Modal>
      )}
    </form>
  );
}

const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // Korean time

/** 생년월일 picker (YYYY-MM-DD). */
export function BirthdayInput({ value, onChange, required }) {
  return <input className="input" type="date" value={value} onChange={onChange} min="1900-01-01" max={today()} autoComplete="bday" required={required} />;
}

/** 성별: 남 / 여 (buttons, so they never submit the form). */
export function GenderInput({ value, onChange }) {
  return (
    <div className="segmented gender-input" role="radiogroup" aria-label="성별">
      {['남', '여'].map((g) => (
        <button key={g} type="button" role="radio" aria-checked={value === g} className={value === g ? 'active' : ''} onClick={() => onChange(g)}>
          {g === '남' ? '남자' : '여자'}
        </button>
      ))}
    </div>
  );
}

/* ---------- finding the account ---------- */

/** /find-id (Supabase build): a code sent to the sign-up e-mail signs in and shows the 아이디. */
export function FindId() {
  const { user, ready, setSession } = useAuth();
  if (!ready) return <Loading />;
  if (user) {
    return (
      <AuthCard title={user.username ? '아이디를 찾았어요' : '가입을 마치지 않은 계정이에요'}>
        {user.username ? (
          <>
            <p className="found-id">
              아이디 <b>{user.username}</b>
            </p>
            <p className="muted small mb-16">이메일 확인으로 로그인했어요. 비밀번호가 기억나지 않으면 내 정보에서 바꿀 수 있어요.</p>
            <Link to="/" className="btn btn-primary btn-lg btn-block">
              시작하기
            </Link>
          </>
        ) : (
          <>
            <p className="muted small mb-16">아이디와 비밀번호를 정하면 가입이 끝나요.</p>
            <Link to={completePath()} className="btn btn-primary btn-lg btn-block">
              가입 정보 입력하기
            </Link>
          </>
        )}
      </AuthCard>
    );
  }
  return (
    <AuthCard title="아이디 찾기" sub="가입할 때 확인한 이메일로 인증번호를 보내 드려요. 확인하면 아이디를 알려 드리고 바로 로그인돼요.">
      <EmailCodeForm create={false} onVerified={setSession} />
      <p className="muted small mt-16">Google이나 카카오로 가입했다면 로그인 화면에서 그 버튼으로 바로 로그인할 수 있어요.</p>
      <p className="auth-foot">
        <Link to="/login">로그인 화면으로</Link>
      </p>
    </AuthCard>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await sendPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="비밀번호 찾기"
      sub={sent ? '메일의 링크를 눌러 새 비밀번호를 정해 주세요.' : '가입할 때 확인한 이메일로 비밀번호를 다시 정하는 링크를 보내 드려요.'}
    >
      {sent ? (
        <p className="muted small mb-16">
          <b>{email}</b>로 보냈어요. 메일이 안 보이면 스팸함도 확인해 주세요.
        </p>
      ) : (
        <form onSubmit={submit}>
          <ErrorBox error={error} />
          <Field label="이메일">
            <input
              className="input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
              autoFocus
            />
          </Field>
          <Button type="submit" block size="lg" loading={busy}>
            링크 보내기
          </Button>
        </form>
      )}
      <p className="auth-foot">
        <Link to="/find-id">아이디 찾기</Link> · <Link to="/login">로그인 화면으로</Link>
      </p>
    </AuthCard>
  );
}

/** Opened from the reset e-mail, which signs the user in. */
export function ResetPassword() {
  const { user, ready, communities } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ next: '', next2: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  // The link's sign-in can land a moment after the page loads.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), 2500);
    return () => clearTimeout(t);
  }, []);

  if (!ready || (!user && !waited)) return <Loading />;

  const submit = async (e) => {
    e.preventDefault();
    if (form.next !== form.next2) return setError(new Error('새 비밀번호가 서로 달라요.'));
    setBusy(true);
    setError(null);
    try {
      await setNewPassword(form.next);
      toast('비밀번호를 바꿨어요');
      navigate(homePath(communities), { replace: true });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <AuthCard title="새 비밀번호" sub={user ? `${user.username || user.email} 계정의 새 비밀번호를 정해 주세요.` : '링크가 만료되었거나 이미 사용되었어요.'}>
      {user ? (
        <form onSubmit={submit}>
          <ErrorBox error={error} />
          <Field label="새 비밀번호" hint="영문과 숫자를 포함해 8자 이상">
            <input className="input" type="password" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} required autoFocus />
          </Field>
          <Field label="새 비밀번호 확인">
            <input className="input" type="password" autoComplete="new-password" value={form.next2} onChange={(e) => setForm({ ...form, next2: e.target.value })} required />
          </Field>
          <Button type="submit" block size="lg" loading={busy}>
            바꾸기
          </Button>
        </form>
      ) : (
        <Link to="/forgot-password" className="btn btn-secondary btn-block">
          링크 다시 받기
        </Link>
      )}
    </AuthCard>
  );
}

/* ---------- pages opened from outside (e-mail links, Naver) ---------- */

/** /auth/confirm: the link in the password reset e-mail (and in older sign-up e-mails). */
export function EmailConfirm() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [error, setError] = useState(null);
  const started = useRef(false);
  const recovery = params.get('type') === 'recovery';

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    confirmEmailLink(params)
      .then(async (type) => {
        const data = await refresh();
        if (type === 'recovery') return navigate('/reset-password', { replace: true });
        toast('이메일 확인이 끝났어요');
        navigate(homePath(data?.communities || []), { replace: true });
      })
      .catch(setError);
  }, [params, refresh, navigate]);

  if (!error) return <Loading />;
  return (
    <AuthCard title="링크를 열지 못했어요">
      <ErrorBox error={error} />
      <Link to={recovery ? '/forgot-password' : '/signup'} className="btn btn-primary btn-block">
        {recovery ? '비밀번호 찾기 메일 다시 받기' : '회원가입 다시 하기'}
      </Link>
      <p className="auth-foot">
        <Link to="/login">로그인 화면으로</Link>
      </p>
    </AuthCard>
  );
}

/** /oauth/naver: Naver sends the browser back here after its login page. */
export function NaverCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const [error, setError] = useState(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    finishNaverLogin(params)
      .then((data) => {
        setSession(data);
        navigate(data.user?.username ? data.next || homePath(data.communities) : completePath(data.next), { replace: true });
      })
      .catch(setError);
  }, [params, setSession, navigate]);

  if (!error) return <Loading />;
  return (
    <AuthCard title="네이버로 로그인하지 못했어요">
      <ErrorBox error={error} />
      <Link to="/login" className="btn btn-primary btn-block">
        로그인 화면으로
      </Link>
    </AuthCard>
  );
}
