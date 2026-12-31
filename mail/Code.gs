/**
 * 場地預約系統的寄信程式（Google Apps Script）。
 * 用哪個 Google 帳號授權，信就從哪個信箱寄出。每分鐘向資料庫領取待寄的通知信。
 * 同時把預約同步到 Google 日曆：活動建立在這個帳號下獨立的「場地預約」日曆，並邀請預約人與與會者。
 * 只能寄信，不能讀取信箱內容；日曆權限只及於這支程式自己建立的日曆，看不到任何人原有的日曆。
 * 設定方式見 README 的「自動通知信與日曆同步」。
 */
const API = 'https://hnyntdbucbdmljhhcoyf.supabase.co/rest/v1/rpc/';
const API_KEY = 'sb_publishable_fguxNw0sZ4s82ztTm-Z2Kg_FteYG1sS';
const SITE = 'https://sd762.github.io/venue-booking/';
const SENDER = 'HOK Rooms';
const CALENDAR_NAME = '場地預約';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3/';

/** 第一次使用或更新權限後執行：產生連線碼、建立日曆、設定每分鐘執行，並在紀錄中顯示要貼到管理中心的驗證碼。 */
function setup() {
  // 授權時漏勾權限的話，這裡會再跳出授權畫面
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  const store = PropertiesService.getScriptProperties();
  if (!store.getProperty('KEY')) store.setProperty('KEY', Utilities.getUuid() + Utilities.getUuid());
  if (!store.getProperty('CALENDAR')) {
    const made = calendarCall('post', 'calendars', { summary: CALENDAR_NAME, timeZone: 'Asia/Taipei', description: '由場地預約系統自動維護，請勿手動修改。' });
    if (made.code >= 300) throw new Error('無法建立日曆：' + made.text);
    store.setProperty('CALENDAR', JSON.parse(made.text).id);
  }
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
    syncCalendar(key);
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

/** 把有變動的場次同步到日曆；失敗的由資料庫安排稍後重試 */
function syncCalendar(key) {
  const calendar = PropertiesService.getScriptProperties().getProperty('CALENDAR');
  if (!calendar) return;
  const claimed = call('calendar_claim', { p_key: key, p_limit: 20 });
  if (!claimed.ok) {
    console.warn('日曆領取失敗：' + claimed.text);
    return;
  }
  JSON.parse(claimed.text).forEach((item) => {
    let error = '';
    try {
      syncEvent(calendar, item, calendarCall);
    } catch (e) {
      error = String((e && e.message) || e);
    }
    call('calendar_done', { p_key: key, p_id: item.id, p_version: item.version, p_error: error });
  });
}

/** 活動編號由場次編號決定，重試也不會建立兩份。request 可替換，方便測試 */
function syncEvent(calendar, item, request) {
  const p = item.payload;
  const id = 'vb' + item.id.replace(/-/g, '');
  const events = `calendars/${encodeURIComponent(calendar)}/events`;
  // 沒有使用 Google 日曆的人由 Google 寄邀請；重複預約場次多，改由通知信附上行事曆檔
  const query = `?sendUpdates=${p && p.series > 1 ? 'none' : 'externalOnly'}`;
  const check = (r, ...allowed) => {
    if (r.code >= 300 && !allowed.includes(r.code)) throw new Error(`Google 日曆 ${r.code}：${r.text.slice(0, 300)}`);
    return r;
  };
  if (!p || p.cancelled) {
    check(request('delete', `${events}/${id}${query}`), 404, 410);
    return;
  }
  const found = check(request('get', `${events}/${id}`), 404);
  if (found.code === 404) check(request('post', `${events}${query}`, { id, ...eventOf(p, []) }));
  else check(request('patch', `${events}/${id}${query}`, eventOf(p, JSON.parse(found.text).attendees || [])));
}

/** 預約人直接算已接受；其他人已經回覆過的保留原本的回覆 */
function eventOf(p, current) {
  const guest = (person, status) => {
    const old = current.find((a) => a.email.toLowerCase() === person.email);
    return {
      email: person.email, ...(person.name ? { displayName: person.name } : {}),
      responseStatus: (old && old.responseStatus) || status, ...(old && old.comment ? { comment: old.comment } : {}),
    };
  };
  return {
    status: 'confirmed',
    summary: p.title,
    location: p.room,
    description: [`預約人：${p.organizer.name}（${p.organizer.email}）`, p.description, `要修改或取消，請到場地預約系統：${SITE}`].filter(Boolean).join('\n\n'),
    start: { dateTime: new Date(p.start).toISOString(), timeZone: 'Asia/Taipei' },
    end: { dateTime: new Date(p.end).toISOString(), timeZone: 'Asia/Taipei' },
    attendees: [guest(p.organizer, 'accepted'), ...p.attendees.map((a) => guest(a, 'needsAction'))],
    guestsCanInviteOthers: false,
  };
}

function calendarCall(method, path, body) {
  const response = UrlFetchApp.fetch(CALENDAR_API + path, {
    method, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true,
    ...(body ? { contentType: 'application/json', payload: JSON.stringify(body) } : {}),
  });
  return { code: response.getResponseCode(), text: response.getContentText() };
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
  const calendar = active && single && !p.calendar ? calendarLink(p, slots[0], title) : '';
  // 已自動同步時，附件只留給沒有使用 Google 日曆的人；只有一場的由 Google 直接寄邀請給他們
  const attach = active && (!p.calendar || p.series > 1);
  const synced = { created: '會議會自動加入您的 Google 日曆，不需要自己新增。', updated: 'Google 日曆上的活動會自動更新。' };
  const hint = !p.calendar ? (active ? '附件是行事曆檔，可以加入您的日曆。' : '如果您曾把這場會議加入日曆，請自行刪除。')
    : active ? synced[kind] + (attach ? '使用其他日曆的人，可以開啟附件加入。' : '') : 'Google 日曆上的活動會自動移除。';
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
    ics: attach ? icsOf(p, slots, title) : '',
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
