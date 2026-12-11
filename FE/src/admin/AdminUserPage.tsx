import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import { formatDate, formatDateTime } from '../commerce/labels';
import { Avatar } from '../components/Avatar';
import { Badge, CrmModal, Field, ModalButtons, PageHead } from '../crm/ui';
import { ApiError } from '../lib/api';
import {
  adminUsersApi,
  AUDIT_LABEL,
  ROLE_LABEL,
  VERIFICATION_LABEL,
  type AdminUserDetail,
  type Role,
} from './admin-api';
import { ReviewModal, VerificationDetails } from './VerificationsTab';

/** /admin/users/:id — hồ sơ người dùng, khóa / mở khóa, đổi vai trò, xác minh, lịch sử thao tác. */
export function AdminUserPage() {
  const { id = '' } = useParams();
  const { user: me } = useAuth();
  const [u, setU] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modal, setModal] = useState<
    'suspend' | 'reactivate' | 'role' | 'verify' | 'reject' | null
  >(null);

  useEffect(() => {
    const ctrl = new AbortController();
    adminUsersApi.get(id, ctrl.signal).then(setU, (e: unknown) => {
      if (!ctrl.signal.aborted)
        setError(e instanceof ApiError ? e.message : 'Không tải được người dùng');
    });
    return () => ctrl.abort();
  }, [id]);

  const crumbs = [
    { label: 'Quản trị', to: '/admin' },
    { label: 'Người dùng', to: '/admin?tab=users' },
    { label: u?.fullName ?? '…' },
  ];
  if (!u) {
    return (
      <div className="crm-page">
        <PageHead crumbs={crumbs} />
        {error ? (
          <p className="alert alert--error" role="alert">
            {error}
          </p>
        ) : (
          <p className="field__hint">Đang tải…</p>
        )}
      </div>
    );
  }

  const self = me?.id === u.id;
  const done = (next: AdminUserDetail, msg: string) => {
    setU(next);
    setModal(null);
    setNotice(msg);
  };

  return (
    <div className="crm-page">
      <PageHead crumbs={crumbs} />
      {notice && (
        <p className="alert alert--info" role="status">
          {notice}
        </p>
      )}
      <section className="crm-card admin-profile">
        <div className="admin-profile__main">
          <Avatar name={u.fullName} url={u.avatarUrl} size={72} />
          <div className="admin-profile__who">
            <h1 className="admin-profile__name">{u.fullName}</h1>
            <span className="ev-muted">{u.email}</span>
            <span className="admin-profile__badges">
              <Badge tone="info">{ROLE_LABEL[u.role]}</Badge>
              {u.status === 'suspended' ? (
                <Badge tone="danger">Bị khóa</Badge>
              ) : (
                <Badge tone="ok">Hoạt động</Badge>
              )}
              {!u.emailVerified && <Badge tone="muted">Chưa xác minh email</Badge>}
            </span>
          </div>
          {!self && (
            <div className="admin-profile__actions">
              <button type="button" className="ev-btn" onClick={() => setModal('role')}>
                Đổi vai trò
              </button>
              {u.status === 'suspended' ? (
                <button type="button" className="ev-btn" onClick={() => setModal('reactivate')}>
                  Mở khóa
                </button>
              ) : (
                <button
                  type="button"
                  className="ev-btn ev-btn--danger"
                  disabled={u.role === 'admin'}
                  title={
                    u.role === 'admin' ? 'Đổi vai trò trước khi khóa quản trị viên' : undefined
                  }
                  onClick={() => setModal('suspend')}
                >
                  Khóa tài khoản
                </button>
              )}
            </div>
          )}
        </div>
        {u.status === 'suspended' && (
          <p className="alert alert--error">
            Bị khóa{u.suspendedAt ? ` lúc ${formatDateTime(u.suspendedAt)}` : ''}
            {u.suspensionReason ? ` — ${u.suspensionReason}` : ''}. Người này không đăng nhập được;
            tác phẩm và sự kiện của họ đang ẩn khỏi trang công khai.
          </p>
        )}
        <dl className="admin-facts admin-facts--grid">
          <div>
            <dt>Tham gia</dt>
            <dd>{formatDate(u.createdAt)}</dd>
          </div>
          <div>
            <dt>Đăng nhập gần nhất</dt>
            <dd>{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '—'}</dd>
          </div>
          <div>
            <dt>Số điện thoại</dt>
            <dd>{u.phone ?? '—'}</dd>
          </div>
          <div>
            <dt>Thành phố</dt>
            <dd>{u.city ?? '—'}</dd>
          </div>
          <div>
            <dt>Đăng nhập bằng</dt>
            <dd>
              {[
                u.hasPassword && 'Mật khẩu',
                ...u.linkedProviders.map((p) => (p === 'google' ? 'Google' : p)),
              ]
                .filter(Boolean)
                .join(', ') || '—'}
            </dd>
          </div>
        </dl>
      </section>

      {u.sellerProfile && (
        <section className="crm-card">
          <div className="admin-card__row">
            <h2 className="admin-card__title">Hồ sơ nghệ sĩ</h2>
            <Badge
              tone={
                u.sellerProfile.verificationStatus === 'verified'
                  ? 'ok'
                  : u.sellerProfile.verificationStatus === 'pending'
                    ? 'warn'
                    : 'muted'
              }
            >
              {VERIFICATION_LABEL[u.sellerProfile.verificationStatus]}
            </Badge>
            <span className="crm-toolbar__spacer" />
            <Link to={`/artists/${u.sellerProfile.slug}`} className="ev-link">
              Xem trang nghệ sĩ
            </Link>
          </div>
          <VerificationDetails v={u.sellerProfile} />
          {u.sellerProfile.verificationStatus !== 'verified' && (
            <div className="admin-card__row">
              <button
                type="button"
                className="ev-btn ev-btn--primary"
                onClick={() => setModal('verify')}
              >
                Duyệt xác minh
              </button>
              {u.sellerProfile.verificationStatus === 'pending' && (
                <button type="button" className="ev-btn" onClick={() => setModal('reject')}>
                  Từ chối
                </button>
              )}
            </div>
          )}
        </section>
      )}

      <section className="crm-card">
        <h2 className="admin-card__title">Lịch sử quản trị</h2>
        {u.history.length === 0 ? (
          <p className="admin-empty">Chưa có thao tác nào.</p>
        ) : (
          <ol className="admin-history">
            {u.history.map((h) => (
              <li key={h.id}>
                <span className="admin-history__when">{formatDateTime(h.createdAt)}</span>
                <span>
                  <strong>{AUDIT_LABEL[h.action] ?? h.action}</strong> — {h.summary}
                  {h.admin && <span className="crm-muted-note"> bởi {h.admin.fullName}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {(modal === 'suspend' || modal === 'reactivate') && (
        <StatusModal
          user={u}
          suspend={modal === 'suspend'}
          onClose={() => setModal(null)}
          onDone={(next) =>
            done(
              next,
              modal === 'suspend'
                ? 'Đã khóa tài khoản và thu hồi mọi phiên đăng nhập.'
                : 'Đã mở khóa tài khoản.',
            )
          }
        />
      )}
      {modal === 'role' && (
        <RoleModal
          user={u}
          onClose={() => setModal(null)}
          onDone={(next) =>
            done(
              next,
              `Đã đổi vai trò thành ${ROLE_LABEL[next.role]}. Người dùng cần đăng nhập lại.`,
            )
          }
        />
      )}
      {(modal === 'verify' || modal === 'reject') && u.sellerProfile && (
        <ReviewModal
          item={u.sellerProfile}
          approve={modal === 'verify'}
          onClose={() => setModal(null)}
          onDone={() => {
            void adminUsersApi
              .get(u.id)
              .then((next) =>
                done(
                  next,
                  modal === 'verify' ? 'Đã duyệt xác minh nghệ sĩ.' : 'Đã từ chối xác minh.',
                ),
              );
          }}
        />
      )}
    </div>
  );
}

function StatusModal({
  user,
  suspend,
  onClose,
  onDone,
}: {
  user: AdminUserDetail;
  suspend: boolean;
  onClose: () => void;
  onDone: (u: AdminUserDetail) => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (suspend && reason.trim().length < 3) {
      setError('Nhập lý do khóa (tối thiểu 3 ký tự)');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onDone(
        await adminUsersApi.setStatus(
          user.id,
          suspend ? 'suspended' : 'active',
          reason.trim() || undefined,
        ),
      );
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không lưu được');
      setBusy(false);
    }
  }
  return (
    <CrmModal
      title={suspend ? 'Khóa tài khoản' : 'Mở khóa tài khoản'}
      desc={
        suspend
          ? `${user.fullName} sẽ bị đăng xuất khỏi mọi thiết bị, không đăng nhập được; tác phẩm và sự kiện của họ bị ẩn khỏi trang công khai. Đơn hàng đang xử lý vẫn giữ nguyên.`
          : `${user.fullName} đăng nhập lại được, nội dung công khai hiện trở lại.`
      }
      onClose={onClose}
      onSubmit={() => void submit()}
      foot={
        <ModalButtons
          onCancel={onClose}
          busy={busy}
          label={suspend ? 'Khóa tài khoản' : 'Mở khóa'}
        />
      }
    >
      <Field
        label={suspend ? 'Lý do khóa' : 'Ghi chú (tùy chọn)'}
        htmlFor="adm-reason"
        required={suspend}
      >
        <textarea
          id="adm-reason"
          className="ev-input ev-input--area"
          rows={3}
          maxLength={500}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={suspend ? 'VD: Bán tranh giả, lừa đảo người mua…' : ''}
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

function RoleModal({
  user,
  onClose,
  onDone,
}: {
  user: AdminUserDetail;
  onClose: () => void;
  onDone: (u: AdminUserDetail) => void;
}) {
  const [role, setRole] = useState<Role>(user.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit() {
    if (role === user.role) return onClose();
    setBusy(true);
    setError(null);
    try {
      onDone(await adminUsersApi.setRole(user.id, role));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không đổi được vai trò');
      setBusy(false);
    }
  }
  return (
    <CrmModal
      title="Đổi vai trò"
      desc="Người dùng bị đăng xuất để nhận quyền mới. Vai trò nghệ sĩ cần có hồ sơ nghệ sĩ."
      onClose={onClose}
      onSubmit={() => void submit()}
      foot={<ModalButtons onCancel={onClose} busy={busy} label="Lưu" />}
    >
      <fieldset className="admin-radios">
        <legend className="sr-only">Vai trò</legend>
        {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
          <label key={r} className="admin-radio">
            <input
              type="radio"
              name="role"
              value={r}
              checked={role === r}
              onChange={() => setRole(r)}
            />
            <span>{ROLE_LABEL[r]}</span>
            {r === 'seller' && !user.sellerProfile && (
              <small className="crm-muted-note">chưa có hồ sơ nghệ sĩ</small>
            )}
          </label>
        ))}
      </fieldset>
      {error && (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      )}
    </CrmModal>
  );
}
