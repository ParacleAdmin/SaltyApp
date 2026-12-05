import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { Empty } from '../components/ui.jsx';

export default function NotFound() {
  return (
    <div className="page" style={{ paddingTop: 80 }}>
      <Empty
        icon={Compass}
        title="페이지를 찾을 수 없어요"
        action={
          <Link to="/" className="btn btn-primary">
            홈으로
          </Link>
        }
      >
        주소가 바뀌었거나 삭제된 페이지예요.
      </Empty>
    </div>
  );
}
