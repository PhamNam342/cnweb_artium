import { useEffect } from 'react';
import type { ReactNode } from 'react';

/** Hộp thoại giữa màn hình: Esc hoặc bấm ra ngoài để đóng. size 'sm' (mặc định) | 'md' | 'wide'. */
export function Dialog({
  title,
  children,
  onClose,
  size = 'sm',
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  size?: 'sm' | 'md' | 'wide';
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal modal--${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="modal__title">{title}</h2>
        {children}
      </div>
    </div>
  );
}
