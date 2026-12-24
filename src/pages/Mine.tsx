import { useState, type CSSProperties } from 'react';
import { addDays, dateOf, formatDate, formatSlot, timeOf, toIso } from '../data/time';
import type { MyBooking, Occurrence } from '../data/types';
import { download, toCsv, toIcs } from '../data/files';
import { BookingActions } from '../ui/BookingActions';
import { roomName, useAction, useApp, useLoad, useNow } from '../ui/context';
import { Confirm } from '../ui/Dialog';
import { Icon } from '../ui/icons';
import { OccurrenceDetail } from '../ui/OccurrenceDetail';
import { PageHead } from '../ui/PageHead';

const TABS = { upcoming: '即將到來', invited: '我受邀的', past: '歷史紀錄', all: '全部', cancelled: '垃圾桶' };
type Tab = keyof typeof TABS;
const PAGE = 20;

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
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [page, setPage] = useState(0);
  const { busy, run } = useAction();
  const [detail, setDetail] = useState<Occurrence | null>(null);

  const query = search.trim().toLowerCase();
  const match = (b: MyBooking | Occurrence) => !query || `${b.title} ${roomName(rooms, b.room_id)} ${b.description}`.toLowerCase().includes(query);
  const all = (data?.mine ?? []).filter(match);
  const groups = {
    upcoming: all.filter((b) => b.status === 'confirmed' && Date.parse(b.end_at) > now).reverse(),
    past: all.filter((b) => b.status === 'confirmed' && Date.parse(b.end_at) <= now),
    all,
    cancelled: all.filter((b) => b.status === 'cancelled'),
  };
  const invited = (data?.invited ?? []).filter((o) => match(o) && Date.parse(o.end_at) > now);
  const list = tab === 'invited' ? [] : groups[tab];
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = list.slice(current * PAGE, (current + 1) * PAGE);
  const picked = list.filter((b) => chosen.has(b.id));
  const cancellable = picked.filter((b) => b.status === 'confirmed' && Date.parse(b.end_at) > now);
  const open = (key: Tab) => { setTab(key); setPage(0); setChosen(new Set()); };
  const place = (id: string) => roomName(rooms, id);

  const exportCsv = () => download('我的預約.csv', toCsv([
    ['日期', '開始', '結束', '主題', '空間', '說明', '受邀者', '狀態'],
    ...picked.map((b) => [dateOf(b.start_at), timeOf(b.start_at), timeOf(b.end_at), b.title, place(b.room_id), b.description, b.attendees.join(';'), b.status === 'cancelled' ? '已取消' : '有效']),
  ]), 'text/csv;charset=utf-8');
  const exportIcs = () => download('我的預約.ics', toIcs(picked, place, Date.now()), 'text/calendar;charset=utf-8');
  const cancelPicked = () => run(async () => {
    for (const b of cancellable) await api.cancelOccurrence(b.id, false);
  }, `已取消 ${cancellable.length} 場`).then((ok) => { setConfirming(false); if (ok) setChosen(new Set()); });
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
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => open(key)}>{TABS[key]}{data && <small>{count(key)}</small>}</button>
          ))}
        </div>
        <input type="search" aria-label="搜尋預約" placeholder="搜尋主題或空間" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
      </div>
      {list.length > 0 && (
        <div className="pick-bar">
          <label className="check"><input type="checkbox" checked={shown.every((b) => chosen.has(b.id))} onChange={(e) => {
            const next = new Set(chosen);
            for (const b of shown) if (e.target.checked) next.add(b.id); else next.delete(b.id);
            setChosen(next);
          }} />全選本頁</label>
          {picked.length > 0 && (
            <div className="actions"><span className="hint">已選 {picked.length} 場</span>
              <button type="button" onClick={exportIcs}>匯出行事曆（ICS）</button><button type="button" onClick={exportCsv}>匯出 Excel（CSV）</button>
              {cancellable.length > 0 && <button type="button" className="danger-text" onClick={() => setConfirming(true)}>取消 {cancellable.length} 場</button>}
            </div>
          )}
        </div>
      )}
      {error && <p className="problem">{error}</p>}
      {!data && !error && <p className="empty">讀取中…</p>}
      {data && count(tab) === 0 && <p className="empty">{query ? '沒有符合搜尋的預約。' : { upcoming: '目前沒有預約。', invited: '目前沒有受邀的會議。', past: '還沒有歷史紀錄。', all: '還沒有預約紀錄。', cancelled: '沒有取消的預約。' }[tab]}</p>}
      <ul className="cards">
        {tab === 'invited' ? invited.map((o) => (
          <li key={o.id} style={color(o.room_id)}>
            {row(o)}<div className="actions"><span className="hint">{o.organizer_name} 邀請</span><button type="button" onClick={() => setDetail(o)}>查看</button></div>
          </li>
        )) : shown.map((b) => {
          const over = Date.parse(b.end_at) <= now;
          const active = b.status === 'confirmed' && !over;
          const inUse = active && Date.parse(b.start_at) <= now;
          return (
            <li key={b.id} style={color(b.room_id)}>
              <input type="checkbox" aria-label={`選取 ${b.title}`} checked={chosen.has(b.id)} onChange={(e) => {
                const next = new Set(chosen);
                if (e.target.checked) next.add(b.id); else next.delete(b.id);
                setChosen(next);
              }} />
              {row(b)}
              <span className={`status ${inUse ? 'busy' : active ? 'free' : ''}`}>{b.status === 'cancelled' ? '已取消' : over ? '已結束' : inUse ? '進行中' : '已確認'}</span>
              <div className="actions">
                {active ? <BookingActions booking={b} /> : (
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
      {pages > 1 && tab !== 'invited' && <div className="pager"><button type="button" disabled={current === 0} onClick={() => setPage(current - 1)}>上一頁</button><span>{current + 1} / {pages}</span><button type="button" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>下一頁</button></div>}
      {confirming && (
        <Confirm title={`取消 ${cancellable.length} 場預約？`} action="取消預約" busy={busy} onClose={() => setConfirming(false)} onConfirm={() => void cancelPicked()}>
          <ul className="plain">{cancellable.map((b) => <li key={b.id}>{b.title}，{place(b.room_id)}，{formatSlot(b.start_at, b.end_at)}</li>)}</ul>
          <p>時段會立即釋出，取消後無法復原。{cancellable.some((b) => b.attendees.length) && '已寄出的 Google 邀請要到 Google 日曆另外刪除。'}</p>
        </Confirm>
      )}
      {detail && <OccurrenceDetail item={detail} onClose={() => setDetail(null)} />}
    </section>
  );
}
