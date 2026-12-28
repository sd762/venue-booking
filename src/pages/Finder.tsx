import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { addDays, DAY, dateOf, formatDate, HOURS, MINUTE, minutesOf, minutesToTime, timeOf, toIso, weekdayOf, WEEKDAYS } from '../data/time';
import type { Occurrence, Room } from '../data/types';
import { parseRequest, type SlotRequest } from '../data/parseRequest';
import { Agenda } from '../ui/Agenda';
import { durationText } from '../ui/BookingFields';
import { roomLabel, useApp, useLoad, useNow } from '../ui/context';
import { Icon } from '../ui/icons';
import { OccurrenceDetail } from '../ui/OccurrenceDetail';
import { PageHead } from '../ui/PageHead';
import { useFavorites, usePref } from '../ui/prefs';
import { columns, defaultSlot, freeStarts, slotFrom, weekStart } from '../ui/slots';

type View = 'month' | 'week' | 'day';
const VIEWS: [View, string][] = [['month', '月'], ['week', '週'], ['day', '日']];
const nameOf = (o: Occurrence) => (o.kind === 'setup' ? '場佈' : o.title ?? '已預約');
/** 讓同仁直接看出要找誰協調場地 */
const withWho = (o: Occurrence) => `${nameOf(o)}${o.organizer_name ? `，${o.organizer_name}` : ''}`;
const shortDate = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
const shiftMonth = (date: string, by: number) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 10);

interface ViewProps { rooms: Room[]; weekFirst: number; items: Occurrence[]; now: number; onOpen(item: Occurrence): void }

