import { ShieldCheck } from 'lucide-react';
import { useCommunity } from '../../components/CommunityLayout.jsx';
import { Empty, PageHeader } from '../../components/ui.jsx';
import { AccessCard } from './Settings.jsx';

/** 권한: admins set who sees and edits 명부, 구성원, 셀 관리 and 재정. */
export default function Access() {
  const { me, community, reload } = useCommunity();
  return (
    <div className="page">
      <PageHeader title="권한" sub="메뉴마다 어느 단계까지 보고 바꿀 수 있는지 정해요." />
      {me.isAdmin ? (
        <AccessCard key={JSON.stringify(community.access)} community={community} onSaved={reload} />
      ) : (
        <Empty icon={ShieldCheck} title="관리자만 볼 수 있어요" />
      )}
    </div>
  );
}
