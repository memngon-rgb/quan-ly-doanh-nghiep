import { useState } from 'react'
import { useAuth } from '../../core/auth'
import { shiftMonth, thisMonth } from '../../core/format'
import { ErrorBox, Loading, PageHead, useAsync } from '../../core/ui'
import { listAccounts, listStats } from './api'
import SocialAccounts from './SocialAccounts'
import SocialEntries from './SocialEntries'
import SocialOverview from './SocialOverview'
import SocialPosts from './SocialPosts'

export interface SocialData { accounts: Awaited<ReturnType<typeof listAccounts>>; stats: Awaited<ReturnType<typeof listStats>> }

/** Marketing · Social media: tổng quan theo tháng, nhập số liệu theo kỳ, danh sách kênh. */
export default function SocialHub() {
  const { can } = useAuth()
  const canEdit = can('mkt.edit')
  const [tab, setTab] = useState<'overview' | 'entries' | 'posts' | 'accounts'>('overview')
  const [month, setMonth] = useState(thisMonth)
  // Tải từ 6 tháng trước tháng đang xem (xu hướng 6 tháng + tháng liền trước), tối thiểu 13 tháng gần nhất
  const fromMonth = [shiftMonth(month, -6), shiftMonth(thisMonth(), -13)].sort()[0]
  const d = useAsync(async () => {
    const [accounts, stats] = await Promise.all([listAccounts(), listStats(`${fromMonth}-01`)])
    return { accounts, stats }
  }, [fromMonth])

  return (
    <div className="stack dense">
      <PageHead title="Social media" sub="Người theo dõi, tiếp cận, tương tác của từng kênh theo tháng. Số liệu nhập tay theo ngày, tuần hoặc tháng, hoặc nhập từ file Excel." />
      <div className="seg" role="tablist" aria-label="Mục" style={{ alignSelf: 'flex-start' }}>
        <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'on' : ''} onClick={() => setTab('overview')}>Tổng quan</button>
        <button role="tab" aria-selected={tab === 'entries'} className={tab === 'entries' ? 'on' : ''} onClick={() => setTab('entries')}>Số liệu</button>
        <button role="tab" aria-selected={tab === 'posts'} className={tab === 'posts' ? 'on' : ''} onClick={() => setTab('posts')}>Bài đăng</button>
        <button role="tab" aria-selected={tab === 'accounts'} className={tab === 'accounts' ? 'on' : ''} onClick={() => setTab('accounts')}>Kênh</button>
      </div>
      {tab === 'posts' ? <SocialPosts canEdit={canEdit} /> : d.loading && !d.data ? <Loading /> : d.error || !d.data ? <ErrorBox error={d.error} retry={d.reload} /> : tab === 'overview'
        ? <SocialOverview data={d.data} month={month} setMonth={setMonth} goAccounts={() => setTab('accounts')} goEntries={() => setTab('entries')} canEdit={canEdit} />
        : tab === 'entries'
        ? <SocialEntries data={d.data} reload={d.reload} canEdit={canEdit} goAccounts={() => setTab('accounts')} />
        : <SocialAccounts data={d.data} reload={d.reload} canEdit={canEdit} />}
    </div>
  )
}
