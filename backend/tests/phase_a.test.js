const ExcelJS = require('exceljs');
const request = require('supertest');
const bcrypt = require('bcryptjs');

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
const { signAccessToken, isAllowedCollegeEmail } = require('../src/utils/tokens');
const authService = require('../src/modules/auth/auth.service');
const uploadsService = require('../src/modules/uploads/uploads.service');

async function makeExcelBuffer(headers, rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

describe('Phase A: Auth, Roles, Academic Structure & Excel Uploads', () => {
  const app = createApp();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('enforces @ritindia.edu email domain helper', () => {
    expect(isAllowedCollegeEmail('teacher@ritindia.edu')).toBe(true);
    expect(isAllowedCollegeEmail('USER@RITINDIA.EDU')).toBe(true);
    expect(isAllowedCollegeEmail('outsider@gmail.com')).toBe(false);
    expect(isAllowedCollegeEmail('bad-email')).toBe(false);
  });

  test('POST /api/v1/auth/login succeeds for active user and rejects disabled user', async () => {
    const hash = await bcrypt.hash('Secret@123', 4);

    // Active login
    db.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 1, password_hash: hash, status: 'active' }],
      })
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 1,
            employee_id: 'SA001',
            name: 'Super Admin',
            email: 'admin@ritindia.edu',
            department_id: null,
            status: 'active',
            token_version: 1,
            department_name: null,
            department_code: null,
            programme_id: null,
            programme_name: null,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ role: 'super_admin' }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@ritindia.edu', password: 'Secret@123' });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.roles).toContain('super_admin');

    // Disabled user
    db.query.mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ id: 2, password_hash: hash, status: 'disabled' }],
    });

    const disabledRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'left@ritindia.edu', password: 'Secret@123' });

    expect(disabledRes.status).toBe(403);
    expect(disabledRes.body.error).toMatch(/disabled/i);
  });

  test('Google Sign-In rejects non-@ritindia.edu emails and activates pending staff on @ritindia.edu', async () => {
    await expect(
      authService.loginWithGoogle(
        { idToken: 'dummy-token' },
        async () => ({ email: 'someone@gmail.com', email_verified: true })
      )
    ).rejects.toThrow(/ritindia\.edu/i);

    db.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ id: 5, status: 'pending_activation' }],
      })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] }) // activate update
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 5,
            employee_id: 'EMP201',
            name: 'Prof. Sneha',
            email: 'sneha@ritindia.edu',
            department_id: 10,
            status: 'active',
            token_version: 1,
            department_name: 'CSE',
            department_code: 'CSE',
            programme_id: 1,
            programme_name: 'B.Tech',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ role: 'teacher' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await authService.loginWithGoogle(
      { idToken: 'valid-google-token' },
      async () => ({ email: 'sneha@ritindia.edu', email_verified: true })
    );
    expect(result.user.email).toBe('sneha@ritindia.edu');
    expect(result.user.roles).toEqual(['teacher']);
  });

  test('RBAC blocks teacher from Super Admin & HOD endpoints', async () => {
    const teacherToken = signAccessToken(
      { id: 9, email: 't@ritindia.edu', department_id: 1, token_version: 1 },
      ['teacher']
    );

    // authenticate middleware queries
    db.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 9,
            employee_id: 'EMP9',
            name: 'Teacher',
            email: 't@ritindia.edu',
            department_id: 1,
            status: 'active',
            token_version: 1,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ role: 'teacher' }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/v1/academic/programmes')
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ name: 'B.Tech', code: 'BTECH' });

    expect(res.status).toBe(403);
  });

  test('GET /api/v1/uploads/templates/:type returns valid .xlsx template', async () => {
    const token = signAccessToken(
      { id: 1, email: 'admin@ritindia.edu', department_id: null, token_version: 1 },
      ['super_admin']
    );

    db.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 1,
            employee_id: 'SA001',
            name: 'Admin',
            email: 'admin@ritindia.edu',
            department_id: null,
            status: 'active',
            token_version: 1,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ role: 'super_admin' }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/v1/uploads/templates/timetable')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/spreadsheetml\.sheet/);
  });

  test('HODs upload validates row-by-row errors (non-college email, duplicates) and saves valid rows idempotently', async () => {
    const buf = await makeExcelBuffer(
      ['name', 'employee_id', 'email', 'programme', 'department'],
      [
        ['Dr. Valid HOD', 'EMP101', 'valid.hod@ritindia.edu', 'B.Tech', 'CSE'],
        ['Bad Email HOD', 'EMP102', 'bad@gmail.com', 'B.Tech', 'CSE'],
        ['Dup Emp HOD', 'EMP101', 'another@ritindia.edu', 'B.Tech', 'CSE'],
      ]
    );

    db.query.mockResolvedValueOnce({
      rows: [
        {
          id: 10,
          dept_name: 'Computer Science and Engineering',
          dept_code: 'CSE',
          prog_id: 1,
          prog_name: 'B.Tech',
          prog_code: 'BTECH',
        },
      ],
    });

    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // existing email
        .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // existing emp
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 21 }] }) // insert user
        .mockResolvedValueOnce({ rowCount: 1, rows: [] }), // insert role
    };
    db.withTransaction.mockImplementation(async (fn) => fn(mockClient));

    const result = await uploadsService.processHodsUpload(buf);
    expect(result.createdCount).toBe(1);
    expect(result.errorCount).toBe(2);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ row: 3, field: 'email' }),
        expect.objectContaining({ row: 4, field: 'employee_id' }),
      ])
    );
  });

  test('Timetable upload rejects unknown teacher IDs, conflicting subject codes in same dept, and clashing time slots', async () => {
    const buf = await makeExcelBuffer(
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
        ['Monday', '09:00', '10:00', 'CS301', 'DBMS', 'EMP201', 'A', '', 'R1', '2027-01-04'],
        ['Monday', '09:30', '10:30', 'CS301', 'OS Conflict', 'UNKNOWN99', 'A', '', 'R2', '2027-01-04'],
      ]
    );

    db.query
      // resolveCoordinatorDivision
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 30,
            department_id: 10,
            year: 3,
            semester: 5,
            name: 'A',
            academic_year: '2026-27',
            coordinator_id: 50,
          },
        ],
      })
      // teachers lookup
      .mockResolvedValueOnce({
        rows: [{ id: 51, employee_id: 'EMP201', status: 'active' }],
      })
      // department subjects lookup
      .mockResolvedValueOnce({ rows: [] })
      // other division slots lookup
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      uploadsService.processTimetableUpload(buf, { id: 50 }, 30, null)
    ).rejects.toMatchObject({
      statusCode: 400,
      details: {
        errors: expect.arrayContaining([
          expect.objectContaining({ row: 3, field: 'subject_code' }),
          expect.objectContaining({ row: 3, field: 'teacher_id' }),
          expect.objectContaining({ row: 3, field: 'start_time' }),
        ]),
      },
    });
  });

  test('Timetable upload allows two departments to share same subject_code and applies valid_from cleanly', async () => {
    const buf = await makeExcelBuffer(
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
        ['Monday', '09:00', '10:00', 'CS101', 'Programming', 'EMP201', 'A', '', 'R1', '2027-01-04'],
      ]
    );

    db.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 31,
            department_id: 11, // IT department, even if CSE already has CS101
            year: 1,
            semester: 1,
            name: 'A',
            academic_year: '2026-27',
            coordinator_id: 60,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ id: 51, employee_id: 'EMP201', status: 'active' }],
      })
      .mockResolvedValueOnce({ rows: [] }) // no CS101 yet in IT dept
      .mockResolvedValueOnce({ rows: [] }); // no clashes in other divisions

    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rowCount: 0 }) // close prior slots
        .mockResolvedValueOnce({ rowCount: 0 }) // delete future slots >= valid_from
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 700 }] }) // upsert subject
        .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // existing assignment
        .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 800 }] }) // insert assignment
        .mockResolvedValueOnce({ rowCount: 1, rows: [] }), // insert slot
    };
    db.withTransaction.mockImplementation(async (fn) => fn(mockClient));

    const result = await uploadsService.processTimetableUpload(buf, { id: 60 }, 31, null);
    expect(result.slotsCreated).toBe(1);
    expect(result.validFrom).toBe('2027-01-04');
  });
});
