const db = require('../../config/db');
const env = require('../../config/env');
const { AppError } = require('../../utils/errors');
const {
  generateRandomToken,
  hashToken,
  isAllowedCollegeEmail,
} = require('../../utils/tokens');
const { sendActivationEmail } = require('../auth/mailer');
const {
  readExcelRows,
  cellToString,
  parseExcelDate,
  parseExcelTime,
  parseDayOfWeek,
} = require('./excelParser');

function timeToMinutes(hhmmss) {
  const [h, m] = hhmmss.split(':').map(Number);
  return h * 60 + m;
}

function timesOverlap(s1, e1, s2, e2) {
  return timeToMinutes(s1) < timeToMinutes(e2) && timeToMinutes(s2) < timeToMinutes(e1);
}

function datesOverlap(from1, to1, from2, to2) {
  const end1 = to1 || '9999-12-31';
  const end2 = to2 || '9999-12-31';
  return from1 <= end2 && from2 <= end1;
}

function subtractOneDay(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

async function processHodsUpload(buffer) {
  const rows = await readExcelRows(buffer, [
    'name',
    'employee_id',
    'email',
    'programme',
    'department',
  ]);

  const deptRes = await db.query(
    `SELECT d.id, d.name AS dept_name, d.code AS dept_code,
            p.id AS prog_id, p.name AS prog_name, p.code AS prog_code
     FROM departments d
     JOIN programmes p ON p.id = d.programme_id`
  );

  const findDepartment = (progRaw, deptRaw) => {
    const pNorm = progRaw.toLowerCase();
    const dNorm = deptRaw.toLowerCase();
    return deptRes.rows.find(
      (r) =>
        (r.prog_name.toLowerCase() === pNorm || r.prog_code.toLowerCase() === pNorm) &&
        (r.dept_name.toLowerCase() === dNorm || r.dept_code.toLowerCase() === dNorm)
    );
  };

  const errors = [];
  const seenEmails = new Set();
  const seenEmpIds = new Set();
  const validRows = [];

  for (const { rowNumber, raw } of rows) {
    const name = cellToString(raw.name);
    const employeeId = cellToString(raw.employee_id).toUpperCase();
    const email = cellToString(raw.email).toLowerCase();
    const programme = cellToString(raw.programme);
    const department = cellToString(raw.department);

    let rowHasError = false;
    if (!name) {
      errors.push({ row: rowNumber, field: 'name', message: 'Name is required' });
      rowHasError = true;
    }
    if (!employeeId) {
      errors.push({ row: rowNumber, field: 'employee_id', message: 'Employee ID is required' });
      rowHasError = true;
    } else if (seenEmpIds.has(employeeId)) {
      errors.push({ row: rowNumber, field: 'employee_id', message: 'Duplicate employee ID in sheet' });
      rowHasError = true;
    }

    if (!email) {
      errors.push({ row: rowNumber, field: 'email', message: 'Email is required' });
      rowHasError = true;
    } else if (!isAllowedCollegeEmail(email)) {
      errors.push({
        row: rowNumber,
        field: 'email',
        message: `Email must use @${env.allowedEmailDomain}`,
      });
      rowHasError = true;
    } else if (seenEmails.has(email)) {
      errors.push({ row: rowNumber, field: 'email', message: 'Duplicate email in sheet' });
      rowHasError = true;
    }

    const deptMatch = programme && department ? findDepartment(programme, department) : null;
    if (!deptMatch) {
      errors.push({
        row: rowNumber,
        field: 'department',
        message: `Unknown programme/department combination: ${programme} / ${department}`,
      });
      rowHasError = true;
    }

    if (employeeId) seenEmpIds.add(employeeId);
    if (email) seenEmails.add(email);

    if (!rowHasError) {
      validRows.push({
        rowNumber,
        name,
        employeeId,
        email,
        departmentId: deptMatch.id,
      });
    }
  }

  let createdCount = 0;
  let skippedCount = 0;
  const emailsToSend = [];

  await db.withTransaction(async (client) => {
    for (const item of validRows) {
      const existingByEmail = await client.query(
        'SELECT id, employee_id FROM users WHERE LOWER(email) = $1',
        [item.email]
      );
      const existingByEmp = await client.query(
        'SELECT id, email FROM users WHERE employee_id = $1',
        [item.employeeId]
      );

      if (existingByEmail.rowCount > 0 && existingByEmp.rowCount > 0) {
        if (existingByEmail.rows[0].id !== existingByEmp.rows[0].id) {
          errors.push({
            row: item.rowNumber,
            field: 'email',
            message: 'Email and Employee ID belong to two different existing users',
          });
          continue;
        }
        const userId = existingByEmail.rows[0].id;
        await client.query(
          `INSERT INTO user_roles (user_id, role) VALUES ($1, 'hod')
           ON CONFLICT (user_id, role) DO NOTHING`,
          [userId]
        );
        skippedCount += 1;
        continue;
      }

      if (existingByEmail.rowCount > 0 || existingByEmp.rowCount > 0) {
        errors.push({
          row: item.rowNumber,
          field: existingByEmail.rowCount > 0 ? 'email' : 'employee_id',
          message: 'Conflicts with an existing user record',
        });
        continue;
      }

      const rawToken = generateRandomToken();
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

      const ins = await client.query(
        `INSERT INTO users
           (employee_id, name, email, department_id, status, activation_token_hash, activation_expires_at)
         VALUES ($1, $2, $3, $4, 'pending_activation', $5, $6)
         RETURNING id`,
        [item.employeeId, item.name, item.email, item.departmentId, tokenHash, expiresAt]
      );
      const userId = ins.rows[0].id;

      await client.query(
        `INSERT INTO user_roles (user_id, role) VALUES ($1, 'hod')
         ON CONFLICT (user_id, role) DO NOTHING`,
        [userId]
      );

      createdCount += 1;
      emailsToSend.push({ name: item.name, email: item.email, token: rawToken });
    }
  });

  for (const mail of emailsToSend) {
    await sendActivationEmail(mail);
  }

  return {
    createdCount,
    skippedCount,
    errorCount: errors.length,
    errors,
  };
}

async function processTeachersUpload(buffer, hodUser) {
  if (!hodUser.departmentId) {
    throw new AppError(400, 'HOD account is not linked to any department');
  }

  const deptRes = await db.query(
    'SELECT id, name, code FROM departments WHERE id = $1',
    [hodUser.departmentId]
  );
  if (deptRes.rowCount === 0) {
    throw new AppError(404, 'HOD department not found');
  }
  const hodDept = deptRes.rows[0];

  const rows = await readExcelRows(buffer, ['name', 'employee_id', 'email', 'department']);

  const errors = [];
  const seenEmails = new Set();
  const seenEmpIds = new Set();
  const validRows = [];

  for (const { rowNumber, raw } of rows) {
    const name = cellToString(raw.name);
    const employeeId = cellToString(raw.employee_id).toUpperCase();
    const email = cellToString(raw.email).toLowerCase();
    const dept = cellToString(raw.department);

    let rowHasError = false;
    if (!name) {
      errors.push({ row: rowNumber, field: 'name', message: 'Name is required' });
      rowHasError = true;
    }
    if (!employeeId) {
      errors.push({ row: rowNumber, field: 'employee_id', message: 'Employee ID is required' });
      rowHasError = true;
    } else if (seenEmpIds.has(employeeId)) {
      errors.push({ row: rowNumber, field: 'employee_id', message: 'Duplicate employee ID in sheet' });
      rowHasError = true;
    }

    if (!email) {
      errors.push({ row: rowNumber, field: 'email', message: 'Email is required' });
      rowHasError = true;
    } else if (!isAllowedCollegeEmail(email)) {
      errors.push({
        row: rowNumber,
        field: 'email',
        message: `Email must use @${env.allowedEmailDomain}`,
      });
      rowHasError = true;
    } else if (seenEmails.has(email)) {
      errors.push({ row: rowNumber, field: 'email', message: 'Duplicate email in sheet' });
      rowHasError = true;
    }

    const deptMatches =
      dept.toLowerCase() === hodDept.name.toLowerCase() ||
      dept.toLowerCase() === hodDept.code.toLowerCase();
    if (!deptMatches) {
      errors.push({
        row: rowNumber,
        field: 'department',
        message: `Department '${dept}' does not match your department (${hodDept.name})`,
      });
      rowHasError = true;
    }

    if (employeeId) seenEmpIds.add(employeeId);
    if (email) seenEmails.add(email);

    if (!rowHasError) {
      validRows.push({ rowNumber, name, employeeId, email });
    }
  }

  let createdCount = 0;
  let skippedCount = 0;
  const emailsToSend = [];

  await db.withTransaction(async (client) => {
    for (const item of validRows) {
      const existingByEmail = await client.query(
        'SELECT id FROM users WHERE LOWER(email) = $1',
        [item.email]
      );
      const existingByEmp = await client.query(
        'SELECT id FROM users WHERE employee_id = $1',
        [item.employeeId]
      );

      if (existingByEmail.rowCount > 0 && existingByEmp.rowCount > 0) {
        if (existingByEmail.rows[0].id !== existingByEmp.rows[0].id) {
          errors.push({
            row: item.rowNumber,
            field: 'email',
            message: 'Email and Employee ID belong to two different existing users',
          });
          continue;
        }
        const userId = existingByEmail.rows[0].id;
        await client.query(
          `INSERT INTO user_roles (user_id, role) VALUES ($1, 'teacher')
           ON CONFLICT (user_id, role) DO NOTHING`,
          [userId]
        );
        skippedCount += 1;
        continue;
      }

      if (existingByEmail.rowCount > 0 || existingByEmp.rowCount > 0) {
        errors.push({
          row: item.rowNumber,
          field: existingByEmail.rowCount > 0 ? 'email' : 'employee_id',
          message: 'Conflicts with an existing user record',
        });
        continue;
      }

      const rawToken = generateRandomToken();
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

      const ins = await client.query(
        `INSERT INTO users
           (employee_id, name, email, department_id, status, activation_token_hash, activation_expires_at)
         VALUES ($1, $2, $3, $4, 'pending_activation', $5, $6)
         RETURNING id`,
        [item.employeeId, item.name, item.email, hodDept.id, tokenHash, expiresAt]
      );
      const userId = ins.rows[0].id;

      await client.query(
        `INSERT INTO user_roles (user_id, role) VALUES ($1, 'teacher')
         ON CONFLICT (user_id, role) DO NOTHING`,
        [userId]
      );

      createdCount += 1;
      emailsToSend.push({ name: item.name, email: item.email, token: rawToken });
    }
  });

  for (const mail of emailsToSend) {
    await sendActivationEmail(mail);
  }

  return {
    createdCount,
    skippedCount,
    errorCount: errors.length,
    errors,
  };
}

async function resolveCoordinatorDivision(coordinatorId, divisionIdParam) {
  const divRes = await db.query(
    `SELECT id, department_id, year, semester, name, academic_year, coordinator_id
     FROM divisions
     WHERE coordinator_id = $1 AND is_active = TRUE`,
    [coordinatorId]
  );

  if (divRes.rowCount === 0) {
    throw new AppError(403, 'You are not assigned as Class Coordinator for any division');
  }

  if (divisionIdParam) {
    const match = divRes.rows.find((d) => d.id === Number(divisionIdParam));
    if (!match) {
      throw new AppError(403, 'You do not coordinate the specified division');
    }
    return match;
  }

  return divRes.rows[0];
}

async function processStudentsUpload(buffer, coordinatorUser, divisionIdParam) {
  const division = await resolveCoordinatorDivision(coordinatorUser.id, divisionIdParam);
  const rows = await readExcelRows(buffer, [
    'roll_number',
    'name',
    'barcode_value',
    'division',
  ]);

  const errors = [];
  const seenRoll = new Set();
  const seenBarcode = new Set();
  const validRows = [];

  for (const { rowNumber, raw } of rows) {
    const rollNumber = cellToString(raw.roll_number).toUpperCase();
    const name = cellToString(raw.name);
    const barcodeValue = cellToString(raw.barcode_value);
    const divName = cellToString(raw.division).toUpperCase();
    const batchName = cellToString(raw.batch).toUpperCase();

    let rowHasError = false;
    if (!rollNumber) {
      errors.push({ row: rowNumber, field: 'roll_number', message: 'Roll number is required' });
      rowHasError = true;
    } else if (seenRoll.has(rollNumber)) {
      errors.push({ row: rowNumber, field: 'roll_number', message: 'Duplicate roll number in sheet' });
      rowHasError = true;
    }

    if (!name) {
      errors.push({ row: rowNumber, field: 'name', message: 'Student name is required' });
      rowHasError = true;
    }

    if (!barcodeValue) {
      errors.push({ row: rowNumber, field: 'barcode_value', message: 'Barcode value is required' });
      rowHasError = true;
    } else if (seenBarcode.has(barcodeValue)) {
      errors.push({ row: rowNumber, field: 'barcode_value', message: 'Duplicate barcode value in sheet' });
      rowHasError = true;
    }

    if (divName !== division.name.toUpperCase()) {
      errors.push({
        row: rowNumber,
        field: 'division',
        message: `Division '${divName}' does not match your assigned division '${division.name}'`,
      });
      rowHasError = true;
    }

    if (rollNumber) seenRoll.add(rollNumber);
    if (barcodeValue) seenBarcode.add(barcodeValue);

    if (!rowHasError) {
      validRows.push({ rowNumber, rollNumber, name, barcodeValue, batchName });
    }
  }

  let upsertedCount = 0;
  await db.withTransaction(async (client) => {
    for (const item of validRows) {
      const existingBarcode = await client.query(
        'SELECT id, department_id, roll_number FROM students WHERE barcode_value = $1',
        [item.barcodeValue]
      );
      const existingRoll = await client.query(
        'SELECT id, barcode_value FROM students WHERE department_id = $1 AND roll_number = $2',
        [division.department_id, item.rollNumber]
      );

      let studentId;
      if (existingBarcode.rowCount > 0 && existingRoll.rowCount > 0) {
        if (existingBarcode.rows[0].id !== existingRoll.rows[0].id) {
          errors.push({
            row: item.rowNumber,
            field: 'barcode_value',
            message: 'Barcode and Roll Number conflict with different existing students',
          });
          continue;
        }
        studentId = existingBarcode.rows[0].id;
        await client.query(
          'UPDATE students SET name = $1, updated_at = NOW() WHERE id = $2',
          [item.name, studentId]
        );
      } else if (existingBarcode.rowCount > 0) {
        errors.push({
          row: item.rowNumber,
          field: 'barcode_value',
          message: 'Barcode value is already assigned to another student',
        });
        continue;
      } else if (existingRoll.rowCount > 0) {
        errors.push({
          row: item.rowNumber,
          field: 'roll_number',
          message: 'Roll number already exists in department with a different barcode',
        });
        continue;
      } else {
        const ins = await client.query(
          `INSERT INTO students (roll_number, barcode_value, name, department_id)
           VALUES ($1, $2, $3, $4)
           RETURNING id`,
          [item.rollNumber, item.barcodeValue, item.name, division.department_id]
        );
        studentId = ins.rows[0].id;
      }

      let batchId = null;
      if (item.batchName) {
        const bRes = await client.query(
          `INSERT INTO batches (division_id, name)
           VALUES ($1, $2)
           ON CONFLICT (division_id, name) DO UPDATE SET name = EXCLUDED.name
           RETURNING id`,
          [division.id, item.batchName]
        );
        batchId = bRes.rows[0].id;
      }

      await client.query(
        `INSERT INTO enrolments (student_id, division_id, batch_id, academic_year, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (student_id, division_id)
         DO UPDATE SET batch_id = EXCLUDED.batch_id, status = 'active'`,
        [studentId, division.id, batchId, division.academic_year]
      );

      upsertedCount += 1;
    }
  });

  return {
    divisionId: division.id,
    upsertedCount,
    errorCount: errors.length,
    errors,
  };
}

async function processTimetableUpload(buffer, coordinatorUser, divisionIdParam, defaultValidFrom) {
  const division = await resolveCoordinatorDivision(coordinatorUser.id, divisionIdParam);
  const rows = await readExcelRows(buffer, [
    'day',
    'start_time',
    'end_time',
    'subject_code',
    'subject_name',
    'teacher_id',
    'division',
    'valid_from',
  ]);

  const errors = [];
  const parsedRows = [];
  const subjectCodeNamesInSheet = new Map();

  for (const { rowNumber, raw } of rows) {
    const dayOfWeek = parseDayOfWeek(raw.day);
    const startTime = parseExcelTime(raw.start_time);
    const endTime = parseExcelTime(raw.end_time);
    const subjectCode = cellToString(raw.subject_code).toUpperCase();
    const subjectName = cellToString(raw.subject_name);
    const teacherEmpId = cellToString(raw.teacher_id).toUpperCase();
    const divName = cellToString(raw.division).toUpperCase();
    const batchName = cellToString(raw.batch).toUpperCase();
    const room = cellToString(raw.room);
    const validFrom = parseExcelDate(raw.valid_from) || defaultValidFrom || null;

    if (!dayOfWeek) {
      errors.push({ row: rowNumber, field: 'day', message: 'Invalid day of week' });
    }
    if (!startTime) {
      errors.push({ row: rowNumber, field: 'start_time', message: 'Invalid start time' });
    }
    if (!endTime) {
      errors.push({ row: rowNumber, field: 'end_time', message: 'Invalid end time' });
    }
    if (startTime && endTime && timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      errors.push({
        row: rowNumber,
        field: 'end_time',
        message: 'End time must be after start time',
      });
    }
    if (!subjectCode) {
      errors.push({ row: rowNumber, field: 'subject_code', message: 'Subject code is required' });
    }
    if (!subjectName) {
      errors.push({ row: rowNumber, field: 'subject_name', message: 'Subject name is required' });
    }
    if (!teacherEmpId) {
      errors.push({ row: rowNumber, field: 'teacher_id', message: 'Teacher ID is required' });
    }
    if (divName !== division.name.toUpperCase()) {
      errors.push({
        row: rowNumber,
        field: 'division',
        message: `Division '${divName}' does not match your assigned division '${division.name}'`,
      });
    }
    if (!validFrom) {
      errors.push({ row: rowNumber, field: 'valid_from', message: 'Valid from date (YYYY-MM-DD) is required' });
    }

    if (subjectCode && subjectName) {
      const existingSheetName = subjectCodeNamesInSheet.get(subjectCode);
      if (existingSheetName && existingSheetName.toLowerCase() !== subjectName.toLowerCase()) {
        errors.push({
          row: rowNumber,
          field: 'subject_code',
          message: `Conflicting subject code '${subjectCode}': mapped to both '${existingSheetName}' and '${subjectName}'`,
        });
      } else {
        subjectCodeNamesInSheet.set(subjectCode, subjectName);
      }
    }

    parsedRows.push({
      rowNumber,
      dayOfWeek,
      startTime,
      endTime,
      subjectCode,
      subjectName,
      teacherEmpId,
      batchName,
      room,
      validFrom,
    });
  }

  // Validate teacher IDs & subject codes (department-scoped) against DB
  const empIds = [...new Set(parsedRows.map((r) => r.teacherEmpId).filter(Boolean))];
  const teachersRes = empIds.length
    ? await db.query(
        `SELECT id, employee_id, status FROM users WHERE employee_id = ANY($1::varchar[])`,
        [empIds]
      )
    : { rows: [] };
  const teacherByEmpId = new Map(teachersRes.rows.map((t) => [t.employee_id.toUpperCase(), t]));

  const deptSubjectsRes = await db.query(
    'SELECT id, code, name FROM subjects WHERE department_id = $1',
    [division.department_id]
  );
  const subjectByCode = new Map(deptSubjectsRes.rows.map((s) => [s.code.toUpperCase(), s]));

  for (const row of parsedRows) {
    if (row.teacherEmpId) {
      const teacher = teacherByEmpId.get(row.teacherEmpId);
      if (!teacher) {
        errors.push({
          row: row.rowNumber,
          field: 'teacher_id',
          message: `Unknown teacher ID '${row.teacherEmpId}'`,
        });
      } else if (teacher.status === 'disabled') {
        errors.push({
          row: row.rowNumber,
          field: 'teacher_id',
          message: `Teacher '${row.teacherEmpId}' is disabled`,
        });
      } else {
        row.teacherId = teacher.id;
      }
    }

    if (row.subjectCode && row.subjectName) {
      const existingSubj = subjectByCode.get(row.subjectCode);
      if (existingSubj && existingSubj.name.toLowerCase() !== row.subjectName.toLowerCase()) {
        errors.push({
          row: row.rowNumber,
          field: 'subject_code',
          message: `Conflicting subject code '${row.subjectCode}' in department: existing is '${existingSubj.name}'`,
        });
      }
    }
  }

  // Intra-sheet clash detection (division/batch + teacher)
  for (let i = 0; i < parsedRows.length; i += 1) {
    const a = parsedRows[i];
    if (!a.dayOfWeek || !a.startTime || !a.endTime || !a.validFrom) continue;

    for (let j = i + 1; j < parsedRows.length; j += 1) {
      const b = parsedRows[j];
      if (!b.dayOfWeek || !b.startTime || !b.endTime || !b.validFrom) continue;
      if (a.dayOfWeek !== b.dayOfWeek) continue;
      if (!timesOverlap(a.startTime, a.endTime, b.startTime, b.endTime)) continue;
      if (!datesOverlap(a.validFrom, null, b.validFrom, null)) continue;

      const sameBatchOrWhole = !a.batchName || !b.batchName || a.batchName === b.batchName;
      if (sameBatchOrWhole) {
        errors.push({
          row: b.rowNumber,
          field: 'start_time',
          message: `Time slot clashes with row ${a.rowNumber} for division ${division.name}`,
        });
      }
      if (a.teacherEmpId && b.teacherEmpId && a.teacherEmpId === b.teacherEmpId) {
        errors.push({
          row: b.rowNumber,
          field: 'teacher_id',
          message: `Teacher ${b.teacherEmpId} has a clashing slot in row ${a.rowNumber}`,
        });
      }
    }
  }

  // Check teacher clashes against OTHER active divisions in DB
  const teacherIds = [...new Set(parsedRows.map((r) => r.teacherId).filter(Boolean))];
  if (teacherIds.length > 0) {
    const otherSlotsRes = await db.query(
      `SELECT ts.day_of_week, ts.start_time::text, ts.end_time::text,
              ts.valid_from::text, ts.valid_to::text,
              ta.teacher_id, d.name AS division_name
       FROM timetable_slots ts
       JOIN teaching_assignments ta ON ta.id = ts.assignment_id
       JOIN divisions d ON d.id = ta.division_id
       WHERE ta.teacher_id = ANY($1::int[])
         AND ta.division_id <> $2`,
      [teacherIds, division.id]
    );

    for (const row of parsedRows) {
      if (!row.teacherId || !row.dayOfWeek || !row.startTime || !row.endTime || !row.validFrom) {
        continue;
      }
      const clash = otherSlotsRes.rows.find(
        (s) =>
          s.teacher_id === row.teacherId &&
          Number(s.day_of_week) === row.dayOfWeek &&
          timesOverlap(row.startTime, row.endTime, s.start_time, s.end_time) &&
          datesOverlap(row.validFrom, null, s.valid_from, s.valid_to)
      );
      if (clash) {
        errors.push({
          row: row.rowNumber,
          field: 'teacher_id',
          message: `Teacher ${row.teacherEmpId} already has a clashing slot in division ${clash.division_name}`,
        });
      }
    }
  }

  if (errors.length > 0) {
    throw new AppError(400, 'Timetable upload rejected due to validation errors', {
      errors,
    });
  }

  const minValidFrom = parsedRows.reduce(
    (min, r) => (r.validFrom < min ? r.validFrom : min),
    parsedRows[0].validFrom
  );
  const closeDate = subtractOneDay(minValidFrom);

  const slotsCreated = await db.withTransaction(async (client) => {
    // Close prior active slots for this division from minValidFrom - 1 day (leaves historical records unchanged)
    await client.query(
      `UPDATE timetable_slots ts
       SET valid_to = $2::date
       FROM teaching_assignments ta
       WHERE ts.assignment_id = ta.id
         AND ta.division_id = $1
         AND ts.valid_from < $3::date
         AND (ts.valid_to IS NULL OR ts.valid_to >= $3::date)`,
      [division.id, closeDate, minValidFrom]
    );

    // Replace unstarted future slots on or after minValidFrom for this division
    await client.query(
      `DELETE FROM timetable_slots ts
       USING teaching_assignments ta
       WHERE ts.assignment_id = ta.id
         AND ta.division_id = $1
         AND ts.valid_from >= $2::date`,
      [division.id, minValidFrom]
    );

    let count = 0;
    for (const row of parsedRows) {
      const subjRes = await client.query(
        `INSERT INTO subjects (department_id, code, name, semester)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (department_id, code) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [division.department_id, row.subjectCode, row.subjectName, division.semester]
      );
      const subjectId = subjRes.rows[0].id;

      let batchId = null;
      if (row.batchName) {
        const bRes = await client.query(
          `INSERT INTO batches (division_id, name)
           VALUES ($1, $2)
           ON CONFLICT (division_id, name) DO UPDATE SET name = EXCLUDED.name
           RETURNING id`,
          [division.id, row.batchName]
        );
        batchId = bRes.rows[0].id;
      }

      const existingAssign = await client.query(
        `SELECT id FROM teaching_assignments
         WHERE teacher_id = $1 AND subject_id = $2 AND division_id = $3
           AND COALESCE(batch_id, 0) = COALESCE($4::int, 0) AND academic_year = $5`,
        [row.teacherId, subjectId, division.id, batchId, division.academic_year]
      );

      let assignmentId;
      if (existingAssign.rowCount > 0) {
        assignmentId = existingAssign.rows[0].id;
        await client.query(
          'UPDATE teaching_assignments SET is_active = TRUE WHERE id = $1',
          [assignmentId]
        );
      } else {
        const aRes = await client.query(
          `INSERT INTO teaching_assignments
             (teacher_id, subject_id, division_id, batch_id, academic_year, is_active)
           VALUES ($1, $2, $3, $4, $5, TRUE)
           RETURNING id`,
          [row.teacherId, subjectId, division.id, batchId, division.academic_year]
        );
        assignmentId = aRes.rows[0].id;
      }

      await client.query(
        `INSERT INTO timetable_slots
           (assignment_id, day_of_week, start_time, end_time, room, valid_from, valid_to)
         VALUES ($1, $2, $3::time, $4::time, $5, $6::date, NULL)`,
        [
          assignmentId,
          row.dayOfWeek,
          row.startTime,
          row.endTime,
          row.room || null,
          row.validFrom,
        ]
      );
      count += 1;
    }

    return count;
  });

  return {
    divisionId: division.id,
    validFrom: minValidFrom,
    slotsCreated,
    errorCount: 0,
    errors: [],
  };
}

module.exports = {
  processHodsUpload,
  processTeachersUpload,
  processStudentsUpload,
  processTimetableUpload,
};
