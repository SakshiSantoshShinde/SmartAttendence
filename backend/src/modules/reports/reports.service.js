const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const db = require('../../config/db');
const { AppError } = require('../../utils/errors');

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function resolveDateRange({ period = 'daily', date, month, fromDate, toDate }) {
  if (fromDate && toDate) {
    return { period, fromDate, toDate };
  }

  const today = todayIso();
  if (period === 'daily') {
    const target = date || today;
    return { period: 'daily', fromDate: target, toDate: target };
  }

  if (period === 'monthly') {
    const ym = month || today.slice(0, 7);
    const match = ym.match(/^(\d{4})-(\d{2})$/);
    if (!match) {
      throw new AppError(400, 'Invalid month format; expected YYYY-MM');
    }
    const y = Number(match[1]);
    const m = Number(match[2]);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      period: 'monthly',
      fromDate: `${ym}-01`,
      toDate: `${ym}-${String(lastDay).padStart(2, '0')}`,
    };
  }

  if (period === 'semester') {
    const start = fromDate || `${today.slice(0, 4)}-01-01`;
    const end = toDate || today;
    return { period: 'semester', fromDate: start, toDate: end };
  }

  throw new AppError(400, 'Invalid period; expected daily, monthly, or semester');
}

function buildWhereClause(user, query, dateRange) {
  const params = [dateRange.fromDate, dateRange.toDate];
  const conditions = [
    'ls.session_date >= $1::date',
    'ls.session_date <= $2::date',
  ];

  const isSuper = user.roles.includes('super_admin');
  const isHod = user.roles.includes('hod');

  if (isSuper) {
    if (query.departmentId) {
      params.push(Number(query.departmentId));
      conditions.push(`ls.department_id = $${params.length}`);
    }
  } else if (isHod) {
    if (!user.departmentId) {
      throw new AppError(403, 'HOD account is not linked to a department');
    }
    if (query.departmentId && Number(query.departmentId) !== user.departmentId) {
      throw new AppError(403, 'HOD can only view reports for their own department');
    }
    params.push(user.departmentId);
    conditions.push(`ls.department_id = $${params.length}`);
  } else {
    // Teacher / Class Coordinator: own taught sessions OR coordinated divisions
    params.push(user.id);
    conditions.push(
      `(ls.teacher_id = $${params.length} OR d.coordinator_id = $${params.length})`
    );
  }

  if (query.divisionId) {
    params.push(Number(query.divisionId));
    conditions.push(`ls.division_id = $${params.length}`);
  }
  if (query.subjectId) {
    params.push(Number(query.subjectId));
    conditions.push(`ls.subject_id = $${params.length}`);
  }
  if (query.studentId) {
    params.push(Number(query.studentId));
    conditions.push(`ar.student_id = $${params.length}`);
  }
  if (query.semester) {
    params.push(Number(query.semester));
    conditions.push(`d.semester = $${params.length}`);
  }

  return {
    whereSql: conditions.join(' AND '),
    params,
  };
}

function calcPercentage(present, total) {
  if (!total) return 0;
  return Number(((present * 100) / total).toFixed(2));
}

