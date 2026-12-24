import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const STEPS: { route: string; target: string; title: string; text: string }[] = [
  { route: '', target: '.room-cards', title: '看板狀態一目瞭然', text: '每一列是一個空間，依樓層排列。整列上色的正在使用，其他都是空的。' },
  { route: '', target: '.mini-track', title: '點擊時段查看詳情', text: '色塊是已經預約的時段，每個場地有自己的顏色，粗框是您自己的。點下去可以看是誰預約的。' },
  { route: 'find', target: '.calendar', title: '在行事曆上選時間', text: '在空白時段點一下或橫向拖曳就能預約，右上角可以切換月、週、日。' },
  { route: 'find', target: '.finder-head .segment', title: '不知道哪個時段有空？', text: '切換到「找空檔」，選日期、時長和人數，會列出每個空間能用的開始時間。' },
  { route: 'book', target: '.steps', title: '三步完成預約', text: '依序選空間、選時間、填會議資訊，最後一步可以邀請與會人員。' },
  { route: 'mine', target: '.mine-bar', title: '管理自己的預約', text: '在這裡編輯、取消或再訂一次，也看得到別人邀請您的會議。' },
  { route: 'map', target: '.map-bar', title: '用樓層找空間', text: '只有外框的現在可用，蜂蜜黃的一小時內有會議，其他上色的正在使用。' },
  { route: 'keys', target: '.list', title: '登記鑰匙', text: '拿走和歸還時各按一次，大家就知道鑰匙在誰手上。' },
  { route: 'keys', target: '.topbar', title: '公告、管理辦法與說明', text: '新公告會顯示數字。想再看一次導覽，從說明書就能重新開始。' },
];

export function Tour({ onClose }: { onClose(): void }) {
  const [step, setStep] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const { route, target, title, text } = STEPS[step];

  useEffect(() => {
    location.hash = `#/${route}`;
    let scrolled = false;
    const place = () => {
      const el = document.querySelector(target);
      if (el && !scrolled) { scrolled = true; el.scrollIntoView({ block: 'center' }); }
      setBox(el?.getBoundingClientRect() ?? null);
    };
    place();
    // 頁面切換與讀取資料後位置會變，持續對齊
    const timer = setInterval(place, 200);
    return () => clearInterval(timer);
  }, [route, target]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onClose]);

  const last = step === STEPS.length - 1;
  return createPortal(
    <div className="tour">
      {box && <div className="tour-ring" style={{ left: box.left - 6, top: Math.max(box.top - 6, 4), width: box.width + 12, height: Math.min(box.height + 12, innerHeight - Math.max(box.top - 6, 4) - 4) }} />}
      <div className={`tour-card${box && box.top > innerHeight / 2 ? ' top' : ''}`} role="dialog" aria-label="互動導覽" aria-live="polite">
        <h2>{title}</h2><p>{text}</p>
        <footer>
          <button type="button" className="link" onClick={onClose}>結束</button>
          <span className="hint">{step + 1} / {STEPS.length}</span>
          {step > 0 && <button type="button" onClick={() => setStep(step - 1)}>上一步</button>}
          <button type="button" className="primary" autoFocus onClick={() => (last ? onClose() : setStep(step + 1))}>{last ? '完成' : '下一步'}</button>
        </footer>
      </div>
    </div>, document.body,
  );
}
