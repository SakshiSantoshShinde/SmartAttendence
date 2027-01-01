const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const SAMPLES_DIR = path.resolve(__dirname, '../../../samples');

async function writeSampleWorkbook(filename, sheetName, headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(headers);
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow(r);
  }
  ws.columns.forEach((col) => {
    col.width = 24;
  });
  await wb.xlsx.writeFile(path.join(SAMPLES_DIR, filename));
}

async function generateAllSamples() {
  fs.mkdirSync(SAMPLES_DIR, { recursive: true });

  await writeSampleWorkbook(
    'hods_sample.xlsx',
    'HODs',
    ['name', 'employee_id', 'email', 'programme', 'department'],
    [
      [
        'Dr. Rajesh Kulkarni',
        'EMP101',
        'rajesh.kulkarni@ritindia.edu',
        'B.Tech',
        'Computer Science and Engineering',
      ],
      [
        'Dr. Meera Joshi',
        'EMP102',
        'meera.joshi@ritindia.edu',
        'B.Tech',
        'Information Technology',
      ],
    ]
  );

  await writeSampleWorkbook(
    'teachers_sample.xlsx',
    'Teachers',
    ['name', 'employee_id', 'email', 'department'],
    [
      [
        'Prof. Sneha Patil',
        'EMP201',
        'sneha.patil@ritindia.edu',
        'Computer Science and Engineering',
      ],
      [
        'Prof. Amit Deshpande',
        'EMP202',
        'amit.deshpande@ritindia.edu',
        'Computer Science and Engineering',
      ],
    ]
  );

  await writeSampleWorkbook(
    'students_sample.xlsx',
    'Students',
    ['roll_number', 'name', 'barcode_value', 'division', 'batch', 'photo'],
    [
      ['24CSE001', 'Sakshi Shinde', 'RIT24CSE001', 'A', 'A1', ''],
      ['24CSE002', 'Sanjana Sapkal', 'RIT24CSE002', 'A', 'A1', ''],
      ['24CSE003', 'Rohan Jadhav', 'RIT24CSE003', 'A', 'A2', ''],
      ['24CSE004', 'Pratiksha More', 'RIT24CSE004', 'A', 'A2', ''],
    ]
  );

  await writeSampleWorkbook(
    'timetable_sample.xlsx',
    'Timetable',
    [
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
    [
      [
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
      [
        'Monday',
        '10:00',
        '11:00',
        'CS302',
        'Operating Systems',
        'EMP202',
        'A',
        '',
        'CR-301',
        '2027-01-04',
      ],
      [
        'Monday',
        '11:15',
        '13:15',
        'CS301L',
        'DBMS Lab',
        'EMP201',
        'A',
        'A1',
        'LAB-1',
        '2027-01-04',
      ],
      [
        'Monday',
        '11:15',
        '13:15',
        'CS302L',
        'OS Lab',
        'EMP202',
        'A',
        'A2',
        'LAB-2',
        '2027-01-04',
      ],
    ]
  );

  console.log(`Generated sample Excel workbooks in ${SAMPLES_DIR}`);
}

if (require.main === module) {
  generateAllSamples().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { generateAllSamples };
