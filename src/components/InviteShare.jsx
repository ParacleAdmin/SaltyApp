import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy } from 'lucide-react';
import { appUrl, copyText } from '../lib.js';
import { Button, Modal, toast } from './ui.jsx';

/** The invite code, its message and QR for anyone placed in the community (코드 교체 stays with the 관리자 in 공동체 설정). */
export function InviteModal({ community, onClose }) {
  const [qr, setQr] = useState(null);
  const url = appUrl(`/join/${community.invite_code}`);
  useEffect(() => {
    QRCode.toDataURL(url, { width: 640, margin: 1 }).then(setQr);
  }, [url]);
  return (
    <Modal title="구성원 초대" onClose={onClose}>
      <p className="muted mb-16">코드나 링크를 보내면 같은 공동체에 참여할 수 있어요. 셀이나 칸은 참여한 뒤 승인을 받아 정해져요.</p>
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
      </div>
      <div className="qr-wrap mt-12">{qr && <img src={qr} alt="초대 QR 코드" />}</div>
    </Modal>
  );
}
