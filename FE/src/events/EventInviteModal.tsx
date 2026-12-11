import { useCallback } from 'react';
import { AudienceInviteModal } from '../crm/AudienceInviteModal';
import { eventsApi } from './events-api';
import { recipientsOf, type InviteResult } from './event-utils';

/** Server nhận tối đa 500 người mỗi lần gửi. */
const BATCH = 500;

/**
 * Mời khách vào sự kiện — Figma "Invite to Event Modal": chọn từ danh bạ, nhóm khách hoặc nhập email.
 * Người đã mời được đánh dấu "đã mời"; server cũng tự bỏ qua người trùng.
 */
export function EventInviteModal({
  eventId,
  already,
  onClose,
  onDone,
}: {
  eventId: string;
  already: Set<string>;
  onClose: () => void;
  onDone: (result: InviteResult) => void;
}) {
  const loadPreview = useCallback(
    (signal: AbortSignal) => eventsApi.invitePreview(eventId, signal),
    [eventId],
  );
  return (
    <AudienceInviteModal
      title="Mời khách tham dự"
      already={already}
      onClose={onClose}
      loadPreview={loadPreview}
      onSend={async (s) => {
        const list = (await recipientsOf(s)).filter((r) => !already.has(r.email));
        const total: InviteResult = { invited: 0, skipped: 0, failed: 0 };
        for (let i = 0; i < list.length; i += BATCH) {
          const r = await eventsApi.sendInvites(eventId, list.slice(i, i + BATCH));
          total.invited += r.invited;
          total.skipped += r.skipped;
          total.failed += r.failed;
        }
        onDone(total);
      }}
    />
  );
}
