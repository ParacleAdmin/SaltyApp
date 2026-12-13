import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Check, ChevronLeft, Copy, KeyRound, LogOut, Plus, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { api, appUrl, copyText, hangulToKeys, useApi } from '../lib.js';
import { Button, ErrorBox, Field, Logo, toast } from '../components/ui.jsx';

const KINDS = [
  { value: '교육부', label: '교육부', desc: '유치부 · 유초등부', cell: '반' },
  { value: '중고등부', label: '중고등부', desc: '청소년부', cell: '반' },
  { value: '청년부', label: '청년부', desc: '대학 · 청년', cell: '셀' },
  { value: '장년부', label: '장년부', desc: '구역 · 목장', cell: '셀' },
  { value: '찬양팀', label: '찬양팀', desc: '사역팀 · 봉사팀', cell: '팀' },
  { value: '기타', label: '기타', desc: '선교회 · 소모임', cell: '셀' },
];
const CELL_LABELS = ['셀', '반', '목장', '구역', '조', '팀'];
const POSITIONS = ['교역자', '교사', '임원', '리더'];

/** The letters and digits of an invite code, typed or pasted in any keyboard language. */
const cleanCode = (text) => hangulToKeys(text).replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8);

export default function Start() {
  const { user, communities, refresh } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState(null); // 'create' | 'join'
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({ kind: '', church_name: '', name: '', cell_label: '셀', position: '교역자' });
  const [created, setCreated] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const { data: signup } = useApi('/signup-status');

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const c = await api('/communities', { method: 'POST', body: form });
      await refresh();
      setCreated(c);
      setStep(3);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const join = (e) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (c.length < 4) return setError(new Error('초대 코드를 확인해 주세요.'));
    navigate(`/join/${c}`);
  };

  const inviteUrl = created ? appUrl(`/join/${created.invite_code}`) : '';

  // The operator has no community of their own to start: straight to the overview.
  if (user.operator && !communities.length && !mode) return <Navigate to="/operator" replace />;

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="row between">
          <Logo />
          {communities.length > 0 ? (
            <Link to="/" className="btn btn-ghost btn-sm">
              돌아가기
            </Link>
          ) : (
            <Link to="/logout" className="btn btn-ghost btn-sm">
              <LogOut size={15} /> 로그아웃
            </Link>
          )}
        </div>

        {!mode && (
          <>
            <div className="auth-head">
              <h1>{user.name}님, 환영해요!</h1>
              <p>어떻게 시작할까요?</p>
            </div>
            <div className="choice-grid">
              <button className="choice" onClick={() => setMode('create')}>
                <span className="choice-icon">
                  <Plus size={22} />
                </span>
                <span>
                  <h3>새 공동체 만들기</h3>
                  <p>교역자·교사·임원이라면 공동체를 만들고 구성원을 초대하세요.</p>
                </span>
              </button>
              <button className="choice" onClick={() => setMode('join')}>
                <span className="choice-icon">
                  <KeyRound size={22} />
                </span>
                <span>
                  <h3>초대 코드로 참여하기</h3>
                  <p>공동체 관리자에게 받은 6자리 코드나 초대 링크로 참여해요.</p>
                </span>
              </button>
              {user.operator && (
                <button className="choice" onClick={() => navigate('/operator')}>
                  <span className="choice-icon">
                    <ShieldCheck size={22} />
                  </span>
                  <span>
                    <h3>운영자 현황</h3>
                    <p>공동체 목록, 가입 승인, 문제 알림을 확인해요.</p>
                  </span>
                </button>
              )}
            </div>
          </>
        )}

        {mode === 'join' && (
          <>
            <div className="auth-head">
              <button className="btn btn-ghost btn-sm" style={{ marginLeft: -12 }} onClick={() => setMode(null)}>
                <ChevronLeft size={16} /> 이전
              </button>
              <h1>초대 코드 입력</h1>
              <p>관리자에게 받은 코드를 입력해 주세요.</p>
            </div>
            <form onSubmit={join}>
              <ErrorBox error={error} />
              <Field>
                <div className="code-wrap">
                  <div className="input code-input code-shown" aria-hidden="true">
                    {code || <span className="code-ph">ABC123</span>}
                  </div>
                  <input
                    // A password-type box makes browsers switch the keyboard to English (no 한글 composing at all); the letters are drawn beside it.
                    type="password"
                    name="invite-code"
                    autoComplete="off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    className="code-hidden"
                    value={code}
                    // Anything 한글 that still gets in (pasted, a phone keyboard) is turned into its English letter.
                    onChange={(e) => setCode(e.nativeEvent.isComposing ? e.target.value : cleanCode(e.target.value))}
                    onCompositionEnd={(e) => setCode(cleanCode(e.target.value))}
                    lang="en"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    autoFocus
                  />
                </div>
              </Field>
              <Button type="submit" block size="lg">
                다음
              </Button>
            </form>
          </>
        )}

        {mode === 'create' && step < 3 && (
          <>
            <div className="auth-head">
              <div className="stepper">
                <span className="on" />
                <span className={step >= 2 ? 'on' : ''} />
                <span />
              </div>
              <button
                className="btn btn-ghost btn-sm"
                style={{ marginLeft: -12 }}
                onClick={() => (step === 1 ? setMode(null) : setStep(1))}
              >
                <ChevronLeft size={16} /> 이전
              </button>
              <h1>{step === 1 ? '어떤 공동체인가요?' : '공동체 정보를 입력해 주세요'}</h1>
              <p>{step === 1 ? '유형에 맞게 기본 설정을 준비해 드려요.' : '나중에 설정에서 언제든 바꿀 수 있어요.'}</p>
            </div>

            {signup && !signup.open && !user.operator && (
              <div className="card mb-16">
                <p className="strong">지금은 새 공동체를 받고 있지 않아요</p>
                <p className="muted small mt-4">받기 시작하면 다시 만들 수 있어요. 이미 있는 공동체는 초대 코드로 참여할 수 있어요.</p>
              </div>
            )}
            {signup?.open && signup.approval && !user.operator && (
              <p className="muted small mb-16">새 공동체는 운영자가 확인한 뒤에 쓸 수 있어요.</p>
            )}

            {step === 1 && (
              <div className="kind-grid">
                {KINDS.map((k) => (
                  <button
                    key={k.value}
                    className={`kind ${form.kind === k.value ? 'active' : ''}`}
                    onClick={() => {
                      setForm({ ...form, kind: k.value, cell_label: k.cell, name: form.name || k.value });
                      setStep(2);
                    }}
                  >
                    <strong>{k.label}</strong>
                    <small>{k.desc}</small>
                  </button>
                ))}
              </div>
            )}

            {step === 2 && (
              <form onSubmit={create}>
                <ErrorBox error={error} />
                <Field label="교회 이름">
                  <input
                    className="input"
                    value={form.church_name}
                    onChange={(e) => setForm({ ...form, church_name: e.target.value })}
                    placeholder="예) 소금교회"
                    maxLength={60}
                    autoFocus
                  />
                </Field>
                <Field label="공동체 이름" required>
                  <input
                    className="input"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="예) 청년부, 초등부"
                    maxLength={40}
                    required
                  />
                </Field>
                <Field label="소그룹을 뭐라고 부르나요?" hint="명부와 출석에서 이 이름으로 묶여요.">
                  <div className="chips">
                    {CELL_LABELS.map((l) => (
                      <button
                        type="button"
                        key={l}
                        className={`chip ${form.cell_label === l ? 'active' : ''}`}
                        onClick={() => setForm({ ...form, cell_label: l })}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="나의 역할">
                  <div className="chips">
                    {POSITIONS.map((p) => (
                      <button
                        type="button"
                        key={p}
                        className={`chip ${form.position === p ? 'active' : ''}`}
                        onClick={() => setForm({ ...form, position: p })}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </Field>
                <Button type="submit" block size="lg" loading={busy} className="mt-8">
                  공동체 만들기
                </Button>
              </form>
            )}
          </>
        )}

        {mode === 'create' && step === 3 && created && (
          <div className="center" style={{ paddingTop: 24 }}>
            <div className="success-mark">
              <Check size={32} />
            </div>
            <h1 style={{ fontSize: 24, fontWeight: 800 }}>
              {created.status === 'pending' ? `'${created.name}' 공동체를 신청했어요` : `'${created.name}' 공동체가 만들어졌어요`}
            </h1>
            <p className="muted mt-8">
              {created.status === 'pending'
                ? '운영자가 확인하면 바로 쓸 수 있어요. 승인되기 전에는 구성원을 초대할 수 없어요.'
                : '아래 초대 코드나 링크를 단체방에 공유해 구성원을 초대하세요.'}
            </p>
            {created.status !== 'pending' && <div className="code-box mt-16">{created.invite_code}</div>}
            <div className="row gap-8 mt-12" style={created.status === 'pending' ? { display: 'none' } : undefined}>
              <Button
                variant="secondary"
                block
                icon={Copy}
                onClick={async () => {
                  await copyText(`[${created.name}] 공동체에 초대합니다.\n초대 코드: ${created.invite_code}\n${inviteUrl}`);
                  toast('초대 메시지를 복사했어요');
                }}
              >
                초대 메시지 복사
              </Button>
            </div>
            <div className="col gap-8 mt-24">
              {created.status !== 'pending' && (
                <Button block size="lg" icon={Users} onClick={() => navigate(`/c/${created.id}/members`)}>
                  명부 채우러 가기
                </Button>
              )}
              <Button block variant="ghost" onClick={() => navigate(`/c/${created.id}`)}>
                홈으로 가기
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
