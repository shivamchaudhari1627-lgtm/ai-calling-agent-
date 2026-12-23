import { useCallback, useState } from 'react';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  message?: string;
}

export function useToast() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (input: { tone?: ToastTone; title: string; message?: string; durationMs?: number }) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const item: ToastItem = {
        id,
        tone: input.tone ?? 'info',
        title: input.title,
        message: input.message,
      };
      setToasts((prev) => [item, ...prev].slice(0, 4));
      const ttl = input.durationMs ?? (item.tone === 'error' ? 7000 : 4500);
      if (ttl > 0 && typeof window !== 'undefined') {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, ttl);
      }
      return id;
    },
    []
  );

  return { toasts, pushToast, dismissToast };
}
