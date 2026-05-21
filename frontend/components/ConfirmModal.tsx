'use client';

import { AlertTriangle } from 'lucide-react';
import Modal from './Modal';

interface Props {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

// Use this for EVERY destructive action — never window.confirm().
// Standard layout: warning icon, clear message, two clearly-typed buttons.
export default function ConfirmModal({
  open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel',
  destructive = false, onConfirm, onCancel,
}: Props) {
  return (
    <Modal open={open} onClose={onCancel} size="sm">
      <div className="flex items-start gap-3">
        <div className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded bg-amber-500/15 ring-1 ring-amber-500/40">
          <AlertTriangle className="h-4 w-4 text-amber-300" />
        </div>
        <div className="flex-1">
          <h3 className="font-mono text-xs uppercase tracking-wider text-amber-300">{title}</h3>
          <div className="mt-2 font-sans text-sm text-slate-300">{message}</div>
        </div>
      </div>
      <div className="mt-5 flex justify-end gap-2 border-t border-slate-800 pt-3">
        <button onClick={onCancel} className="btn-secondary">{cancelLabel}</button>
        <button onClick={onConfirm} className={destructive ? 'btn-danger' : 'btn-primary'}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
