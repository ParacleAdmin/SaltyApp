import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  BookOpen,
  Copy,
  Eye,
  Image as ImageIcon,
  ListOrdered,
  Megaphone,
  Music,
  Plus,
  Send,
  Share2,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import BulletinView from '../../components/BulletinView.jsx';
import { api, appUrl, copyText, imageToDataUrl, useApi } from '../../lib.js';
import { Badge, Button, ErrorBox, Field, IconButton, Loading, Modal, PageHeader, confirmDialog, toast } from '../../components/ui.jsx';

const BLOCKS = {
  sermon: { label: '설교', icon: BookMarked, make: () => ({ title: '말씀', sermonTitle: '', preacher: '', reference: '' }) },
  scripture: { label: '본문 말씀', icon: BookOpen, make: () => ({ title: '본문 말씀', reference: '', text: '' }) },
  order: { label: '예배 순서 · 섬기는 이', icon: ListOrdered, make: () => ({ title: '예배 순서', items: [{ label: '', person: '' }] }) },
  songs: { label: '찬양 콘티', icon: Music, make: () => ({ title: '찬양 콘티', items: [{ title: '', key: '', note: '' }] }) },
  notice: { label: '광고', icon: Megaphone, make: () => ({ title: '광고', items: [''] }) },
  text: { label: '글', icon: Type, make: () => ({ title: '', body: '' }) },
  image: { label: '이미지 · 악보', icon: ImageIcon, make: () => ({ title: '', url: null, caption: '' }) },
};
const uid = () => Math.random().toString(36).slice(2, 10);

export default function BulletinEdit() {
  const { bid } = useParams();
  const { base, me, community } = useCommunity();
  const { data, error, loading, reload } = useApi(`${base}/bulletins/${bid}`);

  if (loading && !data) return <Loading />;
  if (error && !data)
    return (
      <div className="page">
        <ErrorBox error={error} onRetry={reload} />
      </div>
    );
  if (!me.isAdmin)
    return (
      <div className="page">
        <PageHeader back={`${base}/bulletins`} title={data.title} />
        <BulletinView bulletin={data} community={community} />
        <ShareButtons slug={data.slug} />
      </div>
    );
  return <Editor key={data.id} initial={data} />;
}

function ShareButtons({ slug }) {
  const url = appUrl(`/b/${slug}`);
  return (
    <div className="row gap-8 mt-16" style={{ justifyContent: 'center' }}>
      <Button
        variant="secondary"
        icon={Copy}
        onClick={async () => {
          await copyText(url);
          toast('주보 링크를 복사했어요');
        }}
      >
        링크 복사
      </Button>
      <a className="btn btn-secondary" href={url} target="_blank" rel="noreferrer">
        <Eye size={17} /> 새 창에서 보기
      </a>
    </div>
  );
}

