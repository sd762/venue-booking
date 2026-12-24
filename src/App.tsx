import { useCallback, useEffect, useMemo, useState } from 'react';
import { explain } from './data/errors';
import type { Api, Me, Room } from './data/types';
import { Admin } from './pages/Admin';
import { Keys } from './pages/Keys';
import { Mine } from './pages/Mine';
import { Schedule } from './pages/Schedule';
import { BookingDialog, type BookingDraft } from './ui/BookingDialog';
import { AppContext, type AppState } from './ui/context';

const REFRESH_MS = 60_000;
/** 用 popover 顯示在最上層，才不會被開啟中的對話框蓋住 */
const openPopover = (el: HTMLElement | null) => { if (el && !el.matches(':popover-open')) el.showPopover(); };
const readRoute = () => location.hash.replace(/^#\/?/, '');

export function App({ api }: { api: Api }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);
  const [route, setRoute] = useState(readRoute);
  const [booking, setBooking] = useState<BookingDraft | null>(null);
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const notify = useCallback((message: string, tone: 'ok' | 'error' = 'ok') => setToast({ message, tone }), []);

  useEffect(() => {
    api.me().then(setMe, (error) => { setMe(null); setProblem(explain(error)); });
  }, [api]);
  useEffect(() => {
    if (!me) return;
    api.rooms().then((list) => { setRooms(list); setProblem(''); }, (error) => setProblem(explain(error)));
  }, [api, me, version]);
  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    const onVisible = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(onVisible, REFRESH_MS);
    addEventListener('hashchange', onHash);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      removeEventListener('hashchange', onHash);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.tone === 'error' ? 7000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const state = useMemo<AppState | null>(
    () => (me && rooms ? { api, me, rooms, version, refresh, notify } : null),
    [api, me, rooms, version, refresh, notify],
  );

  if (me === null) {
    return (
      <main className="login">
        <h1>場地預約</h1>
        <p>查看公司場地的空檔、預約場地，以及登記鑰匙。請用公司的 Google 帳號登入。</p>
        {problem && <p className="problem">{problem}</p>}
        <button type="button" className="primary" onClick={() => {
          api.signIn().catch((error) => setProblem(explain(error)));
        }}>使用 Google 登入</button>
        <a href="./privacy.html">隱私權說明</a>
      </main>
    );
  }
  if (!state) return <main className="login"><p>{problem || '讀取中…'}</p>{problem && <button type="button" onClick={refresh}>再試一次</button>}</main>;

  const links = [['', '場地時段'], ['mine', '我的預約'], ['keys', '鑰匙'], ...(state.me.role === 'admin' ? [['admin', '管理']] : [])];
  return (
    <AppContext value={state}>
      <header className="top">
        <strong>場地預約</strong>
        <nav aria-label="主選單">
          {links.map(([path, label]) => <a key={path} href={`#/${path}`} aria-current={route === path ? 'page' : undefined}>{label}</a>)}
        </nav>
        <span className="who">{state.me.full_name}{!api.demo && <button type="button" onClick={() => {
          void api.signOut().then(() => { setMe(null); setRooms(null); });
        }}>登出</button>}</span>
      </header>
      {api.demo && <p className="demo">試用模式：資料只存在這個瀏覽器，其他人看不到，也不會真的占用場地。</p>}
      <main>
        {route === 'mine' ? <Mine onBook={setBooking} />
          : route === 'keys' ? <Keys />
            : route === 'admin' && state.me.role === 'admin' ? <Admin />
              : <Schedule onBook={setBooking} />}
      </main>
      {booking && <BookingDialog draft={booking} onClose={() => setBooking(null)} />}
      {toast && <div className={`toast ${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'} popover="manual" ref={openPopover}>{toast.message}</div>}
    </AppContext>
  );
}