export function Finder() {
  const { api, rooms } = useApp();
  const now = useNow();
  const today = dateOf(now);
  const [mode, setMode] = useState<'calendar' | 'slots'>('calendar');
  const [view, setView] = useState<View>('day');
  const [date, setDate] = useState(today);
  const [filter, setFilter] = useState({ building: '', room: '', equipment: '' });
  const [detail, setDetail] = useState<Occurrence | null>(null);

  const [favorites, setFavorites] = useFavorites();
  const [weekFirst, setWeekFirst] = usePref('week-first', 0, (v) => v === 0 || v === 1);

  // 收藏的空間排在前面
  const active = rooms.filter((r) => r.active).sort((a, b) => Number(favorites.includes(b.id)) - Number(favorites.includes(a.id)));
  const shown = active.filter((r) => (!filter.building || r.building === filter.building)
    && (!filter.room || r.id === filter.room) && (!filter.equipment || r.equipment.includes(filter.equipment)));
  const monthFirst = `${date.slice(0, 7)}-01`;
  const first = view === 'day' ? date : view === 'week' ? weekStart(date, weekFirst) : weekStart(monthFirst, weekFirst);
  const days = view === 'day' ? 1 : view === 'week' ? 7
    : Math.ceil((Date.parse(shiftMonth(date, 1)) - Date.parse(first)) / DAY / 7) * 7;
  const { data, error } = useLoad(() => api.occurrences(toIso(first, '00:00'), toIso(addDays(first, days), '00:00')), [first, days]);
  const agenda = useLoad(async () => (await api.occurrences(new Date().toISOString(), toIso(addDays(weekStart(today, weekFirst), 7), '00:00')))
    .filter((o) => o.kind === 'meeting' && (o.mine || o.invited)), [today, weekFirst]);
  const items = (data ?? []).filter((o) => shown.some((r) => r.id === o.room_id));

  const move = (by: number) => setDate(view === 'month' ? shiftMonth(date, by) : addDays(date, by * (view === 'week' ? 7 : 1)));
  const title = view === 'day' ? `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8))} 日 星期${WEEKDAYS[weekdayOf(date)]}`
    : view === 'week' ? `${shortDate(first)} － ${shortDate(addDays(first, 6))}` : `${date.slice(0, 4)}年${Number(date.slice(5, 7))}月`;
  const props = { weekFirst, rooms: shown, items, now, onOpen: setDetail };

  return (
    <section>
      <PageHead title="找會議室" />
      {agenda.data && <Agenda items={agenda.data} onOpen={setDetail}
        summary={agenda.data.length ? `本週您還有 ${agenda.data.length} 場需要參加的會議` : '本週沒有需要參加的會議'} />}
      <div className="finder-head">
        <div className="segment">
          <button type="button" aria-pressed={mode === 'calendar'} onClick={() => setMode('calendar')}>行事曆</button>
          <button type="button" aria-pressed={mode === 'slots'} onClick={() => setMode('slots')}>找空檔</button>
        </div>
        <div className="filters">
          <select aria-label="館別" value={filter.building} onChange={(e) => setFilter({ ...filter, building: e.target.value, room: '' })}>
            <option value="">全部館別</option>{[...new Set(active.map((r) => r.building))].map((b) => <option key={b}>{b}</option>)}
          </select>
          <select aria-label="空間" value={filter.room} onChange={(e) => setFilter({ ...filter, room: e.target.value })}>
            <option value="">全部空間</option>
            {active.filter((r) => !filter.building || r.building === filter.building).map((r) => <option key={r.id} value={r.id}>{roomLabel(r)}</option>)}
          </select>
          <select aria-label="設備" value={filter.equipment} onChange={(e) => setFilter({ ...filter, equipment: e.target.value })}>
            <option value="">全部設備</option>{[...new Set(active.flatMap((r) => r.equipment))].map((e) => <option key={e}>{e}</option>)}
          </select>
        </div>
      </div>
      {error && <p className="problem">{error}</p>}
      {mode === 'slots' ? (
        <FindSlots rooms={shown} all={active} now={now} onFilter={(q) => setFilter({ building: q.building ?? '', room: '', equipment: q.equipment ?? '' })} />
      ) : (
        <div className="calendar">
          <header className="calendar-head">
            <div className="date-nav">
              <button type="button" className="icon" aria-label="往前" onClick={() => move(-1)}><Icon name="left" /></button>
              <button type="button" onClick={() => setDate(today)}>今天</button>
              <button type="button" className="icon" aria-label="往後" onClick={() => move(1)}><Icon name="right" /></button>
              <input type="date" aria-label="選擇日期" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            </div>
            <h2>{title}</h2>
            {view !== 'day' && <select className="week-first" aria-label="每週第一天" value={weekFirst} onChange={(e) => setWeekFirst(Number(e.target.value))}><option value={0}>週日開始</option><option value={1}>週一開始</option></select>}
            <div className="segment">
              {VIEWS.map(([key, text]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{text}</button>)}
            </div>
          </header>
          {view !== 'day' && <div className="legend">
            {shown.map((r) => (
              <button key={r.id} type="button" aria-pressed={filter.room === r.id} style={{ '--room': r.color } as CSSProperties}
                title={filter.room === r.id ? '顯示全部空間' : '只看這個空間'}
                onClick={() => setFilter({ ...filter, room: filter.room === r.id ? '' : r.id })}><i />{roomLabel(r)}</button>
            ))}
          </div>}
          {shown.length === 0 ? <p className="empty">沒有符合條件的空間。</p>
            : view === 'day' ? <DayView {...props} date={date} favorites={favorites} onFavorite={(id) => setFavorites(favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id])} />
              : view === 'week' ? <WeekView {...props} first={first} today={today} onDay={(d) => { setDate(d); setView('day'); }} />
                : <MonthView {...props} first={first} days={days} month={date.slice(0, 7)} today={today} onDay={(d) => { setDate(d); setView('day'); }} />}
        </div>
      )}
      {detail && <OccurrenceDetail item={detail} onClose={() => setDetail(null)} />}
    </section>
  );
}

/** 08:00–18:00 以外有預約時提示，並可展開整天 */
function useHours(items: Occurrence[], from: string, days: number) {
  const [all, setAll] = useState(false);
  let outside = 0;
  for (let i = 0; i < days; i += 1) {
    const midnight = Date.parse(toIso(addDays(from, i), '00:00'));
    outside += items.filter((o) => {
      const start = Math.max(Date.parse(o.start_at), midnight);
      const end = Math.min(Date.parse(o.end_at), midnight + DAY);
      return start < end && (start < midnight + HOURS.open * 60 * MINUTE || end > midnight + HOURS.close * 60 * MINUTE);
    }).length;
  }
  const open = all ? 0 : HOURS.open;
  const close = all ? 24 : HOURS.close;
  const bar = (
    <div className="hours-bar">
      <span>{all ? '顯示 00:00–24:00' : `僅顯示 08:00–18:00${outside ? `，另有 ${outside} 場在其他時段` : ''}`}</span>
      <button type="button" className="pill" aria-pressed={all} onClick={() => setAll(!all)}>{all ? '只看 08:00–18:00' : '顯示整天'}</button>
    </div>
  );
  return { open, close, bar };
}

