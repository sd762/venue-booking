import { cleanAttendees } from './attendees';
import { dateOf, formatSlot, MINUTE, toIso } from './time';
import type { AnnouncementRow, Api, AuditRow, BookingDetails, KeyLoan, Me, MyBooking, Occurrence, Person, Room, Slot, UserRow } from './types';

const STORAGE_KEY = 'venue-booking-demo-v3';
const ME: Me = { id: 'me', email: 'demo@example.com', full_name: '試用者', role: 'admin' };

interface Entry extends Occurrence { status: 'confirmed' | 'cancelled'; request_id?: string }
interface State {
  announcements: AnnouncementRow[]; reads: string[]; policy: string; contacts: Person[];
  rooms: Room[]; entries: Entry[]; keys: KeyLoan[]; users: UserRow[]; audit: AuditRow[] }

const PRIORITIES = ['urgent', 'warning', 'normal'];
const ROOMS: [string, string, string, number, string[], string][] = [
  ['本館', '會議室一', '2F', 8, ['電視', '視訊設備', '白板'], '#3678f6'],
  ['本館', '訪客餐廳', '1F', 20, ['投影機', '活動桌椅'], '#19a47a'],
  ['本館', '多功能室', '3F', 30, ['投影機', '麥克風', '活動桌椅'], '#8b5cf6'],
  ['本館', '視聽室', '3F', 18, ['大螢幕', '環繞音響', '視訊設備'], '#e14d72'],
  ['法人館', '會議室一', '2F', 10, ['電視', '白板'], '#e58b22'],
  ['法人館', '會議室二', '2F', 6, ['電視', '白板'], '#12a3a8'],
  ['法人館', '小白兔教室', '3F', 24, ['投影機', '教學白板'], '#d653b2'],
  ['法人館', '視聽室', '4F', 36, ['大螢幕', '麥克風', '音響'], '#5368d9'],
  ['法人館', '禮堂', '5F', 120, ['舞台', '投影機', '無線麥克風'], '#ef6a47'],
];

function seed(): State {
  const rooms = ROOMS.map(([building, name, floor, capacity, equipment, color], i): Room => ({
    id: `room-${i + 1}`, building, name, floor, capacity, equipment, color,
    requires_key: true, usage_note: '', sort_order: i + 1, active: true,
  }));
  const today = dateOf(Date.now());
  const sample = (room: number, start: string, end: string, title: string, who: string): Entry => ({
    id: crypto.randomUUID(), booking_id: crypto.randomUUID(), room_id: `room-${room}`, parent_id: null,
    kind: 'meeting', start_at: toIso(today, start), end_at: toIso(today, end), title, description: '',
    organizer_name: who, organizer_email: 'sample@example.com', mine: false, status: 'confirmed',
    invited: false, attendees: [],
  });
  return {
    rooms,
    entries: [
      sample(1, '09:00', '10:30', '範例：部門週會', '範例同仁甲'),
      sample(3, '13:30', '16:00', '範例：教育訓練', '範例同仁乙'),
      { ...sample(9, '14:00', '17:00', '範例：活動彩排', '範例同仁甲'), invited: true, attendees: [ME.email] },
    ],
    keys: [], audit: [], reads: [],
    announcements: [{
      id: 'notice-1', title: '範例公告：歡迎試用新系統', body: '這是試用模式的範例公告，管理員可在管理中心修改。',
      image_urls: [], priority: 'normal', must_read: false, active: true, start_at: toIso(today, '00:00'), end_at: null,
    }],
    policy: '# 範例：會議室使用規則\n1. 使用完畢請恢復場地原狀。\n2. 鑰匙用完請立即歸還並登記。',
    contacts: [{ email: 'contact@example.com', full_name: '範例聯絡人', labels: ['範例群組'] }],
    users: [{ ...ME, active: true }, { id: 'u2', email: 'sample@example.com', full_name: '範例同仁甲', role: 'user', active: true }],
  };
}