function Editor({ initial }) {
  const { base, community } = useCommunity();
  const navigate = useNavigate();
  const [doc, setDoc] = useState({ title: initial.title, date: initial.date, blocks: initial.blocks });
  const [published, setPublished] = useState(!!initial.published);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [preview, setPreview] = useState(false);

  useEffect(() => {
    const warn = (e) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = (fn) => {
    setDoc((d) => fn(d));
    setDirty(true);
  };
  const setBlock = (id, patch) => update((d) => ({ ...d, blocks: d.blocks.map((b) => (b.id === id ? { ...b, ...patch } : b)) }));
  const move = (idx, dir) =>
    update((d) => {
      const blocks = [...d.blocks];
      const j = idx + dir;
      if (j < 0 || j >= blocks.length) return d;
      [blocks[idx], blocks[j]] = [blocks[j], blocks[idx]];
      return { ...d, blocks };
    });
  const removeBlock = (id) => update((d) => ({ ...d, blocks: d.blocks.filter((b) => b.id !== id) }));
  const addBlock = (type) => {
    update((d) => ({ ...d, blocks: [...d.blocks, { id: uid(), type, ...BLOCKS[type].make() }] }));
    setAdding(false);
  };

  const save = async (quiet = false) => {
    setBusy(true);
    try {
      const r = await api(`${base}/bulletins/${initial.id}`, { method: 'PUT', body: doc });
      setDoc({ title: r.title, date: r.date, blocks: r.blocks });
      setDirty(false);
      if (!quiet) toast('저장했어요');
      return true;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const publish = async (on) => {
    if (on && !(await save(true))) return;
    await api(`${base}/bulletins/${initial.id}/publish`, { method: 'POST', body: { published: on } });
    setPublished(on);
    toast(on ? '주보를 발행했어요' : '발행을 취소했어요');
    if (on) setSharing(true);
  };
  const remove = async () => {
    if (!(await confirmDialog('주보를 삭제할까요?', { danger: true, okText: '삭제', detail: '공유된 링크도 더 이상 열리지 않아요.' }))) return;
    await api(`${base}/bulletins/${initial.id}`, { method: 'DELETE' });
    setDirty(false);
    navigate(`${base}/bulletins`, { replace: true });
  };

  return (
    <div className="page page-wide" style={{ maxWidth: 1200 }}>
      <PageHeader
        back={`${base}/bulletins`}
        title="주보 편집"
        sub={published ? '발행된 주보예요. 저장하면 공유된 링크에도 바로 반영돼요.' : '임시저장 상태예요. 발행하면 링크로 볼 수 있어요.'}
        actions={
          <>
            <Button size="sm" variant="secondary" className="hide-desktop" icon={Eye} onClick={() => setPreview(true)}>
              미리보기
            </Button>
            <Button size="sm" variant="secondary" loading={busy} disabled={!dirty} onClick={() => save()}>
              {dirty ? '저장' : '저장됨'}
            </Button>
            {published ? (
              <>
                <Button size="sm" variant="soft" icon={Share2} onClick={() => setSharing(true)}>
                  공유
                </Button>
                <Button size="sm" variant="ghost" onClick={() => publish(false)}>
                  발행 취소
                </Button>
              </>
            ) : (
              <Button size="sm" icon={Send} onClick={() => publish(true)}>
                발행하기
              </Button>
            )}
            <IconButton icon={Trash2} label="삭제" onClick={remove} />
          </>
        }
      />

      <div className="editor-layout">
        <div>
          <div className="card mb-12">
            <div className="grid-2">
              <Field label="예배 이름">
                <input className="input" value={doc.title} onChange={(e) => update((d) => ({ ...d, title: e.target.value }))} />
              </Field>
              <Field label="날짜">
                <input className="input" type="date" value={doc.date} onChange={(e) => update((d) => ({ ...d, date: e.target.value }))} />
              </Field>
            </div>
          </div>

          {doc.blocks.map((b, idx) => (
            <div key={b.id} className="block-editor">
              <div className="block-head">
                <Badge tone="blue">{BLOCKS[b.type]?.label}</Badge>
                <input
                  className="input input-sm grow"
                  value={b.title || ''}
                  onChange={(e) => setBlock(b.id, { title: e.target.value })}
                  placeholder="블록 제목"
                  aria-label="블록 제목"
                />
                <IconButton icon={ArrowUp} label="위로" size={17} onClick={() => move(idx, -1)} disabled={idx === 0} />
                <IconButton icon={ArrowDown} label="아래로" size={17} onClick={() => move(idx, 1)} disabled={idx === doc.blocks.length - 1} />
                <IconButton icon={Trash2} label="블록 삭제" size={17} onClick={() => removeBlock(b.id)} />
              </div>
              <BlockFields block={b} set={(patch) => setBlock(b.id, patch)} />
            </div>
          ))}

          <Button variant="secondary" block icon={Plus} className="mt-12" onClick={() => setAdding(true)}>
            블록 추가
          </Button>
        </div>

        <div className="editor-preview hide-mobile">
          <BulletinView bulletin={doc} community={community} />
        </div>
      </div>

      {adding && (
        <Modal title="블록 추가" onClose={() => setAdding(false)}>
          <div className="add-block-grid">
            {Object.entries(BLOCKS).map(([type, def]) => (
              <button key={type} className="add-block" onClick={() => addBlock(type)}>
                <def.icon size={18} color="var(--primary)" />
                {def.label}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {preview && (
        <Modal title="미리보기" onClose={() => setPreview(false)} wide>
          <BulletinView bulletin={doc} community={community} />
        </Modal>
      )}
      {sharing && <ShareModal slug={initial.slug} title={doc.title} onClose={() => setSharing(false)} />}
    </div>
  );
}

function ListEditor({ items, onChange, render, empty }) {
  return (
    <div>
      {items.map((it, i) => (
        <div key={i} className="item-row">
          {render(it, (v) => onChange(items.map((x, j) => (j === i ? v : x))))}
          <IconButton icon={X} label="항목 삭제" size={16} onClick={() => onChange(items.filter((_, j) => j !== i))} />
        </div>
      ))}
      <Button size="sm" variant="ghost" icon={Plus} onClick={() => onChange([...items, empty()])} className="mb-12">
        항목 추가
      </Button>
    </div>
  );
}

function BlockFields({ block: b, set }) {
  const fileRef = useRef(null);
  switch (b.type) {
    case 'sermon':
      return (
        <>
          <Field label="설교 제목">
            <input className="input" value={b.sermonTitle || ''} onChange={(e) => set({ sermonTitle: e.target.value })} />
          </Field>
          <div className="grid-2">
            <Field label="본문">
              <input className="input" value={b.reference || ''} onChange={(e) => set({ reference: e.target.value })} placeholder="마태복음 5:13" />
            </Field>
            <Field label="설교자">
              <input className="input" value={b.preacher || ''} onChange={(e) => set({ preacher: e.target.value })} placeholder="김OO 목사" />
            </Field>
          </div>
        </>
      );
    case 'scripture':
      return (
        <>
          <Field label="본문 위치">
            <input className="input" value={b.reference || ''} onChange={(e) => set({ reference: e.target.value })} placeholder="마태복음 5:13-16" />
          </Field>
          <Field label="말씀">
            <textarea className="textarea" rows={5} value={b.text || ''} onChange={(e) => set({ text: e.target.value })} />
          </Field>
        </>
      );
    case 'order':
      return (
        <ListEditor
          items={b.items || []}
          onChange={(items) => set({ items })}
          empty={() => ({ label: '', person: '' })}
          render={(it, up) => (
            <>
              <input className="input input-sm" style={{ flex: 1 }} value={it.label || ''} onChange={(e) => up({ ...it, label: e.target.value })} placeholder="순서 (예: 대표기도)" />
              <input className="input input-sm" style={{ flex: 1 }} value={it.person || ''} onChange={(e) => up({ ...it, person: e.target.value })} placeholder="섬기는 이" />
            </>
          )}
        />
      );
    case 'songs':
      return (
        <ListEditor
          items={b.items || []}
          onChange={(items) => set({ items })}
          empty={() => ({ title: '', key: '', note: '' })}
          render={(it, up) => (
            <>
              <input className="input input-sm" style={{ flex: 2 }} value={it.title || ''} onChange={(e) => up({ ...it, title: e.target.value })} placeholder="곡 제목" />
              <input className="input input-sm" style={{ width: 64 }} value={it.key || ''} onChange={(e) => up({ ...it, key: e.target.value })} placeholder="Key" />
              <input className="input input-sm" style={{ flex: 1.5 }} value={it.note || ''} onChange={(e) => up({ ...it, note: e.target.value })} placeholder="메모" />
            </>
          )}
        />
      );
    case 'notice':
      return (
        <ListEditor
          items={b.items || []}
          onChange={(items) => set({ items })}
          empty={() => ''}
          render={(it, up) => (
            <textarea className="textarea" rows={2} style={{ minHeight: 48 }} value={it || ''} onChange={(e) => up(e.target.value)} placeholder="광고 내용" />
          )}
        />
      );
    case 'text':
      return (
        <Field>
          <textarea className="textarea" rows={4} value={b.body || ''} onChange={(e) => set({ body: e.target.value })} placeholder="자유롭게 적어 주세요" />
        </Field>
      );
    case 'image':
      return (
        <>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) set({ url: await imageToDataUrl(f, 2000) });
            }}
          />
          {b.url ? (
            <div className="thumb-preview mb-12">
              <img src={b.url} alt="" style={{ maxHeight: 200 }} />
              <button className="icon-btn" aria-label="이미지 삭제" onClick={() => set({ url: null })}>
                <X size={14} />
              </button>
            </div>
          ) : (
            <Button size="sm" variant="secondary" icon={ImageIcon} className="mb-12" onClick={() => fileRef.current.click()}>
              이미지 선택
            </Button>
          )}
          <Field>
            <input className="input" value={b.caption || ''} onChange={(e) => set({ caption: e.target.value })} placeholder="설명 (선택)" />
          </Field>
        </>
      );
    default:
      return null;
  }
}

function ShareModal({ slug, title, onClose }) {
  const url = appUrl(`/b/${slug}`);
  const [img, setImg] = useState(null);
  useEffect(() => {
    QRCode.toDataURL(url, { width: 640, margin: 1 }).then(setImg);
  }, [url]);
  return (
    <Modal title="주보 공유" onClose={onClose}>
      <div className="qr-wrap">
        <p className="muted">링크를 단체방에 보내거나, QR을 인쇄해 예배당 입구에 붙여 두세요.</p>
        {img && <img src={img} alt="주보 QR 코드" />}
        <p className="small muted" style={{ wordBreak: 'break-all' }}>
          {url}
        </p>
        <div className="row gap-8 wrap" style={{ justifyContent: 'center' }}>
          <Button
            icon={Copy}
            onClick={async () => {
              await copyText(`${title}\n${url}`);
              toast('주보 링크를 복사했어요');
            }}
          >
            링크 복사
          </Button>
          {img && (
            <a className="btn btn-secondary" href={img} download={`주보_QR.png`}>
              QR 저장
            </a>
          )}
          <a className="btn btn-secondary" href={url} target="_blank" rel="noreferrer">
            <Eye size={17} /> 열어 보기
          </a>
        </div>
      </div>
    </Modal>
  );
}
