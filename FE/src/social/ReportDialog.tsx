import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/auth-context';
import {
  REASON_LABEL,
  reportsApi,
  type ReportReason,
  type ReportTargetType,
} from '../admin/admin-api';
import { CrmModal, Field, ModalButtons } from '../crm/ui';
import { ApiError } from '../lib/api';

const WHAT: Record<ReportTargetType, string> = {
  artwork: 'tác phẩm',
  event: 'sự kiện',
  comment: 'bình luận',
  user: 'tài khoản',
};

/**
 * Báo cáo nội dung vi phạm: chọn lý do + mô tả (tùy chọn). Gửi xong hiện lời cảm ơn;
 * gửi trùng (đang chờ xử lý) cũng báo đã nhận.
 */
export function ReportDialog({
  targetType,
  targetId,
  onClose,
}: {
  targetType: ReportTargetType;
  targetId: string;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<'new' | 'duplicate' | null>(null);

  async function submit() {
    if (!reason) {
      setError('Chọn lý do báo cáo');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await reportsApi.create({
        targetType,
        targetId,
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setSent(r.duplicate ? 'duplicate' : 'new');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không gửi được báo cáo');
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <CrmModal
        title="Đã nhận báo cáo"
        onClose={onClose}
        foot={
          <button type="button" className="btn btn--primary ev-modal__btn" onClick={onClose}>
            Đóng
          </button>
        }
      >
        <p role="status">
          {sent === 'duplicate'
            ? `Bạn đã báo cáo ${WHAT[targetType]} này trước đó — đội ngũ Artium đang xem xét.`
            : `Cảm ơn bạn! Đội ngũ Artium sẽ xem xét ${WHAT[targetType]} này và thông báo kết quả cho bạn.`}
        </p>
      </CrmModal>
    );
  }

  return (
    <CrmModal
      title={`Báo cáo ${WHAT[targetType]}`}
      desc="Báo cáo được giữ kín — người bị báo cáo không biết ai đã gửi."
      onClose={onClose}
      onSubmit={() => void submit()}
      foot={
        <ModalButtons onCancel={onClose} busy={busy} busyLabel="Đang gửi…" label="Gửi báo cáo" />
      }
    >
      <fieldset className="admin-radios">
        <legend className="ev-field__label">
          Lý do<span className="ev-field__req">*</span>
        </legend>
        {(Object.keys(REASON_LABEL) as ReportReason[]).map((r) => (
          <label key={r} className="admin-radio">
            <input
              type="radio"
              name="report-reason"
              value={r}
              checked={reason === r}
              onChange={() => setReason(r)}
            />
            <span>{REASON_LABEL[r]}</span>
          </label>
        ))}
      </fieldset>
      <Field label="Mô tả thêm (tùy chọn)" htmlFor="report-note">
        <textarea
          id="report-note"
          className="ev-input ev-input--area"
          rows={3}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="VD: đường dẫn tới tác phẩm gốc bị sao chép…"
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

/** Nút "Báo cáo" kèm hộp thoại (chỉ hiện khi đã đăng nhập và không phải nội dung của mình). */
export function ReportButton({
  targetType,
  targetId,
  className = 'ev-link ev-link--muted',
  label = 'Báo cáo vi phạm',
}: {
  targetType: ReportTargetType;
  targetId: string;
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // Khách (xem qua link chia sẻ) => đăng nhập trước rồi quay lại
  const onClick = () =>
    user
      ? setOpen(true)
      : navigate('/login', { state: { from: location.pathname + location.search } });
  return (
    <>
      <button type="button" className={className} onClick={onClick}>
        {label}
      </button>
      {open && (
        <ReportDialog targetType={targetType} targetId={targetId} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
