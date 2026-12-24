import type { ReactNode } from 'react';

export const PageHead = ({ eyebrow, title, note, children }: { eyebrow: string; title: string; note?: string; children?: ReactNode }) => (
  <header className="page-head">
    <div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{note && <p>{note}</p>}</div>
    {children}
  </header>
);
