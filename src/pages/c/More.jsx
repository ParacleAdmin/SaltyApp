import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight, LogOut, Plus, UserRound } from 'lucide-react';
import { useAuth } from '../../auth.jsx';
import { navItems, useCommunity } from '../../components/CommunityLayout.jsx';
import { Avatar, PageHeader } from '../../components/ui.jsx';

export default function More() {
  const ctx = useCommunity();
  const { user } = useAuth();
  const navigate = useNavigate();
  const items = navItems(ctx);
  const main = items.filter((i) => i.group === 'main' && !i.end);
  const manage = items.filter((i) => i.group === 'manage');

  return (
    <div className="page">
      <PageHeader title="더보기" />
      <Link to="/me" className="card card-link row gap-12 mb-16">
        <Avatar name={user.name} size={44} />
        <div className="grow">
          <p className="strong">{user.name}</p>
          <p className="muted small">
            {ctx.me.isAdmin ? '관리자' : ctx.me.isLeader ? `${ctx.cellLabel} 리더` : '구성원'} · {user.email}
          </p>
        </div>
        <ChevronRight size={18} color="var(--text-3)" />
      </Link>

      <div className="more-group">
        <h2>공동체</h2>
        <div className="list">
          {main.map((i) => (
            <Link key={i.to} to={i.to} className="more-item">
              <i.icon size={20} />
              {i.label}
              <ChevronRight size={18} className="chev" />
            </Link>
          ))}
        </div>
      </div>

      <div className="more-group mt-16">
        <h2>관리</h2>
        <div className="list">
          {manage.map((i) => (
            <Link key={i.to} to={i.to} className="more-item">
              <i.icon size={20} />
              {i.label}
              <ChevronRight size={18} className="chev" />
            </Link>
          ))}
          {!ctx.me.isAdmin && (
            <Link to={`${ctx.base}/settings`} className="more-item">
              <UserRound size={20} />
              공동체 나가기
              <ChevronRight size={18} className="chev" />
            </Link>
          )}
        </div>
      </div>

      <div className="more-group mt-16">
        <h2>계정</h2>
        <div className="list">
          <Link to="/start" className="more-item">
            <Plus size={20} />
            다른 공동체 만들기 · 참여하기
            <ChevronRight size={18} className="chev" />
          </Link>
          <button
            className="more-item"
            style={{ width: '100%', border: 'none', background: 'none', textAlign: 'left' }}
            onClick={() => navigate('/logout')}
          >
            <LogOut size={20} />
            로그아웃
          </button>
        </div>
      </div>
    </div>
  );
}
