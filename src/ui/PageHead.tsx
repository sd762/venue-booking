import type { ReactNode } from 'react';

export const PageHead = ({ title, note, children }: { title: string; note?: string; children?: ReactNode }) => (
  <header className="page-head">
    <div><h1>{title}</h1>{note && <p>{note}</p>}</div>
    {children}
  </header>
);
