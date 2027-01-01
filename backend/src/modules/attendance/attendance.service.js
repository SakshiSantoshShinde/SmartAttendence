const db = require('../../config/db');
const { AppError } = require('../../utils/errors');

async function getRosterForClass({ divisionId, batchId = null, user }) {
  const divRes = await db.query(
    'SELECT id, department_id, coordinator_id FROM divisions WHERE id = $1',
    [divisionId]
  );
  if (divRes.rowCount === 0) {
    throw new AppError(404, 'Division not found');
  }
  const division = divRes.rows[0];

  const isSuper = user.roles.includes('super_admin');
  const isHod = user.roles.includes('hod') && user.departmentId === division.department_id;
  const isCoord = division.coordinator_id === user.id;

  if (!isSuper && !isHod && !isCoord) {
    const assignRes = await db.query(
      `SELECT 1 FROM teaching_assignments
       WHERE teacher_id = $1 AND division_id = $2 AND is_active = TRUE
       LIMIT 1`,
      [user.id, divisionId]
    );
    if (assignRes.rowCount === 0) {
      throw new AppError(403, 'Not authorized to access this class roster');
    }
  }

  const params = [divisionId];
  let batchClause = '';
  if (batchId) {
    params.push(batchId);
    batchClause = 'AND e.batch_id = $2';
  }

  const rosterRes = await db.query(
    `SELECT s.id AS student_id, s.roll_number, s.barcode_value, s.name,
            e.division_id, e.batch_id, b.name AS batch_name
     FROM enrolments e
     JOIN students s ON s.id = e.student_id
     LEFT JOIN batches b ON b.id = e.batch_id
     WHERE e.division_id = $1
       AND e.status = 'active'
       ${batchClause}
     ORDER BY s.roll_number`,
    params
  );

  // Also fetch other students in the same department/college? No, for privacy
  // we only return active students of this division so wrong-batch warnings can still
  // distinguish wrong-batch vs unknown barcode if needed, while keeping minimal data.
  return {
    divisionId,
    batchId,
    students: rosterRes.rows.map((r) => ({
      studentId: r.student_id,
      rollNumber: r.roll_number,
      barcodeValue: r.barcode_value,
      name: r.name,
      divisionId: r.division_id,
      batchId: r.batch_id,
      batchName: r.batch_name,
    })),
  };
}

