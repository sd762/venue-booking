import { useState } from 'react';
import { calendarLink, gmailLink, inviteText, type CalendarEvent } from '../data/attendees';
import { formatSlot } from '../data/time';
import { useApp } from './context';
import { Dialog } from './Dialog';

export interface Invitation { events: CalendarEvent[]; updated: boolean }

/** 預約成立後，帶使用者寄出邀請；本系統不會自己寄信，所以要說清楚還沒寄出 */
export function InviteDialog({ invitation, onClose }: { invitation: Invitation; onClose(): void }) {
  const { api, me, mailing, syncing, notify } = useApp();
  const { events, updated } = invitation;
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const { title, place, attendees } = events[0];
  const account = api.demo ? '' : me.email;
  const site = `${location.origin}${location.pathname}`;
  const text = inviteText(events, me.full_name, site);
  const copy = () => navigator.clipboard.writeText(text).then(
    () => notify('已複製，可以貼到 LINE 或信件'), () => notify('無法複製，請直接選取文字', 'error'));
  return (
    <Dialog note={mailing ? title : updated ? '預約已更新' : '預約成功'} title={mailing || syncing ? '另外通知與會人員' : '邀請還沒寄出，請選擇寄送方式'} onClose={onClose}>
      <div className="dialog-body">
        <p>{syncing ? '與會人員的 Google 日曆會自動加入這場會議。需要另外通知時，可以用以下方式。' : mailing ? '預約成立、變更和取消時，系統都會自動寄通知信。需要再通知一次時，可以用以下方式。'
          : `場地已經訂好了：${title}，${place}。以下方式擇一，就能通知 ${attendees.length} 位與會人員。`}</p>
        {updated && !syncing && <p className="hint">之前用 Google 日曆寄過邀請的話，請直接在 Google 日曆修改原本的活動，與會者才不會收到兩份。</p>}
        {/* 已自動同步時再手動建立，日曆上會出現兩份 */}
        {!syncing && <section className="send-way">
          <h3>用 Google 日曆邀請</h3>
          <p className="hint">開啟後按「儲存」，再按「傳送」才會寄出。對方會收到信，活動也會加進雙方的日曆。Google 不會寄信給您自己，在您的日曆看得到這場活動，就表示已建立。</p>
          <ul className="invites">
            {events.map((event, i) => (
              <li key={event.start}>
                <span>{formatSlot(event.start, event.end)}</span>
                <a className={`button${opened.has(i) ? '' : ' primary'}`} href={calendarLink(event, account, inviteText([event], me.full_name, site))} target="_blank" rel="noreferrer"
                  onClick={() => setOpened(new Set(opened).add(i))}>{opened.has(i) ? '再開一次' : '開啟 Google 日曆'}</a>
              </li>
            ))}
          </ul>
        </section>}
        <section className="send-way">
          <h3>用 Gmail 寄信，自己也收到一份</h3>
          <p className="hint">收件人、時間、地點都已填好，副本是您自己。開啟後按「傳送」才會寄出。</p>
          <a className="button" href={gmailLink(events[0], account, `會議邀請：${title}`, text)} target="_blank" rel="noreferrer">開啟 Gmail</a>
        </section>
        <section className="send-way">
          <h3>複製內容，貼到 LINE</h3>
          <pre>{text}</pre>
          <button type="button" onClick={() => void copy()}>複製會議內容</button>
        </section>
      </div>
      <footer className="dialog-foot"><button type="button" onClick={onClose}>關閉</button></footer>
    </Dialog>
  );
}
