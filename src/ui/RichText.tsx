import type { ReactNode } from 'react';

/** 網址與信箱變成連結，**文字** 變粗體；其他內容一律當純文字。 */
function inline(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"'，。；、（）]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\*\*[^*]+\*\*)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
    return part.startsWith('http') ? <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a> : <a key={i} href={`mailto:${part}`}>{part}</a>;
  });
}

/** 簡單排版：# 標題、1. 編號、- 項目，其餘是段落。 */
export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let items = null as { ordered: boolean; rows: string[] } | null;
  const close = () => {
    if (!items) return;
    const rows = items.rows.map((row, i) => <li key={i}>{inline(row)}</li>);
    blocks.push(items.ordered ? <ol key={blocks.length}>{rows}</ol> : <ul key={blocks.length}>{rows}</ul>);
    items = null;
  };
  for (const line of text.split(/\r?\n/).map((l) => l.trim())) {
    const item = /^(?:(\d+)[.、]|[-•])\s*(.+)$/.exec(line);
    if (item) {
      const ordered = item[1] !== undefined;
      if (items && items.ordered !== ordered) close();
      const list: { ordered: boolean; rows: string[] } = items ?? { ordered, rows: [] };
      list.rows.push(item[2]);
      items = list;
      continue;
    }
    close();
    if (line.startsWith('#')) blocks.push(<h3 key={blocks.length}>{inline(line.replace(/^#+\s*/, ''))}</h3>);
    else if (line) blocks.push(<p key={blocks.length}>{inline(line)}</p>);
  }
  close();
  return <div className="rich">{blocks}</div>;
}
export const RICH_HINT = '每行一段。開頭加「# 」是標題，「1. 」是編號，「- 」是項目，**文字** 是粗體；網址和信箱會自動變成連結。';
