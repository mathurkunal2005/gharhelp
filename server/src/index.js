const { createApp } = require('./app');
const { startJobs } = require('./jobs');
const db = require('./db');

const PORT = Number(process.env.PORT || 4000);
const { server } = createApp();
startJobs();

let users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
if (users === 0 && process.env.SEED_ON_EMPTY === 'true') {
  console.log('  Database is empty, loading demo data (SEED_ON_EMPTY=true)...');
  require('./seed');
  users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
}
server.listen(PORT, () => {
  console.log(`\n  GharHelp is running:  http://localhost:${PORT}`);
  if (users === 0) console.log('  The database is empty. Run "npm run seed" to load demo data.');
  console.log('  OTPs are printed here in the console (demo mode).\n');
});
