const db = require('../../config/db');
const attendanceService = require('../attendance/attendance.service');

function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function getOfflineSyncBundle(teacherId) {
  const todayStr = getTodayDateString();

  const holidaysRes = await db.query(
    `SELECT holiday_date::text AS holiday_date, name
     FROM holidays
     WHERE holiday_date >= ($1::date - INTERVAL '7 days')
     ORDER BY holiday_date`,
    [todayStr]
  );

  const assignRes = await db.query(
    `SELECT ta.id AS assignment_id,
            ta.division_id,
            ta.batch_id,
            ta.subject_id,
            ta.academic_year,
            s.code AS subject_code,
            s.name AS subject_name,
            d.name AS division_name,
            d.year,
            d.semester,
            dept.id AS department_id,
            dept.name AS department_name,
            dept.code AS department_code,
            b.name AS batch_name
     FROM teaching_assignments ta
     JOIN subjects s ON s.id = ta.subject_id
     JOIN divisions d ON d.id = ta.division_id
     JOIN departments dept ON dept.id = d.department_id
     LEFT JOIN batches b ON b.id = ta.batch_id
     WHERE ta.teacher_id = $1
       AND ta.is_active = TRUE
       AND d.is_active = TRUE
     ORDER BY dept.code, d.year, d.semester, d.name, s.code`,
    [teacherId]
  );

  const assignmentIds = assignRes.rows.map((a) => a.assignment_id);
  const divisionIds = [...new Set(assignRes.rows.map((a) => a.division_id))];

  let slots = [];
  if (assignmentIds.length > 0) {
    const slotsRes = await db.query(
      `SELECT ts.id AS slot_id,
              ts.assignment_id,
              ts.day_of_week,
              ts.start_time::text AS start_time,
              ts.end_time::text AS end_time,
              ts.room,
              ts.valid_from::text AS valid_from,
              ts.valid_to::text AS valid_to
       FROM timetable_slots ts
       WHERE ts.assignment_id = ANY($1::int[])
         AND (ts.valid_to IS NULL OR ts.valid_to >= $2::date)
       ORDER BY ts.day_of_week, ts.start_time`,
      [assignmentIds, todayStr]
    );
    slots = slotsRes.rows;
  }

  let students = [];
  if (divisionIds.length > 0) {
    const studRes = await db.query(
      `SELECT s.id AS student_id,
              s.roll_number,
              s.barcode_value,
              s.name,
              e.division_id,
              e.batch_id,
              b.name AS batch_name
       FROM enrolments e
       JOIN students s ON s.id = e.student_id
       LEFT JOIN batches b ON b.id = e.batch_id
       WHERE e.division_id = ANY($1::int[])
         AND e.status = 'active'
       ORDER BY e.division_id, s.roll_number`,
      [divisionIds]
    );
    students = studRes.rows;
  }

  return {
    syncedAt: new Date().toISOString(),
    holidays: holidaysRes.rows.map((h) => ({
      holidayDate: h.holiday_date,
      name: h.name,
    })),
    assignments: assignRes.rows.map((a) => ({
      assignmentId: a.assignment_id,
      divisionId: a.division_id,
      divisionName: a.division_name,
      year: a.year,
      semester: a.semester,
      academicYear: a.academic_year,
      departmentId: a.department_id,
      departmentName: a.department_name,
      departmentCode: a.department_code,
      batchId: a.batch_id,
      batchName: a.batch_name,
      subjectId: a.subject_id,
      subjectCode: a.subject_code,
      subjectName: a.subject_name,
    })),
    timetableSlots: slots.map((s) => ({
      slotId: s.slot_id,
      assignmentId: s.assignment_id,
      dayOfWeek: Number(s.day_of_week),
      startTime: s.start_time,
      endTime: s.end_time,
      room: s.room,
      validFrom: s.valid_from,
      validTo: s.valid_to,
    })),
    students: students.map((st) => ({
      studentId: st.student_id,
      rollNumber: st.roll_number,
      barcodeValue: st.barcode_value,
      name: st.name,
      divisionId: st.division_id,
      batchId: st.batch_id,
      batchName: st.batch_name,
    })),
  };
}

async function syncPendingSessions(teacherUser, sessions) {
  const results = [];
  for (const sessionPayload of sessions) {
    try {
      const outcome = await attendanceService.submitSession(
        teacherUser,
        sessionPayload
      );
      results.push({
        sessionId: sessionPayload.sessionId,
        status: outcome.deduplicated ? 'deduplicated' : 'synced',
        presentCount: outcome.presentCount,
        absentCount: outcome.absentCount,
      });
    } catch (err) {
      results.push({
        sessionId: sessionPayload.sessionId,
        status: 'failed',
        error: err.message || 'Sync failed',
      });
    }
  }
  return { results };
}

module.exports = {
  getOfflineSyncBundle,
  syncPendingSessions,
};
