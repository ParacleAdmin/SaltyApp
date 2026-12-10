import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, Hash, ImagePlus, MessagesSquare, MoreHorizontal, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { api, fmtDate, imageToDataUrl } from '../../lib.js';
import { Avatar, Button, ErrorBox, Field, IconButton, Loading, Modal, confirmDialog, toast } from '../../components/ui.jsx';

const POLL_MS = 4000;
const MAX_IMAGES = 4;
const time = (dt) => {
  const h = Number(dt.slice(11, 13));
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${dt.slice(14, 16)}`;
};
/** Two messages in a row by the same person within 5 minutes share one name line. */
const sameRun = (a, b) =>
  a && a.user_id === b.user_id && a.created_at.slice(0, 10) === b.created_at.slice(0, 10) && new Date(b.created_at.replace(' ', 'T')) - new Date(a.created_at.replace(' ', 'T')) < 5 * 60000;

/** Text with its web addresses as links. */
function Linked({ text }) {
  const parts = text.split(/(https?:[/][/][^\s]+)/g);
  return parts.map((p, i) =>
    /^https?:[/][/]/.test(p) ? (
      <a key={i} href={p} target="_blank" rel="noopener noreferrer">
        {p}
      </a>
    ) : (
      <Fragment key={i}>{p}</Fragment>
    ),
  );
}

/** 관리자 메신저: channels like Slack, for the community's 관리자 only. */
export default function Chat() {
  const { base, refreshChatUnread } = useCommunity();
  const [channels, setChannels] = useState(null);
  const [error, setError] = useState(null);
  const [active, setActive] = useState(null); // channel id
  const [openList, setOpenList] = useState(true); // phones: the channel list or one channel
  const [editing, setEditing] = useState(null); // {} new, or a channel

  const loadChannels = useCallback(async () => {
    try {
      const list = await api(`${base}/chat/channels`);
      setChannels(list);
      setActive((a) => (a && list.some((c) => c.id === a) ? a : list[0]?.id ?? null));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [base]);
  useEffect(() => {
    loadChannels();
    const t = setInterval(() => document.visibilityState === 'visible' && loadChannels(), 15000);
    return () => clearInterval(t);
  }, [loadChannels]);

  if (!channels) return <div className="page">{error ? <ErrorBox error={error} onRetry={loadChannels} /> : <Loading />}</div>;
  const channel = channels.find((c) => c.id === active);

  return (
    <div className="page page-wide chat-page">
      <div className={`chat ${openList ? 'show-list' : 'show-room'}`}>
        <aside className="chat-side">
          <div className="chat-side-head">
            <strong>관리자 메신저</strong>
            <IconButton icon={Plus} label="채널 만들기" onClick={() => setEditing({})} />
          </div>
          <div className="chat-channels">
            {channels.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`chat-channel ${c.id === active ? 'active' : ''} ${c.unread ? 'unread' : ''}`}
                onClick={() => {
                  setActive(c.id);
                  setOpenList(false);
                }}
              >
                <Hash size={16} />
                <span className="grow">
                  {c.name}
                  {c.last && <small>{`${c.last.author}: ${c.last.body}`}</small>}
                </span>
                {c.unread > 0 && <span className="chat-badge">{c.unread > 99 ? '99+' : c.unread}</span>}
              </button>
            ))}
          </div>
          <p className="muted small chat-side-foot">관리자만 볼 수 있는 대화방이에요.</p>
        </aside>
        {channel ? (
          <Room
            key={channel.id}
            channel={channel}
            onBack={() => setOpenList(true)}
            onEdit={() => setEditing(channel)}
            onRead={() => {
              setChannels((list) => list?.map((c) => (c.id === channel.id ? { ...c, unread: 0 } : c)));
              refreshChatUnread?.();
            }}
            onSent={loadChannels}
          />
        ) : (
          <div className="chat-room chat-empty">
            <MessagesSquare size={28} />
          </div>
        )}
      </div>
      {editing && (
        <ChannelForm
          channel={editing}
          onClose={() => setEditing(null)}
          onSaved={async (id) => {
            await loadChannels();
            if (id) {
              setActive(id);
              setOpenList(false);
            }
          }}
          onDeleted={async () => {
            setActive(null);
            setOpenList(true);
            await loadChannels();
          }}
        />
      )}
    </div>
  );
}

function Room({ channel, onBack, onEdit, onRead, onSent }) {
  const { base } = useCommunity();
  const [msgs, setMsgs] = useState(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [pics, setPics] = useState([]); // pictures to send, as data URLs
  const fileRef = useRef(null);
  const [sending, setSending] = useState(false);
  const [menuFor, setMenuFor] = useState(null);
  const [editMsg, setEditMsg] = useState(null);
  const listRef = useRef(null);
  const stick = useRef(true); // keep to the bottom while the reader is there
  const lastId = useRef(0);
  const url = `${base}/chat/channels/${channel.id}`;

  const markRead = useCallback(
    async (id) => {
      if (!id) return;
      await api(`${url}/read`, { method: 'POST', body: { last_id: id } }).catch(() => {});
      onRead();
    },
    [url], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await api(`${url}/messages`);
        if (!alive) return;
        setMsgs(r.messages);
        setMore(r.more);
        lastId.current = r.messages.at(-1)?.id || 0;
        markRead(lastId.current);
      } catch (e) {
        setError(e);
      }
    })();
    return () => {
      alive = false;
    };
  }, [url, markRead]);

  // New messages every few seconds while the page is open.
  const poll = useCallback(async () => {
    if (document.visibilityState !== 'visible' || lastId.current === null) return;
    try {
      const r = await api(`${url}/messages?after=${lastId.current}`);
      if (r.messages.length) {
        setMsgs((m) => [...(m || []), ...r.messages.filter((x) => !(m || []).some((y) => y.id === x.id))]);
        lastId.current = r.messages.at(-1).id;
        markRead(lastId.current);
      }
    } catch {
      /* try again next time */
    }
  }, [url, markRead]);
  useEffect(() => {
    const t = setInterval(poll, POLL_MS);
    return () => clearInterval(t);
  }, [poll]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [msgs]);

  const loadOlder = async () => {
    const el = listRef.current;
    const h = el.scrollHeight;
    const r = await api(`${url}/messages?before=${msgs[0].id}`);
    stick.current = false;
    setMsgs((m) => [...r.messages, ...m]);
    setMore(r.more);
    requestAnimationFrame(() => (el.scrollTop = el.scrollHeight - h));
  };

  const addPics = async (files) => {
    const list = [...files].filter((f) => f.type.startsWith('image/'));
    if (!list.length) return;
    const room = MAX_IMAGES - pics.length;
    if (list.length > room) toast(`사진은 한 번에 ${MAX_IMAGES}장까지 보낼 수 있어요.`);
    try {
      const urls = await Promise.all(list.slice(0, Math.max(0, room)).map((f) => imageToDataUrl(f)));
      setPics((p) => [...p, ...urls].slice(0, MAX_IMAGES));
    } catch (e) {
      toast(e.message, 'error');
    }
  };
  const send = async () => {
    const body = text.trim();
    if ((!body && !pics.length) || sending) return;
    setSending(true);
    try {
      await api(`${url}/messages`, { method: 'POST', body: { body, images: pics } });
      setText('');
      setPics([]);
      const ta = document.querySelector('.chat-compose textarea');
      if (ta) ta.style.height = 'auto';
      stick.current = true;
      await poll();
      onSent();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setSending(false);
    }
  };
  const touch = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const onKey = (e) => {
    // Enter sends on a computer (Shift+Enter for a new line); on a phone Enter is a new line.
    if (e.key === 'Enter' && !e.shiftKey && !touch && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };
  const remove = async (m) => {
    setMenuFor(null);
    if (!(await confirmDialog('이 메시지를 지울까요?', { danger: true, okText: '지우기' }))) return;
    await api(`${base}/chat/messages/${m.id}`, { method: 'DELETE' });
    setMsgs((list) => list.filter((x) => x.id !== m.id));
  };

  return (
    <section className="chat-room">
      <header className="chat-room-head">
        <button type="button" className="icon-btn chat-back" onClick={onBack} aria-label="채널 목록">
          <ChevronLeft size={22} />
        </button>
        <div className="grow">
          <strong>
            <Hash size={16} style={{ verticalAlign: -2 }} /> {channel.name}
          </strong>
          {channel.topic && <small>{channel.topic}</small>}
        </div>
        <IconButton icon={Pencil} label="채널 설정" onClick={onEdit} size={18} />
      </header>
      <div
        className="chat-list"
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        <ErrorBox error={error} />
        {!msgs ? (
          <Loading />
        ) : (
          <>
            {more && (
              <button type="button" className="chat-older" onClick={loadOlder}>
                이전 메시지 더 보기
              </button>
            )}
            {!msgs.length && <p className="muted center chat-hello">#{channel.name}의 첫 메시지를 남겨 보세요.</p>}
            {msgs.map((m, i) => {
              const prev = msgs[i - 1];
              const newDay = !prev || prev.created_at.slice(0, 10) !== m.created_at.slice(0, 10);
              const run = !newDay && sameRun(prev, m);
              return (
                <Fragment key={m.id}>
                  {newDay && (
                    <div className="chat-day">
                      <span>{fmtDate(m.created_at.slice(0, 10), { year: true })}</span>
                    </div>
                  )}
                  <div className={`chat-msg ${run ? 'run' : ''} ${m.mine ? 'mine' : ''}`}>
                    {!m.mine && <div className="chat-msg-avatar">{!run && <Avatar name={m.author} size={34} />}</div>}
                    <div className="chat-msg-main">
                      {!run &&
                        (m.mine ? (
                          <p className="chat-msg-who">
                            <small>{time(m.created_at)}</small>
                          </p>
                        ) : (
                          <p className="chat-msg-who">
                            <strong>{m.author}</strong> <small>{time(m.created_at)}</small>
                          </p>
                        ))}
                      {m.body && (
                        <p className="chat-msg-body">
                          <Linked text={m.body} />
                          {m.edited_at && <small className="muted"> (수정됨)</small>}
                        </p>
                      )}
                      {m.images?.length > 0 && (
                        <div className={`chat-pics n${Math.min(m.images.length, 4)}`}>
                          {m.images.map((src) => (
                            <a key={src} href={src} target="_blank" rel="noopener noreferrer">
                              <img src={src} alt="" loading="lazy" onLoad={() => stick.current && listRef.current && (listRef.current.scrollTop = listRef.current.scrollHeight)} />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                    {m.mine ? (
                      <div className="chat-msg-tools">
                        <IconButton icon={MoreHorizontal} label="메시지 메뉴" size={16} onClick={() => setMenuFor(menuFor === m.id ? null : m.id)} />
                        {menuFor === m.id && (
                          <div className="switcher-menu chat-msg-menu">
                            <button
                              type="button"
                              className="switcher-item"
                              onClick={() => {
                                setMenuFor(null);
                                setEditMsg(m);
                              }}
                            >
                              <span>
                                <Pencil size={14} style={{ verticalAlign: -2 }} /> 수정
                              </span>
                            </button>
                            <button type="button" className="switcher-item" style={{ color: 'var(--danger)' }} onClick={() => remove(m)}>
                              <span>
                                <Trash2 size={14} style={{ verticalAlign: -2 }} /> 삭제
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                </Fragment>
              );
            })}
          </>
        )}
      </div>
      {pics.length > 0 && (
        <div className="chat-pick">
          {pics.map((src, i) => (
            <span key={i} className="chat-pick-item">
              <img src={src} alt="" />
              <button type="button" aria-label="사진 빼기" onClick={() => setPics((p) => p.filter((_, j) => j !== i))}>
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="chat-compose">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            addPics(e.target.files);
            e.target.value = '';
          }}
        />
        <IconButton icon={ImagePlus} label="사진 보내기" onClick={() => fileRef.current?.click()} disabled={pics.length >= MAX_IMAGES} />
        <textarea
          onPaste={(e) => {
            const files = [...(e.clipboardData?.files || [])];
            if (files.some((f) => f.type.startsWith('image/'))) {
              e.preventDefault();
              addPics(files);
            }
          }}
          className="textarea"
          rows={1}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
            e.target.style.overflowY = e.target.scrollHeight > 140 ? 'auto' : 'hidden';
          }}
          onKeyDown={onKey}
          placeholder={`#${channel.name}에 메시지 보내기`}
          maxLength={4000}
        />
        <Button icon={Send} onClick={send} loading={sending} disabled={!text.trim() && !pics.length} aria-label="보내기" />
      </div>
      {editMsg && (
        <EditMessage
          message={editMsg}
          onClose={() => setEditMsg(null)}
          onSaved={(body) => setMsgs((list) => list.map((x) => (x.id === editMsg.id ? { ...x, body, edited_at: 'now' } : x)))}
        />
      )}
    </section>
  );
}