async function submitSession(teacherUser, payload) {
  const {
    sessionId,
    assignmentId,
    sessionDate,
    startTime,
    endTime,
    scheduledSlotId = null,
    replacedSlotId = null,
    isExtra = false,
    presentEntries = [],
  } = payload;

  return db.withTransaction(async (client) => {
    // Idempotency check by client-generated session UUID
    const existingRes = await client.query(
      `SELECT id, teacher_id, assignment_id, division_id, batch_id, subject_id,
              session_date::text, start_time::text, end_time::text, submitted_at
       FROM lecture_sessions WHERE id = $1`,
      [sessionId]
    );

    if (existingRes.rowCount > 0) {
      const existing = existingRes.rows[0];
      if (existing.teacher_id !== teacherUser.id) {
        throw new AppError(409, 'Session ID belongs to another teacher');
      }
      const countsRes = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'present')::int AS present_count,
           COUNT(*) FILTER (WHERE status = 'absent')::int AS absent_count,
           COUNT(*)::int AS total_count
         FROM attendance_records WHERE session_id = $1`,
        [sessionId]
      );
      return {
        session: existing,
        deduplicated: true,
        presentCount: countsRes.rows[0].present_count,
        absentCount: countsRes.rows[0].absent_count,
        totalCount: countsRes.rows[0].total_count,
      };
    }

    // Verify teacher owns the teaching assignment
    const assignRes = await client.query(
      `SELECT ta.id, ta.teacher_id, ta.subject_id, ta.division_id, ta.batch_id,
              d.department_id
       FROM teaching_assignments ta
       JOIN divisions d ON d.id = ta.division_id
       WHERE ta.id = $1 AND ta.is_active = TRUE`,
      [assignmentId]
    );

    if (assignRes.rowCount === 0) {
      throw new AppError(404, 'Teaching assignment not found');
    }
    const assignment = assignRes.rows[0];
    if (assignment.teacher_id !== teacherUser.id) {
      throw new AppError(
        403,
        'You can only record attendance for your own assigned subject/class'
      );
    }

    if (scheduledSlotId) {
      const slotRes = await client.query(
        'SELECT id, assignment_id FROM timetable_slots WHERE id = $1',
        [scheduledSlotId]
      );
      if (slotRes.rowCount === 0 || slotRes.rows[0].assignment_id !== assignment.id) {
        throw new AppError(400, 'Invalid scheduledSlotId for this assignment');
      }
    }

    if (replacedSlotId) {
      const repRes = await client.query(
        `SELECT ts.id, ta.division_id
         FROM timetable_slots ts
         JOIN teaching_assignments ta ON ta.id = ts.assignment_id
         WHERE ts.id = $1`,
        [replacedSlotId]
      );
      if (repRes.rowCount === 0 || repRes.rows[0].division_id !== assignment.division_id) {
        throw new AppError(400, 'Replaced slot must belong to the same division');
      }
    }

    const sessionRes = await client.query(
      `INSERT INTO lecture_sessions
         (id, assignment_id, teacher_id, department_id, division_id, batch_id, subject_id,
          session_date, start_time, end_time, scheduled_slot_id, replaced_slot_id, is_extra)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::time, $10::time, $11, $12, $13)
       RETURNING id, teacher_id, assignment_id, division_id, batch_id, subject_id,
                 session_date::text, start_time::text, end_time::text,
                 scheduled_slot_id, replaced_slot_id, is_extra, submitted_at, updated_at`,
      [
        sessionId,
        assignment.id,
        teacherUser.id,
        assignment.department_id,
        assignment.division_id,
        assignment.batch_id,
        assignment.subject_id,
        sessionDate,
        startTime,
        endTime,
        scheduledSlotId,
        replacedSlotId,
        Boolean(isExtra),
      ]
    );

    const rosterParams = [assignment.division_id];
    let batchFilter = '';
    if (assignment.batch_id) {
      rosterParams.push(assignment.batch_id);
      batchFilter = 'AND e.batch_id = $2';
    }

    const rosterRes = await client.query(
      `SELECT e.student_id
       FROM enrolments e
       WHERE e.division_id = $1 AND e.status = 'active' ${batchFilter}`,
      rosterParams
    );

    const presentMap = new Map();
    for (const entry of presentEntries) {
      if (!presentMap.has(entry.studentId)) {
        presentMap.set(entry.studentId, entry.method || 'scan');
      }
    }

    let presentCount = 0;
    let absentCount = 0;

    for (const row of rosterRes.rows) {
      const method = presentMap.get(row.student_id);
      const isPresent = Boolean(method);
      const status = isPresent ? 'present' : 'absent';
      const finalMethod = isPresent ? method : 'auto_absent';

      await client.query(
        `INSERT INTO attendance_records (session_id, student_id, status, method)
         VALUES ($1, $2, $3, $4)`,
        [sessionId, row.student_id, status, finalMethod]
      );

      if (isPresent) presentCount += 1;
      else absentCount += 1;
    }

    return {
      session: sessionRes.rows[0],
      deduplicated: false,
      presentCount,
      absentCount,
      totalCount: presentCount + absentCount,
    };
  });
}

async function listSessions(user, { date, divisionId, subjectId } = {}) {
  const params = [];
  const conditions = [];

  if (user.roles.includes('super_admin')) {
    // all
  } else if (user.roles.includes('hod') && user.departmentId && !user.roles.includes('teacher')) {
    params.push(user.departmentId);
    conditions.push(`ls.department_id = $${params.length}`);
  } else if (user.roles.includes('hod') && user.departmentId) {
    params.push(user.id);
    params.push(user.departmentId);
    conditions.push(`(ls.teacher_id = $${params.length - 1} OR ls.department_id = $${params.length})`);
  } else {
    params.push(user.id);
    conditions.push(`ls.teacher_id = $${params.length}`);
  }

  if (date) {
    params.push(date);
    conditions.push(`ls.session_date = $${params.length}::date`);
  }
  if (divisionId) {
    params.push(Number(divisionId));
    conditions.push(`ls.division_id = $${params.length}`);
  }
  if (subjectId) {
    params.push(Number(subjectId));
    conditions.push(`ls.subject_id = $${params.length}`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await db.query(
    `SELECT ls.id, ls.teacher_id, u.name AS teacher_name,
            ls.division_id, d.name AS division_name, d.year, d.semester,
            ls.batch_id, b.name AS batch_name,
            ls.subject_id, s.code AS subject_code, s.name AS subject_name,
            dept.code AS department_code,
            ls.session_date::text, ls.start_time::text, ls.end_time::text,
            ls.scheduled_slot_id, ls.replaced_slot_id, ls.is_extra,
            ls.submitted_at, ls.updated_at,
            COUNT(ar.id) FILTER (WHERE ar.status = 'present')::int AS present_count,
            COUNT(ar.id) FILTER (WHERE ar.status = 'absent')::int AS absent_count
     FROM lecture_sessions ls
     JOIN users u ON u.id = ls.teacher_id
     JOIN divisions d ON d.id = ls.division_id
     JOIN departments dept ON dept.id = ls.department_id
     JOIN subjects s ON s.id = ls.subject_id
     LEFT JOIN batches b ON b.id = ls.batch_id
     LEFT JOIN attendance_records ar ON ar.session_id = ls.id
     ${where}
     GROUP BY ls.id, u.name, d.name, d.year, d.semester, b.name, s.code, s.name, dept.code
     ORDER BY ls.session_date DESC, ls.start_time DESC
     LIMIT 100`,
    params
  );

  return { sessions: res.rows };
}

async function getSessionDetails(sessionId, user) {
  const sessRes = await db.query(
    `SELECT ls.id, ls.teacher_id, u.name AS teacher_name,
            ls.department_id, dept.code AS department_code,
            ls.division_id, d.name AS division_name, d.year, d.semester,
            ls.batch_id, b.name AS batch_name,
            ls.subject_id, s.code AS subject_code, s.name AS subject_name,
            ls.session_date::text, ls.start_time::text, ls.end_time::text,
            ls.scheduled_slot_id, ls.replaced_slot_id, ls.is_extra,
            ls.submitted_at, ls.updated_at
     FROM lecture_sessions ls
     JOIN users u ON u.id = ls.teacher_id
     JOIN departments dept ON dept.id = ls.department_id
     JOIN divisions d ON d.id = ls.division_id
     JOIN subjects s ON s.id = ls.subject_id
     LEFT JOIN batches b ON b.id = ls.batch_id
     WHERE ls.id = $1`,
    [sessionId]
  );

  if (sessRes.rowCount === 0) {
    throw new AppError(404, 'Lecture session not found');
  }
  const session = sessRes.rows[0];

  const isOwner = session.teacher_id === user.id;
  const isSuper = user.roles.includes('super_admin');
  const isDeptHod =
    user.roles.includes('hod') && user.departmentId === session.department_id;

  if (!isOwner && !isSuper && !isDeptHod) {
    throw new AppError(403, 'Not authorized to view this attendance session');
  }

  const recordsRes = await db.query(
    `SELECT ar.student_id, s.roll_number, s.barcode_value, s.name,
            ar.status, ar.method, ar.marked_at
     FROM attendance_records ar
     JOIN students s ON s.id = ar.student_id
     WHERE ar.session_id = $1
     ORDER BY s.roll_number`,
    [sessionId]
  );

  return {
    session,
    records: recordsRes.rows.map((r) => ({
      studentId: r.student_id,
      rollNumber: r.roll_number,
      barcodeValue: r.barcode_value,
      name: r.name,
      status: r.status,
      method: r.method,
      markedAt: r.marked_at,
    })),
  };
}

/**
 * Only the teacher who submitted the session can edit it directly, with no approval
 * and without storing or exposing a change history.
 */
async function editSessionAttendance(sessionId, teacherUser, updates) {
  return db.withTransaction(async (client) => {
    const sessRes = await client.query(
      'SELECT id, teacher_id FROM lecture_sessions WHERE id = $1',
      [sessionId]
    );
    if (sessRes.rowCount === 0) {
      throw new AppError(404, 'Lecture session not found');
    }
    if (sessRes.rows[0].teacher_id !== teacherUser.id) {
      throw new AppError(
        403,
        'Only the teacher who submitted this session can edit its attendance'
      );
    }

    for (const item of updates) {
      const nextMethod =
        item.status === 'present'
          ? item.method === 'scan'
            ? 'scan'
            : 'manual'
          : 'auto_absent';

      await client.query(
        `UPDATE attendance_records
         SET status = $1, method = $2, marked_at = NOW()
         WHERE session_id = $3 AND student_id = $4`,
        [item.status, nextMethod, sessionId, item.studentId]
      );
    }

    await client.query(
      'UPDATE lecture_sessions SET updated_at = NOW() WHERE id = $1',
      [sessionId]
    );

    const countsRes = await client.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'present')::int AS present_count,
         COUNT(*) FILTER (WHERE status = 'absent')::int AS absent_count
       FROM attendance_records WHERE session_id = $1`,
      [sessionId]
    );

    return {
      sessionId,
      presentCount: countsRes.rows[0].present_count,
      absentCount: countsRes.rows[0].absent_count,
    };
  });
}

module.exports = {
  getRosterForClass,
  submitSession,
  listSessions,
  getSessionDetails,
  editSessionAttendance,
};
