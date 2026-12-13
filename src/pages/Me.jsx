import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, KeyRound, LogOut, Plus, ShieldCheck } from 'lucide-react';
import { homePath, useAuth } from '../auth.jsx';
import { api, formatPhone, roleOf, useApi } from '../lib.js';
import { changePassword, needsCurrentPassword } from '../account.js';
import { Avatar, Badge, Button, ErrorBox, Field, Logo, Modal, PageHeader, confirmDialog, toast } from '../components/ui.jsx';
import { BirthdayInput, GenderInput } from './Auth.jsx';

export default function Me() {
  const { user, communities, setUser, logout } = useAuth();
  const { data: opCounts } = useApi(user.operator ? '/operator/counts' : null);
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: user.name, phone: user.phone || '', birthday: user.birthday || '', gender: user.gender || '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api('/auth/me', { method: 'PATCH', body: form });
      setUser(r.user);
      toast('저장했어요');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh' }}>
      <div className="landing-nav">
        <Link to={homePath(communities)}>
          <Logo />
        </Link>
      </div>
      <div className="page">
        <PageHeader title="내 정보" back={homePath(communities)} />
        <div className="card">
          <div className="row gap-12 mb-16">
            <Avatar name={user.name} size={52} />
            <div>
              <p className="strong" style={{ fontSize: 18 }}>
                {user.name}
              </p>
              <p className="muted">아이디 {user.username}</p>
              <p className="muted small">{user.email}</p>
            </div>
          </div>
          <form onSubmit={save}>
            <ErrorBox error={error} />
            <div className="grid-2">
              <Field label="이름">
                <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </Field>
              <Field label="휴대폰 번호" required>
                <input
                  className="input"
                  type="tel"
                  inputMode="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: formatPhone(e.target.value) })}
                  placeholder="010-0000-0000"
                  required
                />
              </Field>
              <Field label="생년월일" required hint="새로 참여하는 공동체의 명부에 들어가요.">
                <BirthdayInput value={form.birthday} onChange={(e) => setForm({ ...form, birthday: e.target.value })} required />
              </Field>
              <Field label="성별" required>
                <GenderInput value={form.gender} onChange={(gender) => setForm({ ...form, gender })} />
              </Field>
            </div>
            <div className="row gap-8">
              <Button type="submit" loading={busy}>
                저장
              </Button>
              <Button type="button" variant="secondary" icon={KeyRound} onClick={() => setPwOpen(true)}>
                비밀번호 변경
              </Button>
            </div>
          </form>
        </div>

        <div className="section-title">
          <h2>내 공동체</h2>
          <Link to="/start">
            <Plus size={14} style={{ verticalAlign: -2 }} /> 만들기 · 참여
          </Link>
        </div>
        <div className="list">
          {communities.map((c) => (
            <Link key={c.id} to={`/c/${c.id}`} className="list-item">
              <div className="grow">
                <div className="list-title">{c.name}</div>
                <div className="list-sub">{c.church_name || c.kind}</div>
              </div>
              <Badge tone={roleOf(c.role).tone}>{roleOf(c.role).label}</Badge>
              <ChevronRight size={18} color="var(--text-3)" />
            </Link>
          ))}
          {!communities.length && <div className="list-item muted">아직 참여한 공동체가 없어요.</div>}
        </div>

        {communities.map((c) => (
          <MyTeams key={c.id} community={c} />
        ))}

        {user.operator && (
          <>
            <div className="section-title">
              <h2>운영</h2>
            </div>
            <div className="list">
              <Link to="/operator" className="list-item">
                <ShieldCheck size={20} color="var(--primary)" />
                <div className="grow">
                  <div className="list-title">운영자 현황</div>
                  <div className="list-sub">모든 공동체의 규모와 활동 시기, 승인 · 문제 알림</div>
                  {opCounts && (opCounts.pending > 0 || opCounts.reports > 0) && (
                    <div className="mt-4">
                      {opCounts.pending > 0 && <Badge tone="red">승인 대기 {opCounts.pending}</Badge>} {opCounts.reports > 0 && <Badge tone="red">새 문제 알림 {opCounts.reports}</Badge>}
                    </div>
                  )}
                </div>
                <ChevronRight size={18} color="var(--text-3)" />
              </Link>
            </div>
          </>
        )}

        <Button variant="ghost" className="mt-24" icon={LogOut} onClick={() => navigate('/logout')}>
          로그아웃
        </Button>
        <p className="center mt-24">
          <button type="button" className="link-btn muted small" onClick={() => setLeaveOpen(true)}>
            회원 탈퇴
          </button>
        </p>
      </div>
      {pwOpen && <PasswordModal onClose={() => setPwOpen(false)} />}
      {leaveOpen && (
        <WithdrawModal
          onClose={() => setLeaveOpen(false)}
          onDone={async () => {
            await logout();
            navigate('/', { replace: true });
            toast('탈퇴했어요. 그동안 함께해 주셔서 고마워요.');
          }}
        />
      )}
    </div>
  );
}

