import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { Copy, LogOut, QrCode, RefreshCw } from 'lucide-react';
import { useAuth } from '../../auth.jsx';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, appUrl, copyText, useApi } from '../../lib.js';
import { Avatar, Badge, Button, ErrorBox, Field, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

const KINDS = ['교육부', '중고등부', '청년부', '장년부', '찬양팀', '기타'];

export default function Settings() {
  const { base, me, community, reload } = useCommunity();
  const { user, refresh } = useAuth();
  const navigate = useNavigate();

  const leave = async () => {
    if (!(await confirmDialog(`'${community.name}' 공동체에서 나갈까요?`, { danger: true, okText: '나가기', detail: '명부 기록은 공동체에 남아요.' })))
      return;
    try {
      await api(`${base}/leave`, { method: 'POST' });
      await refresh();
      navigate('/', { replace: true });
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className="page">
      <PageHeader title="공동체 설정" />
      {me.isAdmin && (
        <>
          <InfoForm community={community} onSaved={() => (reload(), refresh())} />
          <InviteCard community={community} onChanged={reload} />
          <UsersCard me={user} />
        </>
      )}
      <div className="section-title">
        <h2>공동체 나가기</h2>
      </div>
      <div className="card row between gap-12">
        <p className="muted grow">나가면 이 공동체의 큐티·나눔·출석 화면을 볼 수 없어요.</p>
        <Button variant="danger-ghost" icon={LogOut} onClick={leave}>
          나가기
        </Button>
      </div>
    </div>
  );
}

function InfoForm({ community, onSaved }) {
  const { base } = useCommunity();
  const [form, setForm] = useState({
    name: community.name,
    church_name: community.church_name || '',
    kind: community.kind || '기타',
    cell_label: community.cell_label || '셀',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(base, { method: 'PATCH', body: form });
      toast('저장했어요');
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card" onSubmit={submit}>
      <p className="card-title mb-16">기본 정보</p>
      <ErrorBox error={error} />
      <div className="grid-2">
        <Field label="교회 이름">
          <input className="input" value={form.church_name} onChange={set('church_name')} />
        </Field>
        <Field label="공동체 이름" required>
          <input className="input" value={form.name} onChange={set('name')} required />
        </Field>
        <Field label="유형">
          <select className="select" value={form.kind} onChange={set('kind')}>
            {KINDS.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </Field>
        <Field label="소그룹 이름" hint="예) 셀, 반, 목장, 조">
          <input className="input" value={form.cell_label} onChange={set('cell_label')} maxLength={12} />
        </Field>
      </div>
      <Button type="submit" loading={busy}>
        저장
      </Button>
    </form>
  );
}

function InviteCard({ community, onChanged }) {
  const { base } = useCommunity();
  const [qr, setQr] = useState(null);
  const url = appUrl(`/join/${community.invite_code}`);
  const [showQr, setShowQr] = useState(false);
  useEffect(() => {
    if (showQr) QRCode.toDataURL(url, { width: 640, margin: 1 }).then(setQr);
  }, [showQr, url]);

  const regenerate = async () => {
    if (!(await confirmDialog('초대 코드를 새로 만들까요?', { detail: '이전 코드와 링크로는 더 이상 참여할 수 없어요.' }))) return;
    await api(`${base}/invite-code`, { method: 'POST' });
    onChanged();
    toast('새 초대 코드를 만들었어요');
  };

  return (
    <div className="card">
      <p className="card-title">구성원 초대</p>
      <p className="muted mb-16">코드나 링크를 단체방에 공유하세요. 가입한 사람은 명부의 같은 이름(+연락처)과 자동으로 연결돼요.</p>
      <div className="code-box">{community.invite_code}</div>
      <div className="row gap-8 wrap mt-12">
        <Button
          icon={Copy}
          onClick={async () => {
            await copyText(`[${community.name}] 공동체에 초대합니다.\n초대 코드: ${community.invite_code}\n${url}`);
            toast('초대 메시지를 복사했어요');
          }}
        >
          초대 메시지 복사
        </Button>
        <Button variant="secondary" icon={QrCode} onClick={() => setShowQr(true)}>
          QR
        </Button>
        <Button variant="ghost" icon={RefreshCw} onClick={regenerate}>
          코드 새로 만들기
        </Button>
      </div>
      {showQr && (
        <Modal title="초대 QR" onClose={() => setShowQr(false)}>
          <div className="qr-wrap">{qr && <img src={qr} alt="초대 QR 코드" />}</div>
        </Modal>
      )}
    </div>
  );
}

function UsersCard({ me }) {
  const { base, reload: reloadCommunity } = useCommunity();
  const { data, error, reload } = useApi(`${base}/users`);
  const { data: members } = useApi(`${base}/members`);
  const [editing, setEditing] = useState(null);

  return (
    <>
      <div className="section-title">
        <h2>앱 사용자 · 권한 {data && <span className="muted">{data.length}명</span>}</h2>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      <div className="list">
        {data?.map((u) => (
          <button key={u.id} className="list-item" onClick={() => setEditing(u)}>
            <Avatar name={u.name} />
            <div className="grow">
              <div className="list-title">
                {u.name} {u.id === me.id && <span className="muted small">(나)</span>}
              </div>
              <div className="list-sub">
                {u.email}
                {u.member_name ? ` · 명부: ${u.member_name}` : ' · 명부 연결 안 됨'}
              </div>
            </div>
            <Badge tone={u.role === 'admin' ? 'blue' : 'gray'}>{u.role === 'admin' ? '관리자' : '구성원'}</Badge>
          </button>
        ))}
      </div>
      <p className="muted small mt-8">셀 리더는 셀 관리에서 리더로 지정하면 자동으로 담당 셀의 출석을 체크할 수 있어요.</p>
      {editing && (
        <UserModal
          user={editing}
          isSelf={editing.id === me.id}
          members={members || []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            reload();
            reloadCommunity();
          }}
        />
      )}
    </>
  );
}

function UserModal({ user, isSelf, members, onClose, onSaved }) {
  const { base } = useCommunity();
  const [role, setRole] = useState(user.role);
  const [memberId, setMemberId] = useState(user.member_id || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const candidates = members.filter((m) => !m.user_id || m.id === user.member_id);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/users/${user.id}`, { method: 'PATCH', body: { role, member_id: memberId || null } });
      toast('저장했어요');
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const kick = async () => {
    if (!(await confirmDialog(`${user.name}님을 공동체에서 내보낼까요?`, { danger: true, okText: '내보내기' }))) return;
    await api(`${base}/users/${user.id}`, { method: 'DELETE' });
    onSaved();
    onClose();
  };

  return (
    <Modal title={user.name} onClose={onClose}>
      <ErrorBox error={error} />
      <p className="muted mb-16">{user.email}</p>
      <Field label="권한">
        <div className="chips">
          {[
            ['admin', '관리자'],
            ['member', '구성원'],
          ].map(([v, l]) => (
            <button key={v} type="button" className={`chip ${role === v ? 'active' : ''}`} onClick={() => setRole(v)}>
              {l}
            </button>
          ))}
        </div>
      </Field>
      <Field label="명부 연결" hint="출석·QR 체크인·기도제목 공개 범위에 쓰여요.">
        <select className="select" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
          <option value="">연결 안 함</option>
          {candidates.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {m.cell_name ? ` · ${m.cell_name}` : ''}
              {m.phone ? ` · ${m.phone}` : ''}
            </option>
          ))}
        </select>
      </Field>
      <Button block loading={busy} onClick={save}>
        저장
      </Button>
      {!isSelf && (
        <Button variant="danger-ghost" block className="mt-8" onClick={kick}>
          공동체에서 내보내기
        </Button>
      )}
    </Modal>
  );
}
