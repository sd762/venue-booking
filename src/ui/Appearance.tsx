import type { CSSProperties } from 'react';
import { Dialog } from './Dialog';
import { DENSITIES, SIZES, THEMES } from './prefs';

export interface Look { theme: string; size: string; density: string }

export function Appearance({ look, onChange, onClose }: { look: Look; onChange(patch: Partial<Look>): void; onClose(): void }) {
  const choice = (label: string, key: 'size' | 'density', options: Record<string, string>) => (
    <div className="look-row"><h3>{label}</h3><div className="segment" role="group" aria-label={label}>
      {Object.entries(options).map(([value, name]) => <button key={value} type="button" aria-pressed={look[key] === value} onClick={() => onChange({ [key]: value })}>{name}</button>)}
    </div></div>
  );
  return (
    <Dialog kicker="APPEARANCE" title="風格與排版" onClose={onClose}>
      <div className="dialog-body">
        <div className="swatches" role="group" aria-label="風格">
          {Object.entries(THEMES).map(([value, { name, colors }]) => (
            <button key={value} type="button" aria-pressed={look.theme === value} onClick={() => onChange({ theme: value })}>
              <span style={{ '--a': colors[0], '--b': colors[1], '--c': colors[2] } as CSSProperties}><i /><i /></span>{name}
            </button>
          ))}
        </div>
        {choice('字級', 'size', SIZES)}
        {choice('版面密度', 'density', DENSITIES)}
        <p className="hint">設定只記在這個瀏覽器。</p>
      </div>
      <footer className="dialog-foot"><button type="button" className="primary" onClick={onClose}>完成</button></footer>
    </Dialog>
  );
}
