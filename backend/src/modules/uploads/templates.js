const ExcelJS = require('exceljs');

const TEMPLATE_DEFINITIONS = {
  hods: {
    filename: 'hods_template.xlsx',
    sheetName: 'HODs',
    headers: ['name', 'employee_id', 'email', 'programme', 'department'],
    sampleRow: [
      'Dr. Rajesh Kulkarni',
      'EMP101',
      'rajesh.kulkarni@ritindia.edu',
      'B.Tech',
      'Computer Science and Engineering',
    ],
  },
  teachers: {
    filename: 'teachers_template.xlsx',
    sheetName: 'Teachers',
    headers: ['name', 'employee_id', 'email', 'department'],
    sampleRow: [
      'Prof. Sneha Patil',
      'EMP201',
      'sneha.patil@ritindia.edu',
      'Computer Science and Engineering',
    ],
  },
  students: {
    filename: 'students_template.xlsx',
    sheetName: 'Students',
    headers: ['roll_number', 'name', 'barcode_value', 'division', 'batch', 'photo'],
    sampleRow: ['24CSE001', 'Aarav Deshmukh', 'RIT24CSE001', 'A', 'A1', ''],
  },
  timetable: {
    filename: 'timetable_template.xlsx',
    sheetName: 'Timetable',
    headers: [
      'day',
      'start_time',
      'end_time',
      'subject_code',
      'subject_name',
      'teacher_id',
      'division',
      'batch',
      'room',
      'valid_from',
    ],
    sampleRow: [
      'Monday',
      '09:00',
      '10:00',
      'CS301',
      'Database Management Systems',
      'EMP201',
      'A',
      '',
      'CR-301',
      '2027-01-04',
    ],
  },
};

async function buildTemplateBuffer(type) {
  const def = TEMPLATE_DEFINITIONS[type];
  if (!def) return null;

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(def.sheetName);
  sheet.addRow(def.headers);
  sheet.addRow(def.sampleRow);

  sheet.getRow(1).font = { bold: true };
  sheet.columns.forEach((col) => {
    col.width = 24;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return { filename: def.filename, buffer: Buffer.from(buffer) };
}

module.exports = {
  TEMPLATE_DEFINITIONS,
  buildTemplateBuffer,
};
