import { formatMoment } from '../data/time';
import type { Announcement, Priority } from '../data/types';
import { useAction, useApp, useLoad } from './context';
import { Dialog } from './Dialog';
import { RichText } from './RichText';

export const PRIORITIES: Record<Priority, string> = { normal: '一般', warning: '提醒', urgent: '緊急' };

export function NoticeBody({ item }: { item: Pick<Announcement, 'title' | 'body' | 'image_urls' | 'priority' | 'start_at'> }) {
  return (
    <>
      <p className="notice-meta"><span className={`tag ${item.priority}`}>{PRIORITIES[item.priority]}</span>{formatMoment(item.start_at)}</p>
      <h3 className="notice-title">{item.title}</h3>
      <RichText text={item.body} />
      {item.image_urls.map((url, i) => <a key={url} href={url} target="_blank" rel="noreferrer"><img src={url} alt={`${item.title}，圖片 ${i + 1}`} loading="lazy" referrerPolicy="no-referrer" /></a>)}
    </>
  );
}

export function NoticeList({ items, onClose }: { items: Announcement[]; onClose(): void }) {
  const { api, notify, refresh } = useApp();
  const unread = items.filter((a) => !a.is_read).map((a) => a.id);
  const close = () => {
    onClose();
    // 看過清單就算已讀；失敗只會讓數字留著，下次再記
    if (unread.length) api.markRead(unread).then(refresh, () => notify('公告的已讀狀態沒有存成功', 'error'));
  };
  return (
    <Dialog kicker="ANNOUNCEMENTS" title="全站公告" onClose={close}>
      <div className="dialog-body notices">
        {items.length === 0 && <p className="empty">目前沒有公告。</p>}
        {items.map((a) => <article key={a.id} className={`${a.priority}${a.is_read ? '' : ' unread'}`}><NoticeBody item={a} /></article>)}
      </div>
      <footer className="dialog-foot"><button type="button" className="primary" onClick={close}>我知道了</button></footer>
    </Dialog>
  );
}

/** 要求確認的公告：每則都要按「我已閱讀」 */
export function MustRead({ item, left }: { item: Announcement; left: number }) {
  const { api } = useApp();
  const { busy, run } = useAction();
  return (
    <Dialog kicker={left > 1 ? `重要公告，還有 ${left} 則` : '重要公告'} title="請先閱讀這則公告" color={item.priority === 'urgent' ? '#b8432e' : '#d98a3d'}>
      <div className="dialog-body notices"><article><NoticeBody item={item} /></article></div>
      <footer className="dialog-foot"><button type="button" className="primary" disabled={busy} onClick={() => void run(() => api.markRead([item.id]), '已記錄閱讀')}>我已閱讀</button></footer>
    </Dialog>
  );
}

export function PolicyDialog({ onClose }: { onClose(): void }) {
  const { api } = useApp();
  const { data, error } = useLoad(() => api.policy(), []);
  return (
    <Dialog kicker="SPACE USE POLICY" title="會議室與活動空間管理辦法" onClose={onClose}>
      <div className="dialog-body policy">
        {error && <p className="problem">{error}</p>}
        {data === null ? !error && <p className="empty">讀取中…</p> : data ? <RichText text={data} /> : <p className="empty">還沒有填寫管理辦法。</p>}
      </div>
      <footer className="dialog-foot"><button type="button" className="primary" onClick={onClose}>我知道了</button></footer>
    </Dialog>
  );
}
