import { useEffect, useState, type CSSProperties } from 'react';
import { addDays, dateOf, HOURS, MINUTE, minutesToTime, timeOf, toIso, weekdayOf, WEEKDAYS } from '../data/time';
import type { Occurrence, Room } from '../data/types';
import { Agenda } from '../ui/Agenda';
import { floorNumber, roomLabel, useApp, useLoad, useNow } from '../ui/context';
import { Icon } from '../ui/icons';
import { OccurrenceDetail } from '../ui/OccurrenceDetail';
import { PageHead } from '../ui/PageHead';
import { defaultSlot } from '../ui/slots';

const wait = (ms: number) => {
  const total = Math.max(1, Math.ceil(ms / MINUTE));
  return [total >= 60 && `${Math.floor(total / 60)} 小時`, total % 60 && `${total % 60} 分`].filter(Boolean).join(' ') + '後';
};

const SCALE = [8, 10, 12, 14, 16, 18];
const isNow = (o: Occurrence, now: number) => Date.parse(o.start_at) <= now && now < Date.parse(o.end_at);

export function Board({ projecting, onProject }: { projecting: boolean; onProject(on: boolean): void }) {
  const { api, rooms } = useApp();
  const now = useNow();
  const today = dateOf(now);
  const [detail, setDetail] = useState<Occurrence | null>(null);
  const { data, error } = useLoad(() => api.occurrences(toIso(today, '00:00'), toIso(addDays(today, 1), '00:00')), [today]);
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) onProject(false); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [onProject]);

  const mine = (data ?? []).filter((o) => o.kind === 'meeting' && (o.mine || o.invited) && Date.parse(o.end_at) > now);
  const next = mine[0];
  const nextRoom = next && rooms.find((r) => r.id === next.room_id);
  const summary = next
    ? `今天您還有 ${mine.length} 場會議，${Date.parse(next.start_at) <= now ? '進行中' : '下一場'} ${timeOf(next.start_at)}「${next.title}」${nextRoom ? ` · ${roomLabel(nextRoom)}` : ''}`
    : '今天沒有需要參加的會議';

  const active = rooms.filter((r) => r.active);
  const buildings = [...new Set(active.map((r) => r.building))];
  const itemsOf = (room: Room) => (data ?? []).filter((o) => o.room_id === room.id);

  function project() {
    if (projecting) {
      onProject(false);
      if (document.fullscreenElement) void document.exitFullscreen();
    } else {
      onProject(true);
      // 瀏覽器不允許全螢幕時，仍會隱藏選單
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }

  return (
    <section>
      <PageHead title={`${Number(today.slice(5, 7))} 月 ${Number(today.slice(8))} 日 星期${WEEKDAYS[weekdayOf(today)]}`}>
        <div className="clock-box">
          <time className="clock">{timeOf(now)}</time>
          <button type="button" className="project" onClick={project}><Icon name="expand" />{projecting ? '離開投放' : '投放模式'}</button>
        </div>
      </PageHead>
      {error && <p className="problem">{error}</p>}
      {!projecting && data && <Agenda items={mine} summary={summary} onOpen={setDetail} />}
      <div className="room-cards" style={{ '--buildings': buildings.length, '--rows': Math.max(1, ...buildings.map((b) => active.filter((r) => r.building === b).length)) } as CSSProperties}>
        {buildings.map((building) => {
          const list = active.filter((r) => r.building === building).sort((a, b) => floorNumber(b.floor) - floorNumber(a.floor));
          const free = list.filter((r) => !itemsOf(r).some((o) => isNow(o, now))).length;
          return (
            <section key={building} className="directory" aria-label={building}>
              <header>
                <h2>{building}</h2>{data && <p>{list.length} 間，{free} 間空閒</p>}
                <div className="mini-scale" aria-hidden="true">{SCALE.map((h) => <span key={h} style={{ left: `${((h - HOURS.open) / (HOURS.close - HOURS.open)) * 100}%` }}>{h}</span>)}</div>
              </header>
              {list.map((room) => (
                <RoomRow key={room.id} room={room} now={now} today={today} loaded={Boolean(data)} projecting={projecting} items={itemsOf(room)} onOpen={setDetail} />
              ))}
            </section>
          );
        })}
      </div>
      {detail && <OccurrenceDetail item={detail} onClose={() => setDetail(null)} />}
    </section>
  );
}

/** 樓層索引的一列；使用中時整列填滿 */
function RoomRow({ room, items, now, today, loaded, projecting, onOpen }: {
  room: Room; items: Occurrence[]; now: number; today: string; loaded: boolean; projecting: boolean; onOpen(item: Occurrence): void;
}) {
  const { book } = useApp();
  const from = Date.parse(toIso(today, minutesToTime(HOURS.open * 60)));
  const to = Date.parse(toIso(today, minutesToTime(HOURS.close * 60)));
  const place = (time: number) => Math.min(100, Math.max(0, ((time - from) / (to - from)) * 100));
  const current = items.find((o) => isNow(o, now));
  const later = items.filter((o) => Date.parse(o.start_at) > now);
  const next = later.find((o) => o.kind !== 'setup');
  // 投放畫面是給所有人看的，不公開的內容一律遮住
  const hidden = (o: Occurrence) => projecting && o.is_private;
  const nameOf = (o: Occurrence) => (hidden(o) ? '已預約' : o.kind === 'setup' ? `場佈：${o.title ?? '已預約'}` : o.title ?? '已預約');
  const until = later[0] ? timeOf(later[0].start_at) : now < to ? '18:00' : '';
  const state = !loaded ? '讀取中…'
    : current ? `${current.kind === 'blackout' ? '停用' : '使用中'}至 ${timeOf(current.end_at)}`
      : until ? `空閒至 ${until}` : '空閒';
  return (
    <article className={`room-card${current ? ' busy' : ''}`} style={{ '--room': room.color } as CSSProperties}>
      <span className="floor">{room.floor}</span>
      <div className="room-id"><i className="bar" /><h3>{room.name}</h3><span>{room.capacity} 人</span></div>
      <strong className="room-state">{state}</strong>
      <div className="room-next">
        {current && <p><b>{nameOf(current)}</b> {timeOf(current.start_at)}－{timeOf(current.end_at)}{current.organizer_name && !hidden(current) && `，${current.organizer_name}`}</p>}
        <p>{next ? <>{wait(Date.parse(next.start_at) - now)} <b>{nameOf(next)}</b> {timeOf(next.start_at)}－{timeOf(next.end_at)}</> : loaded && '今日已無後續預約'}</p>
      </div>
      <button type="button" className="room-book" aria-label={`預約 ${roomLabel(room)}`} onClick={() => book({ roomId: room.id, ...defaultSlot(now, items) })}>預約</button>
      <div className="mini-track">
        {items.filter((o) => Date.parse(o.end_at) > from && Date.parse(o.start_at) < to).map((o) => {
          const left = place(Date.parse(o.start_at));
          const label = `${timeOf(o.start_at)}–${timeOf(o.end_at)} ${nameOf(o)}`;
          return <button key={o.id} type="button" className={`${o.kind}${!projecting && (o.mine || o.invited) ? ' own' : ''}`} title={label} aria-label={label}
            style={{ left: `${left}%`, width: `${place(Date.parse(o.end_at)) - left}%` }} disabled={projecting} onClick={() => onOpen(o)} />;
        })}
        {now >= from && now <= to && <i className="now" style={{ left: `${place(now)}%` }} />}
      </div>
    </article>
  );
}
