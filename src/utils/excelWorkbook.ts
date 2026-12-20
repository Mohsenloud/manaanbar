import ExcelJS from 'exceljs';

export interface SheetColumnConfig {
  wch?: number;
}

export interface SheetViewConfig {
  rightToLeft?: boolean;
}

export interface ExcelWorkSheet {
  rows: Record<string, any>[];
  '!cols'?: SheetColumnConfig[];
  '!views'?: SheetViewConfig[];
}

export interface ExcelWorkbook {
  sheetNames: string[];
  sheets: Record<string, ExcelWorkSheet>;
}

const INVALID_SHEET_NAME_CHARS = /[\\/?*[\]:]/g;

function sanitizeSheetName(rawName: string, used: Set<string>): string {
  const cleaned = String(rawName || 'Sheet')
    .replace(INVALID_SHEET_NAME_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = (cleaned || 'Sheet').slice(0, 31);
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let counter = 2;
  while (counter < 1000) {
    const suffix = `_${counter}`;
    const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
    counter++;
  }
  const fallback = `Sheet_${Date.now().toString().slice(-6)}`;
  used.add(fallback);
  return fallback;
}

export function createExcelWorkbook(): ExcelWorkbook {
  return {
    sheetNames: [],
    sheets: {},
  };
}

export function createSheetFromObjects(rows: Record<string, any>[]): ExcelWorkSheet {
  return {
    rows: Array.isArray(rows) ? rows : [],
  };
}

export function appendSheet(wb: ExcelWorkbook, ws: ExcelWorkSheet, name: string): void {
  const safeName = String(name || `Sheet${wb.sheetNames.length + 1}`);
  if (!wb.sheets[safeName]) {
    wb.sheetNames.push(safeName);
  }
  wb.sheets[safeName] = ws;
}

function estimateColumnWidth(header: string, rows: Record<string, any>[]): number {
  let maxLen = String(header || '').length;
  const sampleCount = Math.min(rows.length, 150);
  for (let i = 0; i < sampleCount; i++) {
    const val = rows[i]?.[header];
    if (val === null || val === undefined) continue;
    const len = String(val).length;
    if (len > maxLen) maxLen = len;
  }
  return Math.min(55, Math.max(12, maxLen + 4));
}

function toSafeCellValue(value: any): ExcelJS.CellValue {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean' || value instanceof Date) return value;
  const text = String(value);
  // Neutralize spreadsheet formula injection (CWE-1236) for cells starting with formula prefixes
  if (/^[=+\-@\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
}

export function downloadExcelWorkbook(wb: ExcelWorkbook, fileName: string): void {
  void (async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Mana Factor';
    workbook.created = new Date();

    const usedNames = new Set<string>();
    for (const rawName of wb.sheetNames) {
      const sheetData = wb.sheets[rawName];
      if (!sheetData) continue;

      const sheetName = sanitizeSheetName(rawName, usedNames);
      const isRtl = sheetData['!views']?.[0]?.rightToLeft ?? true;
      const ws = workbook.addWorksheet(sheetName, {
        views: [{ rightToLeft: isRtl }],
      });

      const rows = Array.isArray(sheetData.rows) ? sheetData.rows : [];
      const headers: string[] = [];
      const seenHeaders = new Set<string>();
      for (const row of rows) {
        if (!row || typeof row !== 'object') continue;
        for (const key of Object.keys(row)) {
          if (!seenHeaders.has(key)) {
            seenHeaders.add(key);
            headers.push(key);
          }
        }
      }

      if (headers.length > 0) {
        const colConfigs = sheetData['!cols'] || [];
        ws.columns = headers.map((header, idx) => ({
          header,
          key: header,
          width:
            typeof colConfigs[idx]?.wch === 'number' && colConfigs[idx]!.wch! > 0
              ? Math.min(65, Math.max(10, colConfigs[idx]!.wch!))
              : estimateColumnWidth(header, rows),
        }));

        const headerRow = ws.getRow(1);
        headerRow.font = { bold: true, color: { argb: 'FF0F172A' } };
        headerRow.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF1F5F9' },
        };
        headerRow.alignment = {
          vertical: 'middle',
          horizontal: 'center',
          wrapText: true,
        };
        headerRow.height = 24;

        for (const rowObj of rows) {
          const added = ws.addRow(headers.map((h) => toSafeCellValue(rowObj?.[h])));
          added.alignment = {
            vertical: 'middle',
            wrapText: false,
          };
        }
      }
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const finalName = fileName.toLowerCase().endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = finalName;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  })().catch((err) => {
    console.error('[Excel Export] Failed to generate workbook:', err);
  });
}

function parseDelimitedTextRows(text: string): any[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const firstLine = cleaned.split(/\r?\n/, 1)[0] || '';
  const countChar = (ch: string) => firstLine.split(ch).length - 1;
  const commaCount = countChar(',');
  const semiCount = countChar(';');
  const tabCount = countChar('\t');
  const delimiter =
    tabCount > commaCount && tabCount > semiCount
      ? '\t'
      : semiCount > commaCount
      ? ';'
      : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => String(cell || '').trim().length > 0));
}

