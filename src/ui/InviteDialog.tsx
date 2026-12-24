import { useState } from 'react';
import { calendarLink, type CalendarEvent } from '../data/attendees';
import { formatSlot } from '../data/time';
import { useApp } from './context';
import { Dialog } from './Dialog';

export interface Invitation { events: CalendarEvent[]; updated: boolean }

/** 預約成立後，帶使用者到 Google 日曆寄出邀請 */
export function InviteDialog({ invitation, onClose }: { invitation: Invitation; onClose(): void }) {
  const { api, me } = useApp();
  const { events, updated } = invitation;
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const count = events[0].attendees.length;
  return (
    <Dialog kicker={updated ? '預約已更新' : '預約成功'} title={`寄出邀請給 ${count} 位與會人員`} color="#2f7d63" onClose={onClose}>
      <div className="dialog-body">
        <p>按下按鈕會開啟 Google 日曆，會議內容和邀請對象都已填好。在那裡按「儲存」，再選「傳送」，Google 就會寄出邀請信。</p>
        {updated && <p className="hint">之前已經寄過邀請的話，請直接在 Google 日曆修改原本的活動，與會者才不會收到兩份。</p>}
        <ul className="invites">
          {events.map((event, i) => (
            <li key={event.start}>
              <span>{formatSlot(event.start, event.end)}</span>
              <a className={`button${opened.has(i) ? '' : ' primary'}`} href={calendarLink(event, api.demo ? '' : me.email)} target="_blank" rel="noreferrer"
                onClick={() => setOpened(new Set(opened).add(i))}>{opened.has(i) ? '再開一次' : '寄出 Google 邀請'}</a>
            </li>
          ))}
        </ul>
      </div>
      <footer className="dialog-foot"><button type="button" onClick={onClose}>完成</button></footer>
    </Dialog>
  );
}
