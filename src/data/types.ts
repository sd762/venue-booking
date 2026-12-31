export interface Me { id: string; email: string; full_name: string; role: 'user' | 'admin' }

export interface Room {
  id: string; name: string; building: string; floor: string; capacity: number; equipment: string[];
  color: string; requires_key: boolean; usage_note: string; sort_order: number; active: boolean;
}

export interface Occurrence {
  id: string; booking_id: string | null; room_id: string; parent_id: string | null;
  kind: 'meeting' | 'setup' | 'blackout'; start_at: string; end_at: string;
  title: string | null; description: string | null;
  organizer_name: string | null; organizer_email: string | null;
  mine: boolean;
  /** 目前使用者在受邀名單內 */
  invited: boolean;
  /** 受邀者信箱 */
  attendees: string[];
}

export interface MyBooking {
  id: string; booking_id: string; room_id: string; start_at: string; end_at: string;
  status: 'confirmed' | 'cancelled'; title: string; description: string;
  setup_minutes: number; series_size: number; attendees: string[];
}

export interface KeyLoan {
  id: string; room_id: string; borrower_name: string; borrower_email: string; borrowed_at: string;
  returned_at: string | null; returned_how: 'returned' | 'handover' | null; note: string; mine: boolean;
}

export interface Person { email: string; full_name: string; labels: string[] }
export type Priority = 'normal' | 'warning' | 'urgent';
export interface AnnouncementRow {
  id: string; title: string; body: string; image_urls: string[]; priority: Priority;
  must_read: boolean; active: boolean; start_at: string; end_at: string | null;
}
export interface Announcement extends Omit<AnnouncementRow, 'active'> { is_read: boolean }
/** 會議紀錄，包含已取消 */
export interface BookingRecord {
  id: string; room_id: string; start_at: string; end_at: string; status: 'confirmed' | 'cancelled';
  title: string | null; organizer_name: string | null; organizer_email: string | null;
  domain: string;
}
export interface UserRow { id: string; email: string; full_name: string; role: 'user' | 'admin'; active: boolean }
export interface AuditRow { id: number; actor: string; action: string; summary: string; created_at: string }

export interface Slot { start: string; end: string }
export interface BookingDetails { title: string; description: string; setup_minutes: number; attendees: string[] }

export interface Api {
  readonly demo: boolean;
  /** 尚未登入時回傳 null */
  me(): Promise<Me | null>;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  rooms(): Promise<Room[]>;
  occurrences(from: string, to: string): Promise<Occurrence[]>;
  myBookings(): Promise<MyBooking[]>;
  /** 邀請時可以挑選的同仁 */
  people(): Promise<Person[]>;
  /** 起始時間落在區間內的會議，包含已取消 */
  records(from: string, to: string): Promise<BookingRecord[]>;
  announcements(): Promise<Announcement[]>;
  markRead(ids: string[]): Promise<void>;
  policy(): Promise<string>;
  /** 自動通知信是否正常運作 */
  mailing(): Promise<boolean>;
  /** 自動同步 Google 日曆是否正常運作 */
  syncing(): Promise<boolean>;
  createBooking(requestId: string, roomId: string, details: BookingDetails, slots: Slot[]): Promise<void>;
  updateOccurrence(id: string, roomId: string, slot: Slot, details: BookingDetails): Promise<void>;
  cancelOccurrence(id: string, following: boolean): Promise<void>;
  releaseOccurrence(id: string): Promise<void>;
  keys(): Promise<KeyLoan[]>;
  borrowKey(roomId: string, note: string): Promise<void>;
  returnKey(id: string): Promise<void>;
  saveRoom(room: Omit<Room, 'id'> & { id?: string }): Promise<void>;
  addBlackout(roomId: string, slot: Slot, reason: string): Promise<void>;
  removeBlackout(id: string): Promise<void>;
  users(): Promise<UserRow[]>;
  saveUser(id: string, role: 'user' | 'admin', active: boolean): Promise<void>;
  allAnnouncements(): Promise<AnnouncementRow[]>;
  saveAnnouncement(item: Omit<AnnouncementRow, 'id'> & { id?: string }): Promise<void>;
  deleteAnnouncement(id: string): Promise<void>;
  savePolicy(body: string): Promise<void>;
  importContacts(contacts: Person[], replace: boolean): Promise<void>;
  audit(): Promise<AuditRow[]>;
  mailStatus(): Promise<MailStatus>;
  /** keyHash 留空時沿用原本的驗證碼 */
  saveMail(keyHash: string, enabled: boolean): Promise<void>;
  calendarStatus(): Promise<CalendarStatus>;
  saveCalendar(enabled: boolean): Promise<void>;
}

export interface CalendarStatus {
  enabled: boolean; last_seen_at: string | null; synced: number; pending: number;
  problems: { id: string; title: string; start_at: string | null; end_at: string | null; error: string }[];
}

export interface MailStatus {
  connected: boolean; enabled: boolean; last_seen_at: string | null;
  mails: {
    id: number; kind: 'created' | 'updated' | 'cancelled' | 'removed'; title: string; organizer: string; attendees: number;
    created_at: string; sent_at: string | null; error: string; failed: boolean;
  }[];
}
