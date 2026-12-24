/**
 * 場地預約系統的寄信程式（Google Apps Script）。
 * 用哪個 Google 帳號授權，信就從哪個信箱寄出。每分鐘向資料庫領取待寄的通知信。
 * 只能寄信，不能讀取信箱內容。設定方式見 README 的「自動通知信」。
 */
const API = 'https://hnyntdbucbdmljhhcoyf.supabase.co/rest/v1/rpc/';
const API_KEY = 'sb_publishable_fguxNw0sZ4s82ztTm-Z2Kg_FteYG1sS';
const SITE = 'https://sd762.github.io/venue-booking/';
const SENDER = 'HOK Rooms';

/** 第一次使用時執行：產生連線碼、設定每分鐘執行，並在紀錄中顯示要貼到管理中心的驗證碼。 */
function setup() {
  const store = PropertiesService.getScriptProperties();
  if (!store.getProperty('KEY')) store.setProperty('KEY', Utilities.getUuid() + Utilities.getUuid());
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sendPending').timeBased().everyMinutes(1).create();
  const hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, store.getProperty('KEY'), Utilities.Charset.UTF_8)
    .map((b) => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
  console.log('驗證碼（貼到管理中心的「通知信」）：' + hash);
}

/** 由計時器每分鐘執行 */
function sendPending() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const key = PropertiesService.getScriptProperties().getProperty('KEY');
    const claimed = call('mail_claim', { p_key: key, p_limit: 20 });
    if (!claimed.ok) {
      // 還沒在管理中心填入驗證碼時會到這裡
      console.warn('領取失敗：' + claimed.text);
      return;
    }
    JSON.parse(claimed.text).forEach((item) => {
      let error = '';
      try {
        const mail = buildMail(item.kind, item.payload);
        const count = mail.to.split(',').length + (mail.cc ? mail.cc.split(',').length : 0);
        if (MailApp.getRemainingDailyQuota() < count) throw new Error('今天的寄信額度已用完');
        const file = mail.ics && Utilities.newBlob(mail.ics, 'text/calendar', '會議.ics');
        MailApp.sendEmail({
          to: mail.to, cc: mail.cc, subject: mail.subject, body: mail.text, htmlBody: mail.html,
          name: SENDER, replyTo: item.payload.organizer.email, attachments: file ? [file] : [],
        });
      } catch (e) {
        error = String((e && e.message) || e);
      }
      call('mail_done', { p_key: key, p_id: item.id, p_error: error });
    });
  } finally {
    lock.releaseLock();
  }
}

function call(name, body) {
  const response = UrlFetchApp.fetch(API + name, {
    method: 'post', contentType: 'application/json', headers: { apikey: API_KEY },
    payload: JSON.stringify(body), muteHttpExceptions: true,
  });
  return { ok: response.getResponseCode() < 300, text: response.getContentText() };
}

const KINDS = {
  created: ['會議室預約成立', '以下會議室預約已成立：'],
  updated: ['會議室預約變更', '以下會議室預約已變更，請以這封信的內容為準：'],
  cancelled: ['會議室預約取消', '以下會議室預約已取消：'],
  removed: ['會議不需出席', '主辦人已將您從以下會議的與會名單移除：'],
};

