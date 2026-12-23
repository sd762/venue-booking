import { useEffect, useMemo, useRef, useState } from 'react';
import { explain } from '../data/errors';
import { MAX_SLOTS, repeatDates, type Frequency } from '../data/recurrence';
import { addDays, formatDate, MINUTE, timeOf, toIso, WEEKDAYS, weekdayOf } from '../data/time';
import type { Occurrence } from '../data/types';
import { useAction, useApp } from './context';
import { Dialog } from './Dialog';

export interface BookingDraft {
  /** 有值代表修改既有場次 */
  occurrenceId?: string;
  seriesSize?: number;
  roomId: string; date: string; start: string; end: string;
  title?: string; description?: string; isPrivate?: boolean; setupMinutes?: number;
}

export function BookingDialog({ draft, onClose }: { draft: BookingDraft; onClose(): void }) {
  const { api, rooms } = useApp();
  const { busy, run } = useAction();
  const editing = Boolean(draft.occurrenceId);
  // 內容相同的重試沿用同一個代碼，避免網路中斷時重複建立；內容改了就換新的
  const request = useRef({ content: '', id: '' });
  const [form, setForm] = useState({
    roomId: draft.roomId, date: draft.date, start: draft.start, end: draft.end,
    title: draft.title ?? '', description: draft.description ?? '', isPrivate: draft.isPrivate ?? false,
    setup: draft.setupMinutes ?? 0,
  });
  const [frequency, setFrequency] = useState<Frequency>('none');
  const [interval, setInterval] = useState(1);
  const [count, setCount] = useState(8);
  const [weekdays, setWeekdays] = useState<number[]>([weekdayOf(draft.date)]);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [taken, setTaken] = useState<{ key: string; items: Occurrence[]; error: string }>({ key: '', items: [], error: '' });

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const room = rooms.find((r) => r.id === form.roomId);
  const validTime = Boolean(form.date && form.start && form.end && form.end > form.start);

  const slots = useMemo(() => {
    if (!validTime) return [];
    return repeatDates(form.date, { frequency, interval, count, weekdays })
      .map((date) => ({ date, start: toIso(date, form.start), end: toIso(date, form.end) }));
  }, [validTime, form.date, form.start, form.end, frequency, interval, count, weekdays]);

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

  const conflicts = new Map(slots.flatMap((slot) => {
    const start = Date.parse(slot.start) - form.setup * MINUTE;
    const end = Date.parse(slot.end);
    const hit = taken.items.find((o) => o.room_id === form.roomId
      && !(draft.occurrenceId && (o.id === draft.occurrenceId || o.parent_id === draft.occurrenceId))
      && Date.parse(o.start_at) < end && Date.parse(o.end_at) > start);
    return hit ? [[slot.date, hit] as const] : [];
  }));
  const chosen = slots.filter((slot) => !skipped.has(slot.date) && !conflicts.has(slot.date));
  const checking = Boolean(rangeKey) && taken.key !== rangeKey;
  const single = frequency === 'none';
  const ready = !busy && !checking && !taken.error && validTime && form.title.trim() !== '' && chosen.length > 0;

  async function submit() {
    if (!ready) return;
    const details = { title: form.title, description: form.description, is_private: form.isPrivate, setup_minutes: form.setup };
    const times = chosen.map(({ start, end }) => ({ start, end }));
    const content = JSON.stringify([form.roomId, details, times]);
    if (request.current.content !== content) request.current = { content, id: crypto.randomUUID() };
    const saved = editing
      ? await run(() => api.updateOccurrence(draft.occurrenceId!, form.roomId, chosen[0], details), '預約已更新')
      : await run(
        () => api.createBooking(request.current.id, form.roomId, details, times),
        chosen.length > 1 ? `預約成功，共 ${chosen.length} 場` : '預約成功',
      );
    if (saved) onClose();
  }

  return (
    <Dialog title={editing ? '修改預約' : '預約場地'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="dialog-body form">
          <label className="wide">場地
            <select value={form.roomId} onChange={(e) => set('roomId', e.target.value)}>
              {rooms.filter((r) => r.active).map((r) => (
                <option key={r.id} value={r.id}>{r.building} {r.name}（{r.floor}，{r.capacity} 人）</option>
              ))}
            </select>
          </label>
          {room?.usage_note && <p className="hint wide">{room.usage_note}</p>}
          <div className="three wide">
            <label>日期<input type="date" required value={form.date} onChange={(e) => {
              set('date', e.target.value);
              if (e.target.value) setWeekdays([weekdayOf(e.target.value)]);
              setSkipped(new Set());
            }} /></label>
            <label>開始<input type="time" required value={form.start} onChange={(e) => set('start', e.target.value)} /></label>
            <label>結束<input type="time" required value={form.end} onChange={(e) => set('end', e.target.value)} /></label>
          </div>
          {form.start && form.end && !validTime && <p className="problem wide">結束時間必須晚於開始時間。</p>}
          <label className="wide">主題
            <input value={form.title} maxLength={200} required autoFocus placeholder="例如：部門週會" onChange={(e) => set('title', e.target.value)} />
          </label>
          <label className="wide">說明（選填）
            <textarea rows={2} maxLength={2000} value={form.description} onChange={(e) => set('description', e.target.value)} />
          </label>
          <label className="check wide">
            <input type="checkbox" checked={form.isPrivate} onChange={(e) => set('isPrivate', e.target.checked)} />
            <span>不公開主題<small>其他同仁只會看到「已預約」</small></span>
          </label>
          <label>會議前場佈
            <select value={form.setup} onChange={(e) => set('setup', Number(e.target.value))}>
              {[...new Set([0, 10, 15, 20, 30, 45, 60, 90, 120, form.setup])].sort((a, b) => a - b)
                .map((m) => <option key={m} value={m}>{m ? `${m} 分鐘` : '不需要'}</option>)}
            </select>
          </label>
          {!editing && (
            <label>重複
              <select value={frequency} onChange={(e) => { setFrequency(e.target.value as Frequency); setSkipped(new Set()); }}>
                <option value="none">不重複</option><option value="daily">每日</option>
                <option value="weekly">每週</option><option value="monthly">每月</option>
              </select>
            </label>
          )}
          {!single && (
            <>
              <label>每隔幾{{ daily: '天', weekly: '週', monthly: '個月' }[frequency as 'daily']}
                <input type="number" min={1} max={52} value={interval} onChange={(e) => setInterval(Number(e.target.value))} />
              </label>
              <label>共幾場
                <input type="number" min={1} max={MAX_SLOTS} value={count} onChange={(e) => setCount(Number(e.target.value))} />
              </label>
              {frequency === 'weekly' && (
                <fieldset className="wide days">
                  <legend>星期</legend>
                  {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                    <label key={day} className="chip">
                      <input type="checkbox" checked={weekdays.includes(day)} onChange={(e) => setWeekdays((w) => {
                        const next = e.target.checked ? [...w, day] : w.filter((d) => d !== day);
                        return next.length ? next : w;
                      })} />{WEEKDAYS[day]}
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          )}
          {editing && (draft.seriesSize ?? 1) > 1 && (
            <p className="hint wide">場地和時間只改這一場；主題、說明和是否公開會套用到整個系列。</p>
          )}
          {taken.error && <p className="problem wide">{taken.error}</p>}
          {single && conflicts.size > 0 && !checking && (
            <p className="problem wide">這段時間{form.setup > 0 ? '（含場佈）' : ''}已被占用：{describe([...conflicts.values()][0])}</p>
          )}
          {!single && slots.length > 0 && (
            <div className="wide slots" aria-label="場次">
              {slots.map((slot) => {
                const clash = conflicts.get(slot.date);
                return (
                  <label key={slot.date} className={`check${clash ? ' clash' : ''}`}>
                    <input type="checkbox" disabled={Boolean(clash)} checked={!clash && !skipped.has(slot.date)}
                      onChange={(e) => setSkipped((s) => {
                        const next = new Set(s);
                        if (e.target.checked) next.delete(slot.date); else next.add(slot.date);
                        return next;
                      })} />
                    <span>{slot.date.slice(0, 4)}年{formatDate(slot.date)}{clash && <small>已被占用：{describe(clash)}</small>}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
        <footer className="dialog-foot">
          <button type="button" onClick={onClose}>取消</button>
          <button type="submit" className="primary" disabled={!ready}>
            {busy ? '處理中…' : checking ? '確認空檔中…' : editing ? '儲存' : single ? '確認預約' : `預約 ${chosen.length} 場`}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

const describe = (o: Occurrence) =>
  `${timeOf(o.start_at)}–${timeOf(o.end_at)} ${o.title ?? '已預約'}${o.organizer_name ? `（${o.organizer_name}）` : ''}`;

