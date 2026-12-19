import { PersonType } from '@pacams/shared';
import { describe, expect, it } from 'vitest';

import type { ContactExportWorkbookRow } from '../../src/modules/imports/types';
import { SheetJsContactWorkbookCodec } from '../../src/modules/imports/workbook';

async function exportWorkbook(rows: ContactExportWorkbookRow[]) {
  const codec = new SheetJsContactWorkbookCodec();
  const output = codec.writeExport(rows);
  // Assert the genuine codec call before loading SheetJS for independent byte inspection.
  await expect(output).resolves.toBeInstanceOf(Buffer);
  const bytes = await output;
  expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

  const moduleName = 'xlsx';
  const sheetJs: typeof import('xlsx') = await import(moduleName);
  const workbook = sheetJs.read(bytes, { type: 'buffer' });
  expect(workbook.SheetNames).toEqual(['联系人']);
  const sheet = workbook.Sheets['联系人']!;
  const headers = sheetJs.utils.sheet_to_json<string[]>(sheet, { header: 1 })[0]!;

  function cell(header: string, row: number) {
    const column = headers.indexOf(header);
    expect(column).toBeGreaterThanOrEqual(0);
    return sheet[sheetJs.utils.encode_cell({ r: row, c: column })];
  }

  return { codec, bytes, cell };
}

describe('real SheetJS contact workbook roundtrip', () => {
  it('preserves Chinese names, phone text and blank optional values in readable xlsx bytes', async () => {
    const rows = [
      {
        姓名: '合成张三',
        联系人类型: '圣徒',
        出生日期: '2000-01-02',
        手机号: '+12025550123',
        邮箱: '',
        详细地址: null,
        分组: '合成北区，合成小组',
      },
      {
        姓名: '合成李四',
        联系人类型: '福音朋友',
        出生日期: '',
        手机号: '0012025550124',
        邮箱: null,
        详细地址: '',
        分组: '',
      },
    ];
    const { codec, bytes, cell } = await exportWorkbook(rows);

    for (const [index, row] of rows.entries()) {
      for (const header of ['姓名', '手机号'] as const) {
        expect(cell(header, index + 1)).toMatchObject({ t: 's', v: row[header] });
        expect(cell(header, index + 1)).not.toHaveProperty('f');
      }
    }

    const emptyFields = {
      gender: null,
      phoneLabel: null,
      email: null,
      address: null,
      addressDetail: null,
      baptismDate: null,
      salvationSummary: null,
      spiritualStatus: null,
      notes: null,
    };
    expect(await codec.parse(bytes)).toEqual([
      {
        rowNumber: 2,
        validationErrors: [],
        data: {
          ...emptyFields,
          displayName: '合成张三',
          personType: PersonType.Member,
          birthDate: '2000-01-02',
          phone: '+12025550123',
          groupNames: ['合成北区', '合成小组'],
        },
      },
      {
        rowNumber: 3,
        validationErrors: [],
        data: {
          ...emptyFields,
          displayName: '合成李四',
          personType: PersonType.GospelFriend,
          birthDate: null,
          phone: '0012025550124',
          groupNames: [],
        },
      },
    ]);
  });

  it.each(['=1+1', '+SUM(1,2)', '-1+2', '@SUM(1,2)'])(
    'keeps formula-shaped untrusted text %s as a string without formula fields',
    async (notes) => {
      const { codec, bytes, cell } = await exportWorkbook([{ 姓名: '合成王五', 备注: notes }]);
      expect(cell('备注', 1)).toMatchObject({ t: 's', v: notes });
      expect(cell('备注', 1)).not.toHaveProperty('f');
      expect(cell('备注', 1)).not.toHaveProperty('F');
      const parsed = await codec.parse(bytes);
      expect(parsed).toHaveLength(1);
      expect(parsed[0]).toMatchObject({
        rowNumber: 2,
        validationErrors: [],
        data: { displayName: '合成王五', notes },
      });
    },
  );
});
