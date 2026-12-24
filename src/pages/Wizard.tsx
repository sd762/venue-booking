import { useState, type CSSProperties } from 'react';
import { formatDate } from '../data/time';
import { DetailFields, durationText, TimeFields } from '../ui/BookingFields';
import { roomLabel, useApp } from '../ui/context';
import { Icon } from '../ui/icons';
import { PageHead } from '../ui/PageHead';
import { defaultSlot } from '../ui/slots';
import { useBookingForm } from '../ui/useBookingForm';

const STEPS = ['選擇空間', '預約時間', '會議資訊'];

export function Wizard() {
  const { rooms } = useApp();
  const [draft] = useState(() => ({ roomId: '', ...defaultSlot(Date.now(), []) }));
  const f = useBookingForm(draft, () => { location.hash = '#/mine'; });
  const [step, setStep] = useState(0);
  const { form, room } = f;
  const passed = [Boolean(room), f.timeReady, f.ready];
  const reachable = (i: number) => passed.slice(0, i).every(Boolean);

  return (
    <section>
      <a className="back" href="#/find"><Icon name="left" size={16} />返回找會議室</a>
      <PageHead eyebrow="預約精靈" title="建立空間預約" />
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
                <h2>挑選適合的會議室</h2><p className="hint">選擇一間會議室，下一步再決定時間。</p>
                <div className="choices" role="radiogroup" aria-label="空間">
                  {rooms.filter((r) => r.active).map((r) => (
                    <button key={r.id} type="button" role="radio" aria-checked={form.roomId === r.id} style={{ '--room': r.color } as CSSProperties}
                      onClick={() => f.set({ roomId: r.id })}>
                      <span>{r.floor}</span><strong>{roomLabel(r)}</strong>
                      <span><em>可容納 {r.capacity} 人</em>{r.equipment.join('、')}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {step === 1 && <><h2>選擇預約時間</h2><p className="hint">{room?.usage_note || '任何空檔都可以預約，不限時長。'}</p><div className="form"><TimeFields f={f} /></div></>}
            {step === 2 && <><h2>填寫會議資訊</h2><p className="hint">有邀請人員時，完成後會帶您到 Google 日曆寄出邀請。</p><div className="form"><DetailFields f={f} focus /></div></>}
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
