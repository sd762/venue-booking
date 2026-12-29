import { useEffect, useMemo, useRef, useState } from 'react';
import { explain } from '../data/errors';
import { repeatDates, type Frequency } from '../data/recurrence';
import { addDays, MINUTE, toIso, weekdayOf } from '../data/time';
import type { Occurrence } from '../data/types';
import { roomName, useAction, useApp, useNow } from './context';

export interface BookingDraft {
  /** 有值代表修改既有場次 */
  occurrenceId?: string;
  seriesSize?: number;
  roomId: string; date: string; start: string; end: string;
  title?: string; description?: string; setupMinutes?: number; attendees?: string[];
}

/** 預約表單的狀態與規則，快速預約視窗和預約精靈共用。 */
export function useBookingForm(draft: BookingDraft, onSaved: () => void) {
  const { api, rooms, mailing, syncing, invite } = useApp();
  const now = useNow();
  const { busy, run } = useAction();
  const editing = Boolean(draft.occurrenceId);
  // 內容相同的重試沿用同一個代碼，避免網路中斷時重複建立；內容改了就換新的
  const request = useRef({ content: '', id: '' });
  const [form, setForm] = useState({
    roomId: draft.roomId, date: draft.date, start: draft.start, end: draft.end,
    title: draft.title ?? '', description: draft.description ?? '',
    setup: draft.setupMinutes ?? 0, attendees: draft.attendees ?? [],
  });
  const [repeat, setRepeatState] = useState({
    frequency: 'none' as Frequency, interval: 1, count: 8, weekdays: [weekdayOf(draft.date)],
  });
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [taken, setTaken] = useState<{ key: string; items: Occurrence[]; error: string }>({ key: '', items: [], error: '' });

  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    if (patch.date !== undefined) {
      if (patch.date) setRepeatState((r) => ({ ...r, weekdays: [weekdayOf(patch.date!)] }));
      setSkipped(new Set());
    }
  };
  const setRepeat = (patch: Partial<typeof repeat>) => {
    setRepeatState((r) => ({ ...r, ...patch }));
    if (patch.frequency) setSkipped(new Set());
  };
  const toggleSlot = (date: string, on: boolean) => setSkipped((s) => {
    const next = new Set(s);
    if (on) next.delete(date); else next.add(date);
    return next;
  });

  const validTime = Boolean(form.date && form.start && form.end && form.end > form.start);
  const past = validTime && Date.parse(toIso(form.date, form.end)) <= now;
  const slots = useMemo(() => (validTime
    ? repeatDates(form.date, repeat).map((date) => ({ date, start: toIso(date, form.start), end: toIso(date, form.end) }))
    : []), [validTime, form.date, form.start, form.end, repeat]);

  const first = slots[0]?.date ?? '';
  const last = slots.at(-1)?.date ?? '';
  const rangeKey = first && `${first}|${last}`;
  useEffect(() => {
    if (!rangeKey) return undefined;
    let live = true;
    // 場佈可能往前跨到前一天，所以前後多讀一天
    api.occurrences(toIso(addDays(first, -1), '00:00'), toIso(addDays(last, 2), '00:00')).then(
      (items) => { if (live) setTaken({ key: rangeKey, items, error: '' }); },
      (error) => { if (live) setTaken({ key: rangeKey, items: [], error: explain(error) }); },
    );
    return () => { live = false; };
  }, [api, rangeKey, first, last]);

  /** 指定場地在某一場時間內的既有占用 */
  const clash = (roomId: string, slot: { start: string; end: string }) => {
    const start = Date.parse(slot.start) - form.setup * MINUTE;
    const end = Date.parse(slot.end);
    return taken.items.find((o) => o.room_id === roomId
      && !(draft.occurrenceId && (o.id === draft.occurrenceId || o.parent_id === draft.occurrenceId))
      && Date.parse(o.start_at) < end && Date.parse(o.end_at) > start);
  };
  const conflicts = new Map(slots.flatMap((slot) => {
    const hit = clash(form.roomId, slot);
    return hit ? [[slot.date, hit] as const] : [];
  }));
  const chosen = slots.filter((slot) => !skipped.has(slot.date) && !conflicts.has(slot.date));
  const checking = Boolean(rangeKey) && taken.key !== rangeKey;
  const single = repeat.frequency === 'none';
  const timeReady = Boolean(form.roomId) && !checking && !taken.error && validTime && !past && chosen.length > 0;
  const ready = !busy && timeReady && form.title.trim() !== '';

  async function submit() {
    if (!ready) return;
    const details = { title: form.title, description: form.description, setup_minutes: form.setup, attendees: form.attendees };
    const times = chosen.map(({ start, end }) => ({ start, end }));
    const content = JSON.stringify([form.roomId, details, times]);
    if (request.current.content !== content) request.current = { content, id: crypto.randomUUID() };
    const mailed = mailing ? `，通知信會寄給您${form.attendees.length ? `和 ${form.attendees.length} 位與會人員` : ''}` : '';
    const synced = syncing ? '，幾分鐘內會出現在您的 Google 日曆' : '';
    const saved = editing
      ? await run(() => api.updateOccurrence(draft.occurrenceId!, form.roomId, chosen[0], details), `預約已更新${mailing ? '，有變動時會寄出通知信' : ''}`)
      : await run(
        () => api.createBooking(request.current.id, form.roomId, details, times),
        `預約成功${chosen.length > 1 ? `，共 ${chosen.length} 場` : ''}${synced}${mailed}`,
      );
    if (!saved) return;
    onSaved();
    if (form.attendees.length && !mailing && !syncing) {
      const place = roomName(rooms, form.roomId);
      invite({ updated: editing, events: times.map((time) => ({ ...time, place, title: form.title.trim(), description: form.description.trim(), attendees: form.attendees })) });
    }
  }

  return {
    form, set, repeat, setRepeat, skipped, toggleSlot, slots, conflicts, chosen, clash,
    room: rooms.find((r) => r.id === form.roomId),
    seriesSize: draft.seriesSize ?? 1, error: taken.error,
    editing, single, validTime, past, checking, busy, timeReady, ready, submit,
  };
}
export type BookingForm = ReturnType<typeof useBookingForm>;
