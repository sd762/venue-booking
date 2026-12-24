import { dateOf, formatDate, formatSlot, timeOf } from '../data/time';
import type { Occurrence } from '../data/types';
import { BookingActions } from './BookingActions';
import { roomLabel, useApp, useLoad, useNow } from './context';
import { Dialog } from './Dialog';

export function OccurrenceDetail({ item, onClose }: { item: Occurrence; onClose(): void }) {
  const { rooms, people } = useApp();
  const now = useNow();
  const room = rooms.find((r) => r.id === item.room_id);
  const sameDay = dateOf(item.start_at) === dateOf(item.end_at);
  const editable = item.mine && Date.parse(item.end_at) > now;
  return (
    <Dialog kicker={item.kind === 'blackout' ? '場地停用' : item.kind === 'setup' ? '場佈時段' : '現有預約'}
      title={item.title ?? '已預約'} color={room?.color} onClose={onClose}>
      <div className="dialog-body">
        <p className="taken">{item.kind === 'blackout' ? '此時段停止開放' : '此時段已有預約'}</p>
        <dl className="facts">
          <div><dt>日期與時間</dt><dd>{sameDay
            ? <>{formatDate(dateOf(item.start_at))}<b>{timeOf(item.start_at)}－{timeOf(item.end_at)}</b></>
            : formatSlot(item.start_at, item.end_at)}</dd></div>
          <div><dt>使用空間</dt><dd>{room ? roomLabel(room) : '已移除的場地'}</dd></div>
          {item.organizer_name && <div><dt>預約人</dt><dd>{item.organizer_name}<br /><a href={`mailto:${item.organizer_email}`}>{item.organizer_email}</a></dd></div>}
          {item.attendees.length > 0 && (
            <div><dt>受邀者（{item.attendees.length}）</dt><dd className="people">
              {item.attendees.map((email) => <span key={email} className="person" title={email}>{people.find((p) => p.email === email)?.full_name ?? email}</span>)}
            </dd></div>
          )}
          {item.description && <div><dt>會議說明</dt><dd className="pre">{item.description}</dd></div>}
          {item.kind !== 'blackout' && item.title === null && <div><dt>會議說明</dt><dd>預約人選擇不公開內容</dd></div>}
        </dl>
      </div>
      <footer className="dialog-foot">
        {editable && <OwnActions id={item.parent_id ?? item.id} onDone={onClose} />}
        <button type="button" className="primary" onClick={onClose}>關閉</button>
      </footer>
    </Dialog>
  );
}

function OwnActions({ id, onDone }: { id: string; onDone(): void }) {
  const { api } = useApp();
  const { data } = useLoad(async () => (await api.myBookings()).find((b) => b.id === id) ?? null, [id]);
  return data?.status === 'confirmed' ? <BookingActions booking={data} onDone={onDone} /> : null;
}