async function getSummaryReport(user, query = {}) {
  const dateRange = resolveDateRange(query);
  const groupBy = query.by || 'student';
  const threshold = query.threshold !== undefined ? Number(query.threshold) : 75;

  if (Number.isNaN(threshold) || threshold < 0 || threshold > 100) {
    throw new AppError(400, 'Threshold must be between 0 and 100');
  }

  const { whereSql, params } = buildWhereClause(user, query, dateRange);

  let sql;
  if (groupBy === 'student') {
    sql = `
      SELECT s.id AS student_id,
             s.roll_number,
             s.name AS student_name,
             d.id AS division_id,
             d.name AS division_name,
             d.year,
             d.semester,
             dept.code AS department_code,
             COUNT(ar.id)::int AS total_lectures,
             COUNT(ar.id) FILTER (WHERE ar.status = 'present')::int AS attended_lectures
      FROM attendance_records ar
      JOIN lecture_sessions ls ON ls.id = ar.session_id
      JOIN students s ON s.id = ar.student_id
      JOIN divisions d ON d.id = ls.division_id
      JOIN departments dept ON dept.id = ls.department_id
      WHERE ${whereSql}
      GROUP BY s.id, s.roll_number, s.name, d.id, d.name, d.year, d.semester, dept.code
      ORDER BY s.roll_number
    `;
  } else if (groupBy === 'subject') {
    sql = `
      SELECT subj.id AS subject_id,
             subj.code AS subject_code,
             subj.name AS subject_name,
             dept.code AS department_code,
             COUNT(DISTINCT ls.id)::int AS sessions_held,
             COUNT(ar.id)::int AS total_lectures,
             COUNT(ar.id) FILTER (WHERE ar.status = 'present')::int AS attended_lectures
      FROM attendance_records ar
      JOIN lecture_sessions ls ON ls.id = ar.session_id
      JOIN subjects subj ON subj.id = ls.subject_id
      JOIN divisions d ON d.id = ls.division_id
      JOIN departments dept ON dept.id = ls.department_id
      WHERE ${whereSql}
      GROUP BY subj.id, subj.code, subj.name, dept.code
      ORDER BY subj.code
    `;
  } else if (groupBy === 'division') {
    sql = `
      SELECT d.id AS division_id,
             d.name AS division_name,
             d.year,
             d.semester,
             dept.code AS department_code,
             COUNT(DISTINCT ls.id)::int AS sessions_held,
             COUNT(ar.id)::int AS total_lectures,
             COUNT(ar.id) FILTER (WHERE ar.status = 'present')::int AS attended_lectures
      FROM attendance_records ar
      JOIN lecture_sessions ls ON ls.id = ar.session_id
      JOIN divisions d ON d.id = ls.division_id
      JOIN departments dept ON dept.id = ls.department_id
      WHERE ${whereSql}
      GROUP BY d.id, d.name, d.year, d.semester, dept.code
      ORDER BY dept.code, d.year, d.semester, d.name
    `;
  } else if (groupBy === 'department') {
    sql = `
      SELECT dept.id AS department_id,
             dept.code AS department_code,
             dept.name AS department_name,
             COUNT(DISTINCT ls.id)::int AS sessions_held,
             COUNT(ar.id)::int AS total_lectures,
             COUNT(ar.id) FILTER (WHERE ar.status = 'present')::int AS attended_lectures
      FROM attendance_records ar
      JOIN lecture_sessions ls ON ls.id = ar.session_id
      JOIN divisions d ON d.id = ls.division_id
      JOIN departments dept ON dept.id = ls.department_id
      WHERE ${whereSql}
      GROUP BY dept.id, dept.code, dept.name
      ORDER BY dept.name
    `;
  } else {
    throw new AppError(400, 'Invalid "by" parameter; use student, subject, division, or department');
  }

  const res = await db.query(sql, params);
  const rows = res.rows.map((r) => {
    const percentage = calcPercentage(r.attended_lectures, r.total_lectures);
    return {
      ...r,
      percentage,
      belowThreshold: percentage < threshold,
    };
  });

  return {
    period: dateRange.period,
    fromDate: dateRange.fromDate,
    toDate: dateRange.toDate,
    groupBy,
    threshold,
    rows,
  };
}

async function getDefaultersReport(user, query = {}) {
  const summary = await getSummaryReport(user, { ...query, by: 'student' });
  const defaulters = summary.rows.filter((r) => r.percentage < summary.threshold);
  return {
    period: summary.period,
    fromDate: summary.fromDate,
    toDate: summary.toDate,
    threshold: summary.threshold,
    count: defaulters.length,
    defaulters,
  };
}

