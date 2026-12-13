import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ImagePlus, Send, X } from 'lucide-react';
import { api, imageToDataUrl, timeAgo, useApi } from '../lib.js';
import { Badge, Button, ErrorBox, Field, Modal, confirmDialog, toast } from './ui.jsx';
import { useCommunity } from './CommunityLayout.jsx';

const MAX_IMAGES = 6;

/**
 * 문제 알리기: anyone tells the community's admins what went wrong, with a screenshot if they like.
 * The page they were on and their device go along by themselves, to help find the cause.
 */
export function ReportModal({ base, onClose }) {
  const { pathname } = useLocation();
  const [body, setBody] = useState('');
  const [images, setImages] = useState([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const pick = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    const room = MAX_IMAGES - images.length;
    if (files.length > room) toast(`사진은 ${MAX_IMAGES}장까지예요.`, 'error');
    try {
      const added = [];
      for (const f of files.slice(0, Math.max(room, 0))) added.push(await imageToDataUrl(f, 1200));
      setImages((cur) => [...cur, ...added]);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api(`${base}/reports`, {
        method: 'POST',
        body: { body, images, page: pathname, device: navigator.userAgent.slice(0, 300) },
      });
      toast('보냈어요. 개발자가 확인할 거예요.');
      onClose();
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };

  return (
    <Modal title="문제 알리기" onClose={onClose}>
      <form onSubmit={submit}>
        <Field label="어떤 문제가 있었나요?" hint="무엇을 하다가 어떤 일이 생겼는지 적어 주세요. 예) 출석 체크에서 이름을 눌렀는데 아무 반응이 없어요.">
          <textarea className="textarea" rows={5} value={body} onChange={(e) => setBody(e.target.value)} maxLength={3000} autoFocus required />
        </Field>
        {images.length > 0 && (
          <div className="row gap-8 wrap mb-12">
            {images.map((src, i) => (
              <div key={i} className="thumb-preview">
                <img src={src} alt={`화면 캡처 미리보기 ${i + 1}`} />
                <button type="button" className="icon-btn" aria-label={`${i + 1}번째 이미지 삭제`} onClick={() => setImages((cur) => cur.filter((_, j) => j !== i))}>
                  <X size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={pick} />
        <div className="row between gap-8">
          <Button type="button" variant="ghost" size="sm" icon={ImagePlus} onClick={() => fileRef.current.click()} disabled={images.length >= MAX_IMAGES}>
            {images.length ? `사진 더 붙이기 (${images.length}/${MAX_IMAGES})` : '화면 캡처 붙이기'}
          </Button>
          <Button type="submit" icon={Send} loading={busy} disabled={!body.trim()}>
            보내기
          </Button>
        </div>
        <p className="muted small mt-12">지금 보던 화면과 기기 정보가 함께 가요.</p>
      </form>
    </Modal>
  );
}

export const REPORT_STATUS = {
  new: { label: '새 알림', tone: 'red' },
  seen: { label: '확인함', tone: 'blue' },
  done: { label: '해결됨', tone: 'gray' },
};

/** A short name for a browser's user agent: 'iPhone · Safari', 'Windows · Chrome' … */
export function deviceName(ua = '') {
  const os = /iPhone|iPad/.test(ua) ? (ua.includes('iPad') ? 'iPad' : 'iPhone') : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : '';
  const app = /KAKAOTALK/i.test(ua) ? '카카오톡' : /SamsungBrowser/.test(ua) ? '삼성 인터넷' : /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : '';
  return [os, app].filter(Boolean).join(' · ') || '알 수 없는 기기';
}
