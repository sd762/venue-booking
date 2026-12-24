import { useState } from 'react';
import { formatSlot } from '../data/time';
import type { Occurrence } from '../data/types';
import { Icon } from './icons';
import { roomName, useApp } from './context';

/** 個人行程摘要，點開可看每一場 */
export function Agenda({ items, summary, onOpen }: { items: Occurrence[]; summary: string; onOpen(item: Occurrence): void }) {
  const { rooms } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <section className="agenda" aria-label="個人行程">
      <button type="button" className="agenda-toggle" aria-expanded={open} disabled={items.length === 0} onClick={() => setOpen(!open)}>
        <span className="agenda-icon"><Icon name="calendar" size={20} /></span>
        <span className="agenda-copy"><span className="agenda-kicker">PERSONAL AGENDA</span>{summary}</span>
        {items.length > 0 && <span className="agenda-chevron"><Icon name="down" /></span>}
      </button>
      {open && items.length > 0 && (
        <ul>
          {items.map((o) => (
            <li key={o.id}>
              <button type="button" onClick={() => onOpen(o)} style={{ '--room': rooms.find((r) => r.id === o.room_id)?.color } as React.CSSProperties}>
                <i className="bar" /><strong>{o.title}</strong><span>{roomName(rooms, o.room_id)}</span>
                <span>{formatSlot(o.start_at, o.end_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
