import { useCallback, useEffect, useMemo, useState } from 'react';
import { explain } from './data/errors';
import type { Announcement, Api, Me, Person, Room } from './data/types';
import { Admin } from './pages/Admin';
import { Analytics } from './pages/Analytics';
import { Board } from './pages/Board';
import { Finder } from './pages/Finder';
import { FloorMap } from './pages/FloorMap';
import { Guide } from './pages/Guide';
import { Keys } from './pages/Keys';
import { Login } from './pages/Login';
import { Mine } from './pages/Mine';
import { Wizard } from './pages/Wizard';
import { Appearance, type Look } from './ui/Appearance';
import { BookingDialog } from './ui/BookingDialog';
import { AppContext, type AppState } from './ui/context';
import { Icon, Logo, type IconName } from './ui/icons';
import { InviteDialog, type Invitation } from './ui/InviteDialog';
import { MustRead, NoticeList, PolicyDialog } from './ui/Notices';
import { Dialog } from './ui/Dialog';
import { THEMES, usePref } from './ui/prefs';
import { Tour } from './ui/Tour';
import type { BookingDraft } from './ui/useBookingForm';

const REFRESH_MS = 60_000;
/** 用 popover 顯示在最上層，才不會被開啟中的對話框蓋住 */
const openPopover = (el: HTMLElement | null) => { if (el && !el.matches(':popover-open')) el.showPopover(); };
const NAV: { path: string; label: string; icon: IconName }[] = [
  { path: '', label: '今日看板', icon: 'board' },
  { path: 'find', label: '找會議室', icon: 'find' },
  { path: 'book', label: '建立預約', icon: 'plus' },
  { path: 'mine', label: '我的預約', icon: 'calendar' },
  { path: 'analytics', label: '空間分析', icon: 'chart' },
  { path: 'map', label: '樓層地圖', icon: 'map' },
  { path: 'keys', label: '鑰匙登記', icon: 'key' },
];
const SHORTCUTS: Record<string, string> = { h: '', o: 'find', b: 'book', m: 'mine', w: 'analytics' };
const readRoute = () => location.hash.replace(/^#\/?/, '');
const isLook = (v: Look) => Boolean(v && typeof v === 'object');

const DEFAULT_LOOK: Look = { theme: 'wood', size: 'normal', density: 'normal' };

export function App({ api }: { api: Api }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [problem, setProblem] = useState('');
  const [version, setVersion] = useState(0);
  const [route, setRoute] = useState(readRoute);
  const [booking, setBooking] = useState<BookingDraft | null>(null);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [mailing, setMailing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [notices, setNotices] = useState<Announcement[]>([]);
  const [panel, setPanel] = useState<'notices' | 'policy' | 'look' | 'more' | 'tour' | null>(null);
  const [saved, setLook] = usePref<Look>('look', DEFAULT_LOOK, isLook);
  // 以前存的風格若已不存在就用預設，字級與密度照舊
  const look = useMemo<Look>(() => ({ ...DEFAULT_LOOK, ...saved, theme: saved.theme in THEMES ? saved.theme : DEFAULT_LOOK.theme }), [saved]);
  const [narrow, setNarrow] = usePref('narrow', false);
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
    api.mailing().then(setMailing, () => setMailing(false));
    api.syncing().then(setSyncing, () => setSyncing(false));
    api.announcements().then(setNotices, () => {});
  }, [api, me, version]);
  useEffect(() => { Object.assign(document.documentElement.dataset, look); }, [look]);
  useEffect(() => {
    let goAt = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!me || e.ctrlKey || e.metaKey || e.altKey || el.closest('input, textarea, select, dialog, .tour')) return;
      const key = e.key.toLowerCase();
      if (key === '?') location.hash = '#/guide';
      else if (key === 't') {
        const names = Object.keys(THEMES);
        setLook({ ...look, theme: names[(names.indexOf(look.theme) + 1) % names.length] });
      } else if (Date.now() - goAt < 1200 && key in SHORTCUTS) location.hash = `#/${SHORTCUTS[key]}`;
      goAt = key === 'g' ? Date.now() : 0;
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [me, look, setLook]);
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
    () => (me && rooms ? { api, me, rooms, people, mailing, syncing, version, refresh, notify, book: setBooking, invite: setInvitation } : null),
    [api, me, rooms, people, mailing, syncing, version, refresh, notify],
  );

  if (me === null) {
    return <Login problem={problem} onSignIn={() => api.signIn().catch((error) => setProblem(explain(error)))} />;
  }
  if (!state) return <main className="loading"><div className="login-card"><p>{problem || '讀取中…'}</p>{problem && <button type="button" onClick={refresh}>再試一次</button>}</div></main>;

  const admin = state.me.role === 'admin';
  const unread = notices.filter((a) => !a.is_read);
  const must = unread.filter((a) => a.must_read);
  const idle = !booking && !invitation && !panel && !projecting;
  const closePanel = () => setPanel(null);
  const item = ({ path, label, icon }: (typeof NAV)[number]) => (
    <a key={path} href={`#/${path}`} title={label} aria-current={route === path ? 'page' : undefined}><Icon name={icon} /><span>{label}</span></a>
  );
  return (
    <AppContext value={state}>
      <div className={`shell${narrow ? ' narrow' : ''}${projecting ? ' projecting' : ''}`}>
        <aside className="sidebar"><div>
          <a className="brand" href="#/"><Logo /><span><strong>HOK Rooms</strong><small>智慧空間預約</small></span></a>
          <nav aria-label="主選單">
            {NAV.map(item)}
            {admin && <><hr />{item({ path: 'admin', label: '管理中心', icon: 'admin' })}</>}
          </nav>
        </div></aside>
        <div className="page">
          <header className="topbar">
            <button type="button" className="icon toggle" aria-label="收合選單" aria-pressed={narrow} onClick={() => setNarrow(!narrow)}><Icon name="sidebar" /></button>
            <a className="topbar-brand" href="#/"><Logo size={28} />HOK Rooms</a>
            <button type="button" className="pill" aria-label="更新資料" onClick={() => { refresh(); notify('資料已更新'); }}><Icon name="refresh" size={16} /><span>更新資料</span></button>
            <button type="button" className="pill" aria-label={`公告${unread.length ? `，${unread.length} 則未讀` : ''}`} onClick={() => setPanel('notices')}>
              <Icon name="bell" size={16} /><span>公告</span>{unread.length > 0 && <b className={`badge${unread.some((a) => a.priority === 'urgent') ? ' urgent' : ''}`}>{unread.length}</b>}
            </button>
            <button type="button" className="pill desktop" onClick={() => setPanel('policy')}><Icon name="policy" size={16} /><span>管理辦法</span></button>
            <a className="button pill desktop" href="#/guide"><Icon name="help" size={16} /><span>說明書</span></a>
            <button type="button" className="pill" aria-label="顯示設定" onClick={() => setPanel('look')}><Icon name="palette" size={16} /><span>顯示</span></button>
            <div className="who">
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
                  : route === 'analytics' ? <Analytics />
                  : route === 'map' ? <FloorMap />
                  : route === 'guide' ? <Guide onTour={() => setPanel('tour')} />
                    : route === 'admin' && admin ? <Admin />
                      : <Board projecting={projecting} onProject={setProjecting} />}
          </main>
        </div>
        <nav className="bottom-nav" aria-label="手機選單">{NAV.slice(0, 4).map(item)}
          <button type="button" className={NAV.slice(0, 4).some((n) => n.path === route) ? '' : 'on'} onClick={() => setPanel('more')}><Icon name="more" /><span>更多</span></button>
        </nav>
      </div>
      {booking && <BookingDialog draft={booking} onClose={() => setBooking(null)} />}
      {invitation && <InviteDialog invitation={invitation} onClose={() => setInvitation(null)} />}
      {panel === 'notices' && <NoticeList items={notices} onClose={closePanel} />}
      {panel === 'policy' && <PolicyDialog onClose={closePanel} />}
      {panel === 'look' && <Appearance look={look} onChange={(patch) => setLook({ ...look, ...patch })} onClose={closePanel} />}
      {panel === 'tour' && <Tour onClose={closePanel} />}
      {panel === 'more' && (
        <Dialog title="更多功能" onClose={closePanel}>
          <nav className="dialog-body more" aria-label="更多功能" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) closePanel(); }}>
            {NAV.slice(4).map(item)}
            {admin && item({ path: 'admin', label: '管理中心', icon: 'admin' })}
            <button type="button" onClick={() => setPanel('policy')}><Icon name="policy" /><span>管理辦法</span></button>
            {item({ path: 'guide', label: '說明書', icon: 'help' })}
          </nav>
        </Dialog>
      )}
      {idle && must.length > 0 && <MustRead key={must[0].id} item={must[0]} left={must.length} />}
      {toast && <div className={`toast ${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'} popover="manual" ref={openPopover}>{toast.message}</div>}
    </AppContext>
  );
}
