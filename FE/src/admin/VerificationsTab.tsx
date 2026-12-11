import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Page } from '../artworks/types';
import { formatDateTime } from '../commerce/labels';
import { Avatar } from '../components/Avatar';
import { Badge, CrmModal, Field, ModalButtons, Pager, SearchBox, Tabs } from '../crm/ui';
import { ApiError } from '../lib/api';
import {
  adminUsersApi,
  VERIFICATION_LABEL,
  type VerificationItem,
  type VerificationStatus,
} from './admin-api';

type Status = Exclude<VerificationStatus, 'unverified'>;
const TABS: { id: Status; label: string }[] = [
  { id: 'pending', label: 'Chờ duyệt' },
  { id: 'verified', label: 'Đã xác minh' },
  { id: 'rejected', label: 'Bị từ chối' },
];

const PROFILE_TYPE: Record<string, string> = {
  individual: 'Nghệ sĩ cá nhân',
  gallery: 'Gallery',
  institution: 'Tổ chức',
};

/** Hàng chờ xác minh nghệ sĩ — yêu cầu cũ nhất lên trước. */
export function VerificationsTab({ onChanged }: { onChanged?: () => void }) {
  const [status, setStatus] = useState<Status>('pending');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<VerificationItem> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<{ item: VerificationItem; approve: boolean } | null>(
    null,
  );
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const ctrl = new AbortController();
    adminUsersApi.verifications({ status, q: search, page }, ctrl.signal).then(
      (d) => {
        setData(d);
        setError(null);
      },
      (e: unknown) => {
        if (!ctrl.signal.aborted)
          setError(e instanceof ApiError ? e.message : 'Không tải được hàng chờ');
      },
    );
    return () => ctrl.abort();
  }, [status, search, page, reload]);

  return (
    <section className="crm-card">
      <div className="crm-toolbar">
        <Tabs<Status>
          label="Trạng thái xác minh"
          value={status}
          tabs={TABS.map((t) => ({
            ...t,
            count: t.id === status && data ? data.total : undefined,
          }))}
          onChange={(s) => {
            setStatus(s);
            setPage(1);
          }}
        />
        <SearchBox value={q} onChange={setQ} placeholder="Tìm tên nghệ sĩ, email" />
      </div>
      {notice && (
        <p className="alert alert--info" role="status">
          {notice}
        </p>
      )}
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
            {status === 'pending' ? 'Không có yêu cầu nào đang chờ' : 'Chưa có hồ sơ nào'}
          </p>
        </div>
      ) : (
        <ul className="admin-cards">
          {data.items.map((v) => (
            <li key={v.profileId} className="admin-verify">
              <div className="admin-verify__head">
                <Avatar name={v.displayName} url={v.avatarUrl} size={48} />
                <div className="admin-verify__who">
                  <strong>
                    <Link to={`/artists/${v.slug}`}>{v.displayName}</Link>
                  </strong>
                  <span className="crm-muted-note">
                    @{v.slug} · {PROFILE_TYPE[v.profileType] ?? v.profileType} ·{' '}
                    <Link to={`/admin/users/${v.userId}`}>{v.owner.email}</Link>
                  </span>
                </div>
                {v.owner.status === 'suspended' && <Badge tone="danger">Tài khoản bị khóa</Badge>}
                <span className="crm-muted-note">
                  {status === 'pending'
                    ? v.verificationRequestedAt &&
                      `Gửi lúc ${formatDateTime(v.verificationRequestedAt)}`
                    : v.verifiedAt
                      ? `Duyệt lúc ${formatDateTime(v.verifiedAt)}`
                      : VERIFICATION_LABEL[v.verificationStatus]}
                </span>
              </div>
              <VerificationDetails v={v} />
              {status !== 'verified' && (
                <div className="admin-card__row">
                  <button
                    type="button"
                    className="ev-btn ev-btn--primary"
                    onClick={() => setReviewing({ item: v, approve: true })}
                  >
                    Duyệt
                  </button>
                  {status === 'pending' && (
                    <button
                      type="button"
                      className="ev-btn"
                      onClick={() => setReviewing({ item: v, approve: false })}
                    >
                      Từ chối
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {data && <Pager page={page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}
      {reviewing && (
        <ReviewModal
          item={reviewing.item}
          approve={reviewing.approve}
          onClose={() => setReviewing(null)}
          onDone={() => {
            setNotice(
              reviewing.approve
                ? `Đã xác minh ${reviewing.item.displayName}.`
                : `Đã từ chối ${reviewing.item.displayName} — nghệ sĩ sẽ thấy lý do và có thể gửi lại.`,
            );
            setReviewing(null);
            setReload((n) => n + 1);
            onChanged?.();
          }}
        />
      )}
    </section>
  );
}

/** Thông tin để duyệt: giới thiệu, địa điểm, mã số thuế, mạng xã hội, website, ghi chú lần trước. */
export function VerificationDetails({ v }: { v: VerificationItem }) {
  const socials = Object.entries(v.socialLinks).filter(([, url]) => !!url);
  return (
    <div className="admin-verify__body">
      {v.bio ? (
        <p className="admin-verify__bio">{v.bio}</p>
      ) : (
        <p className="ev-muted">Chưa có giới thiệu.</p>
      )}
      <dl className="admin-facts admin-facts--grid">
        <div>
          <dt>Địa điểm</dt>
          <dd>{v.location ?? '—'}</dd>
        </div>
        <div>
          <dt>Mã số thuế</dt>
          <dd>{v.taxCode ?? '—'}</dd>
        </div>
        <div>
          <dt>Mạng xã hội</dt>
          <dd>
            {socials.length === 0
              ? '—'
              : socials.map(([k, url], i) => (
                  <span key={k}>
                    {i > 0 && ', '}
                    <a href={url} target="_blank" rel="noreferrer noopener">
                      {k}
                    </a>
                  </span>
                ))}
          </dd>
        </div>
        <div>
          <dt>Website</dt>
          <dd>
            {v.websites.length === 0
              ? '—'
              : v.websites.map((w, i) => (
                  <span key={w.url}>
                    {i > 0 && ', '}
                    <a href={w.url} target="_blank" rel="noreferrer noopener">
                      {w.title || w.url}
                    </a>
                  </span>
                ))}
          </dd>
        </div>
      </dl>
      {v.verificationNote && <p className="ev-hint">Ghi chú lần trước: {v.verificationNote}</p>}
    </div>
  );
}

export function ReviewModal({
  item,
  approve,
  onClose,
  onDone,
}: {
  item: VerificationItem;
  approve: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (!approve && note.trim().length < 3) {
      setError('Nhập lý do từ chối để nghệ sĩ biết cần bổ sung gì');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await adminUsersApi.review(
        item.profileId,
        approve ? 'verified' : 'rejected',
        note.trim() || undefined,
      );
      onDone();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không lưu được');
      setBusy(false);
    }
  }
  return (
    <CrmModal
      title={approve ? 'Duyệt xác minh' : 'Từ chối xác minh'}
      desc={
        approve
          ? `${item.displayName} sẽ có huy hiệu đã xác minh và được ưu tiên trong danh sách nghệ sĩ.`
          : `${item.displayName} sẽ thấy lý do và có thể bổ sung rồi gửi lại.`
      }
      onClose={onClose}
      onSubmit={() => void submit()}
      foot={<ModalButtons onCancel={onClose} busy={busy} label={approve ? 'Duyệt' : 'Từ chối'} />}
    >
      <Field
        label={approve ? 'Ghi chú (tùy chọn)' : 'Lý do từ chối'}
        htmlFor="adm-note"
        required={!approve}
      >
        <textarea
          id="adm-note"
          className="ev-input ev-input--area"
          rows={3}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={approve ? '' : 'VD: Cần ảnh chụp tác phẩm thật, đường dẫn portfolio…'}
        />
      </Field>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </CrmModal>
  );
}
