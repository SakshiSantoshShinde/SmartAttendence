const env = require('./config/env');
const { createApp } = require('./app');
const { runMigrations } = require('./db/migrate');
const { runSeed } = require('./db/seed');

async function start() {
  await runMigrations();
  await runSeed({ includeDemo: false });

  const app = createApp();
  app.listen(env.port, () => {
    console.log(`Smart Attendance API listening on port ${env.port} (${env.nodeEnv})`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
