import { useState } from 'react';
import { Megaphone, Pencil } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { useCommunity } from './CommunityLayout.jsx';
import { api } from '../lib.js';
import { Button, ErrorBox, Field, IconButton, Modal, toast } from './ui.jsx';

/** 홈's left card: "OOO님 환영합니다" and the message the 관리자 leaves for everyone. */
export default function HomeWelcome() {
  const { base, me, community, reload } = useCommunity();
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const notice = (community.home_notice || '').trim();

  return (
    <div className="card welcome-card">
      <div className="row between">
        <span className="label-sm">
          <Megaphone size={15} /> 안내
        </span>
        {me.isAdmin && <IconButton icon={Pencil} label="안내 메시지 쓰기" size={16} onClick={() => setEditing(true)} />}
      </div>
      <h2 className="welcome-title">{user?.name}님 환영합니다</h2>
      {notice ? (
        <p className="pre welcome-text">{notice}</p>
      ) : (
        <p className="muted welcome-text">
          {me.isAdmin ? '구성원에게 전할 안내 메시지를 남겨 보세요. 연필 버튼을 누르면 쓸 수 있어요.' : `${community.name}에 함께해 주셔서 감사해요.`}
        </p>
      )}
      {editing && (
        <NoticeModal
          base={base}
          initial={community.home_notice || ''}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      )}
    </div>
  );
}

function NoticeModal({ base, initial, onClose, onSaved }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async (value) => {
    setBusy(true);
    setError(null);
    try {
      await api(`${base}/home-notice`, { method: 'PUT', body: { text: value } });
      toast(value.trim() ? '안내 메시지를 올렸어요' : '안내 메시지를 지웠어요');
      onSaved();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <Modal
      title="안내 메시지"
      onClose={onClose}
      small
      footer={
        <>
          {initial && (
            <Button variant="danger-ghost" onClick={() => save('')} disabled={busy}>
              지우기
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button onClick={() => save(text)} loading={busy}>
            저장
          </Button>
        </>
      }
    >
      <ErrorBox error={error} />
      <Field label="홈에 보일 메시지" hint="모든 구성원의 홈 화면에 나와요. 300자까지 쓸 수 있어요.">
        <textarea className="textarea" rows={5} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} placeholder="예: 이번 주 수련회 신청은 금요일까지예요." autoFocus />
      </Field>
    </Modal>
  );
}
