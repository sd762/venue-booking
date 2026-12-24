import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';

export function Dialog({ title, note, color, onClose, children }: {
  title: string; note?: string; color?: string;
  /** 沒有給就不能直接關閉 */
  onClose?(): void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  // 掛在 body 下，表單裡再開視窗時才不會誤送外層表單
  return createPortal(
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose?.(); }}>
      <header className="dialog-head" style={{ '--room': color } as CSSProperties}>
        {color && <i className="bar" />}
        <div><h2>{title}</h2>{note && <p>{note}</p>}</div>
        {onClose && <button type="button" className="icon plain" aria-label="關閉" onClick={onClose}><Icon name="close" /></button>}
      </header>
      {children}
    </dialog>, document.body,
  );
}

export function Confirm({ title, children, action, tone = 'danger', busy, onConfirm, onClose }: {
  title: string; children: ReactNode; action: string; tone?: 'danger' | 'primary'; busy: boolean; onConfirm(): void; onClose(): void;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="dialog-body">{children}</div>
      <footer className="dialog-foot">
        <button type="button" onClick={onClose}>返回</button>
        <button type="button" className={tone} disabled={busy} onClick={onConfirm}>{action}</button>
      </footer>
    </Dialog>
  );
}
