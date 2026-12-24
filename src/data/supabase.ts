import { createClient } from '@supabase/supabase-js';
import { hasCode } from './errors';
import type { Api, AuditRow, KeyLoan, Me, MyBooking, Occurrence, Person, Room, UserRow } from './types';

export function createSupabaseApi(url: string, key: string): Api {
  const client = createClient(url, key, { auth: { flowType: 'pkce' } });

  async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error(error.message);
    return data as T;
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
    occurrences: (from, to) => call<Occurrence[]>('list_occurrences', { p_from: from, p_to: to }),
    myBookings: () => call<MyBooking[]>('list_my_bookings'),
    people: () => call<Person[]>('list_people'),
    createBooking: (requestId, roomId, d, slots) => call('create_booking', {
      p_request_id: requestId, p_room_id: roomId, p_title: d.title, p_description: d.description,
      p_is_private: d.is_private, p_setup_minutes: d.setup_minutes, p_slots: slots, p_attendees: d.attendees,
    }),
    updateOccurrence: (id, roomId, slot, d) => call('update_occurrence', {
      p_id: id, p_room_id: roomId, p_start: slot.start, p_end: slot.end, p_title: d.title,
      p_description: d.description, p_is_private: d.is_private, p_setup_minutes: d.setup_minutes,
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
