import { useState, type CSSProperties } from 'react';
import { formatMoment } from '../data/time';
import type { Room } from '../data/types';
import { Confirm } from '../ui/Dialog';
import { PageHead } from '../ui/PageHead';
import { roomLabel, roomName, useAction, useApp, useLoad } from '../ui/context';

export function Keys() {
  const { api, me, rooms } = useApp();
  const { busy, run } = useAction();
  const { data, error } = useLoad(() => api.keys(), []);
  const [taking, setTaking] = useState<Room | null>(null);
  const [roomFilter, setRoomFilter] = useState('');
  const keyRooms = rooms.filter((r) => r.active && r.requires_key);
  const history = (data ?? []).filter((k) => !roomFilter || k.room_id === roomFilter);

  return (
    <section>
      <PageHead eyebrow="ROOM KEYS" title="鑰匙登記" note="拿走和歸還時各按一次，就查得到鑰匙在誰手上" />
      {error && <p className="problem">{error}</p>}
      <ul className="list">
        {keyRooms.map((room) => {
          const loan = data?.find((k) => k.room_id === room.id && !k.returned_at);
          return (
            <li key={room.id} style={{ '--room': room.color } as CSSProperties}>
              <i className="bar" />
              <div className="grow">
                <h2>{roomLabel(room)}</h2>
                <p>{!data ? '讀取中…' : loan
                  ? <><strong>{loan.mine ? '在您手上' : `在 ${loan.borrower_name} 手上`}</strong>（{loan.borrower_email}），{formatMoment(loan.borrowed_at)} 借出</>
                  : '在保管處'}</p>
              </div>
              {data && (
                <div className="actions">
                  {loan && (loan.mine || me.role === 'admin') && (
                    <button type="button" className={loan.mine ? 'primary' : ''} disabled={busy}
                      onClick={() => void run(() => api.returnKey(loan.id), '已登記歸還')}>{loan.mine ? '我已歸還' : '登記歸還'}</button>
                  )}
                  {!loan?.mine && (
                    <button type="button" className={loan ? '' : 'primary'} disabled={busy}
                      onClick={() => { if (loan) setTaking(room); else void run(() => api.borrowKey(room.id, ''), '已登記在您名下'); }}>{loan ? '鑰匙轉到我這裡' : '我拿走了'}</button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {taking && (
        <Confirm title="確認鑰匙已經在您手上？" action="登記到我名下" tone="primary" busy={busy} onClose={() => setTaking(null)}
          onConfirm={() => void run(() => api.borrowKey(taking.id, ''), '已登記在您名下').then((ok) => ok && setTaking(null))}>
          <p>{roomLabel(taking)}的鑰匙目前登記在 {data?.find((k) => k.room_id === taking.id && !k.returned_at)?.borrower_name ?? '別人'} 名下。確認後，前一位的紀錄會記為轉交，由您負責歸還。</p>
        </Confirm>
      )}
      <div className="section-head">
        <h2>借還紀錄</h2>
        <select aria-label="篩選場地" value={roomFilter} onChange={(e) => setRoomFilter(e.target.value)}>
          <option value="">全部場地</option>
          {keyRooms.map((r) => <option key={r.id} value={r.id}>{roomLabel(r)}</option>)}
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>場地</th><th>借用人</th><th>借出</th><th>結束</th></tr></thead>
          <tbody>
            {history.map((k) => (
              <tr key={k.id}>
                <td>{roomName(rooms, k.room_id)}</td><td>{k.borrower_name}</td><td>{formatMoment(k.borrowed_at)}</td>
                <td>{k.returned_at ? `${formatMoment(k.returned_at)} ${k.returned_how === 'handover' ? '轉交' : '歸還'}` : '尚未歸還'}</td>
              </tr>
            ))}
            {data && history.length === 0 && <tr><td colSpan={4}>還沒有借還紀錄。</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
