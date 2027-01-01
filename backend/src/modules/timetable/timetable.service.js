const db = require('../../config/db');
const { AppError } = require('../../utils/errors');

function getIsoDayOfWeek(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) {
    throw new AppError(400, 'Invalid date format; expected YYYY-MM-DD');
  }
  const jsDay = d.getUTCDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 7 : jsDay; // 1=Mon..7=Sun
}

function normalizeTime(timeStr) {
  if (!timeStr) {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }
  const m = String(timeStr).trim().match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) {
    throw new AppError(400, 'Invalid time format; expected HH:MM or HH:MM:SS');
  }
  return `${m[1]}:${m[2]}:${m[3] || '00'}`;
}

function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function timeToSeconds(hhmmss) {
  const [h, m, s = 0] = String(hhmmss).split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

function detectCurrentSlot(lectures, currentTimeStr) {
  const nowSec = timeToSeconds(currentTimeStr);
  const pendingMatches = lectures.filter(
    (l) =>
      l.sessionStatus === 'pending' &&
      timeToSeconds(l.startTime) <= nowSec &&
      nowSec <= timeToSeconds(l.endTime)
  );
  if (pendingMatches.length > 0) return pendingMatches[0];

  const anyActiveMatch = lectures.find(
    (l) =>
      timeToSeconds(l.startTime) <= nowSec &&
      nowSec <= timeToSeconds(l.endTime)
  );
  return anyActiveMatch || null;
}

async function getTodayTimetable(teacherId, { date, time } = {}) {
  const dateStr = date || getTodayDateString();
  const timeStr = normalizeTime(time);
  const dayOfWeek = getIsoDayOfWeek(dateStr);

  const holidayRes = await db.query(
    'SELECT id, holiday_date::text, name FROM holidays WHERE holiday_date = $1::date',
    [dateStr]
  );

  if (holidayRes.rowCount > 0) {
    return {
      date: dateStr,
      time: timeStr,
      dayOfWeek,
      isHoliday: true,
      holidayName: holidayRes.rows[0].name,
      currentLecture: null,
      lectures: [],
    };
  }

  const slotsRes = await db.query(
    `SELECT ts.id AS slot_id,
            ts.day_of_week,
            ts.start_time::text AS start_time,
            ts.end_time::text AS end_time,
            ts.room,
            ts.valid_from::text AS valid_from,
            ts.valid_to::text AS valid_to,
            ta.id AS assignment_id,
            ta.division_id,
            ta.batch_id,
            ta.subject_id,
            s.code AS subject_code,
            s.name AS subject_name,
            d.name AS division_name,
            d.year,
            d.semester,
            d.academic_year,
            dept.id AS department_id,
            dept.name AS department_name,
            dept.code AS department_code,
            b.name AS batch_name,
            ls_direct.id AS submitted_session_id,
            ls_replaced.id AS replaced_by_session_id
     FROM timetable_slots ts
     JOIN teaching_assignments ta ON ta.id = ts.assignment_id
     JOIN subjects s ON s.id = ta.subject_id
     JOIN divisions d ON d.id = ta.division_id
     JOIN departments dept ON dept.id = d.department_id
     LEFT JOIN batches b ON b.id = ta.batch_id
     LEFT JOIN lecture_sessions ls_direct
       ON ls_direct.scheduled_slot_id = ts.id AND ls_direct.session_date = $3::date
     LEFT JOIN lecture_sessions ls_replaced
       ON ls_replaced.replaced_slot_id = ts.id AND ls_replaced.session_date = $3::date
     WHERE ta.teacher_id = $1
       AND ta.is_active = TRUE
       AND d.is_active = TRUE
       AND ts.day_of_week = $2
       AND ts.valid_from <= $3::date
       AND (ts.valid_to IS NULL OR ts.valid_to >= $3::date)
     ORDER BY ts.start_time, d.name`,
    [teacherId, dayOfWeek, dateStr]
  );

  const lectures = slotsRes.rows.map((r) => {
    let sessionStatus = 'pending';
    if (r.replaced_by_session_id) {
      sessionStatus = 'replaced';
    } else if (r.submitted_session_id) {
      sessionStatus = 'submitted';
    }

    return {
      slotId: r.slot_id,
      assignmentId: r.assignment_id,
      divisionId: r.division_id,
      divisionName: r.division_name,
      year: r.year,
      semester: r.semester,
      academicYear: r.academic_year,
      departmentId: r.department_id,
      departmentName: r.department_name,
      departmentCode: r.department_code,
      batchId: r.batch_id,
      batchName: r.batch_name,
      subjectId: r.subject_id,
      subjectCode: r.subject_code,
      subjectName: r.subject_name,
      dayOfWeek: Number(r.day_of_week),
      startTime: r.start_time,
      endTime: r.end_time,
      room: r.room,
      sessionStatus,
      sessionId: r.submitted_session_id || null,
      replacedBySessionId: r.replaced_by_session_id || null,
    };
  });

  const currentLecture = detectCurrentSlot(lectures, timeStr);

  return {
    date: dateStr,
    time: timeStr,
    dayOfWeek,
    isHoliday: false,
    holidayName: null,
    currentLecture,
    lectures,
  };
}

/**
 * Returns ONLY the logged-in teacher's own active teaching assignments
 * along with unsubmitted scheduled slots of those divisions for today
 * so the teacher can either replace a scheduled slot or start an extra lecture.
 */
async function getChangeLectureOptions(teacherId, { date } = {}) {
  const dateStr = date || getTodayDateString();
  const dayOfWeek = getIsoDayOfWeek(dateStr);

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

  const divisionIds = [...new Set(assignRes.rows.map((r) => r.division_id))];
  let replaceableSlots = [];

  if (divisionIds.length > 0) {
    const slotsRes = await db.query(
      `SELECT ts.id AS slot_id,
              ts.start_time::text AS start_time,
              ts.end_time::text AS end_time,
              ts.room,
              ta.division_id,
              ta.batch_id,
              b.name AS batch_name,
              s.code AS subject_code,
              s.name AS subject_name,
              u.name AS scheduled_teacher_name
       FROM timetable_slots ts
       JOIN teaching_assignments ta ON ta.id = ts.assignment_id
       JOIN subjects s ON s.id = ta.subject_id
       JOIN users u ON u.id = ta.teacher_id
       LEFT JOIN batches b ON b.id = ta.batch_id
       LEFT JOIN lecture_sessions ls_direct
         ON ls_direct.scheduled_slot_id = ts.id AND ls_direct.session_date = $3::date
       LEFT JOIN lecture_sessions ls_replaced
         ON ls_replaced.replaced_slot_id = ts.id AND ls_replaced.session_date = $3::date
       WHERE ta.division_id = ANY($1::int[])
         AND ts.day_of_week = $2
         AND ts.valid_from <= $3::date
         AND (ts.valid_to IS NULL OR ts.valid_to >= $3::date)
         AND ls_direct.id IS NULL
         AND ls_replaced.id IS NULL
       ORDER BY ts.start_time`,
      [divisionIds, dayOfWeek, dateStr]
    );

    replaceableSlots = slotsRes.rows.map((r) => ({
      slotId: r.slot_id,
      divisionId: r.division_id,
      batchId: r.batch_id,
      batchName: r.batch_name,
      startTime: r.start_time,
      endTime: r.end_time,
      room: r.room,
      subjectCode: r.subject_code,
      subjectName: r.subject_name,
      scheduledTeacherName: r.scheduled_teacher_name,
    }));
  }

  return {
    date: dateStr,
    ownAssignments: assignRes.rows.map((r) => ({
      assignmentId: r.assignment_id,
      divisionId: r.division_id,
      divisionName: r.division_name,
      year: r.year,
      semester: r.semester,
      academicYear: r.academic_year,
      departmentId: r.department_id,
      departmentName: r.department_name,
      departmentCode: r.department_code,
      batchId: r.batch_id,
      batchName: r.batch_name,
      subjectId: r.subject_id,
      subjectCode: r.subject_code,
      subjectName: r.subject_name,
    })),
    replaceableSlots,
  };
}

async function getDivisionTimetable(divisionId, { asOfDate, user }) {
  const dateStr = asOfDate || getTodayDateString();
  const divRes = await db.query(
    'SELECT id, department_id, coordinator_id, name, year, semester FROM divisions WHERE id = $1',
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
    const teaches = await db.query(
      'SELECT 1 FROM teaching_assignments WHERE teacher_id = $1 AND division_id = $2 LIMIT 1',
      [user.id, divisionId]
    );
    if (teaches.rowCount === 0) {
      throw new AppError(403, 'Not authorized to view this division timetable');
    }
  }

  const slotsRes = await db.query(
    `SELECT ts.id AS slot_id, ts.day_of_week, ts.start_time::text, ts.end_time::text,
            ts.room, ts.valid_from::text, ts.valid_to::text,
            s.code AS subject_code, s.name AS subject_name,
            u.name AS teacher_name, u.employee_id AS teacher_employee_id,
            b.name AS batch_name
     FROM timetable_slots ts
     JOIN teaching_assignments ta ON ta.id = ts.assignment_id
     JOIN subjects s ON s.id = ta.subject_id
     JOIN users u ON u.id = ta.teacher_id
     LEFT JOIN batches b ON b.id = ta.batch_id
     WHERE ta.division_id = $1
       AND ts.valid_from <= $2::date
       AND (ts.valid_to IS NULL OR ts.valid_to >= $2::date)
     ORDER BY ts.day_of_week, ts.start_time`,
    [divisionId, dateStr]
  );

  return {
    division,
    asOfDate: dateStr,
    slots: slotsRes.rows,
  };
}

module.exports = {
  detectCurrentSlot,
  getTodayTimetable,
  getChangeLectureOptions,
  getDivisionTimetable,
};
