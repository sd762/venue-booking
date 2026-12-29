import { useState, type CSSProperties } from 'react';
import { dateOf, formatDate, MINUTE, minutesOf, timeOf } from '../data/time';
import { DetailFields, durationText, TimeFields } from '../ui/BookingFields';
import { roomLabel, roomName, useApp, useLoad } from '../ui/context';
import { ImportDialog } from '../ui/ImportDialog';
import { Icon } from '../ui/icons';
import { PageHead } from '../ui/PageHead';
import { defaultSlot } from '../ui/slots';
import { useBookingForm } from '../ui/useBookingForm';

/** 依出現次數由多到少 */
function tally(keys: string[]): string[] {
  const map = new Map<string, number>();
  for (const key of keys) map.set(key, (map.get(key) ?? 0) + 1);
  return [...map].sort((a, b) => b[1] - a[1]).map(([key]) => key);
}

const HALF_HOUR = 30 * MINUTE;
const STEPS = ['選擇空間', '預約時間', '會議資訊'];

export function Wizard() {
  const { api, rooms, people, mailing, syncing } = useApp();
  const [importing, setImporting] = useState(false);
  const history = useLoad(() => api.myBookings(), []);
  const [draft] = useState(() => ({ roomId: '', ...defaultSlot(Math.ceil(Date.now() / HALF_HOUR) * HALF_HOUR, []) }));
  const f = useBookingForm(draft, () => { location.hash = '#/mine'; });
  const [step, setStep] = useState(0);
  const { form, room } = f;
  const passed = [Boolean(room), f.timeReady, f.ready];
  const reachable = (i: number) => passed.slice(0, i).every(Boolean);

  // 依自己過去的預約給建議：常訂的組合與常邀請的人
  const past = (history.data ?? []).filter((b) => b.status === 'confirmed' && dateOf(b.start_at) === dateOf(b.end_at) && rooms.some((r) => r.id === b.room_id && r.active));
  const habits = tally(past.map((b) => `${b.room_id}|${timeOf(b.start_at)}|${timeOf(b.end_at)}`)).slice(0, 3).map((key) => {
    const [roomId, start, end] = key.split('|');
    return { roomId, start, end };
  });
  const companions = tally(past.flatMap((b) => b.attendees)).filter((email) => !form.attendees.includes(email)).slice(0, 6);
  const slot = f.slots[0];

  return (
    <section>
      <a className="back" href="#/find"><Icon name="left" size={16} />返回找會議室</a>
      <PageHead title="建立空間預約">
        <button type="button" onClick={() => setImporting(true)}><Icon name="upload" />批次匯入（Excel）</button>
      </PageHead>
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
      <div className="wizard">
        <form className="wizard-main" onSubmit={(e) => {
          e.preventDefault();
          if (step < 2) { if (passed[step]) setStep(step + 1); } else void f.submit();
        }}>
          <ol className="steps">
            {STEPS.map((name, i) => (
              <li key={name} className={i < step ? 'done' : ''}>
                <button type="button" aria-current={i === step ? 'step' : undefined} disabled={!reachable(i)} onClick={() => setStep(i)}><b>{i + 1}</b>{name}</button>
              </li>
            ))}
          </ol>
          <div className="wizard-body">
            {step === 0 && (
              <>
                <h2>挑選適合的會議室</h2><p className="hint">標示的空檔是 {formatDate(form.date)} {form.start}–{form.end}，下一步可以改時間。</p>
                {habits.length > 0 && (
                  <div className="habits"><span>您常訂的</span>{habits.map((h) => (
                    <button key={`${h.roomId}${h.start}${h.end}`} type="button" className="pill" onClick={() => {
                      // 今天這個時段已經開始就改成明天
                      const later = minutesOf(h.start) > minutesOf(timeOf(Date.now()));
                      f.set({ roomId: h.roomId, start: h.start, end: h.end, date: later ? dateOf(Date.now()) : dateOf(Date.now() + 86_400_000) }); setStep(1);
                    }}>{roomName(rooms, h.roomId)} {h.start}–{h.end}</button>
                  ))}</div>
                )}
                <div className="choices" role="radiogroup" aria-label="空間">
                  {rooms.filter((r) => r.active).map((r) => (
                    <button key={r.id} type="button" role="radio" aria-checked={form.roomId === r.id} style={{ '--room': r.color } as CSSProperties}
                      onClick={() => f.set({ roomId: r.id })}>
                      <span>{r.floor}{slot && !f.checking && (f.clash(r.id, slot) ? <b className="status busy">已被占用</b> : <b className="status free">有空檔</b>)}</span><strong><i className="bar" />{roomLabel(r)}</strong>
                      <span><em>可容納 {r.capacity} 人</em>{r.equipment.join('、')}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {step === 1 && <><h2>選擇預約時間</h2><p className="hint">{room?.usage_note || '任何空檔都可以預約，不限時長。'}</p><div className="form"><TimeFields f={f} /></div></>}
            {step === 2 && <><h2>填寫會議資訊</h2><p className="hint">{syncing ? `完成後會自動加入您和與會人員的 Google 日曆${mailing ? '，並寄出通知信' : ''}。` : mailing ? '完成後系統會寄通知信給您和與會人員。' : '有邀請人員時，完成後再選擇用 Google 日曆或 Gmail 寄出邀請。'}</p><div className="form"><DetailFields f={f} focus />
              {companions.length > 0 && <div className="habits wide"><span>常邀請的人</span>{companions.map((email) => <button key={email} type="button" className="pill" onClick={() => f.set({ attendees: [...form.attendees, email] })}>＋ {people.find((p) => p.email === email)?.full_name || email}</button>)}</div>}
            </div></>}
          </div>
          <footer className="wizard-foot">
            {step > 0 && <button type="button" onClick={() => setStep(step - 1)}>上一步</button>}
            {/* key 讓「下一步」與「確認」是不同按鈕，連點時不會直接送出 */}
            <button key={step} type="submit" className="primary" disabled={!passed[step]}>
              {step < 2 ? '下一步' : f.busy ? '處理中…' : f.single ? '確認預約' : `預約 ${f.chosen.length} 場`}
            </button>
          </footer>
        </form>
        <aside className="summary" style={{ '--room': room?.color } as CSSProperties}>
          <header><div><p>{room ? room.floor : '尚未選取空間'}</p><h2>{room ? roomLabel(room) : '請選擇空間'}</h2></div><span>{room?.capacity ?? '--'} 人</span></header>
          <dl>
            <div><dt>日期與時間</dt><dd>{f.validTime ? <>{formatDate(form.date)} {form.start}－{form.end}<small>{durationText(form.start, form.end)}{!f.single && `，共 ${f.chosen.length} 場`}</small></> : '尚未完成'}</dd></div>
            <div><dt>會議主題</dt><dd>{form.title.trim() || '（未填寫主題）'}</dd></div>
            <div><dt>出席人數</dt><dd>{form.attendees.length + 1} 位（含您）</dd></div>
          </dl>
        </aside>
      </div>
    </section>
  );
}
