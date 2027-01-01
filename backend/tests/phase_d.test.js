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

jest.mock('../src/modules/attendance/attendance.service', () => ({
  getRosterForClass: jest.fn(),
  submitSession: jest.fn(),
  listSessions: jest.fn(),
  getSessionDetails: jest.fn(),
  editSessionAttendance: jest.fn(),
}));

const db = require('../src/config/db');
const attendanceService = require('../src/modules/attendance/attendance.service');
const { createApp } = require('../src/app');
const { signAccessToken } = require('../src/utils/tokens');

describe('Phase D: Offline Cache Bundle & Batch Sync', () => {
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

  test('GET /api/v1/sync/bundle returns holidays, assignments, timetableSlots, and students', async () => {
    const token = signAccessToken(
      { id: 12, email: 'sneha.patil@ritindia.edu', department_id: 10, token_version: 1 },
      ['teacher']
    );
    mockTeacherAuth(12);

    db.query
      .mockResolvedValueOnce({
        rows: [{ holiday_date: '2027-01-26', name: 'Republic Day' }],
      })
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
            slot_id: 101,
            assignment_id: 501,
            day_of_week: 1,
            start_time: '09:00:00',
            end_time: '10:00:00',
            room: 'CR-301',
            valid_from: '2027-01-04',
            valid_to: null,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            student_id: 1,
            roll_number: '24CSE001',
            barcode_value: 'RIT001',
            name: 'Sakshi Shinde',
            division_id: 30,
            batch_id: 5,
            batch_name: 'A1',
          },
        ],
      });

    const res = await request(app)
      .get('/api/v1/sync/bundle')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.holidays).toHaveLength(1);
    expect(res.body.assignments).toHaveLength(1);
    expect(res.body.timetableSlots).toHaveLength(1);
    expect(res.body.students).toHaveLength(1);
  });

  test('POST /api/v1/sync/sessions handles mixed synced, deduplicated, and failed sessions independently', async () => {
    const token = signAccessToken(
      { id: 12, email: 'sneha.patil@ritindia.edu', department_id: 10, token_version: 1 },
      ['teacher']
    );
    mockTeacherAuth(12);

    const id1 = '11111111-1111-4111-8111-111111111111';
    const id2 = '22222222-2222-4222-8222-222222222222';
    const id3 = '33333333-3333-4333-8333-333333333333';

    attendanceService.submitSession
      .mockResolvedValueOnce({ deduplicated: false, presentCount: 40, absentCount: 5 })
      .mockResolvedValueOnce({ deduplicated: true, presentCount: 38, absentCount: 7 })
      .mockRejectedValueOnce(new Error('Teaching assignment not found'));

    const res = await request(app)
      .post('/api/v1/sync/sessions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessions: [
          {
            sessionId: id1,
            assignmentId: 501,
            sessionDate: '2027-01-04',
            startTime: '09:00:00',
            endTime: '10:00:00',
            presentEntries: [{ studentId: 1, method: 'scan' }],
          },
          {
            sessionId: id2,
            assignmentId: 501,
            sessionDate: '2027-01-04',
            startTime: '10:00:00',
            endTime: '11:00:00',
            presentEntries: [{ studentId: 2, method: 'manual' }],
          },
          {
            sessionId: id3,
            assignmentId: 999,
            sessionDate: '2027-01-04',
            startTime: '11:00:00',
            endTime: '12:00:00',
            presentEntries: [],
          },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      expect.objectContaining({ sessionId: id1, status: 'synced', presentCount: 40 }),
      expect.objectContaining({ sessionId: id2, status: 'deduplicated', presentCount: 38 }),
      expect.objectContaining({
        sessionId: id3,
        status: 'failed',
        error: 'Teaching assignment not found',
      }),
    ]);
  });
});
