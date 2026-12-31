import React, { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState } from 'react';

// Native <dialog>: focus trap, Escape and backdrop come from the browser.
export const Dialog = ({ title, children, onClose, wide }) => {
  const ref = useRef(null);
  const titleId = useId();
  // Layout effect: close() must run while the dialog is still in the page to give focus back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog ${wide ? 'dialog-wide' : ''}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // Chromium closes on a second Escape without a cancelable event. Reopen if onClose declined.
      onClose={() => {
        if (!ref.current || ref.current.open) return;
        onClose();
        setTimeout(() => ref.current && !ref.current.open && ref.current.showModal());
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  );
};

export const ConfirmDialog = ({ title, children, confirmLabel, danger, onConfirm, onClose }) => {
  const [busy, setBusy] = useState(false);
  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={title} onClose={() => !busy && onClose()}>
      <div className="dialog-body">{children}</div>
      <div className="dialog-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>ยกเลิก</button>
        <button
          type="button"
          className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
          onClick={handleConfirm}
          disabled={busy}
        >
          {busy ? 'กำลังดำเนินการ…' : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
};

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

// const toast = useToast(); toast('บันทึกแล้ว'); toast('บันทึกไม่สำเร็จ', 'error');
export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);
  const push = useCallback((message, tone = 'success') => {
    const id = nextId.current++;
    setToasts((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 6000);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>{t.message}</div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export const Loading = ({ label = 'กำลังโหลด…' }) => (
  <div className="loading" role="status">
    <span className="spinner" aria-hidden="true" />
    {label}
  </div>
);