function DayView({ rooms, items, now, date, onOpen, favorites, onFavorite }: ViewProps & { date: string; favorites: string[]; onFavorite(id: string): void }) {
  const { open, close, bar } = useHours(items, date, 1);
  const hours = Array.from({ length: close - open + 1 }, (_, i) => open + i);
  return (
    <>
      {bar}
      <div className="scroll-x">
        <div className="day" style={{ '--halves': (close - open) * 2, minWidth: 190 + (close - open) * 62 } as CSSProperties}>
          <div className="day-axis"><span>會議室</span><div>{hours.map((h, i) => <span key={h} style={{ left: `${(i / (close - open)) * 100}%` }}>{String(h).padStart(2, '0')}</span>)}</div></div>
          {rooms.map((room) => <DayRow key={room.id} room={room} favorite={favorites.includes(room.id)} onFavorite={() => onFavorite(room.id)} date={date} now={now} open={open} close={close} onOpen={onOpen} items={items.filter((o) => o.room_id === room.id)} />)}
        </div>
      </div>
      <p className="calendar-tip">在空白時段點一下，或用滑鼠橫向拖曳，就能選擇預約時間。</p>
    </>
  );
}

function DayRow({ room, favorite, onFavorite, date, items, now, open, close, onOpen }: {
  room: Room; favorite: boolean; onFavorite(): void; date: string; items: Occurrence[]; now: number; open: number; close: number; onOpen(item: Occurrence): void;
}) {
  const { book } = useApp();
  const [range, setRange] = useState<[number, number] | null>(null);
  const anchor = useRef<number | null>(null);
  const from = Date.parse(toIso(date, '00:00')) + open * 60 * MINUTE;
  const span = (close - open) * 60 * MINUTE;
  const place = (time: number) => Math.min(100, Math.max(0, ((time - from) / span) * 100));
  const meetings = items.filter((o) => o.kind === 'meeting').length;

  const cell = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const index = Math.floor(((e.clientX - box.left) / box.width) * (close - open) * 2);
    return open * 60 + Math.min((close - open) * 2 - 1, Math.max(0, index)) * 30;
  };
  const pick = (start: number, end: number) => book({
    roomId: room.id, ...slotFrom(date, start, items, end - start > 30 ? end - start : 60),
  });
  const ends = range && [Math.min(...range), Math.max(...range) + 30];

  return (
    <div className="day-row" style={{ '--room': room.color } as CSSProperties}>
      <div className="day-room">
        <strong><i className="bar" />{roomLabel(room)}<button type="button" className={`star${favorite ? ' on' : ''}`} aria-pressed={favorite} aria-label={`收藏 ${roomLabel(room)}`} title={favorite ? '取消收藏' : '收藏，排到最前面'} onClick={onFavorite}><Icon name="star" size={14} /></button></strong>
        <span>{room.floor} · {room.capacity} 人 · {meetings ? `${meetings} 場` : '整天空檔'}</span>
        <button type="button" className="link" onClick={() => book({ roomId: room.id, ...(date === dateOf(now) ? defaultSlot(now, items) : defaultSlot(Date.parse(toIso(date, '09:00')), items)) })}>預約</button>
      </div>
      <div className="day-track"
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget || e.button !== 0) return;
          anchor.current = cell(e);
          // 觸控保留給左右捲動，只處理點按
          if (e.pointerType === 'mouse') { e.currentTarget.setPointerCapture(e.pointerId); setRange([anchor.current, anchor.current]); }
        }}
        onPointerMove={(e) => { if (range && anchor.current !== null) setRange([anchor.current, cell(e)]); }}
        onPointerCancel={() => { anchor.current = null; setRange(null); }}
        onPointerUp={(e) => {
          if (anchor.current === null) return;
          const other = e.pointerType === 'mouse' ? cell(e) : anchor.current;
          pick(Math.min(anchor.current, other), Math.max(anchor.current, other) + 30);
          anchor.current = null; setRange(null);
        }}>
        {items.map((o) => {
          const left = place(Date.parse(o.start_at));
          const width = place(Date.parse(o.end_at)) - left;
          const label = `${timeOf(o.start_at)}–${timeOf(o.end_at)} ${withWho(o)}`;
          return width > 0 && (
            <button key={o.id} type="button" className={`block ${o.kind}${o.mine || o.invited ? ' own' : ''}`} title={label} aria-label={label}
              style={{ left: `${left}%`, width: `${width}%` }} onClick={() => onOpen(o)}>{nameOf(o)}{o.organizer_name && <small>{o.organizer_name}</small>}</button>
          );
        })}
        {ends && <div className="selecting" style={{ left: `${((ends[0] - open * 60) / ((close - open) * 60)) * 100}%`, width: `${((ends[1] - ends[0]) / ((close - open) * 60)) * 100}%` }}>{minutesToTime(ends[0])}–{minutesToTime(Math.min(ends[1], 1439))}</div>}
        {now >= from && now <= from + span && <i className="now" style={{ left: `${place(now)}%` }} />}
      </div>
    </div>
  );
}

