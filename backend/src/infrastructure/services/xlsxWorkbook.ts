import { deflateRawSync } from 'node:zlib';

export type SheetCell = string | number | boolean | Date | null;

export interface Worksheet {
  name: string;
  columns: string[];
  rows: SheetCell[][];
}

const xmlDeclaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const spreadsheetNs = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const officeRels = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageRels = 'http://schemas.openxmlformats.org/package/2006/relationships';
const maxDataRows = 1_048_575;

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

function writeCell(value: SheetCell, ref: string): string {
  if (value === null) return '';
  if (typeof value === 'number') return '<c r="' + ref + '"><v>' + value + '</v></c>';
  if (typeof value === 'boolean') {
    return '<c r="' + ref + '" t="b"><v>' + Number(value) + '</v></c>';
  }
  const text = value instanceof Date ? value.toISOString() : value;
  // Inline strings keep values from the database literal, even if they start with "=".
  return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">'
    + escapeXml(text) + '</t></is></c>';
}

function writeSheet({ columns, rows }: Worksheet): string {
  const columnNames = columns.map((_, index) => columnName(index));
  const toRow = (cells: SheetCell[], number: number) =>
    '<row r="' + number + '">' + cells.map((cell, index) =>
      writeCell(cell, columnNames[index] + number)).join('') + '</row>';
  const filter = 'A1:' + columnNames[columnNames.length - 1] + (rows.length + 1);
  const widths = columns.map((label, index) => {
    const position = index + 1;
    const minimum = label.startsWith('ID ') ? 38 : label.endsWith('(UTC)') ? 26 : 16;
    return '<col min="' + position + '" max="' + position + '" width="'
      + Math.max(minimum, label.length + 2) + '" customWidth="1"/>';
  }).join('');

  return xmlDeclaration + '<worksheet xmlns="' + spreadsheetNs + '">'
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + '<cols>' + widths + '</cols>'
    + '<sheetData>' + toRow(columns, 1)
    + rows.map((row, index) => toRow(row, index + 2)).join('') + '</sheetData>'
    + '<autoFilter ref="' + filter + '"/></worksheet>';
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) {
    crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return crc;
});

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

// An XLSX file is a ZIP archive of XML parts linked by OPC relationships.
function zip(parts: Array<[string, string]>): Buffer {
  const localEntries: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  let directoryLength = 0;

  for (const [path, xml] of parts) {
    const name = Buffer.from(path, 'utf8');
    const data = Buffer.from(xml, 'utf8');
    const compressed = deflateRawSync(data);
    const checksum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(33, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt16LE(33, 14);
    entry.writeUInt32LE(checksum, 16);
    entry.writeUInt32LE(compressed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);

    localEntries.push(local, name, compressed);
    directory.push(entry, name);
    offset += local.length + name.length + compressed.length;
    directoryLength += entry.length + name.length;
  }

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(directoryLength, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...localEntries, ...directory, end]);
}

export function createWorkbook(worksheets: Worksheet[]): Buffer {
  const sheets = worksheets.flatMap(sheet => {
    if (sheet.rows.length <= maxDataRows) return [sheet];
    const count = Math.ceil(sheet.rows.length / maxDataRows);
    return Array.from({ length: count }, (_, index) => ({
      ...sheet,
      name: sheet.name.slice(0, 26) + ' ' + (index + 1),
      rows: sheet.rows.slice(index * maxDataRows, (index + 1) * maxDataRows),
    }));
  });
  const workbook = sheets.map(({ name }, index) =>
    '<sheet name="' + escapeXml(name) + '" sheetId="' + (index + 1) + '" r:id="rId' + (index + 1) + '"/>').join('');
  const sheetLinks = sheets.map((_, index) =>
    '<Relationship Id="rId' + (index + 1) + '" Type="' + officeRels + '/worksheet" Target="worksheets/sheet'
    + (index + 1) + '.xml"/>').join('');
  const sheetTypes = sheets.map((_, index) => '<Override PartName="/xl/worksheets/sheet' + (index + 1)
    + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('');

  const parts: Array<[string, string]> = [
    ['[Content_Types].xml', xmlDeclaration
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + sheetTypes + '</Types>'],
    ['_rels/.rels', xmlDeclaration + '<Relationships xmlns="' + packageRels + '">'
      + '<Relationship Id="rId1" Type="' + officeRels + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', xmlDeclaration + '<workbook xmlns="' + spreadsheetNs + '" xmlns:r="' + officeRels + '">'
      + '<bookViews><workbookView/></bookViews><sheets>' + workbook + '</sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', xmlDeclaration + '<Relationships xmlns="' + packageRels + '">'
      + sheetLinks + '</Relationships>'],
  ];
  sheets.forEach((sheet, index) => parts.push(['xl/worksheets/sheet' + (index + 1) + '.xml', writeSheet(sheet)]));
  return zip(parts);
}
