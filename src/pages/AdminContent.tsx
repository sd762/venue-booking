import { useState } from 'react';
import { explain } from '../data/errors';
import { parseEmails } from '../data/attendees';
import { dateOf, formatMoment, timeOf, toIso } from '../data/time';
import type { AnnouncementRow, Person, Priority } from '../data/types';
import { useAction, useApp, useLoad } from '../ui/context';
import { Confirm, Dialog } from '../ui/Dialog';
import { NoticeBody, PRIORITIES } from '../ui/Notices';
import { RICH_HINT, RichText } from '../ui/RichText';

type NoticeForm = Omit<AnnouncementRow, 'id'> & { id?: string };
const stateOf = (a: AnnouncementRow) => (!a.active ? '已停用' : Date.parse(a.start_at) > Date.now() ? '即將開始'
  : a.end_at && Date.parse(a.end_at) <= Date.now() ? '已結束' : '顯示中');

export function Announcements() {
  const { api } = useApp();
  const { busy, run } = useAction();
  const { data, error } = useLoad(() => api.allAnnouncements(), []);
  const [editing, setEditing] = useState<NoticeForm | null>(null);
  const [removing, setRemoving] = useState<AnnouncementRow | null>(null);
  return (
    <>
      <div className="section-head"><h2>公告</h2>
        <button type="button" className="primary" onClick={() => setEditing({ title: '', body: '', image_urls: [], priority: 'normal', must_read: false, active: true, start_at: new Date().toISOString(), end_at: null })}>新增公告</button>
      </div>
      {error && <p className="problem">{error}</p>}
      {data?.length === 0 && <p className="empty">還沒有公告。</p>}
      <ul className="list">
        {data?.map((a) => (
          <li key={a.id}>
            <div className="grow"><h2>{a.title}<span className={`tag ${a.priority}`}>{PRIORITIES[a.priority]}</span><span className="tag">{stateOf(a)}</span>{a.must_read && <span className="tag">需確認閱讀</span>}</h2>
              <p>{formatMoment(a.start_at)} 起{a.end_at ? `，到 ${formatMoment(a.end_at)}` : '，沒有結束時間'}</p></div>
            <div className="actions">
              <button type="button" onClick={() => setEditing(a)}>編輯</button>
              <button type="button" disabled={busy} onClick={() => void run(() => api.saveAnnouncement({ ...a, active: !a.active }), a.active ? '公告已停用' : '公告已啟用')}>{a.active ? '停用' : '啟用'}</button>
              <button type="button" className="danger-text" onClick={() => setRemoving(a)}>刪除</button>
            </div>
          </li>
        ))}
      </ul>
      {editing && <NoticeEditor initial={editing} onClose={() => setEditing(null)} />}
      {removing && (
        <Confirm title="刪除這則公告？" action="刪除公告" busy={busy} onClose={() => setRemoving(null)}
          onConfirm={() => void run(() => api.deleteAnnouncement(removing.id), '公告已刪除').then((ok) => ok && setRemoving(null))}>
          <p>{removing.title}</p><p>刪除後無法復原。只是暫時不顯示的話，請改用「停用」。</p>
        </Confirm>
      )}
    </>
  );
}

