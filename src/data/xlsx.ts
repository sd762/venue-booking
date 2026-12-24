import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export type Cell = string | number;

const columnOf = (ref: string) => [...ref.replace(/\d/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const nameOf = (index: number) => String.fromCharCode(65 + index);
const escapeXml = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

/** 讀取第一張工作表；日期與時間以 Excel 的數值傳回。 */
export function readXlsx(file: Uint8Array): Cell[][] {
  const files = unzipSync(file, { filter: (f) => /^xl\/(workbook|sharedStrings|worksheets\/[^/]+)\.xml$|^xl\/_rels\/workbook\.xml\.rels$/.test(f.name) && f.originalSize < 20_000_000 });
  const parse = (name: string) => (files[name] ? new DOMParser().parseFromString(strFromU8(files[name]), 'application/xml') : null);
  const texts = (node: Element) => [...node.getElementsByTagName('t')].filter((t) => t.parentElement?.tagName !== 'rPh').map((t) => t.textContent).join('');

  const link = parse('xl/workbook.xml')?.getElementsByTagName('sheet')[0]?.getAttribute('r:id');
  const target = [...(parse('xl/_rels/workbook.xml.rels')?.getElementsByTagName('Relationship') ?? [])]
    .find((r) => r.getAttribute('Id') === link)?.getAttribute('Target');
  const sheet = target && parse(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  if (!sheet) throw new Error('NOT_XLSX');
  const shared = [...(parse('xl/sharedStrings.xml')?.getElementsByTagName('si') ?? [])].map(texts);

  const rows: Cell[][] = [];
  for (const row of sheet.getElementsByTagName('row')) {
    const cells: Cell[] = [];
    for (const cell of row.getElementsByTagName('c')) {
      const type = cell.getAttribute('t');
      const value = cell.getElementsByTagName('v')[0]?.textContent ?? '';
      const index = cell.getAttribute('r') ? columnOf(cell.getAttribute('r')!) : cells.length;
      cells[index] = type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? texts(cell)
        : type || value === '' ? value : Number(value);
    }
    rows[Number(row.getAttribute('r') ?? rows.length + 1) - 1] = Array.from(cells, (c) => c ?? '');
  }
  return Array.from(rows, (r) => r ?? []);
}

/** 產生只含文字的活頁簿，每格都設為文字格式，Excel 不會改掉前面的 0。 */
export function writeXlsx(sheets: { name: string; rows: string[][]; widths: number[]; blankRows?: number }[]): Uint8Array<ArrayBuffer> {
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const files: Record<string, Uint8Array> = {};
  const add = (path: string, xml: string) => { files[path] = strToU8(head + xml); };
  add('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`);
  add('_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  add('xl/workbook.xml', `<workbook xmlns="${main}" xmlns:r="${office}"><sheets>${sheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  add('xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${office}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdS" Type="${office}/styles" Target="styles.xml"/></Relationships>`);
  add('xl/styles.xml', `<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf numFmtId="49" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`);
  sheets.forEach(({ rows, widths, blankRows = 0 }, i) => {
    const all = [...rows, ...Array.from({ length: blankRows }, () => widths.map(() => ''))];
    add(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet xmlns="${main}"><cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${all.map((row, r) => `<row r="${r + 1}">${row.map((text, c) => `<c r="${nameOf(c)}${r + 1}" s="${r ? 1 : 2}"${text ? ` t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>` : '/>'}`).join('')}</row>`).join('')}</sheetData></worksheet>`);
  });
  return zipSync(files);
}
