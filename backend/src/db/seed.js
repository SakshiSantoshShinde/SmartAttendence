const bcrypt = require('bcryptjs');
const env = require('../config/env');
const { pool, withTransaction } = require('../config/db');

async function seedSuperAdmin(client) {
  const { name, employeeId, email, password } = env.superAdmin;
  const passwordHash = await bcrypt.hash(password, 12);

  const existing = await client.query(
    'SELECT id FROM users WHERE LOWER(email) = LOWER($1) OR employee_id = $2',
    [email, employeeId]
  );

  let userId;
  if (existing.rowCount === 0) {
    const res = await client.query(
      `INSERT INTO users (employee_id, name, email, password_hash, status)
       VALUES ($1, $2, $3, $4, 'active')
       RETURNING id`,
      [employeeId, name, email, passwordHash]
    );
    userId = res.rows[0].id;
    console.log(`Seeded Super Admin: ${email}`);
  } else {
    userId = existing.rows[0].id;
    console.log(`Super Admin already exists: ${email}`);
  }

  await client.query(
    `INSERT INTO user_roles (user_id, role)
     VALUES ($1, 'super_admin')
     ON CONFLICT (user_id, role) DO NOTHING`,
    [userId]
  );

  return userId;
}

async function seedDemoData(client, superAdminId) {
  const programmes = [
    { name: 'B.Tech', code: 'BTECH' },
    { name: 'Diploma', code: 'DIP' },
    { name: 'BBA', code: 'BBA' },
    { name: 'MBA', code: 'MBA' },
  ];

  const progMap = {};
  for (const p of programmes) {
    const res = await client.query(
      `INSERT INTO programmes (name, code)
       VALUES ($1, $2)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [p.name, p.code]
    );
    progMap[p.code] = res.rows[0].id;
  }

  const departments = [
    { prog: 'BTECH', name: 'Computer Science and Engineering', code: 'CSE' },
    { prog: 'BTECH', name: 'Information Technology', code: 'IT' },
    { prog: 'BTECH', name: 'Mechanical Engineering', code: 'MECH' },
    { prog: 'DIP', name: 'Computer Engineering', code: 'CO' },
    { prog: 'BBA', name: 'Business Administration', code: 'BBA' },
    { prog: 'MBA', name: 'Master of Business Administration', code: 'MBA' },
  ];

  let cseDeptId = null;
  for (const d of departments) {
    const res = await client.query(
      `INSERT INTO departments (programme_id, name, code)
       VALUES ($1, $2, $3)
       ON CONFLICT (programme_id, code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [progMap[d.prog], d.name, d.code]
    );
    if (d.prog === 'BTECH' && d.code === 'CSE') {
      cseDeptId = res.rows[0].id;
    }
  }

  if (cseDeptId) {
    const divRes = await client.query(
      `INSERT INTO divisions (department_id, year, semester, name, academic_year)
       VALUES ($1, 3, 5, 'A', '2026-27')
       ON CONFLICT (department_id, year, semester, name, academic_year) DO UPDATE SET is_active = TRUE
       RETURNING id`,
      [cseDeptId]
    );
    const divId = divRes.rows[0].id;
    for (const batchName of ['A1', 'A2', 'A3']) {
      await client.query(
        `INSERT INTO batches (division_id, name) VALUES ($1, $2)
         ON CONFLICT (division_id, name) DO NOTHING`,
        [divId, batchName]
      );
    }
  }

  await client.query(
    `INSERT INTO holidays (holiday_date, name, created_by)
     VALUES ('2027-01-26', 'Republic Day', $1)
     ON CONFLICT (holiday_date) DO NOTHING`,
    [superAdminId]
  );

  console.log('Seeded demo programmes, departments, sample division/batches, and holiday.');
}

async function runSeed({ includeDemo = false } = {}) {
  return withTransaction(async (client) => {
    const superAdminId = await seedSuperAdmin(client);
    if (includeDemo) {
      await seedDemoData(client, superAdminId);
    }
  });
}

if (require.main === module) {
  const includeDemo = process.argv.includes('--demo');
  runSeed({ includeDemo })
    .then(() => {
      console.log('Seed complete.');
      return pool.end();
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}

module.exports = { runSeed, seedSuperAdmin };