function NoticeEditor({ initial, onClose }: { initial: NoticeForm; onClose(): void }) {
  const { api } = useApp();
  const { busy, run } = useAction();
  const [item, setItem] = useState(initial);
  const [images, setImages] = useState(initial.image_urls.join('\n'));
  const [time, setTime] = useState({
    from: dateOf(initial.start_at), at: timeOf(initial.start_at),
    to: initial.end_at ? dateOf(initial.end_at) : '', until: initial.end_at ? timeOf(initial.end_at) : '23:59',
  });
  const set = (patch: Partial<NoticeForm>) => setItem((i) => ({ ...i, ...patch }));
  const urls = images.split(/\s+/).filter(Boolean);
  return (
    <Dialog title={initial.id ? '編輯公告' : '新增公告'} onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        void run(() => api.saveAnnouncement({ ...item, image_urls: urls, start_at: toIso(time.from, time.at), end_at: time.to ? toIso(time.to, time.until || '23:59') : null }), '公告已儲存').then((ok) => ok && onClose());
      }}>
        <div className="dialog-body form">
          <label className="wide">標題<input required maxLength={200} value={item.title} onChange={(e) => set({ title: e.target.value })} /></label>
          <label className="wide">內容<textarea rows={6} maxLength={10000} value={item.body} onChange={(e) => set({ body: e.target.value })} /></label>
          <p className="hint wide">{RICH_HINT}</p>
          <label className="wide">圖片網址（選填，每行一個，以 https:// 開頭）<textarea rows={2} value={images} onChange={(e) => setImages(e.target.value)} /></label>
          <label>開始日期<input type="date" required value={time.from} onChange={(e) => setTime({ ...time, from: e.target.value })} /></label>
          <label>開始時間<input type="time" required value={time.at} onChange={(e) => setTime({ ...time, at: e.target.value })} /></label>
          <label>結束日期（選填）<input type="date" value={time.to} onChange={(e) => setTime({ ...time, to: e.target.value })} /></label>
          <label>結束時間<input type="time" disabled={!time.to} value={time.until} onChange={(e) => setTime({ ...time, until: e.target.value })} /></label>
          <label>優先度<select value={item.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>{Object.entries(PRIORITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="check"><input type="checkbox" checked={item.active} onChange={(e) => set({ active: e.target.checked })} />啟用</label>
          <label className="check wide"><input type="checkbox" checked={item.must_read} onChange={(e) => set({ must_read: e.target.checked })} /><span>登入後自動跳出<small>每個人都要按「我已閱讀」才能繼續使用</small></span></label>
          {(item.title || item.body) && <div className="wide preview notices"><p className="hint">預覽</p><NoticeBody item={{ ...item, image_urls: urls.filter((u) => u.startsWith('https://')) }} /></div>}
        </div>
        <footer className="dialog-foot"><button type="button" onClick={onClose}>取消</button><button type="submit" className="primary" disabled={busy}>儲存公告</button></footer>
      </form>
    </Dialog>
  );
}

export function PolicyEditor() {
  const { api } = useApp();
  const { busy, run } = useAction();
  const { data, error } = useLoad(() => api.policy(), []);
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? data ?? '';
  return (
    <>
      <div className="section-head"><h2>管理辦法</h2>
        <button type="button" className="primary" disabled={busy || draft === null || draft === data} onClick={() => void run(() => api.savePolicy(text), '管理辦法已儲存')}>儲存</button></div>
      {error && <p className="problem">{error}</p>}
      {data !== null && (
        <div className="split">
          <div className="panel"><label>內容<textarea rows={22} maxLength={20000} value={text} onChange={(e) => setDraft(e.target.value)} /></label><p className="hint">{RICH_HINT}</p></div>
          <div className="panel policy"><p className="hint">預覽</p><RichText text={text} /></div>
        </div>
      )}
    </>
  );
}

/** 解析 Google 通訊錄匯出的 CSV，或每行「姓名,信箱,標籤」的名單 */
export function parseContacts(text: string): Person[] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^\ufeff/, '');
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (quoted) {
      if (c === '"' && source[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ',' || c === '\t') { rows.at(-1)!.push(cell); cell = ''; } else if (c === '\n') { rows.at(-1)!.push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); } else cell += c;
  }
  rows.at(-1)!.push(cell);
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const google = head.some((h) => /^e-?mail 1 - value$/.test(h));
  const find = (...names: string[]) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const named = find('姓名', 'name') >= 0 || find('信箱', 'email') >= 0;
  const at = {
    name: google ? find('name') : named ? find('姓名', 'name') : 0,
    first: find('first name'), middle: find('middle name'), last: find('last name'), org: find('organization name'),
    label: google ? find('labels', 'group membership') : named ? find('標籤', 'labels') : 2,
  };
  const emailColumns = google ? head.flatMap((h, i) => (/^e-?mail \d+ - value$/.test(h) ? [i] : [])) : [named ? find('信箱', 'email', 'e-mail') : 1];
  const people = new Map<string, Person>();
  for (const row of rows.slice(google || named ? 1 : 0)) {
    const get = (i: number) => (i >= 0 ? row[i] ?? '' : '').trim();
    const name = get(at.name) || [get(at.last), get(at.first), get(at.middle)].join('') || get(at.org);
    const labels = get(at.label).split(/:::|[;；、]/).map((l) => l.trim()).filter((l) => l && !l.startsWith('*'));
    for (const email of parseEmails(emailColumns.map((i) => get(i).replace(/ ::: /g, ';')).join(';')).emails) people.set(email, { email, full_name: name, labels });
  }
  return [...people.values()];
}

