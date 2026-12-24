import { useState } from 'react';
import { download } from '../data/files';
import { IMPORT_HEADERS, markTaken, parseRows, type ImportRow } from '../data/importRows';
import { explain } from '../data/errors';
import { addDays, dateOf, formatDate, toIso } from '../data/time';
import { roomLabel, useApp } from './context';
import { Dialog } from './Dialog';
import { Icon } from './icons';

interface Item extends ImportRow { request: string; chosen: boolean; result: '' | 'saved' | 'failed' }

/** 用 Excel 一次建立多筆預約；逐列確認後才寫入。 */
export function ImportDialog({ onClose }: { onClose(): void }) {
  const { api, rooms, mailing, refresh, notify } = useApp();
  const [items, setItems] = useState<Item[] | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const chosen = items?.filter((i) => i.chosen && !i.problem && !i.result) ?? [];

  async function template() {
    const { writeXlsx } = await import('../data/xlsx');
    const active = rooms.filter((r) => r.active);
    const sample = active[0];
    download('會議室預約範本.xlsx', writeXlsx([
      { name: '預約範本', widths: [10, 16, 18, 12, 12, 26, 26, 34], blankRows: 200, rows: [IMPORT_HEADERS,
        [sample?.building ?? '', sample?.name ?? '', addDays(dateOf(Date.now()), 7).replaceAll('-', '/'), '0900', '1030', '範例：請改成您的會議', '', '']] },
      { name: '會議室清單', widths: [10, 16, 12], rows: [['館別', '會議室', '可容納人數'], ...active.map((r) => [r.building, r.name, String(r.capacity)])] },
    ]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }

  async function read(file: File) {
    setProblem(''); setItems(null); setBusy('讀取檔案中…');
    try {
      const { readXlsx } = await import('../data/xlsx');
      let cells;
      try { cells = readXlsx(new Uint8Array(await file.arrayBuffer())); } catch { throw new Error('IMPORT_FILE'); }
      let rows = parseRows(cells, rooms, Date.now());
      if (!rows.length) throw new Error('IMPORT_EMPTY');
      if (rows.length > 500) throw new Error('IMPORT_TOO_MANY');
      const dates = rows.filter((r) => !r.problem).map((r) => r.date).sort();
      if (dates.length) {
        // 查詢區間有上限，跨度太大時分段讀取
        const taken = [];
        for (let from = dates[0]; from <= dates.at(-1)!; from = addDays(from, 700)) {
          taken.push(...await api.occurrences(toIso(from, '00:00'), toIso(addDays(from, 700), '00:00')));
        }
        rows = markTaken(rows, taken);
      }
      setItems(rows.map((r) => ({ ...r, request: crypto.randomUUID(), chosen: !r.problem, result: '' })));
    } catch (error) { setProblem(explain(error)); } finally { setBusy(''); }
  }

  async function submit() {
    let saved = 0;
    for (const [n, item] of chosen.entries()) {
      setBusy(`建立中，第 ${n + 1} / ${chosen.length} 筆`);
      let patch: Partial<Item>;
      try {
        await api.createBooking(item.request, item.room!.id, {
          title: item.title, description: item.description, is_private: false, setup_minutes: 0, attendees: item.attendees,
        }, [{ start: toIso(item.date, item.start), end: toIso(item.date, item.end) }]);
        patch = { result: 'saved' }; saved += 1;
      } catch (error) { patch = { result: 'failed', problem: explain(error) }; }
      setItems((list) => list!.map((i) => (i.line === item.line ? { ...i, ...patch } : i)));
    }
    setBusy(''); refresh();
    notify(`已建立 ${saved} 筆預約${saved < chosen.length ? `，${chosen.length - saved} 筆沒有成功` : ''}`, saved < chosen.length ? 'error' : 'ok');
  }

  return (
    <Dialog note="批次匯入" title="用 Excel 建立多筆預約" onClose={busy ? undefined : onClose}>
      <div className="dialog-body">
        <p>先下載範本，每列填一筆預約，再上傳檔案。日期用 2027/01/05，時間用四位數，例如 0900。</p>
        <div className="import-actions">
          <button type="button" onClick={() => void template()}><Icon name="download" />下載範本</button>
          <label className="button primary"><Icon name="upload" />選擇 Excel 檔案
            <input type="file" accept=".xlsx" disabled={Boolean(busy)} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void read(file); }} />
          </label>
        </div>
        {busy && <p className="hint" role="status">{busy}</p>}
        {problem && <p className="problem" role="alert">{problem}</p>}
        {items && (
          <ul className="import-list">
            {items.map((i) => (
              <li key={i.line}><label className="check">
                <input type="checkbox" disabled={Boolean(busy || i.problem || i.result)} checked={i.chosen && !i.problem}
                  onChange={(e) => setItems(items.map((x) => (x === i ? { ...x, chosen: e.target.checked } : x)))} />
                <span>第 {i.line} 列　{i.title || '（沒有主題）'}
                  <small>{i.room ? roomLabel(i.room) : ''}{i.date && ` · ${formatDate(i.date)} ${i.start}–${i.end}`}{i.attendees.length > 0 && ` · 邀請 ${i.attendees.length} 位`}</small>
                  {i.problem && <small className="bad">{i.problem}</small>}
                  {i.result === 'saved' && <small className="ok">已建立{!mailing && i.attendees.length > 0 && '，請到「我的預約」寄出邀請'}</small>}</span>
              </label></li>
            ))}
          </ul>
        )}
      </div>
      <footer className="dialog-foot">
        <button type="button" disabled={Boolean(busy)} onClick={onClose}>關閉</button>
        {items && <button type="button" className="primary" disabled={Boolean(busy) || !chosen.length} onClick={() => void submit()}>建立 {chosen.length} 筆預約</button>}
      </footer>
    </Dialog>
  );
}
