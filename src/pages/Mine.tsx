import { useState } from 'react';
import { dateOf, formatSlot, timeOf } from '../data/time';
import type { MyBooking } from '../data/types';
import type { BookingDraft } from '../ui/BookingDialog';
import { roomName, useAction, useApp, useLoad, useNow } from '../ui/context';
import { Confirm } from '../ui/Dialog';

type Tab = 'upcoming' | 'past' | 'cancelled';
type Pending = { kind: 'cancel' | 'following' | 'release'; booking: MyBooking };

/** 開啟 Google 日曆的新增活動頁，讓使用者自行邀請與會者。 */
function calendarLink(booking: MyBooking, place: string): string {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: booking.title, location: place, details: booking.description,
    dates: `${stamp(booking.start_at)}/${stamp(booking.end_at)}`,
  })}`;
}

export function Mine({ onBook }: { onBook(draft: BookingDraft): void }) {
  const { api, rooms } = useApp();
  const now = useNow();
  const { busy, run } = useAction();
  const { data, error } = useLoad(() => api.myBookings(), []);
  const [tab, setTab] = useState<Tab>('upcoming');
  const [pending, setPending] = useState<Pending | null>(null);

  const all = data ?? [];
  const groups: Record<Tab, MyBooking[]> = {
    upcoming: all.filter((b) => b.status === 'confirmed' && Date.parse(b.end_at) > now).reverse(),
    past: all.filter((b) => b.status === 'confirmed' && Date.parse(b.end_at) <= now),
    cancelled: all.filter((b) => b.status === 'cancelled'),
  };
  const labels: Record<Tab, string> = { upcoming: '即將到來', past: '歷史', cancelled: '已取消' };

  async function confirm() {
    if (!pending) return;
    const { kind, booking } = pending;
    const ok = kind === 'release'
      ? await run(() => api.releaseOccurrence(booking.id), '場地已釋出')
      : await run(() => api.cancelOccurrence(booking.id, kind === 'following'), '預約已取消');
    if (ok) setPending(null);
  }

  return (
    <section>
      <header className="page-head"><h1>我的預約</h1></header>
      <div className="tabs" role="tablist">
        {(Object.keys(labels) as Tab[]).map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>
            {labels[key]}{data && ` ${groups[key].length}`}
          </button>
        ))}
      </div>
      {error && <p className="problem">{error}</p>}
      {!data && !error && <p className="empty">讀取中…</p>}
      {data && groups[tab].length === 0 && (
        <p className="empty">{tab === 'upcoming' ? <>目前沒有預約。<a href="#/">去看哪些場地有空</a></> : '沒有紀錄。'}</p>
      )}
      <ul className="list">
        {groups[tab].map((b) => {
          const inUse = Date.parse(b.start_at) < now && now < Date.parse(b.end_at);
          return (
            <li key={b.id}>
              <div className="grow">
                <h2>{b.title}{b.is_private && <span className="tag">不公開</span>}{b.series_size > 1 && <span className="tag">共 {b.series_size} 場</span>}</h2>
                <p>{formatSlot(b.start_at, b.end_at)}　{roomName(rooms, b.room_id)}{b.setup_minutes > 0 && `　場佈提前 ${b.setup_minutes} 分鐘`}</p>
              </div>
              {tab === 'upcoming' && (
                <div className="actions">
                  <a className="button" href={calendarLink(b, roomName(rooms, b.room_id))} target="_blank" rel="noreferrer">加入 Google 日曆</a>
                  <button type="button" onClick={() => onBook({
                    occurrenceId: b.id, seriesSize: b.series_size, roomId: b.room_id, date: dateOf(b.start_at),
                    start: timeOf(b.start_at), end: timeOf(b.end_at), title: b.title, description: b.description,
                    isPrivate: b.is_private, setupMinutes: b.setup_minutes,
                  })}>修改</button>
                  {inUse && <button type="button" onClick={() => setPending({ kind: 'release', booking: b })}>提前結束</button>}
                  <button type="button" className="danger-text" onClick={() => setPending({ kind: 'cancel', booking: b })}>取消</button>
                  {b.series_size > 1 && (
                    <button type="button" className="danger-text" onClick={() => setPending({ kind: 'following', booking: b })}>取消這場及之後</button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {pending && (
        <Confirm busy={busy} onClose={() => setPending(null)} onConfirm={() => void confirm()}
          title={{ cancel: '取消這場預約？', following: '取消這場及之後的預約？', release: '現在結束使用？' }[pending.kind]}
          action={{ cancel: '取消預約', following: '全部取消', release: '結束使用' }[pending.kind]}>
          <p>{pending.booking.title}<br />{roomName(rooms, pending.booking.room_id)}，{formatSlot(pending.booking.start_at, pending.booking.end_at)}</p>
          <p>{pending.kind === 'release' ? '剩下的時間會立即開放給其他人預約。' : '時段會立即釋出，取消後無法復原。'}</p>
        </Confirm>
      )}
    </section>
  );
}
