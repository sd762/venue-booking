import { useState } from 'react';
import { MAX_ATTENDEES } from '../data/attendees';
import { useApp } from './context';
import { Dialog } from './Dialog';

const PAGE = 50;

/** 從通訊錄勾選與會人員，可依標籤與關鍵字篩選 */
export function ContactPicker({ value, onDone, onClose }: { value: string[]; onDone(emails: string[]): void; onClose(): void }) {
  const { me, people } = useApp();
  const [chosen, setChosen] = useState(value);
  const [label, setLabel] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const others = people.filter((p) => p.email !== me.email);
  const labels = [...new Set(others.flatMap((p) => p.labels))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const query = search.trim().toLowerCase();
  const list = others.filter((p) => (!label || p.labels.includes(label)) && `${p.full_name} ${p.email}`.toLowerCase().includes(query));
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const all = list.length > 0 && list.every((p) => chosen.includes(p.email));
  return (
    <Dialog kicker="邀請聯絡人" title="選擇與會人員" onClose={onClose}>
      <div className="dialog-body contacts">
        <div className="contacts-bar">
          <input type="search" aria-label="搜尋聯絡人" placeholder="搜尋姓名或信箱" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
          {labels.length > 0 && (
            <select aria-label="標籤" value={label} onChange={(e) => { setLabel(e.target.value); setPage(0); }}>
              <option value="">全部標籤（{others.length}）</option>
              {labels.map((l) => <option key={l} value={l}>{l}（{others.filter((p) => p.labels.includes(l)).length}）</option>)}
            </select>
          )}
        </div>
        {(label || query) && list.length > 0 && (
          <label className="check"><input type="checkbox" checked={all} onChange={() => {
            const emails = list.map((p) => p.email);
            setChosen(all ? chosen.filter((e) => !emails.includes(e)) : [...new Set([...chosen, ...emails])]);
          }} />全選這 {list.length} 位</label>
        )}
        <ul>
          {list.slice(page * PAGE, (page + 1) * PAGE).map((p) => (
            <li key={p.email}><label className="check">
              <input type="checkbox" checked={chosen.includes(p.email)} onChange={(e) => setChosen(e.target.checked ? [...chosen, p.email] : chosen.filter((x) => x !== p.email))} />
              <span>{p.full_name || p.email}<small>{p.email}</small></span>{p.labels.slice(0, 2).map((l) => <span key={l} className="tag">{l}</span>)}
            </label></li>
          ))}
          {list.length === 0 && <li className="empty">{others.length ? '沒有符合的聯絡人。' : '通訊錄還沒有資料，可以直接輸入信箱邀請。'}</li>}
        </ul>
        {pages > 1 && <div className="pager"><button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>上一頁</button><span>{page + 1} / {pages}</span><button type="button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>下一頁</button></div>}
        {chosen.length > MAX_ATTENDEES && <p className="problem">最多邀請 {MAX_ATTENDEES} 位。</p>}
      </div>
      <footer className="dialog-foot">
        <button type="button" onClick={onClose}>取消</button>
        <button type="button" className="primary" disabled={chosen.length > MAX_ATTENDEES} onClick={() => { onDone(chosen); onClose(); }}>確認，共 {chosen.length} 位</button>
      </footer>
    </Dialog>
  );
}
