import { useMemo, useState, type MouseEvent } from 'react';
import { addDays, dateOf, formatDate, formatSlot, MINUTE, minutesToTime, timeOf, toIso } from '../data/time';
import type { Occurrence, Room } from '../data/types';
import type { BookingDraft } from '../ui/BookingDialog';
import { useApp, useLoad, useNow } from '../ui/context';
import { Dialog } from '../ui/Dialog';

const DAY_MINUTES = 24 * 60;

export function Schedule({ onBook }: { onBook(draft: BookingDraft): void }) {
  const { api, rooms } = useApp();
  const now = useNow();
  const today = dateOf(now);
  const [picked, setPicked] = useState<string | null>(null);
  const date = picked ?? today;
  const [building, setBuilding] = useState('');
  const [people, setPeople] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [detail, setDetail] = useState<Occurrence | null>(null);

  const dayStart = Date.parse(toIso(date, '00:00'));
  const { data, error } = useLoad(async () => ({
    date, items: await api.occurrences(toIso(date, '00:00'), toIso(addDays(date, 1), '00:00')),
  }), [date]);
  const items = data?.date === date ? data.items : null;
  const nowMinute = (now - dayStart) / MINUTE;
  const isToday = date === today;

  // 平常顯示 8 點到 18 點；有更早或更晚的預約、或現在已超出範圍時自動延伸
  const [from, to] = useMemo(() => {
    let lo = 8 * 60;
    let hi = 18 * 60;
    for (const o of items ?? []) {
      lo = Math.min(lo, Math.max(0, (Date.parse(o.start_at) - dayStart) / MINUTE));
      hi = Math.max(hi, Math.min(DAY_MINUTES, (Date.parse(o.end_at) - dayStart) / MINUTE));
    }
    if (isToday) { lo = Math.min(lo, nowMinute); hi = Math.max(hi, Math.min(DAY_MINUTES, nowMinute + 120)); }
    return [Math.floor(lo / 60) * 60, Math.ceil(hi / 60) * 60];
  }, [items, dayStart, isToday, nowMinute]);
  const pct = (minute: number) => ((Math.min(to, Math.max(from, minute)) - from) / (to - from)) * 100;
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
  const labelStep = hours.length > 13 ? 3 : 2;

  const of = (room: Room) => (items ?? []).filter((o) => o.room_id === room.id);
  const current = (room: Room) => of(room).find((o) => Date.parse(o.start_at) <= now && now < Date.parse(o.end_at));
  const active = rooms.filter((r) => r.active);
  const shown = active.filter((r) => (!building || r.building === building)
    && r.capacity >= Number(people || 0) && (!freeOnly || !isToday || !current(r)));

  /** 從指定的分鐘開始，預設一小時，遇到下一場就提早結束 */
  function openAt(room: Room, minute: number) {
    const next = of(room).map((o) => (Date.parse(o.start_at) - dayStart) / MINUTE).filter((s) => s > minute);
    const end = Math.min(minute + 60, DAY_MINUTES - 1, ...next);
    onBook({ roomId: room.id, date, start: minutesToTime(minute), end: minutesToTime(Math.floor(end)) });
  }

  function clickTrack(event: MouseEvent<HTMLDivElement>, room: Room) {
    if (event.target !== event.currentTarget) return;
    const box = event.currentTarget.getBoundingClientRect();
    const minute = from + ((event.clientX - box.left) / box.width) * (to - from);
    // 對齊半小時，但不早於前一場結束的時間
    const busy = of(room).map((o) => (Date.parse(o.end_at) - dayStart) / MINUTE).filter((e) => e <= minute);
    openAt(room, Math.min(DAY_MINUTES - 30, Math.ceil(Math.max(Math.floor(minute / 30) * 30, ...busy))));
  }

  function status(room: Room) {
    if (!items) return { tone: 'idle', text: '讀取中' };
    if (!isToday) return { tone: 'idle', text: of(room).length ? `${of(room).length} 個時段已占用` : '整天可預約' };
    const using = current(room);
    if (using) return { tone: using.kind === 'blackout' ? 'off' : 'busy', text: `${using.kind === 'blackout' ? '停用' : '使用中'}，到 ${timeOf(using.end_at)}` };
    const next = of(room).find((o) => Date.parse(o.start_at) > now);
    return { tone: 'free', text: next ? `可用，到 ${timeOf(next.start_at)}` : '可用' };
  }

  return (
    <section>
      <header className="page-head">
        <div>
          <h1>{isToday && '今天，'}{formatDate(date)}</h1>
          <p>{items && isToday ? `目前 ${active.filter((r) => !current(r)).length} 個場地可用` : '點選空白時段即可預約'}</p>
        </div>
        <div className="date-nav">
          <button type="button" aria-label="前一天" onClick={() => setPicked(addDays(date, -1))}>‹</button>
          <input type="date" aria-label="日期" value={date} onChange={(e) => e.target.value && setPicked(e.target.value)} />
          <button type="button" aria-label="後一天" onClick={() => setPicked(addDays(date, 1))}>›</button>
          <button type="button" disabled={isToday} onClick={() => setPicked(null)}>今天</button>
        </div>
      </header>
      <div className="filters">
        <label>館別
          <select value={building} onChange={(e) => setBuilding(e.target.value)}>
            <option value="">全部</option>
            {[...new Set(active.map((r) => r.building))].map((b) => <option key={b}>{b}</option>)}
          </select>
        </label>
        <label>人數
          <input type="number" min={1} inputMode="numeric" placeholder="不限" value={people} onChange={(e) => setPeople(e.target.value)} />
        </label>
        {isToday && (
          <label className="check"><input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} />只看現在可用</label>
        )}
      </div>
      {error && <p className="problem">{error}</p>}
      <div className="board">
        <div className="axis" aria-hidden="true">
          <div className="scale">
            {hours.map((h, i) => i % labelStep === 0 && <span key={h} style={{ left: `${pct(h)}%` }}>{minutesToTime(h)}</span>)}
          </div>
        </div>
        {shown.map((room) => {
          const s = status(room);
          return (
            <article key={room.id} className="room-row" style={{ '--room': room.color } as React.CSSProperties}>
              <div className="room-info">
                <h2>{room.building} {room.name}</h2>
                <p>{room.floor}，{room.capacity} 人{room.equipment.length > 0 && `，${room.equipment.join('、')}`}</p>
              </div>
              <span className={`status ${s.tone}`}>{s.text}</span>
              <div className="track" onClick={(e) => items && clickTrack(e, room)}>
                {hours.slice(1, -1).map((h) => <i key={h} className="tick" style={{ left: `${pct(h)}%` }} />)}
                {of(room).map((o) => {
                  const left = pct((Date.parse(o.start_at) - dayStart) / MINUTE);
                  const width = pct((Date.parse(o.end_at) - dayStart) / MINUTE) - left;
                  const name = o.kind === 'setup' ? '場佈' : o.title ?? '已預約';
                  return (
                    <button key={o.id} type="button" className={`slot ${o.kind}${o.mine ? ' mine' : ''}`}
                      style={{ left: `${left}%`, width: `${width}%` }} title={`${formatSlot(o.start_at, o.end_at)} ${name}`}
                      onClick={() => setDetail(o)}>{name}</button>
                  );
                })}
                {isToday && <i className="now" style={{ left: `${pct(nowMinute)}%` }} />}
              </div>
              <button type="button" className="primary book" disabled={!items} onClick={() => {
                if (!isToday) { openAt(room, 9 * 60); return; }
                // 使用中就從它結束後開始；否則從現在開始，但不早於剛結束的那一場
                const using = current(room);
                const ends = of(room).map((o) => Math.ceil((Date.parse(o.end_at) - dayStart) / MINUTE)).filter((e) => e <= nowMinute + 1);
                const start = using ? Math.ceil((Date.parse(using.end_at) - dayStart) / MINUTE) : Math.max(Math.floor(nowMinute), ...ends);
                openAt(room, Math.min(DAY_MINUTES - 2, start));
              }}>{isToday && !current(room) ? '現在使用' : '預約'}</button>
            </article>
          );
        })}
        {shown.length === 0 && <p className="empty">沒有符合條件的場地，請放寬人數或館別。</p>}
      </div>
      {detail && (
        <Dialog title={detail.kind === 'blackout' ? '場地停用' : detail.title ?? '已預約'} onClose={() => setDetail(null)}>
          <dl className="dialog-body facts">
            <dt>場地</dt><dd>{rooms.filter((r) => r.id === detail.room_id).map((r) => `${r.building} ${r.name}`)}</dd>
            <dt>時間</dt><dd>{formatSlot(detail.start_at, detail.end_at)}{detail.kind === 'setup' && '（場佈）'}</dd>
            {detail.kind === 'blackout' && <><dt>原因</dt><dd>{detail.title}</dd></>}
            {detail.organizer_name && <><dt>預約人</dt><dd>{detail.organizer_name}<br /><a href={`mailto:${detail.organizer_email}`}>{detail.organizer_email}</a></dd></>}
            {detail.description && <><dt>說明</dt><dd className="pre">{detail.description}</dd></>}
            {detail.kind !== 'blackout' && !detail.title && <><dt>說明</dt><dd>預約人選擇不公開內容</dd></>}
          </dl>
          <footer className="dialog-foot">
            {detail.mine && <a className="button" href="#/mine">到「我的預約」修改</a>}
            <button type="button" onClick={() => setDetail(null)}>關閉</button>
          </footer>
        </Dialog>
      )}
    </section>
  );
}
