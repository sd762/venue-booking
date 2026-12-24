import { useCallback, useEffect, useMemo, useState } from 'react';
import { explain } from './data/errors';
import type { Api, Me, Person, Room } from './data/types';
import { Admin } from './pages/Admin';
import { Board } from './pages/Board';
import { Finder } from './pages/Finder';
import { Keys } from './pages/Keys';
import { Mine } from './pages/Mine';
import { Wizard } from './pages/Wizard';
import { BookingDialog } from './ui/BookingDialog';
import { AppContext, type AppState } from './ui/context';
import { Icon, type IconName } from './ui/icons';
import { InviteDialog, type Invitation } from './ui/InviteDialog';
import { applyTheme, savedTheme, THEMES } from './ui/themes';
import type { BookingDraft } from './ui/useBookingForm';

const REFRESH_MS = 60_000;
/** 用 popover 顯示在最上層，才不會被開啟中的對話框蓋住 */
const openPopover = (el: HTMLElement | null) => { if (el && !el.matches(':popover-open')) el.showPopover(); };
const NAV: { path: string; label: string; icon: IconName }[] = [
  { path: '', label: '今日看板', icon: 'board' },
  { path: 'find', label: '找會議室', icon: 'find' },
  { path: 'book', label: '建立預約', icon: 'plus' },
  { path: 'mine', label: '我的預約', icon: 'calendar' },
  { path: 'keys', label: '鑰匙登記', icon: 'key' },
];
const readRoute = () => location.hash.replace(/^#\/?/, '');

export function App({ api }: { api: Api }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);
  const [route, setRoute] = useState(readRoute);
  const [booking, setBooking] = useState<BookingDraft | null>(null);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [theme, setTheme] = useState(savedTheme);
  const [narrow, setNarrow] = useState(false);
  const [projecting, setProjecting] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: 'ok' | 'error' } | null>(null);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const notify = useCallback((message: string, tone: 'ok' | 'error' = 'ok') => setToast({ message, tone }), []);

  useEffect(() => {
    api.me().then(setMe, (error) => { setMe(null); setProblem(explain(error)); });
  }, [api]);
  useEffect(() => {
    if (!me) return;
    api.rooms().then((list) => { setRooms(list); setProblem(''); }, (error) => setProblem(explain(error)));
    // 名單只用來挑選與顯示姓名，讀不到時仍可直接輸入信箱
    api.people().then(setPeople, () => {});
  }, [api, me, version]);
  useEffect(() => applyTheme(theme), [theme]);
  useEffect(() => { scrollTo(0, 0); setProjecting(false); }, [route]);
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
    () => (me && rooms ? { api, me, rooms, people, version, refresh, notify, book: setBooking, invite: setInvitation } : null),
    [api, me, rooms, people, version, refresh, notify],
  );

  if (me === null) {
    return (
      <main className="login">
        <div className="login-card">
          <span className="logo"><Icon name="calendar" size={24} /></span>
          <p className="eyebrow">SMART WORKPLACE</p>
          <h1>智慧空間預約</h1>
          <p>查看會議室空檔、預約場地、邀請與會人員。請用公司的 Google 帳號登入。</p>
          {problem && <p className="problem">{problem}</p>}
          <button type="button" className="primary" onClick={() => {
            api.signIn().catch((error) => setProblem(explain(error)));
          }}>使用 Google 登入</button>
          <a href="./privacy.html">隱私權說明</a>
        </div>
      </main>
    );
  }
  if (!state) return <main className="login"><div className="login-card"><p>{problem || '讀取中…'}</p>{problem && <button type="button" onClick={refresh}>再試一次</button>}</div></main>;

  const admin = state.me.role === 'admin';
  const item = ({ path, label, icon }: (typeof NAV)[number]) => (
    <a key={path} href={`#/${path}`} title={label} aria-current={route === path ? 'page' : undefined}><Icon name={icon} /><span>{label}</span></a>
  );
  return (
    <AppContext value={state}>
      <div className={`shell${narrow ? ' narrow' : ''}${projecting ? ' projecting' : ''}`}>
        <aside className="sidebar">
          <a className="brand" href="#/"><span className="logo"><Icon name="calendar" size={20} /></span><span><strong>HOK Rooms</strong><small>SMART WORKPLACE</small></span></a>
          <nav aria-label="主選單">
            <p>工作區</p>{NAV.map(item)}
            {admin && <><p>營運管理</p>{item({ path: 'admin', label: '管理中心', icon: 'admin' })}</>}
          </nav>
        </aside>
        <div className="page">
          <header className="topbar">
            <button type="button" className="icon toggle" aria-label="收合選單" aria-pressed={narrow} onClick={() => setNarrow(!narrow)}><Icon name="sidebar" /></button>
            <strong>智慧空間預約</strong>
            <button type="button" className="pill" onClick={() => { refresh(); notify('資料已更新'); }}><Icon name="refresh" size={16} /><span>更新資料</span></button>
            <label className="pill theme"><Icon name="palette" size={16} /><span>風格</span>
              <select aria-label="風格" value={theme} onChange={(e) => setTheme(e.target.value)}>
                {Object.entries(THEMES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select>
            </label>
            <div className="who">
              <span className="avatar" aria-hidden="true">{state.me.full_name.slice(-2)}</span>
              <span className="who-name"><b>{state.me.full_name}</b><small>{admin ? '系統管理員' : '同仁'}</small></span>
              {!api.demo && <button type="button" className="icon" aria-label="登出" title="登出" onClick={() => {
                void api.signOut().then(() => { setMe(null); setRooms(null); });
              }}><Icon name="logout" /></button>}
            </div>
          </header>
          {api.demo && <p className="demo">試用模式：資料只存在這個瀏覽器，其他人看不到，也不會真的占用場地。</p>}
          <main>
            {route === 'find' ? <Finder />
              : route === 'book' ? <Wizard />
                : route === 'mine' ? <Mine />
                  : route === 'keys' ? <Keys />
                    : route === 'admin' && admin ? <Admin />
                      : <Board projecting={projecting} onProject={setProjecting} />}
          </main>
        </div>
        <nav className="bottom-nav" aria-label="手機選單">{NAV.map(item)}{admin && item({ path: 'admin', label: '管理', icon: 'admin' })}</nav>
      </div>
      {booking && <BookingDialog draft={booking} onClose={() => setBooking(null)} />}
      {invitation && <InviteDialog invitation={invitation} onClose={() => setInvitation(null)} />}
      {toast && <div className={`toast ${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'} popover="manual" ref={openPopover}>{toast.message}</div>}
    </AppContext>
  );
}
