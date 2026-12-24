import { MAX_SLOTS, type Frequency } from '../data/recurrence';
import { formatDate, minutesOf, minutesToTime, timeOf, WEEKDAYS } from '../data/time';
import type { Occurrence } from '../data/types';
import { AttendeeField } from './AttendeeField';
import type { BookingForm } from './useBookingForm';

const LENGTHS: [number, string][] = [[30, '30 分'], [60, '1 小時'], [90, '1.5 小時'], [120, '2 小時']];

export const durationText = (start: string, end: string) => {
  const total = minutesOf(end) - minutesOf(start);
  const hours = Math.floor(total / 60);
  return [hours && `${hours} 小時`, total % 60 && `${total % 60} 分鐘`].filter(Boolean).join(' ');
};

export function TimeFields({ f }: { f: BookingForm }) {
  const { form, set, repeat, setRepeat } = f;
  return (
    <>
      <div className="three wide">
        <label>日期<input type="date" required value={form.date} onChange={(e) => set({ date: e.target.value })} /></label>
        <label>開始時間<input type="time" required value={form.start} onChange={(e) => set({ start: e.target.value })} /></label>
        <label>結束時間<input type="time" required value={form.end} onChange={(e) => set({ end: e.target.value })} /></label>
      </div>
      <div className="lengths wide" role="group" aria-label="時長">
        <span>時長</span>
        {LENGTHS.map(([minutes, text]) => {
          const end = form.start ? minutesOf(form.start) + minutes : 0;
          return (
            <button key={minutes} type="button" className="pill" disabled={!form.start || end >= 1440}
              aria-pressed={f.validTime && minutesOf(form.end) - minutesOf(form.start) === minutes}
              onClick={() => set({ end: minutesToTime(end) })}>{text}</button>
          );
        })}
      </div>
      <Availability f={f} />
      <label>會議前場佈
        <select value={form.setup} onChange={(e) => set({ setup: Number(e.target.value) })}>
          {[...new Set([0, 10, 15, 20, 30, 45, 60, 90, 120, form.setup])].sort((a, b) => a - b)
            .map((m) => <option key={m} value={m}>{m ? `${m} 分鐘` : '不需要'}</option>)}
        </select>
      </label>
      {!f.editing && (
        <label>重複
          <select value={repeat.frequency} onChange={(e) => setRepeat({ frequency: e.target.value as Frequency })}>
            <option value="none">不重複</option><option value="daily">每日</option>
            <option value="weekly">每週</option><option value="monthly">每月</option>
          </select>
        </label>
      )}
      {!f.single && (
        <>
          <label>每隔幾{{ daily: '天', weekly: '週', monthly: '個月' }[repeat.frequency as 'daily']}
            <input type="number" min={1} max={52} value={repeat.interval} onChange={(e) => setRepeat({ interval: Number(e.target.value) })} />
          </label>
          <label>共幾場
            <input type="number" min={1} max={MAX_SLOTS} value={repeat.count} onChange={(e) => setRepeat({ count: Number(e.target.value) })} />
          </label>
          {repeat.frequency === 'weekly' && (
            <fieldset className="wide days">
              <legend>星期</legend>
              {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                <label key={day} className="chip">
                  <input type="checkbox" checked={repeat.weekdays.includes(day)} onChange={(e) => {
                    const next = e.target.checked ? [...repeat.weekdays, day] : repeat.weekdays.filter((d) => d !== day);
                    if (next.length) setRepeat({ weekdays: next });
                  }} />{WEEKDAYS[day]}
                </label>
              ))}
            </fieldset>
          )}
          {f.slots.length > 0 && (
            <div className="wide slots" role="group" aria-label="場次">
              {f.slots.map((slot) => {
                const clash = f.conflicts.get(slot.date);
                return (
                  <label key={slot.date} className={`check${clash ? ' clash' : ''}`}>
                    <input type="checkbox" disabled={Boolean(clash)} checked={!clash && !f.skipped.has(slot.date)}
                      onChange={(e) => f.toggleSlot(slot.date, e.target.checked)} />
                    <span>{slot.date.slice(0, 4)}年{formatDate(slot.date)}{clash && <small>已被占用：{describe(clash)}</small>}</span>
                  </label>
                );
              })}
            </div>
          )}
        </>
      )}
    </>
  );
}

function Availability({ f }: { f: BookingForm }) {
  const { form } = f;
  let tone = 'problem';
  let text = '';
  if (!form.date || !form.start || !form.end) return null;
  if (!f.validTime) text = '結束時間必須晚於開始時間。';
  else if (f.past) text = '這段時間已經過去，請改選之後的時間。';
  else if (f.error) text = f.error;
  else if (!form.roomId) { tone = 'hint'; text = `預約長度：${durationText(form.start, form.end)}`; }
  else if (f.checking) { tone = 'hint'; text = '確認空檔中…'; }
  else if (f.single && f.conflicts.size) text = `這段時間${form.setup > 0 ? '（含場佈）' : ''}已被占用：${describe([...f.conflicts.values()][0])}`;
  else if (!f.single) { tone = f.chosen.length ? 'good' : 'problem'; text = `可預約 ${f.chosen.length} 場${f.conflicts.size ? `，${f.conflicts.size} 場已被占用` : ''}`; }
  else { tone = 'good'; text = `此時段可預約，共 ${durationText(form.start, form.end)}`; }
  return <p className={`${tone} wide`} role="status">{text}</p>;
}

export function DetailFields({ f, focus }: { f: BookingForm; focus?: boolean }) {
  const { form, set } = f;
  return (
    <>
      <label className="wide">會議主題
        <input value={form.title} maxLength={200} required autoFocus={focus} placeholder="例如：專案週會" onChange={(e) => set({ title: e.target.value })} />
      </label>
      <AttendeeField value={form.attendees} onChange={(attendees) => set({ attendees })} />
      {f.room && form.attendees.length + 1 > f.room.capacity && (
        <p className="hint wide">連同您共 {form.attendees.length + 1} 人，超過這個空間可容納的 {f.room.capacity} 人。</p>
      )}
      <label className="wide">備註說明（選填）
        <textarea rows={2} maxLength={2000} placeholder="會議說明或備註" value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </label>
      <label className="check wide">
        <input type="checkbox" checked={form.isPrivate} onChange={(e) => set({ isPrivate: e.target.checked })} />
        <span>不公開主題<small>除了受邀者，其他同仁只會看到「已預約」</small></span>
      </label>
    </>
  );
}

const describe = (o: Occurrence) =>
  `${timeOf(o.start_at)}–${timeOf(o.end_at)} ${o.title ?? '已預約'}${o.organizer_name ? `（${o.organizer_name}）` : ''}`;
