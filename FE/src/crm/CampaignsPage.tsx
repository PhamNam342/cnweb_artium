import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { errorText } from '../events/event-utils';
import { CampaignFormModal } from './CampaignPage';
import { crmApi } from './crm-api';
import { CAMPAIGN_STATUS_LABEL, CAMPAIGN_TONE, campaignWhen, rate } from './labels';
import type { Campaign, CampaignStatus, Page } from './types';
import { Badge, HeadButton, PageHead, Pager, SortHead, Tabs } from './ui';

const TABS: (CampaignStatus | 'all')[] = [
  'all',
  'draft',
  'scheduled',
  'sending',
  'sent',
  'cancelled',
];

/** /studio/campaigns — danh sách chiến dịch (bố cục Figma "Inventory" + bảng "Guest list"). */
export function CampaignsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<CampaignStatus | 'all'>('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<
    (Page<Campaign> & { counts: Record<CampaignStatus, number> }) | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    crmApi.campaigns(tab === 'all' ? undefined : tab, page, ctrl.signal).then(
      (r) => {
        setData(r);
        setError(null);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted) setError(errorText(e, 'Không tải được chiến dịch'));
      },
    );
    return () => ctrl.abort();
  }, [tab, page]);

  // Có chiến dịch đang hẹn / đang gửi: làm mới mỗi 10 giây
  const live = data?.items.some((c) => c.status === 'sending' || c.status === 'scheduled');
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      crmApi.campaigns(tab === 'all' ? undefined : tab, page).then(setData, () => undefined);
    }, 10_000);
    return () => clearInterval(t);
  }, [live, tab, page]);

  const all = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : undefined;

  return (
    <div className="crm-page">
      <PageHead title="Email marketing">
        <HeadButton icon="plusCircle" onClick={() => setCreating(true)}>
          Tạo chiến dịch
        </HeadButton>
      </PageHead>
      <section className="crm-card">
        <div className="crm-toolbar">
          <Tabs
            label="Lọc chiến dịch"
            value={tab}
            tabs={TABS.map((t) => ({
              id: t,
              label: t === 'all' ? 'Tất cả' : CAMPAIGN_STATUS_LABEL[t],
              count: t === 'all' ? all : data?.counts[t],
            }))}
            onChange={(t) => {
              setTab(t);
              setPage(1);
            }}
          />
        </div>
        {error && (
          <p className="alert alert--error" role="alert">
            {error}
          </p>
        )}
        {!data ? (
          !error && <p className="field__hint crm-pad">Đang tải…</p>
        ) : data.items.length === 0 ? (
          <div className="ev-empty">
            <p className="ev-empty__title">
              {tab === 'all' ? 'Chưa có chiến dịch nào' : 'Không có chiến dịch trong mục này'}
            </p>
            {tab === 'all' && (
              <p className="ev-empty__desc">
                Gửi tin tác phẩm mới, sự kiện, ưu đãi tới khách trong danh bạ.
              </p>
            )}
          </div>
        ) : (
          <div className="crm-table crm-table--campaigns" role="table" aria-label="Chiến dịch">
            <div className="crm-table__head" role="row">
              <SortHead label="Chiến dịch" />
              <SortHead label="Tiêu đề email" />
              <SortHead label="Trạng thái" />
              <SortHead label="Người nhận" className="crm-num" />
              <SortHead label="Mở" className="crm-num" />
              <SortHead label="Click" className="crm-num" />
              <SortHead label="Thời gian" />
            </div>
            {data.items.map((c) => (
              <div key={c.id} className="crm-table__row" role="row">
                <span role="cell" className="crm-cell-name">
                  <Link to={`/studio/campaigns/${c.id}`} className="crm-name">
                    {c.name}
                  </Link>
                </span>
                <span role="cell" className="crm-ellipsis">
                  {c.subject}
                </span>
                <span role="cell">
                  <Badge tone={CAMPAIGN_TONE[c.status]}>{CAMPAIGN_STATUS_LABEL[c.status]}</Badge>
                </span>
                <span role="cell" className="crm-num">
                  {c.status === 'draft' || c.status === 'scheduled'
                    ? '—'
                    : c.status === 'sending'
                      ? `${c.sentCount}/${c.recipientCount}`
                      : c.recipientCount}
                </span>
                <span role="cell" className="crm-num">
                  {rate(c.openedCount, c.sentCount)}
                </span>
                <span role="cell" className="crm-num">
                  {rate(c.clickedCount, c.sentCount)}
                </span>
                <span role="cell">{campaignWhen(c)}</span>
              </div>
            ))}
          </div>
        )}
        {data && <Pager page={page} pageSize={20} total={data.total} onPage={setPage} />}
      </section>
      {creating && (
        <CampaignFormModal
          campaign={null}
          onClose={() => setCreating(false)}
          onSaved={(c) => navigate(`/studio/campaigns/${c.id}`)}
        />
      )}
    </div>
  );
}
