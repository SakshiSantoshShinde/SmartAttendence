const request = require('supertest');

jest.mock('../src/config/db', () => {
  const mockQuery = jest.fn();
  const mockWithTransaction = jest.fn();
  return {
    pool: { end: jest.fn(), connect: jest.fn() },
    query: mockQuery,
    withTransaction: mockWithTransaction,
  };
});

const db = require('../src/config/db');
const { createApp } = require('../src/app');
const { signAccessToken } = require('../src/utils/tokens');
const timetableService = require('../src/modules/timetable/timetable.service');

describe('Phase B: Timetable & Lecture Detection', () => {
  const app = createApp();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  function mockTeacherAuth(teacherId = 12) {
    db.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: teacherId,
            employee_id: 'EMP201',
            name: 'Prof. Sneha Patil',
            email: 'sneha.patil@ritindia.edu',
            department_id: 10,
            status: 'active',
            token_version: 1,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ role: 'teacher' }] })
      .mockResolvedValueOnce({ rows: [] });
  }

  test('holidays entered in college calendar do not create lectures', async () => {
    const token = signAccessToken(
      { id: 12, email: 'sneha.patil@ritindia.edu', department_id: 10, token_version: 1 },
      ['teacher']
    );
    mockTeacherAuth(12);

    db.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 1, holiday_date: '2027-01-26', name: 'Republic Day' }],
    });

    const res = await request(app)
      .get('/api/v1/timetable/today?date=2027-01-26&time=09:30:00')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.isHoliday).toBe(true);
    expect(res.body.holidayName).toBe('Republic Day');
    expect(res.body.currentLecture).toBeNull();
    expect(res.body.lectures).toEqual([]);
  });

  test('GET /api/v1/timetable/today detects current lecture and marks replaced/submitted statuses', async () => {
    const token = signAccessToken(
      { id: 12, email: 'sneha.patil@ritindia.edu', department_id: 10, token_version: 1 },
      ['teacher']
    );
    mockTeacherAuth(12);

    // No holiday
    db.query.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    // Today's slots
    db.query.mockResolvedValueOnce({
      rows: [
        {
          slot_id: 101,
          day_of_week: 1,
          start_time: '09:00:00',
          end_time: '10:00:00',
          room: 'CR-301',
          valid_from: '2027-01-04',
          valid_to: null,
          assignment_id: 501,
          division_id: 30,
          batch_id: null,
          subject_id: 701,
          subject_code: 'CS301',
          subject_name: 'DBMS',
          division_name: 'A',
          year: 3,
          semester: 5,
          academic_year: '2026-27',
          department_id: 10,
          department_name: 'CSE',
          department_code: 'CSE',
          batch_name: null,
          submitted_session_id: '11111111-1111-1111-1111-111111111111',
          replaced_by_session_id: null,
        },
        {
          slot_id: 102,
          day_of_week: 1,
          start_time: '10:00:00',
          end_time: '11:00:00',
          room: 'CR-301',
          valid_from: '2027-01-04',
          valid_to: null,
          assignment_id: 502,
          division_id: 30,
          batch_id: null,
          subject_id: 702,
          subject_code: 'CS305',
          subject_name: 'Computer Networks',
          division_name: 'A',
          year: 3,
          semester: 5,
          academic_year: '2026-27',
          department_id: 10,
          department_name: 'CSE',
          department_code: 'CSE',
          batch_name: null,
          submitted_session_id: null,
          replaced_by_session_id: null,
        },
      ],
    });

    const res = await request(app)
      .get('/api/v1/timetable/today?date=2027-01-04&time=10:15:00')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.isHoliday).toBe(false);
    expect(res.body.lectures).toHaveLength(2);
    expect(res.body.lectures[0].sessionStatus).toBe('submitted');
    expect(res.body.currentLecture).toMatchObject({
      slotId: 102,
      subjectCode: 'CS305',
      sessionStatus: 'pending',
    });
  });

  test('detectCurrentSlot prefers pending slot when active at current time', () => {
    const lectures = [
      { slotId: 1, startTime: '09:00:00', endTime: '10:00:00', sessionStatus: 'replaced' },
      { slotId: 2, startTime: '09:00:00', endTime: '10:00:00', sessionStatus: 'pending' },
    ];
    expect(timetableService.detectCurrentSlot(lectures, '09:15:00').slotId).toBe(2);
  });

  test('GET /api/v1/timetable/change-options returns only teacher own assignments and replaceable slots', async () => {
    const token = signAccessToken(
      { id: 12, email: 'sneha.patil@ritindia.edu', department_id: 10, token_version: 1 },
      ['teacher']
    );
    mockTeacherAuth(12);

    db.query
      .mockResolvedValueOnce({
        rows: [
          {
            assignment_id: 501,
            division_id: 30,
            batch_id: null,
            subject_id: 701,
            academic_year: '2026-27',
            subject_code: 'CS301',
            subject_name: 'DBMS',
            division_name: 'A',
            year: 3,
            semester: 5,
            department_id: 10,
            department_name: 'CSE',
            department_code: 'CSE',
            batch_name: null,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            slot_id: 205,
            start_time: '11:00:00',
            end_time: '12:00:00',
            room: 'CR-301',
            division_id: 30,
            batch_id: null,
            batch_name: null,
            subject_code: 'CS302',
            subject_name: 'OS',
            scheduled_teacher_name: 'Prof. Amit Deshpande',
          },
        ],
      });

    const res = await request(app)
      .get('/api/v1/timetable/change-options?date=2027-01-04')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.ownAssignments).toHaveLength(1);
    expect(res.body.ownAssignments[0].subjectCode).toBe('CS301');
    expect(res.body.replaceableSlots).toHaveLength(1);
    expect(res.body.replaceableSlots[0].slotId).toBe(205);
  });
});
