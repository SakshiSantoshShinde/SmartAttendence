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

describe('Phase C: Attendance Submission, Idempotency & Editing', () => {
  const app = createApp();
  const sessionUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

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

  test('POST /api/v1/attendance/sessions marks scanned/manual present and others absent', async () => {
    const token = signAccessToken(
      { id: 12, email: 'sneha.patil@ritindia.edu', department_id: 10, token_version: 1 },
      ['teacher']
    );
    mockTeacherAuth(12);

    const mockClient = {
      query: jest
        .fn()
        // existing session check
        .mockResolvedValueOnce({ rowCount: 0, rows: [] })
        // assignment check
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [
            {
              id: 501,
              teacher_id: 12,
              subject_id: 701,
              division_id: 30,
              batch_id: null,
              department_id: 10,
            },
          ],
        })
        // scheduledSlotId check
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 101, assignment_id: 501 }] })
        // insert lecture_session
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [
            {
              id: sessionUuid,
              teacher_id: 12,
              assignment_id: 501,
              division_id: 30,
              batch_id: null,
              subject_id: 701,
              session_date: '2027-01-04',
              start_time: '09:00:00',
              end_time: '10:00:00',
            },
          ],
        })
        // roster enrolments (3 students)
        .mockResolvedValueOnce({
          rows: [{ student_id: 1 }, { student_id: 2 }, { student_id: 3 }],
        })
        // 3 inserts into attendance_records
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 })
        .mockResolvedValueOnce({ rowCount: 1 }),
    };
    db.withTransaction.mockImplementation(async (fn) => fn(mockClient));

    const res = await request(app)
      .post('/api/v1/attendance/sessions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessionId: sessionUuid,
        assignmentId: 501,
        sessionDate: '2027-01-04',
        startTime: '09:00:00',
        endTime: '10:00:00',
        scheduledSlotId: 101,
        presentEntries: [
          { studentId: 1, method: 'scan' },
          { studentId: 2, method: 'manual' },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.deduplicated).toBe(false);
    expect(res.body.presentCount).toBe(2);
    expect(res.body.absentCount).toBe(1);
    expect(res.body.totalCount).toBe(3);

    // Verify student 3 was saved as auto_absent
    expect(mockClient.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO attendance_records'),
      [sessionUuid, 3, 'absent', 'auto_absent']
    );
  });

  test('POST /api/v1/attendance/sessions is idempotent when retried with same sessionId', async () => {
    const token = signAccessToken(
      { id: 12, email: 'sneha.patil@ritindia.edu', department_id: 10, token_version: 1 },
      ['teacher']
    );
    mockTeacherAuth(12);

    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ id: sessionUuid, teacher_id: 12 }],
        })
        .mockResolvedValueOnce({
          rows: [{ present_count: 2, absent_count: 1, total_count: 3 }],
        }),
    };
    db.withTransaction.mockImplementation(async (fn) => fn(mockClient));

    const res = await request(app)
      .post('/api/v1/attendance/sessions')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sessionId: sessionUuid,
        assignmentId: 501,
        sessionDate: '2027-01-04',
        startTime: '09:00:00',
        endTime: '10:00:00',
        presentEntries: [{ studentId: 1, method: 'scan' }],
      });

    expect(res.status).toBe(200);
    expect(res.body.deduplicated).toBe(true);
    expect(res.body.presentCount).toBe(2);
  });

  test('PUT /api/v1/attendance/sessions/:id lets submitting teacher edit without approval and blocks other teachers', async () => {
    // Non-owner teacher blocked
    const otherToken = signAccessToken(
      { id: 99, email: 'other@ritindia.edu', department_id: 10, token_version: 1 },
      ['teacher']
    );
    mockTeacherAuth(99);
    db.withTransaction.mockImplementationOnce(async (fn) =>
      fn({
        query: jest.fn().mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ id: sessionUuid, teacher_id: 12 }],
        }),
      })
    );

    const forbiddenRes = await request(app)
      .put(`/api/v1/attendance/sessions/${sessionUuid}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({ updates: [{ studentId: 3, status: 'present' }] });

    expect(forbiddenRes.status).toBe(403);

    // Owner teacher succeeds
    const ownerToken = signAccessToken(
      { id: 12, email: 'sneha.patil@ritindia.edu', department_id: 10, token_version: 1 },
      ['teacher']
    );
    mockTeacherAuth(12);
    const ownerClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: sessionUuid, teacher_id: 12 }] })
        .mockResolvedValueOnce({ rowCount: 1 }) // update attendance_records
        .mockResolvedValueOnce({ rowCount: 1 }) // update lecture_sessions.updated_at
        .mockResolvedValueOnce({ rows: [{ present_count: 3, absent_count: 0 }] }),
    };
    db.withTransaction.mockImplementationOnce(async (fn) => fn(ownerClient));

    const okRes = await request(app)
      .put(`/api/v1/attendance/sessions/${sessionUuid}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ updates: [{ studentId: 3, status: 'present' }] });

    expect(okRes.status).toBe(200);
    expect(okRes.body.presentCount).toBe(3);
    expect(okRes.body.absentCount).toBe(0);
  });
});
