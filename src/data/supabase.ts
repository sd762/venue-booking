import { createClient } from '@supabase/supabase-js';
import { hasCode } from './errors';
import type { Announcement, AnnouncementRow, Api, AuditRow, BookingRecord, CalendarStatus, KeyLoan, Me, MyBooking, Occurrence, Person, Room, UserRow, MailStatus } from './types';

export function createSupabaseApi(url: string, key: string): Api {
  const client = createClient(url, key, { auth: { flowType: 'pkce' } });

  async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error(error.message);
    return data as T;
  }

  // 資料庫一次最多回傳 1000 筆，資料多時分頁讀完
  async function callAll<T>(name: string, args: Record<string, unknown>): Promise<T[]> {
    const size = 1000;
    const rows: T[] = [];
    for (;;) {
      const { data, error } = await client.rpc(name, args).order('start_at').order('id').range(rows.length, rows.length + size - 1);
      if (error) throw new Error(error.message);
      const page = data as T[];
      rows.push(...page);
      if (page.length < size) return rows;
    }
  }

  return {
    demo: false,
    async me() {
      const { data } = await client.auth.getSession();
      if (!data.session) return null;
      try {
        return (await call<Me[]>('app_me'))[0] ?? null;
      } catch (error) {
        // 登入了不允許的帳號：清掉登入狀態，讓使用者可以換帳號
        if (hasCode(error, 'DOMAIN_NOT_ALLOWED')) await client.auth.signOut();
        throw error;
      }
    },
    async signIn() {
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } },
      });
      if (error) throw error;
    },
    async signOut() { await client.auth.signOut(); },
    rooms: () => call<Room[]>('list_rooms'),
    occurrences: (from, to) => callAll<Occurrence>('list_occurrences', { p_from: from, p_to: to }),
    myBookings: () => call<MyBooking[]>('list_my_bookings'),
    people: () => call<Person[]>('list_contacts'),
    records: (from, to) => callAll<BookingRecord>('list_records', { p_from: from, p_to: to }),
    announcements: () => call<Announcement[]>('list_announcements'),
    markRead: (ids) => call('mark_announcements_read', { p_ids: ids }),
    policy: () => call<string>('get_page', { p_key: 'policy' }),
    mailing: () => call<boolean>('mail_active'),
    syncing: () => call<boolean>('calendar_active'),
    mailStatus: () => call<MailStatus>('admin_mail_status'),
    saveMail: (keyHash, enabled) => call('admin_save_mail', { p_key_hash: keyHash, p_enabled: enabled }),
    calendarStatus: () => call<CalendarStatus>('admin_calendar_status'),
    saveCalendar: (enabled) => call('admin_save_calendar', { p_enabled: enabled }),
    allAnnouncements: () => call<AnnouncementRow[]>('admin_list_announcements'),
    saveAnnouncement: (item) => call('admin_save_announcement', { p_item: item }),
    deleteAnnouncement: (id) => call('admin_delete_announcement', { p_id: id }),
    savePolicy: (body) => call('admin_save_page', { p_key: 'policy', p_body: body }),
    importContacts: (contacts, replace) => call('admin_import_contacts', { p_contacts: contacts, p_replace: replace }),
    createBooking: (requestId, roomId, d, slots) => call('create_booking', {
      p_request_id: requestId, p_room_id: roomId, p_title: d.title, p_description: d.description,
      p_is_private: false, p_setup_minutes: d.setup_minutes, p_slots: slots, p_attendees: d.attendees,
    }),
    updateOccurrence: (id, roomId, slot, d) => call('update_occurrence', {
      p_id: id, p_room_id: roomId, p_start: slot.start, p_end: slot.end, p_title: d.title,
      p_description: d.description, p_is_private: false, p_setup_minutes: d.setup_minutes,
      p_attendees: d.attendees,
    }),
    cancelOccurrence: (id, following) => call('cancel_occurrence', { p_id: id, p_following: following }),
    releaseOccurrence: (id) => call('release_occurrence', { p_id: id }),
    keys: () => call<KeyLoan[]>('list_keys', { p_limit: 200 }),
    borrowKey: (roomId, note) => call('borrow_key', { p_room_id: roomId, p_note: note }),
    returnKey: (id) => call('return_key', { p_id: id }),
    saveRoom: (room) => call('admin_save_room', { p_room: room }),
    addBlackout: (roomId, slot, reason) => call('admin_add_blackout', {
      p_room_id: roomId, p_start: slot.start, p_end: slot.end, p_reason: reason,
    }),
    removeBlackout: (id) => call('admin_remove_blackout', { p_id: id }),
    users: () => call<UserRow[]>('admin_list_users'),
    saveUser: (id, role, active) => call('admin_save_user', { p_id: id, p_role: role, p_active: active }),
    audit: () => call<AuditRow[]>('admin_list_audit'),
  };
}
