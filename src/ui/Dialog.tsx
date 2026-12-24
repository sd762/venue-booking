import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

export function Dialog({ title, kicker, color, onClose, children }: {
  title: string; kicker?: string; color?: string; onClose(): void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header className="dialog-head" style={{ '--room': color } as CSSProperties}>
        {color && <i className="bar" />}
        <div>{kicker && <p className="kicker">{kicker}</p>}<h2>{title}</h2></div>
        <button type="button" className="icon round" aria-label="關閉" onClick={onClose}>✕</button>
      </header>
      {children}
    </dialog>
  );
}

export function Confirm({ title, children, action, busy, onConfirm, onClose }: {
  title: string; children: ReactNode; action: string; busy: boolean; onConfirm(): void; onClose(): void;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="dialog-body">{children}</div>
      <footer className="dialog-foot">
        <button type="button" onClick={onClose}>返回</button>
        <button type="button" className="danger" disabled={busy} onClick={onConfirm}>{action}</button>
      </footer>
    </Dialog>
  );
}
