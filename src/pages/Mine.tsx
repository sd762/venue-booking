import { useState, type CSSProperties } from 'react';
import { addDays, dateOf, formatDate, formatSlot, timeOf, toIso } from '../data/time';
import type { MyBooking, Occurrence } from '../data/types';
import { BookingActions } from '../ui/BookingActions';
import { roomName, useApp, useLoad, useNow } from '../ui/context';
import { Icon } from '../ui/icons';
import { OccurrenceDetail } from '../ui/OccurrenceDetail';
import { PageHead } from '../ui/PageHead';

const TABS = { upcoming: '即將到來', invited: '我受邀的', past: '歷史紀錄', cancelled: '已取消' };
type Tab = keyof typeof TABS;

export function Mine() {
  const { api, rooms, book } = useApp();
  const now = useNow();
  const today = dateOf(now);
  const { data, error } = useLoad(async () => {
    const [mine, upcoming] = await Promise.all([
      api.myBookings(), api.occurrences(new Date().toISOString(), toIso(addDays(today, 730), '00:00')),
    ]);
    return { mine, invited: upcoming.filter((o) => o.invited && o.kind === 'meeting') };
  }, [today]);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<Occurrence | null>(null);

  const query = search.trim().toLowerCase();
  const match = (b: MyBooking | Occurrence) => !query || `${b.title} ${roomName(rooms, b.room_id)} ${b.description}`.toLowerCase().includes(query);
  const all = (data?.mine ?? []).filter(match);
  const groups = {
    upcoming: all.filter((b) => b.status === 'confirmed' && Date.parse(b.end_at) > now).reverse(),
    past: all.filter((b) => b.status === 'confirmed' && Date.parse(b.end_at) <= now),
    cancelled: all.filter((b) => b.status === 'cancelled'),
  };
  const invited = (data?.invited ?? []).filter((o) => match(o) && Date.parse(o.end_at) > now);
  const count = (key: Tab) => (key === 'invited' ? invited : groups[key]).length;

  const row = (b: MyBooking | Occurrence) => (
    <>
      <i className="bar" />
      <div className="grow">
        <h2>{b.title}{b.is_private && <span className="tag">不公開</span>}{'series_size' in b && b.series_size > 1 && <span className="tag">共 {b.series_size} 場</span>}</h2>
        <p>{roomName(rooms, b.room_id)} · {rooms.find((r) => r.id === b.room_id)?.floor}{b.attendees.length > 0 && ` · 邀請 ${b.attendees.length} 位`}{'setup_minutes' in b && b.setup_minutes > 0 && ` · 場佈 ${b.setup_minutes} 分鐘`}</p>
      </div>
      <div className="when">{dateOf(b.start_at) === dateOf(b.end_at)
        ? <><b>{formatDate(dateOf(b.start_at))}</b><span>{timeOf(b.start_at)}－{timeOf(b.end_at)}</span></> : <span>{formatSlot(b.start_at, b.end_at)}</span>}</div>
    </>
  );
  const color = (id: string) => ({ '--room': rooms.find((r) => r.id === id)?.color } as CSSProperties);

  return (
    <section>
      <PageHead eyebrow="MY BOOKINGS" title="我的預約"><a className="button primary" href="#/book"><Icon name="plus" />建立預約</a></PageHead>
      <div className="mine-bar">
        <div className="segment" role="tablist">
          {(Object.keys(TABS) as Tab[]).map((key) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{TABS[key]}{data && <small>{count(key)}</small>}</button>
          ))}
        </div>
        <input type="search" aria-label="搜尋預約" placeholder="搜尋主題或空間" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {error && <p className="problem">{error}</p>}
      {!data && !error && <p className="empty">讀取中…</p>}
      {data && count(tab) === 0 && <p className="empty">{query ? '沒有符合搜尋的預約。' : { upcoming: '目前沒有預約。', invited: '目前沒有受邀的會議。', past: '還沒有歷史紀錄。', cancelled: '沒有取消的預約。' }[tab]}</p>}
      <ul className="cards">
        {tab === 'invited' ? invited.map((o) => (
          <li key={o.id} style={color(o.room_id)}>
            {row(o)}<div className="actions"><span className="hint">{o.organizer_name} 邀請</span><button type="button" onClick={() => setDetail(o)}>查看</button></div>
          </li>
        )) : groups[tab].map((b) => {
          const inUse = Date.parse(b.start_at) <= now;
          return (
            <li key={b.id} style={color(b.room_id)}>
              {row(b)}
              {tab === 'upcoming' && <span className={`status ${inUse ? 'busy' : 'free'}`}>{inUse ? '進行中' : '已確認'}</span>}
              <div className="actions">
                {tab === 'upcoming' ? <BookingActions booking={b} /> : (
                  <button type="button" onClick={() => book({
                    roomId: rooms.some((r) => r.id === b.room_id && r.active) ? b.room_id : '', date: today, start: timeOf(b.start_at), end: timeOf(b.end_at),
                    title: b.title, description: b.description, isPrivate: b.is_private, setupMinutes: b.setup_minutes, attendees: b.attendees,
                  })}>再訂</button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {detail && <OccurrenceDetail item={detail} onClose={() => setDetail(null)} />}
    </section>
  );
}