/** 試用模式：規則與資料庫一致，但資料只存在這個瀏覽器。 */
export function createDemoApi(storage: Pick<Storage, 'getItem' | 'setItem'> | null): Api {
  let state: State = seed();
  try {
    const saved = storage?.getItem(STORAGE_KEY);
    if (saved) state = JSON.parse(saved) as State;
  } catch { /* 讀不到舊資料就從範例開始 */ }

  /** 先改副本，全部成功才寫回，與資料庫交易的行為一致。 */
  async function commit(change: (draft: State) => void): Promise<void> {
    const draft = structuredClone(state);
    change(draft);
    state = draft;
    try { storage?.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* 無法儲存時仍可在本頁使用 */ }
  }

  const fail = (code: string): never => { throw new Error(code); };
  const log = (draft: State, action: string, summary: string) =>
    draft.audit.unshift({ id: Date.now() + draft.audit.length, actor: ME.full_name, action, summary, created_at: new Date().toISOString() });
  const label = (draft: State, id: string) => {
    const room = draft.rooms.find((r) => r.id === id);
    return room ? `${room.building} ${room.name}` : '';
  };

  function place(draft: State, entry: Entry): void {
    const start = Date.parse(entry.start_at);
    const end = Date.parse(entry.end_at);
    if (!(end > start)) fail('occurrences_valid_period');
    const clash = draft.entries.some((e) => e.status === 'confirmed' && e.room_id === entry.room_id && e.id !== entry.id
      && Date.parse(e.start_at) < end && Date.parse(e.end_at) > start);
    if (clash) fail('no_room_time_overlap');
    draft.entries = draft.entries.filter((e) => e.id !== entry.id).concat(entry);
  }

  function placeMeeting(draft: State, id: string, bookingId: string, requestId: string | undefined, roomId: string, slot: Slot, d: BookingDetails): void {
    if (!draft.rooms.some((r) => r.id === roomId && r.active)) fail('ROOM_UNAVAILABLE');
    if (Date.parse(slot.end) <= Date.now()) fail('PAST_TIME');
    if (!d.title.trim()) fail('bookings_title_check');
    const base: Entry = {
      id, booking_id: bookingId, request_id: requestId, room_id: roomId, parent_id: null, kind: 'meeting',
      start_at: slot.start, end_at: slot.end, title: d.title.trim(), description: d.description.trim(),
      organizer_name: ME.full_name, organizer_email: ME.email, mine: true, status: 'confirmed',
      invited: false, attendees: cleanAttendees(d.attendees, ME.email),
    };
    place(draft, base);
    if (d.setup_minutes > 0) {
      place(draft, {
        ...base, id: crypto.randomUUID(), parent_id: id, kind: 'setup',
        start_at: new Date(Date.parse(slot.start) - d.setup_minutes * MINUTE).toISOString(), end_at: slot.start,
      });
    }
  }

  const own = (draft: State, id: string) =>
    draft.entries.find((e) => e.id === id && e.kind === 'meeting' && e.status === 'confirmed') ?? fail('NOT_FOUND');

  return {
    demo: true,
    me: async () => ME,
    signIn: async () => {},
    signOut: async () => {},
    rooms: async () => [...state.rooms].sort((a, b) => a.sort_order - b.sort_order),
    occurrences: async (from, to) => state.entries
      .filter((e) => e.status === 'confirmed' && Date.parse(e.start_at) < Date.parse(to) && Date.parse(e.end_at) > Date.parse(from))
      .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at)),
    myBookings: async () => state.entries.filter((e) => e.mine && e.kind === 'meeting').map((e): MyBooking => {
      const setup = state.entries.find((s) => s.parent_id === e.id && s.status === 'confirmed');
      return {
        id: e.id, booking_id: e.booking_id!, room_id: e.room_id, start_at: e.start_at, end_at: e.end_at, status: e.status,
        title: e.title!, description: e.description!,
        setup_minutes: setup ? (Date.parse(setup.end_at) - Date.parse(setup.start_at)) / MINUTE : 0,
        series_size: state.entries.filter((s) => s.booking_id === e.booking_id && s.kind === 'meeting').length,
        attendees: e.attendees,
      };
    }).sort((a, b) => Date.parse(b.start_at) - Date.parse(a.start_at)),
    people: async () => [
      ...state.users.filter((u) => u.active).map(({ email, full_name }) => ({
        email, full_name, labels: state.contacts.find((c) => c.email === email)?.labels ?? [],
      })),
      ...state.contacts.filter((c) => !state.users.some((u) => u.email === c.email)),
    ],
    records: async (from, to) => state.entries
      .filter((e) => e.kind === 'meeting' && Date.parse(e.start_at) >= Date.parse(from) && Date.parse(e.start_at) < Date.parse(to))
      .sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at))
      .map(({ id, room_id, start_at, end_at, status, title, organizer_name, organizer_email }) => ({
        id, room_id, start_at, end_at, status, title, organizer_name, organizer_email, domain: organizer_email?.split('@')[1] ?? '',
      })),
    announcements: async () => state.announcements
      .filter((a) => a.active && Date.parse(a.start_at) <= Date.now() && (!a.end_at || Date.parse(a.end_at) > Date.now()))
      .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || Date.parse(b.start_at) - Date.parse(a.start_at))
      .map((a) => ({ ...a, is_read: state.reads.includes(a.id) })),
    markRead: (ids) => commit((draft) => { draft.reads = [...new Set([...draft.reads, ...ids])]; }),
    policy: async () => state.policy,
    // 試用模式不會寄信
    mailing: async () => false,
    syncing: async () => false,
    mailStatus: async () => ({ connected: false, enabled: false, last_seen_at: null, mails: [] }),
    saveMail: async () => fail('MAIL_DEMO'),
    calendarStatus: async () => ({ enabled: false, last_seen_at: null, synced: 0, pending: 0, problems: [] }),
    saveCalendar: async () => fail('MAIL_DEMO'),
    allAnnouncements: async () => state.announcements,
    saveAnnouncement: (item) => commit((draft) => {
      if (item.end_at && Date.parse(item.end_at) <= Date.parse(item.start_at)) fail('announcements_valid_period');
      if (item.image_urls.some((url) => !url.startsWith('https://'))) fail('BAD_IMAGE_URL');
      const saved = { ...item, id: item.id ?? crypto.randomUUID() };
      draft.announcements = [saved, ...draft.announcements.filter((a) => a.id !== saved.id)];
      log(draft, 'announcement.save', item.title);
    }),
    deleteAnnouncement: (id) => commit((draft) => {
      const item = draft.announcements.find((a) => a.id === id) ?? fail('NOT_FOUND');
      draft.announcements = draft.announcements.filter((a) => a.id !== id);
      log(draft, 'announcement.delete', item.title);
    }),
    savePolicy: (body) => commit((draft) => { draft.policy = body; log(draft, 'page.save', '管理辦法'); }),
    importContacts: (contacts, replace) => commit((draft) => {
      const kept = replace ? [] : draft.contacts.filter((c) => !contacts.some((n) => n.email === c.email));
      draft.contacts = [...kept, ...contacts];
      log(draft, 'contacts.import', `${contacts.length} 筆`);
    }),
    createBooking: (requestId, roomId, details, slots) => commit((draft) => {
      if (draft.entries.some((e) => e.request_id === requestId)) return;
      const bookingId = crypto.randomUUID();
      for (const slot of slots) placeMeeting(draft, crypto.randomUUID(), bookingId, requestId, roomId, slot, details);
      log(draft, 'booking.create', `${label(draft, roomId)}，${slots.length} 場，首場 ${formatSlot(slots[0].start, slots[0].end)}`);
    }),
    updateOccurrence: (id, roomId, slot, details) => commit((draft) => {
      const entry = own(draft, id);
      if (Date.parse(entry.end_at) <= Date.now()) fail('PAST_TIME');
      draft.entries = draft.entries.filter((e) => e.parent_id !== id);
      placeMeeting(draft, id, entry.booking_id!, entry.request_id, roomId, slot, details);
      for (const e of draft.entries) {
        if (e.booking_id === entry.booking_id) {
          Object.assign(e, { title: details.title.trim(), description: details.description.trim(), attendees: cleanAttendees(details.attendees, ME.email) });
        }
      }
      log(draft, 'booking.update', `${label(draft, entry.room_id)} ${formatSlot(entry.start_at, entry.end_at)} 改為 ${label(draft, roomId)} ${formatSlot(slot.start, slot.end)}`);
    }),
    cancelOccurrence: (id, following) => commit((draft) => {
      const entry = own(draft, id);
      if (Date.parse(entry.end_at) <= Date.now()) fail('PAST_TIME');
      const hit = new Set(draft.entries.filter((e) => e.kind === 'meeting' && e.status === 'confirmed' && (e.id === id
        || (following && e.booking_id === entry.booking_id && Date.parse(e.start_at) >= Date.parse(entry.start_at)))).map((e) => e.id));
      for (const e of draft.entries) if (hit.has(e.id) || hit.has(e.parent_id ?? '')) e.status = 'cancelled';
      log(draft, 'booking.cancel', `${label(draft, entry.room_id)} ${formatSlot(entry.start_at, entry.end_at)}${hit.size > 1 ? ` 起共 ${hit.size} 場` : ''}`);
    }),
    releaseOccurrence: (id) => commit((draft) => {
      const entry = own(draft, id);
      const now = Date.now();
      if (!(Date.parse(entry.start_at) < now && now < Date.parse(entry.end_at))) fail('NOT_IN_USE');
      log(draft, 'booking.release', `${label(draft, entry.room_id)} ${formatSlot(entry.start_at, entry.end_at)} 提前結束`);
      entry.end_at = new Date(now).toISOString();
    }),
    keys: async () => state.keys,
    borrowKey: (roomId, note) => commit((draft) => {
      const open = draft.keys.find((k) => k.room_id === roomId && !k.returned_at);
      if (open?.mine) fail('KEY_ALREADY_YOURS');
      const now = new Date().toISOString();
      if (open) Object.assign(open, { returned_at: now, returned_how: 'handover' });
      draft.keys.unshift({
        id: crypto.randomUUID(), room_id: roomId, borrower_name: ME.full_name, borrower_email: ME.email,
        borrowed_at: now, returned_at: null, returned_how: null, note: note.trim(), mine: true,
      });
    }),
    returnKey: (id) => commit((draft) => {
      const loan = draft.keys.find((k) => k.id === id && !k.returned_at) ?? fail('NOT_FOUND');
      Object.assign(loan, { returned_at: new Date().toISOString(), returned_how: 'returned' });
    }),
    saveRoom: (room) => commit((draft) => {
      const saved: Room = { ...room, id: room.id ?? crypto.randomUUID() };
      draft.rooms = draft.rooms.filter((r) => r.id !== saved.id).concat(saved);
      log(draft, 'room.save', label(draft, saved.id));
    }),
    addBlackout: (roomId, slot, reason) => commit((draft) => {
      if (!reason.trim()) fail('REASON_REQUIRED');
      place(draft, {
        id: crypto.randomUUID(), booking_id: null, room_id: roomId, parent_id: null, kind: 'blackout',
        start_at: slot.start, end_at: slot.end, title: reason.trim(), description: null, organizer_name: null,
        organizer_email: null, mine: false, status: 'confirmed',
        invited: false, attendees: [],
      });
      log(draft, 'blackout.add', `${label(draft, roomId)} ${formatSlot(slot.start, slot.end)}`);
    }),
    removeBlackout: (id) => commit((draft) => {
      const entry = draft.entries.find((e) => e.id === id && e.kind === 'blackout') ?? fail('NOT_FOUND');
      entry.status = 'cancelled';
      log(draft, 'blackout.remove', `${label(draft, entry.room_id)} ${formatSlot(entry.start_at, entry.end_at)}`);
    }),
    users: async () => state.users,
    saveUser: (id, role, active) => commit((draft) => {
      if (id === ME.id) fail('CANNOT_CHANGE_SELF');
      const user = draft.users.find((u) => u.id === id) ?? fail('NOT_FOUND');
      Object.assign(user, { role, active });
      log(draft, 'user.save', user.email);
    }),
    audit: async () => state.audit,
  };
}
