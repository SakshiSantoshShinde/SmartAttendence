const ExcelJS = require('exceljs');
const { AppError } = require('../../utils/errors');

function normalizeHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function cellToString(cellValue) {
  if (cellValue === null || cellValue === undefined) return '';
  if (typeof cellValue === 'object') {
    if (cellValue.text) return String(cellValue.text).trim();
    if (Array.isArray(cellValue.richText)) {
      return cellValue.richText.map((r) => r.text || '').join('').trim();
    }
    if (cellValue.result !== undefined) return String(cellValue.result).trim();
    if (cellValue instanceof Date) return cellValue.toISOString();
  }
  return String(cellValue).trim();
}

function parseExcelDate(cellValue) {
  if (cellValue === null || cellValue === undefined || cellValue === '') return null;
  if (cellValue instanceof Date && !Number.isNaN(cellValue.getTime())) {
    return cellValue.toISOString().slice(0, 10);
  }
  if (typeof cellValue === 'number') {
    const utcDays = Math.floor(cellValue - 25569);
    const date = new Date(utcDays * 86400 * 1000);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString().slice(0, 10);
    }
  }
  const str = cellToString(cellValue);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const ddmmyyyy = str.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (ddmmyyyy) {
    return `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function parseExcelTime(cellValue) {
  if (cellValue === null || cellValue === undefined || cellValue === '') return null;
  if (cellValue instanceof Date && !Number.isNaN(cellValue.getTime())) {
    const hh = String(cellValue.getUTCHours()).padStart(2, '0');
    const mm = String(cellValue.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm}:00`;
  }
  if (typeof cellValue === 'number' && cellValue >= 0 && cellValue < 1) {
    const totalMinutes = Math.round(cellValue * 24 * 60);
    const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
    const mm = String(totalMinutes % 60).padStart(2, '0');
    return `${hh}:${mm}:00`;
  }
  const str = cellToString(cellValue).toUpperCase();
  const match24 = str.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (match24) {
    const h = Number(match24[1]);
    const m = Number(match24[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
    }
  }
  const match12 = str.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (match12) {
    let h = Number(match12[1]);
    const m = Number(match12[2]);
    const period = match12[3];
    if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      if (period === 'PM' && h !== 12) h += 12;
      if (period === 'AM' && h === 12) h = 0;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
    }
  }
  return null;
}

const DAY_MAP = {
  '1': 1,
  mon: 1,
  monday: 1,
  '2': 2,
  tue: 2,
  tues: 2,
  tuesday: 2,
  '3': 3,
  wed: 3,
  wednesday: 3,
  '4': 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  '5': 5,
  fri: 5,
  friday: 5,
  '6': 6,
  sat: 6,
  saturday: 6,
  '7': 7,
  sun: 7,
  sunday: 7,
};

function parseDayOfWeek(raw) {
  const key = cellToString(raw).toLowerCase();
  return DAY_MAP[key] || null;
}

async function readExcelRows(buffer, requiredColumns) {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch (_err) {
    throw new AppError(400, 'Invalid Excel (.xlsx) file');
  }

  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    throw new AppError(400, 'Excel sheet is empty or missing data rows');
  }

  const headerRow = sheet.getRow(1);
  const colIndexByName = {};
  headerRow.eachCell((cell, colNumber) => {
    const key = normalizeHeader(cellToString(cell.value));
    if (key) {
      colIndexByName[key] = colNumber;
    }
  });

  const missingHeaders = requiredColumns.filter((col) => !(col in colIndexByName));
  if (missingHeaders.length > 0) {
    throw new AppError(
      400,
      `Missing required Excel columns: ${missingHeaders.join(', ')}`
    );
  }

  const rows = [];
  for (let rowNum = 2; rowNum <= sheet.rowCount; rowNum += 1) {
    const row = sheet.getRow(rowNum);
    const rawValues = {};
    let hasAnyValue = false;

    for (const [header, colIdx] of Object.entries(colIndexByName)) {
      const val = row.getCell(colIdx).value;
      rawValues[header] = val;
      if (cellToString(val) !== '') {
        hasAnyValue = true;
      }
    }

    if (hasAnyValue) {
      rows.push({ rowNumber: rowNum, raw: rawValues });
    }
  }

  if (rows.length === 0) {
    throw new AppError(400, 'Excel sheet contains no data rows');
  }

  return rows;
}

module.exports = {
  readExcelRows,
  cellToString,
  parseExcelDate,
  parseExcelTime,
  parseDayOfWeek,
};
