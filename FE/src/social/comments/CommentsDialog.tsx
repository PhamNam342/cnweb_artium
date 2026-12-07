import { Dialog } from '../../components/Dialog';
import { CommentThread } from './CommentThread';
import type { CommentTargetType } from './types';

/** Hộp thoại xem / viết bình luận của một tác phẩm hoặc moment (mở từ nút bình luận trên thẻ). */
export function CommentsDialog({
  targetType,
  targetId,
  title,
  totalCount,
  onClose,
}: {
  targetType: CommentTargetType;
  targetId: string;
  title: string;
  totalCount?: number;
  onClose: () => void;
}) {
  return (
    <Dialog title={title} size="md" onClose={onClose}>
      <div className="comments-dialog">
        <CommentThread targetType={targetType} targetId={targetId} totalCount={totalCount} />
      </div>
    </Dialog>
  );
}
