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

describe('Phase E: Attendance Reports, Defaulters & Excel/PDF Exports', () => {
  const app = createApp();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  function mockHodAuth(deptId = 10) {
    db.query
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [
          {
            id: 5,
            employee_id: 'EMP101',
            name: 'Dr. HOD',
            email: 'hod@ritindia.edu',
            department_id: deptId,
            status: 'active',
            token_version: 1,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ role: 'hod' }] })
      .mockResolvedValueOnce({ rows: [] });
  }

  test('GET /api/v1/reports/defaulters returns students below configurable threshold (default 75%)', async () => {
    const token = signAccessToken(
      { id: 5, email: 'hod@ritindia.edu', department_id: 10, token_version: 1 },
      ['hod']
    );
    mockHodAuth(10);

    db.query.mockResolvedValueOnce({
      rows: [
        {
          student_id: 1,
          roll_number: '24CSE001',
          student_name: 'Sakshi Shinde',
          division_id: 30,
          division_name: 'A',
          year: 3,
          semester: 5,
          department_code: 'CSE',
          total_lectures: 10,
          attended_lectures: 9,
        },
        {
          student_id: 2,
          roll_number: '24CSE002',
          student_name: 'Low Attendance Student',
          division_id: 30,
          division_name: 'A',
          year: 3,
          semester: 5,
          department_code: 'CSE',
          total_lectures: 10,
          attended_lectures: 6,
        },
      ],
    });

    const res = await request(app)
      .get('/api/v1/reports/defaulters?period=monthly&month=2027-01')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.threshold).toBe(75);
    expect(res.body.count).toBe(1);
    expect(res.body.defaulters[0]).toMatchObject({
      roll_number: '24CSE002',
      percentage: 60,
      belowThreshold: true,
    });
  });

  test('HOD cannot query another department report', async () => {
    const token = signAccessToken(
      { id: 5, email: 'hod@ritindia.edu', department_id: 10, token_version: 1 },
      ['hod']
    );
    mockHodAuth(10);

    const res = await request(app)
      .get('/api/v1/reports/summary?period=daily&date=2027-01-04&departmentId=99')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(403);
  });

  test('GET /api/v1/reports/export/excel and /pdf return valid binary documents', async () => {
    const token = signAccessToken(
      { id: 5, email: 'hod@ritindia.edu', department_id: 10, token_version: 1 },
      ['hod']
    );

    // Excel export
    mockHodAuth(10);
    db.query.mockResolvedValueOnce({
      rows: [
        {
          student_id: 2,
          roll_number: '24CSE002',
          student_name: 'Test Student',
          division_id: 30,
          division_name: 'A',
          year: 3,
          semester: 5,
          department_code: 'CSE',
          total_lectures: 10,
          attended_lectures: 6,
        },
      ],
    });

    const xlsxRes = await request(app)
      .get('/api/v1/reports/export/excel?period=daily&date=2027-01-04')
      .set('Authorization', `Bearer ${token}`);

    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toMatch(/spreadsheetml\.sheet/);

    // PDF export
    mockHodAuth(10);
    db.query.mockResolvedValueOnce({
      rows: [
        {
          student_id: 2,
          roll_number: '24CSE002',
          student_name: 'Test Student',
          division_id: 30,
          division_name: 'A',
          year: 3,
          semester: 5,
          department_code: 'CSE',
          total_lectures: 10,
          attended_lectures: 6,
        },
      ],
    });

    const pdfRes = await request(app)
      .get('/api/v1/reports/export/pdf?period=daily&date=2027-01-04')
      .set('Authorization', `Bearer ${token}`);

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/);
    expect(pdfRes.body.slice(0, 4).toString()).toBe('%PDF');
  });
});
