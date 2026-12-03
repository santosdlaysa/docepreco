import { inflateRawSync } from 'node:zlib';
import { createWorkbook } from './xlsxWorkbook';

function readParts(file: Buffer): Map<string, string> {
  const parts = new Map<string, string>();
  let offset = 0;

  while (file.readUInt32LE(offset) === 0x04034b50) {
    const compressedLength = file.readUInt32LE(offset + 18);
    const nameLength = file.readUInt16LE(offset + 26);
    const extraLength = file.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLength + extraLength;
    const dataEnd = dataStart + compressedLength;
    const name = file.toString('utf8', nameStart, nameStart + nameLength);
    const data = inflateRawSync(file.subarray(dataStart, dataEnd));
    expect(data.length).toBe(file.readUInt32LE(offset + 22));
    parts.set(name, data.toString('utf8'));
    offset = dataEnd;
  }

  const end = file.length - 22;
  expect(file.readUInt32LE(end)).toBe(0x06054b50);
  expect(file.readUInt32LE(end + 16)).toBe(offset);
  expect(file.readUInt16LE(end + 10)).toBe(parts.size);
  return parts;
}

describe('createWorkbook', () => {
  it('exports separate sheets with filterable headers and literal, numeric and empty values', () => {
    const file = createWorkbook([
      {
        name: 'Cadastros',
        columns: ['Nome', 'Plataforma', 'Conta ativa', 'Telefone', 'Cadastro'],
        rows: [
          ['=1+1 & <Doces>', 'iOS', true, null, new Date('2026-12-03T13:00:00Z')],
          ['Confeitaria', 'Não informada', false, '0095990000000', null],
        ],
      },
      { name: 'Assinaturas', columns: ['Moeda', 'Valor'], rows: [['BRL', 19.99]] },
      { name: 'Solicitações Pix', columns: ['ID'], rows: [] },
    ]);
    const parts = readParts(file);

    expect(parts.get('xl/workbook.xml')).toContain('name="Solicitações Pix"');
    expect(parts.get('xl/_rels/workbook.xml.rels')).toContain('Target="worksheets/sheet3.xml"');
    const accounts = parts.get('xl/worksheets/sheet1.xml');
    expect(accounts).toContain('autoFilter ref="A1:E3"');
    expect(accounts).toContain('=1+1 &amp; &lt;Doces&gt;');
    expect(accounts).not.toContain('<f>');
    expect(accounts).toContain('r="C2" t="b"><v>1</v>');
    expect(accounts).not.toContain('r="D2"');
    expect(accounts).toContain('0095990000000');
    expect(accounts).toContain('2026-12-03T13:00:00.000Z');
    expect(parts.get('xl/worksheets/sheet2.xml')).toContain('r="B2"><v>19.99</v>');
    expect(parts.get('xl/worksheets/sheet3.xml')).toContain('autoFilter ref="A1:A1"');
  });
});