export function Contacts() {
  const { api, people } = useApp();
  const { busy, run } = useAction();
  const [found, setFound] = useState<Person[] | null>(null);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const [replace, setReplace] = useState(false);
  const read = (source: string) => {
    const list = parseContacts(source);
    setFound(list.length ? list : null);
    setProblem(source.trim() && !list.length ? '沒有找到信箱，請確認格式。' : list.length > 5000 ? '一次最多匯入 5000 筆。' : '');
  };
  return (
    <>
      <div className="section-head"><h2>通訊錄</h2><p className="hint">目前可邀請 {people.length} 位</p></div>
      <div className="panel">
        <p>匯入後，還沒登入過的同仁也能在預約時搜尋得到。登入的同仁都看得到這份名單的姓名與信箱。</p>
        <p className="hint">到 <a href="https://contacts.google.com/" target="_blank" rel="noreferrer">Google 通訊錄</a>按「匯出」，格式選「Google CSV」，再上傳檔案。也可以貼上名單，每行一位：姓名,信箱,標籤</p>
        <label>上傳 CSV<input type="file" accept=".csv,text/csv" onChange={(e) => { const file = e.target.files?.[0]; if (file) file.text().then((t) => { setText(''); read(t); }, (error) => setProblem(explain(error))); }} /></label>
        <label>或貼上名單<textarea rows={4} value={text} placeholder="王小明,ming@example.com,社工組" onChange={(e) => { setText(e.target.value); read(e.target.value); }} /></label>
        {problem && <p className="problem">{problem}</p>}
        {found && !problem && (
          <>
            <ul className="plain">{found.slice(0, 8).map((p) => <li key={p.email}>{p.full_name || '（沒有姓名）'}　{p.email}{p.labels.length > 0 && `　${p.labels.join('、')}`}</li>)}{found.length > 8 && <li>還有 {found.length - 8} 位</li>}</ul>
            <label className="check"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /><span>取代整份通訊錄<small>不勾選時只新增和更新，不會移除原有的人</small></span></label>
            <button type="button" className="primary" disabled={busy} onClick={() => void run(() => api.importContacts(found, replace), `已匯入 ${found.length} 位`).then((ok) => { if (ok) { setFound(null); setText(''); } })}>匯入 {found.length} 位</button>
          </>
        )}
      </div>
    </>
  );
}

