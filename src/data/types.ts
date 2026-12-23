export interface Me { id: string; email: string; full_name: string; role: 'user' | 'admin' }

export interface Room {
  id: string; name: string; building: string; floor: string; capacity: number; equipment: string[];
  color: string; requires_key: boolean; usage_note: string; sort_order: number; active: boolean;
}

export interface Occurrence {
  id: string; booking_id: string | null; room_id: string; parent_id: string | null;
  kind: 'meeting' | 'setup' | 'blackout'; start_at: string; end_at: string;
  /** null 代表不公開的預約 */
  title: string | null; description: string | null;
  organizer_name: string | null; organizer_email: string | null;
  is_private: boolean; mine: boolean;
}

export interface MyBooking {
  id: string; booking_id: string; room_id: string; start_at: string; end_at: string;
  status: 'confirmed' | 'cancelled'; title: string; description: string; is_private: boolean;
  setup_minutes: number; series_size: number;
}

export interface KeyLoan {
  id: string; room_id: string; borrower_name: string; borrower_email: string; borrowed_at: string;
  returned_at: string | null; returned_how: 'returned' | 'handover' | null; note: string; mine: boolean;
}

export interface UserRow { id: string; email: string; full_name: string; role: 'user' | 'admin'; active: boolean }
export interface AuditRow { id: number; actor: string; action: string; summary: string; created_at: string }

export interface Slot { start: string; end: string }
export interface BookingDetails { title: string; description: string; is_private: boolean; setup_minutes: number }

export interface Api {
  readonly demo: boolean;
  /** 尚未登入時回傳 null */
  me(): Promise<Me | null>;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  rooms(): Promise<Room[]>;
  occurrences(from: string, to: string): Promise<Occurrence[]>;
  myBookings(): Promise<MyBooking[]>;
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
  audit(): Promise<AuditRow[]>;
}
