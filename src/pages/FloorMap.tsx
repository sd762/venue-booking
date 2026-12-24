import { useState, type CSSProperties } from 'react';
import { addDays, dateOf, MINUTE, timeOf, toIso } from '../data/time';
import type { Occurrence, Room } from '../data/types';
import { roomLabel, useApp, useLoad, useNow } from '../ui/context';
import { PageHead } from '../ui/PageHead';
import { defaultSlot } from '../ui/slots';

const floorNumber = (floor: string) => (/^(B|地下)/i.test(floor) ? -1 : 1) * Number(/\d+/.exec(floor)?.[0] ?? 0);

function stateOf(items: Occurrence[], now: number): { tone: 'free' | 'soon' | 'busy'; text: string } {
  const current = items.find((o) => Date.parse(o.start_at) <= now && Date.parse(o.end_at) > now);
  if (current) return { tone: 'busy', text: `${current.kind === 'blackout' ? '停用' : '使用中'}至 ${timeOf(current.end_at)}` };
  const next = items.find((o) => Date.parse(o.start_at) > now);
  if (next && Date.parse(next.start_at) - now <= 60 * MINUTE) return { tone: 'soon', text: `${timeOf(next.start_at)} 有會議` };
  return { tone: 'free', text: next ? `空閒至 ${timeOf(next.start_at)}` : '今日皆可預約' };
}

export function FloorMap() {
  const { api, rooms, book } = useApp();
  const now = useNow();
  const today = dateOf(now);
  const [filter, setFilter] = useState({ building: '', floor: '', equipment: '' });
  const { data, error } = useLoad(() => api.occurrences(toIso(today, '00:00'), toIso(addDays(today, 1), '00:00')), [today]);
  const active = rooms.filter((r) => r.active);
  const floorsOf = (list: Room[]) => [...new Set(list.map((r) => r.floor))].sort((a, b) => floorNumber(b) - floorNumber(a));
  const shown = active.filter((r) => (!filter.building || r.building === filter.building) && (!filter.floor || r.floor === filter.floor)
    && (!filter.equipment || r.equipment.includes(filter.equipment)));
  const select = (key: keyof typeof filter, label: string, options: string[]) => (
    <select aria-label={label} value={filter[key]} onChange={(e) => setFilter({ ...filter, [key]: e.target.value })}>
      <option value="">全部{label}</option>{options.map((o) => <option key={o}>{o}</option>)}
    </select>
  );
  return (
    <section>
      <PageHead eyebrow="FLOOR MAP" title="樓層地圖" note="看各館各樓層現在的使用狀態，點選空間就能預約。" />
      <div className="map-bar">
        <div className="filters">
          {select('building', '館別', [...new Set(active.map((r) => r.building))])}
          {select('floor', '樓層', floorsOf(active).reverse())}
          {select('equipment', '設備', [...new Set(active.flatMap((r) => r.equipment))])}
        </div>
        <p className="map-legend"><span className="free">現在可用</span><span className="soon">1 小時內有會議</span><span className="busy">使用中</span></p>
      </div>
      {error && <p className="problem">{error}</p>}
      {!data && !error && <p className="empty">讀取中…</p>}
      {data && shown.length === 0 && <p className="empty">沒有符合條件的空間。</p>}
      {data && [...new Set(shown.map((r) => r.building))].map((building) => {
        const list = shown.filter((r) => r.building === building);
        return (
          <section key={building} className="map-building">
            <h2>{building}</h2>
            {floorsOf(list).map((floor) => (
              <div key={floor} className="map-floor">
                <span>{floor}</span>
                <div>
                  {list.filter((r) => r.floor === floor).map((room) => {
                    const items = data.filter((o) => o.room_id === room.id);
                    const state = stateOf(items, now);
                    return (
                      <button key={room.id} type="button" className={`map-room ${state.tone}`} title={`預約 ${roomLabel(room)}`}
                        style={{ '--room': room.color, flexGrow: room.capacity >= 60 ? 3 : room.capacity >= 20 ? 2 : 1 } as CSSProperties}
                        onClick={() => book({ roomId: room.id, ...defaultSlot(now, items) })}>
                        <i className="bar" /><span><strong>{room.name}</strong><small>{room.capacity} 人 · {state.text}</small></span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        );
      })}
    </section>
  );
}