function extractExcelCellValue(raw: any): any {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    return raw;
  }
  if (raw instanceof Date) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'object') {
    if (Array.isArray(raw.richText)) {
      return raw.richText.map((part: any) => String(part?.text || '')).join('');
    }
    if ('result' in raw && raw.result !== undefined) {
      return extractExcelCellValue(raw.result);
    }
    if (typeof raw.text === 'string') {
      return raw.text;
    }
    if (typeof raw.hyperlink === 'string') {
      return raw.text || raw.hyperlink;
    }
  }
  return String(raw);
}

const MAX_SPREADSHEET_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_SPREADSHEET_ROWS = 10000;
const MAX_SPREADSHEET_COLS = 100;

export async function readSpreadsheetRows(file: File): Promise<any[][]> {
  if (file.size > MAX_SPREADSHEET_FILE_BYTES) {
    throw new Error('حجم فایل انتخاب‌شده بیش از حد مجاز (۱۰ مگابایت) است.');
  }

  const lowerName = (file.name || '').toLowerCase();
  if (lowerName.endsWith('.xls') && !lowerName.endsWith('.xlsx')) {
    throw new Error(
      'فرمت قدیمی .xls پشتیبانی نمی‌شود. لطفاً فایل را در اکسل با فرمت جدید (.xlsx) یا (.csv) ذخیره و مجدداً بارگذاری کنید.'
    );
  }

  if (lowerName.endsWith('.csv')) {
    const text = await file.text();
    const rows = parseDelimitedTextRows(text);
    if (rows.length === 0) {
      throw new Error('فایل CSV انتخاب شده خالی است.');
    }
    if (rows.length > MAX_SPREADSHEET_ROWS) {
      throw new Error(`تعداد سطرهای فایل CSV بیش از حد مجاز (${MAX_SPREADSHEET_ROWS.toLocaleString('fa-IR')} سطر) است.`);
    }
    return rows.map((r) => r.slice(0, MAX_SPREADSHEET_COLS));
  }

  const buffer = await file.arrayBuffer();
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  if (!workbook.worksheets || workbook.worksheets.length === 0) {
    throw new Error('فایل اکسل انتخاب شده خالی است یا شیت معتبری ندارد.');
  }

  const extractSheetRows = (ws: ExcelJS.Worksheet): any[][] => {
    const out: any[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (out.length >= MAX_SPREADSHEET_ROWS) {
        return;
      }
      const values = Array.isArray(row.values) ? row.values.slice(1, 1 + MAX_SPREADSHEET_COLS) : [];
      const mapped = values.map(extractExcelCellValue);
      if (mapped.some((cell) => String(cell ?? '').trim().length > 0)) {
        out.push(mapped);
      }
    });
    return out;
  };

  for (const ws of workbook.worksheets) {
    const candidate = extractSheetRows(ws);
    if (candidate.length >= 2) {
      return candidate;
    }
  }

  return extractSheetRows(workbook.worksheets[0]);
}
