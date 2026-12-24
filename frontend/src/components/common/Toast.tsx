import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';

export type ToastVariant = 'info' | 'success' | 'error';

export interface ToastMessage {
  id: number;
  text: string;
  variant?: ToastVariant;
}

interface ToastProps {
  toast: ToastMessage | null;
  onClose: () => void;
  durationMs?: number;
}

export function Toast({ toast, onClose, durationMs = 3500 }: ToastProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => onCloseRef.current(), durationMs);
    return () => window.clearTimeout(timer);
  }, [toast?.id, durationMs]);

  if (!toast) return null;

  const variant = toast.variant ?? 'info';

  return (
    <div className={`toast toast-${variant}`} role="status" aria-live="polite">
      <span className="toast-icon">
        {variant === 'success' ? (
          <CheckCircle2 size={16} />
        ) : variant === 'error' ? (
          <XCircle size={16} />
        ) : (
          <Info size={16} />
        )}
      </span>
      <span className="toast-text">{toast.text}</span>
      <button
        type="button"
        className="toast-close"
        onClick={onClose}
        aria-label="Đóng thông báo"
      >
        <X size={14} />
      </button>
    </div>
  );
}