function WeekView({ rooms, items, now, first, today, onOpen, onDay }: ViewProps & { first: string; today: string; onDay(date: string): void }) {
  const { book } = useApp();
  const { open, close, bar } = useHours(items, first, 7);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(first, i));
  const colorOf = (id: string) => rooms.find((r) => r.id === id)?.color;
  return (
    <>
      {bar}
      <div className="scroll-x">
        <div className="week" style={{ '--hours': close - open } as CSSProperties}>
          <span />
          {dates.map((d) => (
            <button key={d} type="button" className={`week-day${d === today ? ' today' : ''}`} onClick={() => onDay(d)}>週{WEEKDAYS[weekdayOf(d)]} <b>{Number(d.slice(8))}</b></button>
          ))}
          <div className="week-scale">{Array.from({ length: close - open }, (_, i) => <span key={i}>{minutesToTime((open + i) * 60)}</span>)}</div>
          {dates.map((d) => {
            const from = Date.parse(toIso(d, '00:00')) + open * 60 * MINUTE;
            const span = (close - open) * 60 * MINUTE;
            const place = (time: number) => Math.min(100, Math.max(0, ((time - from) / span) * 100));
            const list = items.filter((o) => Date.parse(o.end_at) > from && Date.parse(o.start_at) < from + span);
            const layout = columns(list);
            return (
              <div key={d} className={`week-col${d === today ? ' today' : ''}`} onClick={(e) => {
                if (e.target !== e.currentTarget) return;
                const box = e.currentTarget.getBoundingClientRect();
                const start = open * 60 + Math.floor(((e.clientY - box.top) / box.height) * (close - open) * 2) * 30;
                book({ roomId: rooms.length === 1 ? rooms[0].id : '', ...slotFrom(d, start, rooms.length === 1 ? list : []) });
              }}>
                {list.map((o) => {
                  const top = place(Date.parse(o.start_at));
                  const { index, total } = layout.get(o.id)!;
                  const room = rooms.find((r) => r.id === o.room_id);
                  const label = `${timeOf(o.start_at)}–${timeOf(o.end_at)} ${withWho(o)}${room ? `，${roomLabel(room)}` : ''}`;
                  return (
                    <button key={o.id} type="button" className={`soft ${o.kind}${o.mine || o.invited ? ' own' : ''}`} title={label} aria-label={label} onClick={() => onOpen(o)}
                      style={{ '--room': colorOf(o.room_id), top: `${top}%`, height: `${place(Date.parse(o.end_at)) - top}%`, left: `calc(${(index / total) * 100}% + 2px)`, width: `calc(${100 / total}% - 4px)` } as CSSProperties}>
                      <b>{nameOf(o)}</b><span>{timeOf(o.start_at)}{o.organizer_name && ` ${o.organizer_name}`}</span>
                    </button>
                  );
                })}
                {d === today && now >= from && now <= from + span && <i className="now-line" style={{ top: `${place(now)}%` }} />}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function MonthView({ rooms, items, weekFirst, first, days, month, today, onOpen, onDay }: ViewProps & {
  first: string; days: number; month: string; today: string; onDay(date: string): void;
}) {
  const visible = items.filter((o) => o.kind !== 'setup');
  return (
    <div className="scroll-x">
      <div className="month">
        {WEEKDAYS.map((_, i) => <span key={i} className="month-week">週{WEEKDAYS[(i + weekFirst) % 7]}</span>)}
        {Array.from({ length: days }, (_, i) => addDays(first, i)).map((d) => {
          const from = Date.parse(toIso(d, '00:00'));
          const list = visible.filter((o) => Date.parse(o.start_at) < from + DAY && Date.parse(o.end_at) > from);
          return (
            <div key={d} className={`cell${d.startsWith(month) ? '' : ' other'}${d === today ? ' today' : ''}`}>
              <button type="button" className="cell-day" aria-label={`查看 ${formatDate(d)}`} onClick={() => onDay(d)}><b>{Number(d.slice(8))}</b><span>{list.length ? `${list.length} 場` : '有空間'}</span></button>
              {list.slice(0, 3).map((o) => (
                <button key={o.id} type="button" title={withWho(o)} className={`cell-item${o.mine || o.invited ? ' own' : ''}`} style={{ '--room': rooms.find((r) => r.id === o.room_id)?.color } as CSSProperties} onClick={() => onOpen(o)}>
                  {dateOf(o.start_at) === d ? timeOf(o.start_at) : '延續'} {withWho(o)}
                </button>
              ))}
              {list.length > 3 && <button type="button" className="link" onClick={() => onDay(d)}>另有 {list.length - 3} 場</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const LENGTHS = [[30, '30 分鐘'], [60, '1 小時'], [90, '1.5 小時'], [120, '2 小時'], [180, '3 小時'], [240, '4 小時']] as const;

/** 列出每個空間在當天能用的開始時間，點選就預約 */
function FindSlots({ rooms, all, now, onFilter }: { rooms: Room[]; all: Room[]; now: number; onFilter(request: SlotRequest): void }) {
  const { api, book } = useApp();
  const [form, setForm] = useState({ date: dateOf(now), start: '', minutes: 60, people: 0 });
  const [text, setText] = useState('');
  const [reply, setReply] = useState('');
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const { data, error } = useLoad(() => api.occurrences(toIso(form.date, '00:00'), toIso(addDays(form.date, 1), '00:00')), [form.date]);
  const lengthText = (m: number) => LENGTHS.find(([v]) => v === m)?.[1] ?? durationText('00:00', minutesToTime(m));

  function understand() {
    const r = parseRequest(text, now, all);
    if (!Object.keys(r).length) { setReply('看不懂這段需求，試試「明天下午2點 8人 1.5小時」。'); return; }
    const next = { date: r.date ?? form.date, start: r.start ?? '', minutes: r.minutes ?? form.minutes, people: r.people ?? 0 };
    setForm(next);
    onFilter(r);
    setReply(`已套用：${[formatDate(next.date), next.start && `${next.start} 開始`, lengthText(next.minutes), next.people && `${next.people} 人`, r.building, r.equipment].filter(Boolean).join('、')}`);
  }

  const start = form.start ? minutesOf(form.start) : -1;
  const fits = rooms.filter((r) => r.capacity >= form.people);
  const rows = fits.map((room) => {
    const items = (data ?? []).filter((o) => o.room_id === room.id);
    if (!form.start) return { room, starts: freeStarts(form.date, items, form.minutes, now) };
    const from = Date.parse(toIso(form.date, form.start));
    const to = from + form.minutes * MINUTE;
    const free = to > now && start + form.minutes < 1440 && !items.some((o) => Date.parse(o.start_at) < to && Date.parse(o.end_at) > from);
    return { room, starts: free ? [form.start] : [] };
  });
  return (
    <>
      <form className="panel say" onSubmit={(e) => { e.preventDefault(); understand(); }}>
        <label htmlFor="say">直接說需求</label>
        <div><input id="say" value={text} placeholder="試試：明天下午2點 8人 1.5小時" onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="primary" disabled={!text.trim()}>解析並搜尋</button></div>
        {reply && <p className="hint" role="status">{reply}</p>}
      </form>
      <div className="panel form four">
        <label>日期<input type="date" value={form.date} onChange={(e) => e.target.value && set({ date: e.target.value })} /></label>
        <label>開始時間（可不填）<input type="time" value={form.start} onChange={(e) => set({ start: e.target.value })} /></label>
        <label>時長<select value={form.minutes} onChange={(e) => set({ minutes: Number(e.target.value) })}>
          {LENGTHS.every(([v]) => v !== form.minutes) && <option value={form.minutes}>{lengthText(form.minutes)}</option>}
          {LENGTHS.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
        </select></label>
        <label>人數<select value={form.people} onChange={(e) => set({ people: Number(e.target.value) })}>
          <option value={0}>不限</option>{[...new Set([2, 4, 6, 8, 10, 20, 30, 60, form.people])].filter(Boolean).sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} 人以上</option>)}
        </select></label>
      </div>
      {error && <p className="problem">{error}</p>}
      {data && fits.length === 0 && <p className="empty">沒有符合條件的空間，請減少人數或放寬篩選。</p>}
      {data && fits.length > 0 && (
        <div className="calendar slot-rooms">
          {rows.map(({ room, starts }) => (
            <div key={room.id} style={{ '--room': room.color } as CSSProperties}>
              <div><strong><i className="bar" />{roomLabel(room)}</strong><span>{room.floor} · {room.capacity} 人 · {room.equipment.join('、')}</span></div>
              <div>{starts.map((t) => (
                <button key={t} type="button" className="pill" aria-label={`預約 ${roomLabel(room)} ${t}`} onClick={() => book({ roomId: room.id, date: form.date, start: t, end: minutesToTime(minutesOf(t) + form.minutes) })}>{t}</button>
              ))}{starts.length === 0 && <span className="hint">{form.start ? '這個時間不能預約' : `沒有連續 ${lengthText(form.minutes)}的空檔`}</span>}</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