function CalendarSync() {
  const { api } = useApp();
  const { busy, run } = useAction();
  const { data, error } = useLoad(() => api.calendarStatus(), []);
  const online = Boolean(data?.last_seen_at) && Date.now() - Date.parse(data!.last_seen_at!) < 15 * 60_000;
  return (
    <>
      <div className="section-head"><h2>Google 日曆同步</h2>
        {data && (data.enabled || online) && <button type="button" disabled={busy} onClick={() => void run(() => api.saveCalendar(!data.enabled), data.enabled ? '已停止同步' : '已開始同步')}>{data.enabled ? '停止同步' : '開始同步'}</button>}
      </div>
      {error && <p className="problem">{error}</p>}
      {data && (
        <p className={!data.enabled || online ? 'hint' : 'problem'}>
          {!data.enabled ? '沒有啟用，新的預約不會自動加入 Google 日曆。'
            : online ? `運作正常，已同步 ${data.synced} 場${data.pending ? `，${data.pending} 場等待同步` : ''}。`
              : '同步程式沒有回應，請確認 Google Apps Script 的授權和觸發條件。'}
        </p>
      )}
      {data && data.problems.length > 0 && (
        <ul className="list">{data.problems.map((p) => (
          <li key={p.id}><div className="grow"><h2>{p.title || '已刪除的場次'}</h2>{p.start_at && <p>{formatMoment(p.start_at)}</p>}<p className="problem">{p.error}</p></div><span className="status busy">還沒同步</span></li>
        ))}</ul>
      )}
    </>
  );
}

const MAIL_KINDS = { created: '預約成立', updated: '預約變更', cancelled: '預約取消', removed: '移除與會者' };

export function Mail() {
  const { api } = useApp();
  const { busy, run } = useAction();
  const { data, error } = useLoad(() => api.mailStatus(), []);
  const [hash, setHash] = useState('');
  const online = Boolean(data?.last_seen_at) && Date.now() - Date.parse(data!.last_seen_at!) < 15 * 60_000;
  return (
    <>
      <div className="section-head"><h2>通知信</h2>
        {data?.connected && <button type="button" disabled={busy} onClick={() => void run(() => api.saveMail('', !data.enabled), data.enabled ? '已停止寄信' : '已開始寄信')}>{data.enabled ? '停止寄信' : '開始寄信'}</button>}
      </div>
      {error && <p className="problem">{error}</p>}
      {data && (
        <>
          <p className={!data.connected || !data.enabled || online ? 'hint' : 'problem'}>
            {!data.connected ? '還沒有接上寄件信箱，系統不會寄信。'
              : !data.enabled ? '已停止寄信。停止期間的預約不會補寄。'
                : online ? `運作正常，最近一次檢查是 ${formatMoment(data.last_seen_at!)}。預約成立、變更和取消時會自動寄信。`
                  : `寄信程式${data.last_seen_at ? `從 ${formatMoment(data.last_seen_at)} 起` : ''}沒有回應，請確認 Google Apps Script 的授權和觸發條件。`}
          </p>
          <details className="panel" open={!data.connected}>
            <summary>{data.connected ? '更換寄件信箱' : '接上寄件信箱'}</summary>
            <form className="form" onSubmit={(e) => { e.preventDefault(); void run(() => api.saveMail(hash, true), '已接上寄件信箱').then((ok) => ok && setHash('')); }}>
              <label className="wide">寄信程式的驗證碼<input required value={hash} placeholder="執行 setup 後，紀錄裡顯示的 64 碼" onChange={(e) => setHash(e.target.value)} /></label>
              <button type="submit" className="primary" disabled={busy || !hash.trim()}>儲存並開始寄信</button>
            </form>
          </details>
          <CalendarSync />
          <div className="section-head"><h2>最近的信件</h2></div>
          {data.mails.length === 0 && <p className="empty">還沒有寄過信。</p>}
          <ul className="list">
            {data.mails.map((m) => (
              <li key={m.id}>
                <div className="grow"><h2>{m.title}<span className="tag">{MAIL_KINDS[m.kind]}</span></h2>
                  <p>{formatMoment(m.created_at)}　{m.organizer}{m.attendees > 0 && `，與會者 ${m.attendees} 位`}</p>
                  {m.error && !m.sent_at && <p className="problem">{m.error}</p>}</div>
                <span className={`status ${m.sent_at ? 'free' : m.failed ? 'busy' : ''}`}>{m.sent_at ? '已寄出' : m.failed ? '沒有寄出' : '等待寄出'}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
