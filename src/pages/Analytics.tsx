import { useMemo, useState, type CSSProperties } from 'react';
import { analyze } from '../data/analytics';
import { download, toCsv } from '../data/files';
import { addDays, dateOf, formatDate, MINUTE, timeOf, toIso, WEEKDAYS } from '../data/time';
import { roomLabel, roomName, useApp, useLoad } from '../ui/context';
import { Icon } from '../ui/icons';
import { PageHead } from '../ui/PageHead';

const RANGES = [7, 30, 90, 365];
const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;

export function Analytics() {
  const { api, rooms } = useApp();
  const today = dateOf(Date.now());
  const preset = (days: number) => ({ from: addDays(today, 1 - days), to: today });
  const [range, setRange] = useState(() => preset(30));
  const [filter, setFilter] = useState({ building: '', room: '' });
  const [mode, setMode] = useState<'confirmed' | 'cancelled'>('confirmed');
  const days = (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000 + 1;
  const valid = days >= 1 && days <= 731;
  const { data, error } = useLoad(
    async () => (valid ? api.records(toIso(range.from, '00:00'), toIso(addDays(range.to, 1), '00:00')) : []),
    [range.from, range.to],
  );
  const active = rooms.filter((r) => r.active);
  const chosen = active.filter((r) => (!filter.building || r.building === filter.building) && (!filter.room || r.id === filter.room));
  const ids = chosen.map((r) => r.id).join();
  const records = useMemo(() => (data ?? []).filter((r) => ids.split(',').includes(r.room_id)), [data, ids]);
  const a = valid ? analyze(records, chosen, range.from, range.to, mode) : null;

  function exportReport() {
    if (!a) return;
    download(`空間使用報表-${range.from}-${range.to}.csv`, toCsv([
      ['空間使用報表'], ['分析區間', `${range.from} ~ ${range.to}`], ['狀態', mode === 'confirmed' ? '有效預約' : '已取消'],
      ['場次', a.count], ['每間平均時數', a.hoursPerRoom], ['使用率（08:00–18:00）', `${a.usage}%`], ['取消率', `${a.cancelRate}%`], [],
      ['日期', '開始', '結束', '時長(分)', '空間', '主題', '預約人', '信箱', '網域', '狀態'],
      ...records.filter((r) => r.status === mode).map((r) => [
        dateOf(r.start_at), timeOf(r.start_at), timeOf(r.end_at), Math.round((Date.parse(r.end_at) - Date.parse(r.start_at)) / MINUTE),
        roomName(rooms, r.room_id), r.title ?? '（不公開）', r.organizer_name ?? '', r.organizer_email ?? '', r.domain, r.status === 'cancelled' ? '已取消' : '有效',
      ]),
    ]), 'text/csv;charset=utf-8');
  }

  const peak = a?.peak && { day: Number(a.peak[0].split('-')[0]), hour: Number(a.peak[0].split('-')[1]), count: a.peak[1] };
  return (
    <section>
      <PageHead eyebrow="OPERATIONS CENTER" title="空間分析" note="掌握會議室使用率、熱門時段與預約趨勢。">
        <button type="button" className="primary" disabled={!a?.count} onClick={exportReport}><Icon name="download" />匯出報表</button>
      </PageHead>
      <div className="panel analysis-filters">
        <div><div className="segment" role="group" aria-label="快速區間">
          {RANGES.map((n) => <button key={n} type="button" aria-pressed={range.to === today && days === n} onClick={() => setRange(preset(n))}>近 {n} 天</button>)}
        </div></div>
        <label>開始日期<input type="date" value={range.from} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} /></label>
        <label>結束日期<input type="date" value={range.to} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} /></label>
        <label>館別<select value={filter.building} onChange={(e) => setFilter({ building: e.target.value, room: '' })}>
          <option value="">全部館別</option>{[...new Set(active.map((r) => r.building))].map((b) => <option key={b}>{b}</option>)}
        </select></label>
        <label>空間<select value={filter.room} onChange={(e) => setFilter({ ...filter, room: e.target.value })}>
          <option value="">全部空間</option>{active.filter((r) => !filter.building || r.building === filter.building).map((r) => <option key={r.id} value={r.id}>{roomLabel(r)}</option>)}
        </select></label>
        <label>狀態<select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="confirmed">有效預約</option><option value="cancelled">已取消</option>
        </select></label>
      </div>
      {error && <p className="problem">{error}</p>}
      {!valid && <p className="problem">請選擇兩年以內的區間，結束日期不可早於開始日期。</p>}
      {a && !data && !error && <p className="empty">讀取中…</p>}
      {a && data && (
        <>
          <div className="stats">
            <div><span>{mode === 'confirmed' ? '有效預約' : '已取消'}</span><strong>{a.count.toLocaleString()}</strong><small>場</small></div>
            <div><span>每間平均時數</span><strong>{a.hoursPerRoom}</strong><small>小時</small></div>
            <div><span>{mode === 'confirmed' ? '整體使用率' : '取消時段占比'}</span><strong>{a.usage}%</strong><small>以每天 08:00–18:00 計算</small></div>
            <div><span>取消率</span><strong>{a.cancelRate}%</strong><small>取消場次 ÷ 全部場次</small></div>
          </div>
          {a.count === 0 ? <p className="empty">這個區間沒有預約紀錄。</p> : (
            <div className="charts">
              <figure className="chart wide">
                <figcaption><h2>預約趨勢</h2><p>{a.weekly ? '每週' : '每日'}場次</p></figcaption>
                <Columns items={a.trend.map((t) => ({
                  key: t.from, label: short(t.from), count: t.count,
                  tip: `${t.from === t.to ? formatDate(t.from) : `${short(t.from)}–${short(t.to)}`}：${t.count} 場`,
                }))} />
              </figure>
              <figure className="chart">
                <figcaption><h2>熱門時段</h2><p>{peak ? `最多人在週${WEEKDAYS[peak.day]} ${peak.hour}:00 開始，共 ${peak.count} 場` : ''}</p></figcaption>
                <div className="scroll-x"><table className="heat">
                  <thead><tr><td />{Array.from({ length: 10 }, (_, h) => <th key={h} scope="col">{h + 8}</th>)}</tr></thead>
                  <tbody>{[1, 2, 3, 4, 5, 6, 0].map((d) => (
                    <tr key={d}><th scope="row">週{WEEKDAYS[d]}</th>{Array.from({ length: 10 }, (_, h) => {
                      const n = a.heat.get(`${d}-${h + 8}`) ?? 0;
                      const level = n / (peak?.count || 1);
                      return <td key={h}><span className={level > 0.55 ? 'strong' : ''} style={{ '--level': `${n ? 14 + level * 86 : 0}%` } as CSSProperties} data-tip={`週${WEEKDAYS[d]} ${h + 8}:00–${h + 9}:00 開始：${n} 場`}>{n || ''}</span></td>;
                    })}</tr>
                  ))}</tbody>
                </table></div>
              </figure>
              <figure className="chart">
                <figcaption><h2>空間使用排行</h2><p>依場次排序</p></figcaption>
                <Bars items={a.ranking.map(({ room, count }) => ({ key: room.id, label: roomLabel(room), count }))} total={a.count} />
              </figure>
              <figure className="chart wide">
                <figcaption><h2>預約人網域分布</h2><p>依預約人的信箱網域計算場次</p></figcaption>
                <Bars items={a.domains.map(([domain, count]) => ({ key: domain, label: domain, count }))} total={a.count} />
              </figure>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Columns({ items }: { items: { key: string; label: string; count: number; tip: string }[] }) {
  const top = Math.max(1, ...items.map((i) => i.count));
  const every = Math.ceil(items.length / 10);
  return (
    <div className="columns" role="img" aria-label={`趨勢圖，最高 ${top} 場`}>
      <span className="columns-top">{top} 場</span>
      {items.map((item, i) => (
        <div key={item.key} data-tip={item.tip}>
          <i style={{ height: `${(item.count / top) * 100}%` }} /><small>{i % every === 0 ? item.label : ''}</small>
        </div>
      ))}
    </div>
  );
}

function Bars({ items, total }: { items: { key: string; label: string; count: number }[]; total: number }) {
  const top = Math.max(1, ...items.map((i) => i.count));
  return (
    <ul className="bars">
      {items.map((item) => (
        <li key={item.key} data-tip={`${item.label}：${item.count} 場，占 ${Math.round((item.count / total) * 100)}%`}>
          <span>{item.label}</span><div><i style={{ width: `${(item.count / top) * 100}%` }} /></div><b>{item.count}</b>
        </li>
      ))}
    </ul>
  );
}