function EditMessage({ message, onClose, onSaved }) {
  const { base } = useCommunity();
  const [body, setBody] = useState(message.body);
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`${base}/chat/messages/${message.id}`, { method: 'PATCH', body: { body } });
      onSaved(body.trim());
      onClose();
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Modal title="메시지 수정" onClose={onClose} small>
      <form onSubmit={save}>
        <textarea className="textarea" rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} autoFocus />
        <Button type="submit" block className="mt-12" loading={busy} disabled={!body.trim()}>
          저장
        </Button>
      </form>
    </Modal>
  );
}

function ChannelForm({ channel, onClose, onSaved, onDeleted }) {
  const { base } = useCommunity();
  const [name, setName] = useState(channel.name || '');
  const [topic, setTopic] = useState(channel.topic || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (channel.id) {
        await api(`${base}/chat/channels/${channel.id}`, { method: 'PATCH', body: { name, topic } });
        await onSaved(null);
      } else {
        const r = await api(`${base}/chat/channels`, { method: 'POST', body: { name, topic } });
        await onSaved(r.id);
      }
      onClose();
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!(await confirmDialog(`#${channel.name} 채널을 지울까요?`, { danger: true, okText: '지우기', detail: '채널의 메시지도 모두 지워지고 되돌릴 수 없어요.' }))) return;
    try {
      await api(`${base}/chat/channels/${channel.id}`, { method: 'DELETE' });
      toast('채널을 지웠어요.');
      onClose();
      await onDeleted();
    } catch (err) {
      setError(err);
    }
  };
  return (
    <Modal title={channel.id ? '채널 설정' : '채널 만들기'} onClose={onClose} small>
      <form onSubmit={save}>
        <ErrorBox error={error} />
        <Field label="채널 이름" required>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="예: 행사준비" autoFocus />
        </Field>
        <Field label="설명">
          <input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={100} placeholder="이 채널에서 나눌 이야기" />
        </Field>
        <Button type="submit" block loading={busy} disabled={!name.trim()}>
          저장
        </Button>
        {channel.id && (
          <Button type="button" variant="ghost" block className="mt-8" icon={Trash2} onClick={remove} style={{ color: 'var(--danger)' }}>
            채널 삭제
          </Button>
        )}
      </form>
    </Modal>
  );
}
