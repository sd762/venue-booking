import { useState, type CSSProperties } from 'react';
import { addDays, dateOf, formatMoment, formatSlot, toIso } from '../data/time';
import type { Room } from '../data/types';
import { PageHead } from '../ui/PageHead';
import { roomLabel, roomName, useAction, useApp, useLoad } from '../ui/context';
import { Dialog } from '../ui/Dialog';

const TABS = { rooms: '場地', blackouts: '停用時段', bookings: '所有預約', users: '使用者', audit: '操作紀錄' };

export function Admin() {
  const [tab, setTab] = useState<keyof typeof TABS>('rooms');
  return (
    <section>
      <PageHead eyebrow="ADMIN CENTER" title="管理中心" />
      <div className="tabs" role="tablist">
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{TABS[key]}</button>
        ))}
      </div>
      {tab === 'rooms' && <Rooms />}
      {tab === 'blackouts' && <Blackouts />}
      {tab === 'bookings' && <Bookings />}
      {tab === 'users' && <Users />}
      {tab === 'audit' && <Audit />}
    </section>
  );
}

type RoomForm = Omit<Room, 'id'> & { id?: string };

function Rooms() {
  const { rooms } = useApp();
  const [editing, setEditing] = useState<RoomForm | null>(null);
  return (
    <>
      <div className="section-head">
        <h2>{rooms.length} 個場地</h2>
        <button type="button" className="primary" onClick={() => setEditing({
          name: '', building: rooms[0]?.building ?? '', floor: '', capacity: 10, equipment: [], color: '#1f7a5c',
          requires_key: true, usage_note: '', sort_order: Math.max(0, ...rooms.map((r) => r.sort_order)) + 1, active: true,
        })}>新增場地</button>
      </div>
      <ul className="list">
        {rooms.map((r) => (
          <li key={r.id} style={{ '--room': r.color } as CSSProperties}>
            <i className="bar" />
            <div className="grow">
              <h2>{roomLabel(r)}{!r.active && <span className="tag">已停用</span>}</h2>
              <p>{r.floor}，{r.capacity} 人{r.equipment.length > 0 && `，${r.equipment.join('、')}`}</p>
            </div>
            <div className="actions"><button type="button" onClick={() => setEditing(r)}>編輯</button></div>
          </li>
        ))}
      </ul>
      {editing && <RoomDialog initial={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function RoomDialog({ initial, onClose }: { initial: RoomForm; onClose(): void }) {
  const { api } = useApp();
  const { busy, run } = useAction();
  const [room, setRoom] = useState(initial);
  const [equipment, setEquipment] = useState(initial.equipment.join('、'));
  const set = (patch: Partial<RoomForm>) => setRoom((r) => ({ ...r, ...patch }));
  return (
    <Dialog title={initial.id ? '編輯場地' : '新增場地'} onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        const list = equipment.split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
        void run(() => api.saveRoom({ ...room, equipment: list }), '場地已儲存').then((ok) => ok && onClose());
      }}>
        <div className="dialog-body form">
          <label>館別<input required value={room.building} onChange={(e) => set({ building: e.target.value })} /></label>
          <label>名稱<input required value={room.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label>樓層<input required value={room.floor} onChange={(e) => set({ floor: e.target.value })} /></label>
          <label>可容納人數<input type="number" required min={1} value={room.capacity} onChange={(e) => set({ capacity: Number(e.target.value) })} /></label>
          <label className="wide">設備（用頓號分開）<input value={equipment} onChange={(e) => setEquipment(e.target.value)} /></label>
          <label className="wide">使用須知（預約時顯示）<textarea rows={2} value={room.usage_note} onChange={(e) => set({ usage_note: e.target.value })} /></label>
          <label>代表色<input type="color" value={room.color} onChange={(e) => set({ color: e.target.value })} /></label>
          <label>排列順序<input type="number" value={room.sort_order} onChange={(e) => set({ sort_order: Number(e.target.value) })} /></label>
          <label className="check"><input type="checkbox" checked={room.requires_key} onChange={(e) => set({ requires_key: e.target.checked })} />需要鑰匙</label>
          <label className="check"><input type="checkbox" checked={room.active} onChange={(e) => set({ active: e.target.checked })} />開放預約</label>
        </div>
        <footer className="dialog-foot">
          <button type="button" onClick={onClose}>取消</button>
          <button type="submit" className="primary" disabled={busy}>儲存</button>
        </footer>
      </form>
    </Dialog>
  );
}

const upcomingRange = () => {
  const today = dateOf(Date.now());
  return [toIso(today, '00:00'), toIso(addDays(today, 730), '00:00')] as const;
};

function Blackouts() {
  const { api, rooms } = useApp();
  const { busy, run } = useAction();
  const today = dateOf(Date.now());
  const [form, setForm] = useState({ roomId: rooms[0]?.id ?? '', fromDate: today, from: '08:00', toDate: today, to: '18:00', reason: '' });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const { data, error } = useLoad(async () => (await api.occurrences(...upcomingRange())).filter((o) => o.kind === 'blackout'), []);
  return (
    <>
      <form className="panel form" onSubmit={(e) => {
        e.preventDefault();
        void run(() => api.addBlackout(form.roomId, { start: toIso(form.fromDate, form.from), end: toIso(form.toDate, form.to) }, form.reason), '已設定停用時段')
          .then((ok) => ok && set({ reason: '' }));
      }}>
        <label>場地
          <select value={form.roomId} onChange={(e) => set({ roomId: e.target.value })}>
            {rooms.map((r) => <option key={r.id} value={r.id}>{roomLabel(r)}</option>)}
          </select>
        </label>
        <label>原因<input required value={form.reason} placeholder="例如：冷氣維修" onChange={(e) => set({ reason: e.target.value })} /></label>
        <label>開始日期<input type="date" required value={form.fromDate} onChange={(e) => set({ fromDate: e.target.value })} /></label>
        <label>開始時間<input type="time" required value={form.from} onChange={(e) => set({ from: e.target.value })} /></label>
        <label>結束日期<input type="date" required value={form.toDate} onChange={(e) => set({ toDate: e.target.value })} /></label>
        <label>結束時間<input type="time" required value={form.to} onChange={(e) => set({ to: e.target.value })} /></label>
        <p className="hint">這段時間若已有預約，需先請預約人改時間或由您取消。</p>
        <button type="submit" className="primary" disabled={busy}>停用這段時間</button>
      </form>
      {error && <p className="problem">{error}</p>}
      {data?.length === 0 && <p className="empty">目前沒有停用時段。</p>}
      <ul className="list">
        {data?.map((o) => (
          <li key={o.id}>
            <div className="grow"><h2>{roomName(rooms, o.room_id)}</h2><p>{formatSlot(o.start_at, o.end_at)}　{o.title}</p></div>
            <div className="actions"><button type="button" disabled={busy} onClick={() => void run(() => api.removeBlackout(o.id), '場地已恢復開放')}>恢復開放</button></div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Bookings() {
  const { api, rooms } = useApp();
  const { busy, run } = useAction();
  const [confirming, setConfirming] = useState('');
  const { data, error } = useLoad(async () => (await api.occurrences(...upcomingRange())).filter((o) => o.kind === 'meeting' && Date.parse(o.end_at) > Date.now()), []);
  return (
    <>
      {error && <p className="problem">{error}</p>}
      {data?.length === 0 && <p className="empty">今天起沒有預約。</p>}
      <ul className="list">
        {data?.map((o) => (
          <li key={o.id}>
            <div className="grow">
              <h2>{o.title}{o.is_private && <span className="tag">不公開</span>}</h2>
              <p>{formatSlot(o.start_at, o.end_at)}　{roomName(rooms, o.room_id)}　{o.organizer_name}（{o.organizer_email}）</p>
            </div>
            <div className="actions">
              {confirming === o.id ? (
                <>
                  <button type="button" onClick={() => setConfirming('')}>返回</button>
                  <button type="button" className="danger" disabled={busy} onClick={() => void run(() => api.cancelOccurrence(o.id, false), '預約已取消')}>確定取消這場</button>
                </>
              ) : <button type="button" className="danger-text" onClick={() => setConfirming(o.id)}>取消</button>}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function Users() {
  const { api, me } = useApp();
  const { busy, run } = useAction();
  const { data, error } = useLoad(() => api.users(), []);
  return (
    <>
      {error && <p className="problem">{error}</p>}
      <p className="hint">同仁第一次登入後會出現在這裡。</p>
      <ul className="list">
        {data?.map((u) => (
          <li key={u.id}>
            <div className="grow">
              <h2>{u.full_name}{u.role === 'admin' && <span className="tag">管理員</span>}{!u.active && <span className="tag">已停用</span>}</h2>
              <p>{u.email}</p>
            </div>
            {u.id !== me.id && (
              <div className="actions">
                <button type="button" disabled={busy} onClick={() => void run(() => api.saveUser(u.id, u.role === 'admin' ? 'user' : 'admin', u.active), '權限已更新')}>
                  {u.role === 'admin' ? '改為一般使用者' : '設為管理員'}
                </button>
                <button type="button" disabled={busy} onClick={() => void run(() => api.saveUser(u.id, u.role, !u.active), u.active ? '帳號已停用' : '帳號已啟用')}>
                  {u.active ? '停用' : '啟用'}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

const ACTIONS: Record<string, string> = {
  'booking.create': '建立預約', 'booking.update': '修改預約', 'booking.cancel': '取消預約', 'booking.release': '提前結束',
  'room.save': '儲存場地', 'blackout.add': '停用場地', 'blackout.remove': '恢復開放', 'user.save': '變更使用者',
};

function Audit() {
  const { api } = useApp();
  const { data, error } = useLoad(() => api.audit(), []);
  return (
    <>
      {error && <p className="problem">{error}</p>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>時間</th><th>操作人</th><th>動作</th><th>內容</th></tr></thead>
          <tbody>
            {data?.map((a) => (
              <tr key={a.id}><td>{formatMoment(a.created_at)}</td><td>{a.actor}</td><td>{ACTIONS[a.action] ?? a.action}</td><td>{a.summary}</td></tr>
            ))}
            {data?.length === 0 && <tr><td colSpan={4}>還沒有操作紀錄。</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