/** 組出一封信；不使用 Google 服務，方便測試 */
function buildMail(kind, p) {
  const [label, intro] = KINDS[kind];
  const slots = p.slots.map((s) => ({ ...s, day: local(s.start).slice(0, 10), hours: hours(s.start, s.end) }));
  const title = p.title.replace(/\s+/g, ' ');
  const when = slots.length === 1 ? `${slots[0].day} ${slots[0].hours}` : `${slots[0].day} 起共 ${slots.length} 場`;
  const subject = `【${label}】${title}｜${when}`;
  const rooms = [...new Set(slots.map((s) => s.room))];
  const who = (x) => [x.name, x.name ? `（${x.email}）` : x.email].join('');
  const single = slots.length === 1;
  const active = kind === 'created' || kind === 'updated';
  const rows = [
    ['會議主題', title],
    ...(single ? [['日期', slots[0].day], ['時段', slots[0].hours]]
      : [['場次', slots.map((s) => `${s.day}　${s.hours}${rooms.length > 1 ? `　${s.room}` : ''}`).join('\n')]]),
    ['空間', rooms.join('、')],
    ['主辦人', who(p.organizer)],
    ...(kind !== 'removed' && p.attendees.length ? [['與會者', p.attendees.map(who).join('\n')]] : []),
    ...(active && p.description ? [['說明', p.description]] : []),
    ...(p.note ? [[kind === 'updated' ? '原本時間' : '備註', p.note]] : []),
  ];
  const calendar = active && single ? calendarLink(p, slots[0], title) : '';
  const hint = active ? '附件是行事曆檔，可以加入您的日曆。' : '如果您曾把這場會議加入日曆，請自行刪除。';
  const footer = '此為場地預約系統自動發送的通知信。直接回覆會寄給主辦人。';
  const td = 'padding:7px 0;font-size:14px;line-height:1.7;vertical-align:top;';
  const html = `<div style="background:#f1f5f7;padding:24px 12px;font-family:'Noto Sans TC','Microsoft JhengHei',Arial,sans-serif;color:#172b3a">
<div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden">
<div style="background:#168766;color:#fff;padding:20px 24px"><div style="font-size:18px;font-weight:700">HOK Rooms</div><div style="font-size:12px;letter-spacing:1px">SMART WORKPLACE</div></div>
<div style="padding:24px">
<h1 style="margin:0 0 16px;font-size:18px;line-height:1.5">${esc(subject)}</h1>
<p style="margin:0 0 12px;font-size:14px">您好，</p><p style="margin:0 0 12px;font-size:14px">${intro}</p>
<table role="presentation" style="width:100%;border-collapse:collapse;border-top:1px solid #e3e9ed">${rows.map(([k, v]) => `<tr><td style="${td}width:76px;color:#5d7180">${k}</td><td style="${td}font-weight:${k === '說明' ? 400 : 700}">${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table>
${calendar ? `<p style="margin:18px 0 0"><a href="${esc(calendar)}" style="display:inline-block;background:#168766;color:#fff;text-decoration:none;font-size:14px;font-weight:700;padding:10px 18px;border-radius:8px">加入 Google 日曆</a></p>` : ''}
<p style="margin:16px 0 0;font-size:14px">${hint}<br><a href="${SITE}" style="color:#0b6b8f">開啟場地預約系統</a></p>
<p style="margin:20px 0 0;padding-top:14px;border-top:1px solid #e3e9ed;font-size:12px;color:#5d7180">${footer}</p>
</div></div></div>`;
  const text = [subject, '', intro, ...rows.map(([k, v]) => `${k}：${v.includes('\n') ? '\n' : ''}${v}`), '', hint, SITE, '', footer].join('\n');
  const people = p.attendees.map((a) => a.email).join(',');
  return {
    subject, html, text,
    to: kind === 'removed' ? people : p.organizer.email,
    cc: kind === 'removed' ? '' : people,
    ics: active ? icsOf(p, slots, title) : '',
  };
}

/** 台北時間的 YYYY-MM-DDTHH:MM */
function local(iso) {
  return new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 16);
}

function hours(start, end) {
  const [a, b] = [local(start), local(end)];
  const clock = (t) => t.slice(11).replace(':', '');
  return `${clock(a)}－${a.slice(0, 10) === b.slice(0, 10) ? '' : `${b.slice(0, 10)} `}${clock(b)}`;
}

function stamp(value) {
  return new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, '');
}

function calendarLink(p, slot, title) {
  const details = `主辦人：${p.organizer.name}（${p.organizer.email}）\n${p.description}`.slice(0, 400);
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE'
    + `&text=${encodeURIComponent(title)}&location=${encodeURIComponent(slot.room)}`
    + `&details=${encodeURIComponent(details)}&dates=${stamp(slot.start)}/${stamp(slot.end)}`;
}

function icsOf(p, slots, title) {
  const text = (v) => v.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
  // 每行最多 75 位元組，中文一字三位元組，所以每 20 字折一行
  const fold = (line) => (line.length <= 25 || (line.length <= 75 && /^[ -~]*$/.test(line))) ? line : line.replace(/(.{20})(?=.)/gu, '$1\r\n ');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//venue-booking//TW', 'METHOD:PUBLISH'];
  slots.forEach((s) => lines.push('BEGIN:VEVENT', `UID:${s.id}@venue-booking`, `DTSTAMP:${stamp(Date.now())}`,
    `SEQUENCE:${Math.floor(Date.now() / 60000) % 2147483647}`, `DTSTART:${stamp(s.start)}`, `DTEND:${stamp(s.end)}`,
    `SUMMARY:${text(title)}`, `LOCATION:${text(s.room)}`, `DESCRIPTION:${text(p.description)}`, 'END:VEVENT'));
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