/** 회원 탈퇴: says what goes and what stays, and asks for the word 탈퇴 before it happens. */
function WithdrawModal({ onClose, onDone }) {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/auth/withdraw', { method: 'POST', body: { confirm } });
      await onDone();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Modal title="회원 탈퇴" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        <p className="strong">탈퇴하면 되돌릴 수 없어요.</p>
        <ul className="muted small mt-8 mb-16" style={{ paddingLeft: 18, lineHeight: 1.7 }}>
          <li>계정(이메일, 아이디, 비밀번호)이 지워져요. 같은 이메일로 다시 가입할 수는 있어요.</li>
          <li>내가 쓴 기도제목, 나눔 글, 댓글이 모두 지워져요.</li>
          <li>공동체 명부에는 이름만 남고, 전화번호·생년월일·성별은 지워져요. 지난 출석 기록은 그대로 남아요.</li>
          <li>혼자 있는 공동체는 함께 지워져요. 다른 구성원이 있는 공동체의 관리자라면 먼저 다른 사람을 관리자로 정해 주세요.</li>
        </ul>
        <Field label="확인을 위해 '탈퇴'를 입력해 주세요">
          <input className="input" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" placeholder="탈퇴" />
        </Field>
        <Button type="submit" variant="danger" block loading={busy} disabled={confirm.trim() !== '탈퇴'}>
          탈퇴하기
        </Button>
      </form>
    </Modal>
  );
}

/**
 * 내 사역팀 in one community, shown only when its admins made teams. Tapping 가입 신청 sends the
 * request to the team's 팀장 (or an admin when it has none), who approves it on 홈.
 */
function MyTeams({ community }) {
  const base = `/c/${community.id}`;
  const { data, setData } = useApi(`${base}/my-teams`);
  const [busy, setBusy] = useState(null);
  if (!data?.teams.length) return null;

  const act = async (t, state) => {
    if (state === 'in' && !(await confirmDialog(`'${t.name}'에서 나갈까요?`, { okText: '나가기', detail: '다시 들어가려면 가입 신청을 해야 해요.' }))) return;
    setBusy(t.id);
    try {
      setData(await api(`${base}/my-teams/${t.id}`, { method: state === 'out' ? 'POST' : 'DELETE' }));
      toast(state === 'out' ? '가입 신청을 보냈어요' : state === 'pending' ? '신청을 취소했어요' : '사역팀에서 나왔어요');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="section-title">
        <h2>내 사역팀 · {community.name}</h2>
      </div>
      {!data.linked ? (
        <div className="card">
          <p className="muted">아직 명부와 연결되지 않아 사역팀에 신청할 수 없어요. 공동체 관리자에게 문의해 주세요.</p>
        </div>
      ) : (
        <div className="list">
          {data.teams.map((t) => {
            const state = data.mine.includes(t.id) ? 'in' : data.pending.includes(t.id) ? 'pending' : 'out';
            return (
              <div key={t.id} className="list-item">
                <div className="grow">
                  <div className="list-title">
                    {t.name}
                    {state === 'in' && <Badge tone="blue">함께하는 중</Badge>}
                    {state === 'pending' && <Badge>승인 대기</Badge>}
                  </div>
                  <div className="list-sub">{t.leader_name ? `팀장 ${t.leader_name}` : '팀장 없음 · 관리자가 승인해요'}</div>
                </div>
                <Button size="sm" variant={state === 'out' ? 'primary' : 'ghost'} loading={busy === t.id} onClick={() => act(t, state)}>
                  {state === 'out' ? '가입 신청' : state === 'pending' ? '신청 취소' : '나가기'}
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function PasswordModal({ onClose }) {
  const [form, setForm] = useState({ current: '', next: '', next2: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Signed in with Google, Kakao… or an e-mail link: there may be no password yet to ask for.
  const [askCurrent, setAskCurrent] = useState(true);
  useEffect(() => {
    needsCurrentPassword().then(setAskCurrent);
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    if (form.next !== form.next2) return setError(new Error('새 비밀번호가 서로 달라요.'));
    setBusy(true);
    setError(null);
    try {
      await changePassword({ current: askCurrent ? form.current : null, next: form.next });
      toast('비밀번호를 변경했어요');
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Modal title="비밀번호 변경" onClose={onClose}>
      <form onSubmit={submit}>
        <ErrorBox error={error} />
        {askCurrent ? (
          <Field label="현재 비밀번호">
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={form.current}
              onChange={(e) => setForm({ ...form, current: e.target.value })}
              required
            />
          </Field>
        ) : (
          <p className="muted small mb-16">간편 로그인 중이라 현재 비밀번호 없이 정할 수 있어요. 정해 두면 이메일과 비밀번호로도 로그인할 수 있어요.</p>
        )}
        <Field label="새 비밀번호" hint="영문과 숫자를 포함해 8자 이상">
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            value={form.next}
            onChange={(e) => setForm({ ...form, next: e.target.value })}
            required
          />
        </Field>
        <Field label="새 비밀번호 확인">
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            value={form.next2}
            onChange={(e) => setForm({ ...form, next2: e.target.value })}
            required
          />
        </Field>
        <Button type="submit" block loading={busy}>
          변경하기
        </Button>
      </form>
    </Modal>
  );
}
