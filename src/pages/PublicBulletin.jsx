import { useParams } from 'react-router-dom';
import { Share2 } from 'lucide-react';
import { copyText, useApi } from '../lib.js';
import { APP_NAME, Button, ErrorBox, Loading, toast } from '../components/ui.jsx';
import BulletinView from '../components/BulletinView.jsx';

export default function PublicBulletin() {
  const { slug } = useParams();
  const { data, error, loading } = useApi(`/public/bulletins/${encodeURIComponent(slug)}`);

  const share = async () => {
    const url = location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${data.community.name} ${data.title}`, url });
        return;
      } catch {
        /* cancelled */
      }
    }
    await copyText(url);
    toast('주보 링크를 복사했어요');
  };

  if (loading) return <Loading />;
  if (error)
    return (
      <div className="page">
        <ErrorBox error={error} />
      </div>
    );
  return (
    <div className="public-wrap">
      <BulletinView bulletin={data} community={data.community} />
      <div className="center mt-16" style={{ padding: '0 16px' }}>
        <Button variant="secondary" icon={Share2} onClick={share}>
          주보 공유하기
        </Button>
        <p className="muted small mt-16">{APP_NAME} 모바일 주보</p>
      </div>
    </div>
  );
}
