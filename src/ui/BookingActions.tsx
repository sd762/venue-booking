import { useState } from 'react';
import { dateOf, formatSlot, timeOf } from '../data/time';
import type { MyBooking } from '../data/types';
import { roomName, useAction, useApp, useNow } from './context';
import { Confirm } from './Dialog';

type Kind = 'cancel' | 'following' | 'release';
const TEXT: Record<Kind, [string, string]> = {
  cancel: ['取消這場預約？', '取消預約'],
  following: ['取消這場及之後的預約？', '全部取消'],
  release: ['現在釋放會議室？', '釋放會議室'],
};

/** 自己的預約可以做的事：編輯、釋放、取消 */
export function BookingActions({ booking, onDone }: { booking: MyBooking; onDone?(): void }) {
  const { api, rooms, book, invite } = useApp();
  const now = useNow();
  const { busy, run } = useAction();
  const [pending, setPending] = useState<Kind | null>(null);
  const inUse = Date.parse(booking.start_at) < now && now < Date.parse(booking.end_at);

  async function confirm() {
    const ok = pending === 'release'
      ? await run(() => api.releaseOccurrence(booking.id), '會議室已釋放')
      : await run(() => api.cancelOccurrence(booking.id, pending === 'following'), '預約已取消');
    if (ok) { setPending(null); onDone?.(); }
  }

  return (
    <>
      <button type="button" onClick={() => {
        onDone?.();
        book({
          occurrenceId: booking.id, seriesSize: booking.series_size, roomId: booking.room_id, date: dateOf(booking.start_at),
          start: timeOf(booking.start_at), end: timeOf(booking.end_at), title: booking.title, description: booking.description,
          isPrivate: booking.is_private, setupMinutes: booking.setup_minutes, attendees: booking.attendees,
        });
      }}>編輯</button>
      {booking.attendees.length > 0 && (
        <button type="button" onClick={() => {
          onDone?.();
          invite({ updated: false, events: [{
            title: booking.title, description: booking.description, place: roomName(rooms, booking.room_id),
            start: booking.start_at, end: booking.end_at, attendees: booking.attendees,
          }] });
        }}>寄邀請</button>
      )}
      {inUse && <button type="button" onClick={() => setPending('release')}>釋放會議室</button>}
      <button type="button" className="danger-text" onClick={() => setPending('cancel')}>取消</button>
      {booking.series_size > 1 && (
        <button type="button" className="danger-text" onClick={() => setPending('following')}>取消這場及之後</button>
      )}
      {pending && (
        <Confirm busy={busy} title={TEXT[pending][0]} action={TEXT[pending][1]} onClose={() => setPending(null)} onConfirm={() => void confirm()}>
          <p>{booking.title}<br />{roomName(rooms, booking.room_id)}，{formatSlot(booking.start_at, booking.end_at)}</p>
          <p>{pending === 'release' ? '剩下的時間會立即開放給其他人預約。' : '時段會立即釋出，取消後無法復原。'}</p>
          {pending !== 'release' && booking.attendees.length > 0 && (
            <p className="hint">如果已寄出 Google 日曆邀請，請一併到 Google 日曆刪除那場活動，與會者才會收到取消通知。</p>
          )}
        </Confirm>
      )}
    </>
  );
}
