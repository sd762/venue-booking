import { useState } from 'react';
import { useApp } from '../ui/context';
import { Icon } from '../ui/icons';
import { PageHead } from '../ui/PageHead';

const SECTIONS: { title: string; items: [string, string][] }[] = [
  { title: '建立預約', items: [
    ['從看板或樓層地圖預約', '在「今日看板」按空間旁的「預約」，或在「樓層地圖」點選空間，系統會帶入最近的空檔。'],
    ['在行事曆上選時間', '到「找會議室」，用滑鼠在空白時段橫向拖曳，或點一下，就會開啟預約視窗。'],
    ['找空檔', '在「找會議室」切換到「找空檔」，選日期、時長和人數，點選任何一個開始時間就能預約。也可以輸入「明天下午2點 8人 1.5小時」，讓系統填好條件。'],
    ['重複預約與場佈', '預約時可以設定每日、每週或每月重複，最多 180 場，被占用的日期會標示出來。需要提早布置時，選「會議前場佈」，會把會議開始前的時間一起保留。'],
    ['Excel 批次匯入', '在「建立預約」按「批次匯入」，下載範本填好後上傳。系統會先列出每一筆能不能預約，您勾選確認後才建立。'],
  ] },
  { title: '邀請與會人員', items: [
    ['加入受邀者', '輸入姓名搜尋、按「通訊錄」勾選，或直接貼上信箱，可以一次貼多個。'],
    ['自動加入 Google 日曆', '預約成立後，幾分鐘內就會出現在您和與會人員的 Google 日曆，不需要自己新增。改時間、換空間或取消時，日曆也會跟著更新。要修改請在本系統操作，不要在日曆上改。'],
    ['通知信', '預約成立、變更和取消時，系統會自動寄信給您和所有與會人員，幾分鐘內就會收到。沒收到時，請先看垃圾郵件。'],
    ['想再通知一次', '到「我的預約」按「另外通知」（系統暫停寄信時會顯示「寄邀請」），可以用 Gmail 寄出，或複製內容貼到 LINE。'],
    ['受邀的會議在哪裡看', '受邀者登入後，在「我的預約」的「我受邀的」看得到。'],
  ] },
  { title: '修改與取消', items: [
    ['修改', '在「我的預約」按「編輯」。重複預約的空間和時間只改那一場，主題和受邀者會套用到整個系列。'],
    ['取消', '可以只取消一場、這場及之後，或整個系列。時段會立即開放給其他人。'],
    ['提早結束', '會議提早結束時按「釋放會議室」，剩下的時間別人就能使用。'],
    ['改時間後要通知與會者', '系統會自動寄出變更通知，並更新 Google 日曆。2026 年 12 月 29 日日曆同步啟用前建立的預約，或自己手動加入的活動，要到 Google 日曆自行修改。'],
  ] },
  { title: '鑰匙', items: [
    ['登記拿走與歸還', '到「鑰匙登記」，拿走時按「我拿走了」，歸還時按「我已歸還」。'],
    ['鑰匙登記在別人名下', '確認鑰匙已經在您手上，再按「鑰匙轉到我這裡」。前一位的紀錄會記為轉交。'],
  ] },
  { title: '常見問題', items: [
    ['想用的時段被訂走，要找誰協調', '在看板或「找會議室」點那場預約，就看得到預約人的姓名和信箱。所有預約的主題和說明，登入的同仁都看得到。'],
    ['預約送出時顯示時段被訂走', '有人比您早一步完成預約。請換一個時段或空間。'],
    ['可以預約晚上或週末嗎', '可以。畫面預設顯示 08:00–18:00，按「顯示整天」就能選其他時間。'],
    ['搜尋不到同仁', '對方還沒登入過，也不在通訊錄裡。您可以直接輸入信箱，或請管理員匯入通訊錄。'],
    ['遇到問題要找誰', '場地、設備和鑰匙的問題，以及預約系統本身的問題，聯絡人不同。請按上方的「管理辦法」查看（手機在「更多」裡）。'],
  ] },
];
const SHORTCUTS: [string, string][] = [['G 再按 H', '今日看板'], ['G 再按 O', '找會議室'], ['G 再按 B', '建立預約'], ['G 再按 M', '我的預約'], ['G 再按 W', '空間分析'], ['T', '切換配色'], ['?', '開啟說明書']];

export function Guide({ onTour }: { onTour(): void }) {
  const { me } = useApp();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const sections = [...SECTIONS, ...(me.role === 'admin' ? [{ title: '管理員', items: [
    ['管理中心可以做什麼', '編輯空間、停用時段、查詢與取消所有預約、發布公告、編輯管理辦法、匯入通訊錄，以及設定使用者權限。'],
    ['匯入通訊錄', '在 Google 通訊錄選「匯出」，格式選「Google CSV」，再到管理中心的「通訊錄」上傳。'],
  ] as [string, string][] }] : [])]
    .map((s) => ({ ...s, items: s.items.filter(([q, a]) => !query || `${q}${a}`.toLowerCase().includes(query)) }))
    .filter((s) => s.items.length);
  return (
    <section className="guide">
      <PageHead title="使用說明書" note="從找空間、預約到邀請同仁，都在這裡。">
        <button type="button" className="primary" onClick={onTour}><Icon name="help" />開始互動導覽</button>
      </PageHead>
      <input type="search" aria-label="搜尋說明" placeholder="搜尋說明" value={search} onChange={(e) => setSearch(e.target.value)} />
      {sections.length === 0 && <p className="empty">找不到符合的說明，試試其他關鍵字。</p>}
      {sections.map((s) => (
        <section key={s.title} className="panel"><h2>{s.title}</h2>
          {s.items.map(([q, a]) => <details key={`${q}${Boolean(query)}`} open={Boolean(query)}><summary>{q}<Icon name="down" /></summary><p>{a}</p></details>)}
        </section>
      ))}
      {!query && <section className="panel"><h2>鍵盤快捷鍵</h2><dl className="keys-list">{SHORTCUTS.map(([k, text]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{text}</dd></div>)}</dl></section>}
    </section>
  );
}
