import { useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { HandHeart, ImagePlus, MessageCircle, Send, Trash2, X } from 'lucide-react';
import { useAuth } from '../../auth.jsx';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, imageToDataUrl, timeAgo, useApi } from '../../lib.js';
import { Avatar, Button, Empty, ErrorBox, IconButton, Loading, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

export function ShareTabs() {
  const { base, me } = useCommunity();
  if (me.plain) return null; // 그냥 참여하기: only 홈 and 묵상, no tabs
  return (
    <div className="chips mb-16">
      <NavLink to={`${base}/board`} className={({ isActive }) => `chip ${isActive ? 'active' : ''}`}>
        나눔
      </NavLink>
      <NavLink to={`${base}/sermons`} className={({ isActive }) => `chip ${isActive ? 'active' : ''}`}>
        설교
      </NavLink>
      <NavLink to={`${base}/prayers`} className={({ isActive }) => `chip ${isActive ? 'active' : ''}`}>
        기도제목
      </NavLink>
      <NavLink to={`${base}/qt`} className={({ isActive }) => `chip ${isActive ? 'active' : ''}`}>
        묵상
      </NavLink>
    </div>
  );
}

export default function Board() {
  const { base } = useCommunity();
  const { data, error, loading, reload, setData } = useApi(`${base}/posts`);
  const [more, setMore] = useState(true);

  const loadMore = async () => {
    const last = data[data.length - 1];
    const older = await api(`${base}/posts?before=${last.id}`);
    setData((d) => [...d, ...older]);
    if (older.length < 20) setMore(false);
  };

  return (
    <div className="page">
      <PageHeader title="나눔" sub="일상과 은혜를 자유롭게 나눠요." />
      <ShareTabs />
      <Composer onPosted={reload} />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !data?.length ? (
        <Empty icon={MessageCircle} title="아직 나눔이 없어요">
          첫 번째 이야기를 남겨 보세요.
        </Empty>
      ) : (
        <>
          {data.map((p) => (
            <Post key={p.id} post={p} onChange={(np) => setData((d) => d.map((x) => (x.id === p.id ? np : x)))} onRemoved={() => setData((d) => d.filter((x) => x.id !== p.id))} reload={reload} />
          ))}
          {more && data.length >= 20 && (
            <Button variant="ghost" block className="mt-12" onClick={loadMore}>
              더 보기
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function Composer({ onPosted }) {
  const { base } = useCommunity();
  const { user } = useAuth();
  const [body, setBody] = useState('');
  const [image, setImage] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      setImage(await imageToDataUrl(f));
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const submit = async () => {
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api(`${base}/posts`, { method: 'POST', body: { body, image } });
      setBody('');
      setImage(null);
      onPosted();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card composer mb-12">
      <div className="row gap-12" style={{ alignItems: 'flex-start' }}>
        <Avatar name={user.name} />
        <textarea className="textarea grow" value={body} onChange={(e) => setBody(e.target.value)} placeholder="새로운 나눔을 남겨 보세요" rows={3} />
      </div>
      {image && (
        <div className="thumb-preview">
          <img src={image} alt="첨부 이미지 미리보기" />
          <button className="icon-btn" aria-label="이미지 삭제" onClick={() => setImage(null)}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="composer-foot">
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={pick} />
        <Button variant="ghost" size="sm" icon={ImagePlus} onClick={() => fileRef.current.click()}>
          사진
        </Button>
        <Button size="sm" icon={Send} loading={busy} disabled={!body.trim()} onClick={submit}>
          올리기
        </Button>
      </div>
    </div>
  );
}

function Post({ post, onChange, onRemoved, reload }) {
  const { base, me } = useCommunity();
  const { user } = useAuth();
  const [comment, setComment] = useState('');

  const react = async () => {
    const r = await api(`${base}/posts/${post.id}/react`, { method: 'POST' });
    onChange({ ...post, reacted: r.reacted, amen: r.amen });
  };
  const addComment = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return;
    try {
      await api(`${base}/posts/${post.id}/comments`, { method: 'POST', body: { body: comment } });
      setComment('');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const remove = async () => {
    if (!(await confirmDialog('나눔을 삭제할까요?', { danger: true, okText: '삭제' }))) return;
    await api(`${base}/posts/${post.id}`, { method: 'DELETE' });
    onRemoved();
  };
  const removeComment = async (c) => {
    if (!(await confirmDialog('댓글을 삭제할까요?', { danger: true, okText: '삭제' }))) return;
    await api(`${base}/comments/${c.id}`, { method: 'DELETE' });
    onChange({ ...post, comments: post.comments.filter((x) => x.id !== c.id) });
  };

  return (
    <div className="card">
      <div className="post-head">
        <Avatar name={post.author} />
        <div className="grow">
          <p className="strong">{post.author}</p>
          <p className="muted small">{timeAgo(post.created_at)}</p>
        </div>
        {(post.mine || me.isAdmin) && <IconButton icon={Trash2} label="삭제" size={17} onClick={remove} />}
      </div>
      <p className="post-body">{post.body}</p>
      {post.image && <img className="post-img" src={post.image} alt="" loading="lazy" />}
      <div className="post-actions">
        <button className={`react-btn ${post.reacted ? 'on' : ''}`} onClick={react}>
          <HandHeart size={15} /> 아멘 {post.amen > 0 && post.amen}
        </button>
        <span className="react-btn" style={{ border: 'none' }}>
          <MessageCircle size={15} /> 댓글 {post.comments.length}
        </span>
      </div>
      <div className="comments">
        {post.comments.map((c) => (
          <div key={c.id} className="comment">
            <div className="grow">
              <b>{c.author}</b>
              <span className="pre">{c.body}</span>
              <span className="muted small"> · {timeAgo(c.created_at)}</span>
            </div>
            {(c.user_id === user.id || me.isAdmin) && (
              <button className="btn btn-ghost btn-sm" style={{ height: 24, padding: '0 6px' }} onClick={() => removeComment(c)}>
                삭제
              </button>
            )}
          </div>
        ))}
        <form className="comment-form" onSubmit={addComment}>
          <input className="input input-sm" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="답글 달기" />
          <Button size="sm" variant="secondary" type="submit" disabled={!comment.trim()}>
            등록
          </Button>
        </form>
      </div>
    </div>
  );
}
