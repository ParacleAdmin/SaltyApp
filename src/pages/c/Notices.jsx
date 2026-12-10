import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, Megaphone, Newspaper, Pencil, Pin, Plus, Trash2 } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, appUrl, fmtDate, useApi } from '../../lib.js';
import { Badge, Button, Empty, ErrorBox, Field, IconButton, Loading, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

/** 공지사항: what the 관리자 announces, with the published 주보 listed beside it. */
export default function Notices() {
  const { base, me } = useCommunity();
  const { data, error, loading, reload } = useApi(`${base}/notices`);
  const [params] = useSearchParams();
  const [open, setOpen] = useState(Number(params.get('open')) || null);
  const [editing, setEditing] = useState(null); // {} = new, or the notice

  const remove = async (n) => {
    if (!(await confirmDialog('공지를 지울까요?', { okText: '지우기', danger: true, detail: `"${n.title}" 공지가 지워져요. 되돌릴 수 없어요.` }))) return;
    try {
      await api(`${base}/notices/${n.id}`, { method: 'DELETE' });
      toast('공지를 지웠어요');
      reload();
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  return (
    <div className="page">
      <PageHeader
        title="공지사항"
        sub="공동체에 전하는 소식과 주보를 모아 봐요."
        actions={
          me.isAdmin && (
            <>
              <Link to={`${base}/bulletins`} className="btn btn-secondary btn-sm">
                <Newspaper size={15} /> 주보 관리
              </Link>
              <Button size="sm" icon={Plus} onClick={() => setEditing({})}>
                공지 쓰기
              </Button>
            </>
          )
        }
      />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && !data.notices.length && !data.bulletins.length ? (
        <Empty icon={Megaphone} title="아직 공지가 없어요">
          {me.isAdmin ? '공지 쓰기로 첫 공지를 남겨 보세요.' : '새 공지가 올라오면 여기에 보여요.'}
        </Empty>
      ) : (
        <div className="list">
          {data?.notices.map((n) => {
            const isOpen = open === n.id;
            return (
              <div key={n.id} className="notice-item">
                <button type="button" className="notice-head" onClick={() => setOpen(isOpen ? null : n.id)} aria-expanded={isOpen}>
                  <span className="grow">
                    {n.pinned ? <Pin size={14} className="notice-pin" /> : null} <strong>{n.title}</strong>
                    <small className="muted"> · {fmtDate(n.created_at.slice(0, 10))}</small>
                  </span>
                  <ChevronDown size={18} className={isOpen ? 'flip' : ''} />
                </button>
                {isOpen && (
                  <div className="notice-body">
                    <p className="pre">{n.body || '(내용 없음)'}</p>
                    {me.isAdmin && (
                      <div className="row gap-4 mt-8">
                        <IconButton icon={Pencil} label="고치기" size={16} onClick={() => setEditing(n)} />
                        <IconButton icon={Trash2} label="지우기" size={16} onClick={() => remove(n)} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {data?.bulletins.map((b) => (
            <a key={`b${b.id}`} href={appUrl(`/b/${b.slug}`)} target="_blank" rel="noreferrer" className="notice-item notice-head">
              <span className="grow">
                <Badge tone="blue">주보</Badge> <strong>{b.title}</strong>
                <small className="muted"> · {fmtDate(b.date)}</small>
              </span>
            </a>
          ))}
        </div>
      )}
      {editing && (
        <NoticeModal
          base={base}
          notice={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

function NoticeModal({ base, notice, onClose, onSaved }) {
  const [title, setTitle] = useState(notice.title || '');
  const [body, setBody] = useState(notice.body || '');
  const [pinned, setPinned] = useState(!!notice.pinned);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const payload = { title, body, pinned };
      if (notice.id) await api(`${base}/notices/${notice.id}`, { method: 'PATCH', body: payload });
      else await api(`${base}/notices`, { method: 'POST', body: payload });
      toast(notice.id ? '공지를 고쳤어요' : '공지를 올렸어요');
      onSaved();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <Modal
      title={notice.id ? '공지 고치기' : '공지 쓰기'}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button onClick={save} loading={busy}>
            {notice.id ? '저장' : '올리기'}
          </Button>
        </>
      }
    >
      <ErrorBox error={error} />
      <Field label="제목">
        <input className="input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} autoFocus />
      </Field>
      <Field label="내용" hint="4000자까지 쓸 수 있어요.">
        <textarea className="textarea" rows={7} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <label className="row gap-8">
        <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> 맨 위에 고정
      </label>
    </Modal>
  );
}
