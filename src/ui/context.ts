import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { explain } from '../data/errors';
import type { Api, Me, Person, Room } from '../data/types';
import type { Invitation } from './InviteDialog';
import type { BookingDraft } from './useBookingForm';

export interface AppState {
  api: Api; me: Me; rooms: Room[]; people: Person[];
  /** 系統會自動寄出通知信 */
  mailing: boolean;
  /** 預約會自動出現在預約人與與會者的 Google 日曆 */
  syncing: boolean;
  /** 資料有異動時遞增，各頁據此重新讀取 */
  version: number;
  refresh(): void;
  /** 開啟快速預約或修改視窗 */
  book(draft: BookingDraft): void;
  /** 請使用者自己寄出邀請 */
  invite(invitation: Invitation): void;
  notify(message: string, tone?: 'ok' | 'error'): void;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const value = useContext(AppContext);
  if (!value) throw new Error('AppContext is missing');
  return value;
}

/** 排序用的樓層數字，地下樓層為負 */
export const floorNumber = (floor: string) => (/^(B|地下)/i.test(floor) ? -1 : 1) * Number(/\d+/.exec(floor)?.[0] ?? 0);
export const roomLabel = (room: Room) => `${room.building}－${room.name}`;
export const roomName = (rooms: Room[], id: string) => {
  const room = rooms.find((r) => r.id === id);
  return room ? roomLabel(room) : '已停用的場地';
};

/** 讀取資料；參數或版本改變時重讀，只採用最後一次請求的結果。 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): { data: T | null; error: string } {
  const { version } = useApp();
  const [state, setState] = useState<{ data: T | null; error: string }>({ data: null, error: '' });
  const latest = useRef(0);
  useEffect(() => {
    const ticket = ++latest.current;
    load().then(
      (data) => { if (ticket === latest.current) setState({ data, error: '' }); },
      (error) => { if (ticket === latest.current) setState((s) => ({ ...s, error: explain(error) })); },
    );
    return () => { latest.current += 1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return state;
}

/** 執行會改變資料的操作：防止連按，完成後提示並重新讀取。 */
export function useAction() {
  const { refresh, notify } = useApp();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<void>, done: string): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await work();
      notify(done);
      return true;
    } catch (error) {
      notify(explain(error), 'error');
      return false;
    } finally {
      running.current = false;
      setBusy(false);
      refresh();
    }
  }, [notify, refresh]);
  return { busy, run };
}

/** 目前時間，每 30 秒更新 */
export function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
