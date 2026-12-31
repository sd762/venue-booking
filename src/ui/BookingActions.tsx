import { useState } from 'react';
import { dateOf, formatSlot, timeOf } from '../data/time';
import type { MyBooking } from '../data/types';
import { roomName, useAction, useApp, useNow } from './context';
import { Confirm } from './Dialog';

type Kind = 'cancel' | 'release';
type Scope = 'one' | 'following' | 'all';
const TEXT: Record<Kind, [string, string]> = {
  cancel: ['取消這場預約？', '取消預約'],
  release: ['現在釋放會議室？', '釋放會議室'],
};

/** 自己的預約可以做的事：編輯、釋放、取消 */
export function BookingActions({ booking, onDone }: { booking: MyBooking; onDone?(): void }) {
  const { api, rooms, mailing, syncing, book, invite } = useApp();
  const now = useNow();
  const { busy, run } = useAction();
  const [pending, setPending] = useState<Kind | null>(null);
  const [scope, setScope] = useState<Scope>('one');
  const inUse = Date.parse(booking.start_at) < now && now < Date.parse(booking.end_at);

  async function confirm() {
    const ok = pending === 'release'
      ? await run(() => api.releaseOccurrence(booking.id), '會議室已釋放')
      : await run(async () => {
        if (scope !== 'all') return api.cancelOccurrence(booking.id, scope === 'following');
        // 已結束的場次保留，從系列中最早還沒結束的一場開始取消
        const first = (await api.myBookings())
          .filter((b) => b.booking_id === booking.booking_id && b.status === 'confirmed' && Date.parse(b.end_at) > Date.now())
          .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))[0];
        return api.cancelOccurrence(first?.id ?? booking.id, true);
      }, '預約已取消');
    if (ok) { setPending(null); onDone?.(); }
  }

  return (
    <>
      <button type="button" onClick={() => {
        onDone?.();
        book({
          occurrenceId: booking.id, seriesSize: booking.series_size, roomId: booking.room_id, date: dateOf(booking.start_at),
          start: timeOf(booking.start_at), end: timeOf(booking.end_at), title: booking.title, description: booking.description,
          setupMinutes: booking.setup_minutes, attendees: booking.attendees,
        });
      }}>編輯</button>
      {booking.attendees.length > 0 && (
        <button type="button" onClick={() => {
          onDone?.();
          invite({ updated: false, events: [{
            title: booking.title, description: booking.description, place: roomName(rooms, booking.room_id),
            start: booking.start_at, end: booking.end_at, attendees: booking.attendees,
          }] });
        }}>{mailing || syncing ? '另外通知' : '寄邀請'}</button>
      )}
      {inUse && <button type="button" onClick={() => setPending('release')}>釋放會議室</button>}
      <button type="button" className="danger-text" onClick={() => setPending('cancel')}>取消</button>
      {pending && (
        <Confirm busy={busy} title={TEXT[pending][0]} action={TEXT[pending][1]} onClose={() => setPending(null)} onConfirm={() => void confirm()}>
          <p>{booking.title}<br />{roomName(rooms, booking.room_id)}，{formatSlot(booking.start_at, booking.end_at)}</p>
          {pending === 'cancel' && booking.series_size > 1 && (
            <fieldset className="scope"><legend>這是重複預約，要取消哪些場次？</legend>
              {([['one', '只取消這一場'], ['following', '這一場及之後'], ['all', '整個系列（已結束的除外）']] as const).map(([key, text]) => (
                <label key={key} className="check"><input type="radio" name="scope" checked={scope === key} onChange={() => setScope(key)} />{text}</label>
              ))}
            </fieldset>
          )}
          <p>{pending === 'release' ? '剩下的時間會立即開放給其他人預約。' : '時段會立即釋出，取消後無法復原。'}</p>
          {pending !== 'release' && syncing && <p className="hint">自動加入 Google 日曆的活動會一併移除；自己手動加入的，請另外刪除。</p>}
          {pending !== 'release' && !syncing && booking.attendees.length > 0 && (
            <p className="hint">{mailing && '系統會寄信通知與會人員。'}如果另外寄過 Google 日曆邀請，請一併到 Google 日曆刪除那場活動，與會者才會收到取消通知。</p>
          )}
        </Confirm>
      )}
    </>
  );
}