async function exportExcelReport(user, query = {}) {
  const summary = await getSummaryReport(user, query);
  const defaulters =
    summary.groupBy === 'student'
      ? {
          threshold: summary.threshold,
          defaulters: summary.rows.filter((r) => r.percentage < summary.threshold),
        }
      : await getDefaultersReport(user, query);

  const wb = new ExcelJS.Workbook();
  const wsSummary = wb.addWorksheet('Attendance Summary');

  wsSummary.addRow([
    `Smart Attendance Report (${summary.period.toUpperCase()})`,
    `From: ${summary.fromDate}`,
    `To: ${summary.toDate}`,
    `Grouped by: ${summary.groupBy}`,
  ]);
  wsSummary.getRow(1).font = { bold: true };
  wsSummary.addRow([]);

  if (summary.groupBy === 'student') {
    wsSummary.addRow([
      'Roll Number',
      'Student Name',
      'Department',
      'Division',
      'Attended',
      'Total',
      'Percentage (%)',
    ]);
    for (const r of summary.rows) {
      wsSummary.addRow([
        r.roll_number,
        r.student_name,
        r.department_code,
        `Y${r.year} Sem${r.semester} Div ${r.division_name}`,
        r.attended_lectures,
        r.total_lectures,
        r.percentage,
      ]);
    }
  } else if (summary.groupBy === 'subject') {
    wsSummary.addRow([
      'Subject Code',
      'Subject Name',
      'Department',
      'Sessions Held',
      'Attended Marks',
      'Total Marks',
      'Percentage (%)',
    ]);
    for (const r of summary.rows) {
      wsSummary.addRow([
        r.subject_code,
        r.subject_name,
        r.department_code,
        r.sessions_held,
        r.attended_lectures,
        r.total_lectures,
        r.percentage,
      ]);
    }
  } else if (summary.groupBy === 'division') {
    wsSummary.addRow([
      'Department',
      'Division',
      'Sessions Held',
      'Attended Marks',
      'Total Marks',
      'Percentage (%)',
    ]);
    for (const r of summary.rows) {
      wsSummary.addRow([
        r.department_code,
        `Y${r.year} Sem${r.semester} Div ${r.division_name}`,
        r.sessions_held,
        r.attended_lectures,
        r.total_lectures,
        r.percentage,
      ]);
    }
  } else {
    wsSummary.addRow([
      'Department Code',
      'Department Name',
      'Sessions Held',
      'Attended Marks',
      'Total Marks',
      'Percentage (%)',
    ]);
    for (const r of summary.rows) {
      wsSummary.addRow([
        r.department_code,
        r.department_name,
        r.sessions_held,
        r.attended_lectures,
        r.total_lectures,
        r.percentage,
      ]);
    }
  }

  wsSummary.getRow(3).font = { bold: true };
  wsSummary.columns.forEach((c) => {
    c.width = 22;
  });

  const wsDefaulters = wb.addWorksheet(`Below ${defaulters.threshold}%`);
  wsDefaulters.addRow([
    'Roll Number',
    'Student Name',
    'Department',
    'Division',
    'Attended',
    'Total',
    'Percentage (%)',
  ]);
  wsDefaulters.getRow(1).font = { bold: true };
  for (const d of defaulters.defaulters) {
    wsDefaulters.addRow([
      d.roll_number,
      d.student_name,
      d.department_code,
      `Y${d.year} Sem${d.semester} Div ${d.division_name}`,
      d.attended_lectures,
      d.total_lectures,
      d.percentage,
    ]);
  }
  wsDefaulters.columns.forEach((c) => {
    c.width = 22;
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

async function exportPdfReport(user, query = {}) {
  const summary = await getSummaryReport(user, query);
  const defaulters =
    summary.groupBy === 'student'
      ? {
          threshold: summary.threshold,
          defaulters: summary.rows.filter((r) => r.percentage < summary.threshold),
        }
      : await getDefaultersReport(user, query);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(18).text('RIT Smart Attendance Report', { align: 'center' });
    doc.moveDown(0.3);
    doc
      .fontSize(10)
      .text(
        `Period: ${summary.period.toUpperCase()} (${summary.fromDate} to ${summary.toDate}) | Grouped by: ${summary.groupBy} | Defaulter Threshold: < ${summary.threshold}%`,
        { align: 'center' }
      );
    doc.moveDown(1);

    doc.fontSize(13).text('Summary', { underline: true });
    doc.moveDown(0.4);
    doc.fontSize(10);

    if (summary.rows.length === 0) {
      doc.text('No attendance records found for the selected filters.');
    } else {
      for (const r of summary.rows) {
        let line;
        if (summary.groupBy === 'student') {
          line = `${r.roll_number} | ${r.student_name} (${r.department_code} Div ${r.division_name}) — ${r.attended_lectures}/${r.total_lectures} (${r.percentage}%)`;
        } else if (summary.groupBy === 'subject') {
          line = `${r.subject_code} ${r.subject_name} (${r.department_code}) — Sessions: ${r.sessions_held}, Avg: ${r.percentage}%`;
        } else if (summary.groupBy === 'division') {
          line = `${r.department_code} Y${r.year} Sem${r.semester} Div ${r.division_name} — Sessions: ${r.sessions_held}, Avg: ${r.percentage}%`;
        } else {
          line = `${r.department_code} ${r.department_name} — Sessions: ${r.sessions_held}, Avg: ${r.percentage}%`;
        }
        doc.text(line);
      }
    }

    doc.moveDown(1);
    doc
      .fontSize(13)
      .text(`Students Below ${defaulters.threshold}% (${defaulters.defaulters.length})`, {
        underline: true,
      });
    doc.moveDown(0.4);
    doc.fontSize(10);

    if (defaulters.defaulters.length === 0) {
      doc.text('No students below threshold.');
    } else {
      for (const d of defaulters.defaulters) {
        doc.text(
          `${d.roll_number} | ${d.student_name} (${d.department_code} Div ${d.division_name}) — ${d.attended_lectures}/${d.total_lectures} (${d.percentage}%)`
        );
      }
    }

    doc.end();
  });
}

module.exports = {
  resolveDateRange,
  getSummaryReport,
  getDefaultersReport,
  exportExcelReport,
  exportPdfReport,
};
