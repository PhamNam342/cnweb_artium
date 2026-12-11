import { useEffect, useState } from 'react';
import { Badge } from '../crm/ui';
import { formatDateTime } from '../commerce/labels';
import { api, ApiError } from '../lib/api';

interface MySellerProfile {
  verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  verifiedAt: string | null;
  verificationNote?: string | null;
  verificationRequestedAt?: string | null;
}

/**
 * Nghệ sĩ xin huy hiệu "Đã xác minh": gửi yêu cầu → quản trị viên duyệt / từ chối (kèm lý do)
 * → bị từ chối thì bổ sung hồ sơ rồi gửi lại.
 */
export function VerificationSection() {
  const [p, setP] = useState<MySellerProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api<MySellerProfile>('/sellers/me', { signal: ctrl.signal }).then(setP, (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(e instanceof ApiError ? e.message : 'Không tải được hồ sơ nghệ sĩ');
    });
    return () => ctrl.abort();
  }, []);

  async function request() {
    setBusy(true);
    setError(null);
    try {
      setP(
        await api<MySellerProfile>('/sellers/me/verification-request', {
          method: 'POST',
          body: {},
        }),
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không gửi được yêu cầu');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="form-card" aria-label="Xác minh nghệ sĩ">
      <div className="verify-head">
        <h2 className="form-card__title">Xác minh nghệ sĩ</h2>
        {p && (
          <Badge
            tone={
              p.verificationStatus === 'verified'
                ? 'ok'
                : p.verificationStatus === 'pending'
                  ? 'warn'
                  : p.verificationStatus === 'rejected'
                    ? 'danger'
                    : 'muted'
            }
          >
            {
              {
                unverified: 'Chưa xác minh',
                pending: 'Đang chờ duyệt',
                verified: 'Đã xác minh',
                rejected: 'Bị từ chối',
              }[p.verificationStatus]
            }
          </Badge>
        )}
      </div>
      {!p ? (
        !error && <p className="field__hint">Đang tải…</p>
      ) : p.verificationStatus === 'verified' ? (
        <p>
          Hồ sơ của bạn đã được xác minh
          {p.verifiedAt ? ` (${formatDateTime(p.verifiedAt)})` : ''} — huy hiệu hiện trên trang nghệ
          sĩ và bạn được ưu tiên trong danh sách nghệ sĩ.
        </p>
      ) : p.verificationStatus === 'pending' ? (
        <p>
          Yêu cầu đã gửi
          {p.verificationRequestedAt ? ` lúc ${formatDateTime(p.verificationRequestedAt)}` : ''}.
          Đội ngũ Artium sẽ xem hồ sơ, website và mạng xã hội của bạn.
        </p>
      ) : (
        <>
          {p.verificationStatus === 'rejected' && p.verificationNote && (
            <p className="alert alert--error">Lý do từ chối: {p.verificationNote}</p>
          )}
          <p>
            Huy hiệu xác minh giúp người mua tin tưởng hơn. Hãy điền đầy đủ giới thiệu, địa điểm,
            website / mạng xã hội trước khi gửi.
          </p>
          <div>
            <button
              type="button"
              className="btn btn--primary"
              disabled={busy}
              onClick={() => void request()}
            >
              {busy
                ? 'Đang gửi…'
                : p.verificationStatus === 'rejected'
                  ? 'Gửi lại yêu cầu'
                  : 'Gửi yêu cầu xác minh'}
            </button>
          </div>
        </>
      )}
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
