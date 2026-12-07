import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/auth-context';
import { cartApi } from './commerce-api';

/** Số món trong giỏ, dùng chung cho biểu tượng giỏ ở header. Cập nhật sau mỗi thao tác giỏ hàng. */
let count = 0;
const listeners = new Set<() => void>();

export function setCartCount(n: number): void {
  if (n === count) return;
  count = n;
  listeners.forEach((l) => l());
}

export function refreshCartCount(): void {
  cartApi.get().then(
    (c) => setCartCount(c.itemCount),
    () => undefined,
  );
}

export function useCartCount(): number {
  const { status } = useAuth();
  useEffect(() => {
    if (status === 'authenticated') refreshCartCount();
    else setCartCount(0);
  }, [status]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => count,
  );
}
