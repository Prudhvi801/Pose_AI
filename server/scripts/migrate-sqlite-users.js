require('dotenv').config();
const mongoose = require('mongoose');
const { execFileSync } = require('child_process');
const path = require('path');
const User = require('../models/User');

async function main() {
  if (!process.env.MONGO_URI) throw new Error('Set MONGO_URI before migrating.');
  const databasePath = process.env.SQLITE_PATH || path.resolve(__dirname, '../../users.db');
  await mongoose.connect(process.env.MONGO_URI);
  const exporter = path.join(__dirname, 'export-sqlite-users.py');
  const python = process.env.PYTHON_PATH || (process.platform === 'win32' ? 'py' : 'python3');
  const pythonArgs = process.platform === 'win32' && python === 'py' ? ['-3', exporter, databasePath] : [exporter, databasePath];
  const rows = JSON.parse(execFileSync(python, pythonArgs, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }));

  let migrated = 0;
  for (const row of rows) {
    const passwordHash = row.passwordHash;
    if (!/^\$2[aby]\$\d\d\$/.test(passwordHash)) {
      throw new Error(`SQLite user ${row.id} does not contain a bcrypt hash; migration stopped.`);
    }
    await User.updateOne(
      { username: row.username },
      { $setOnInsert: { username: row.username, passwordHash, legacySqliteId: row.id } },
      { upsert: true }
    );
    migrated += 1;
  }

  console.log(`Checked ${rows.length} SQLite users; ${migrated} rows are present in MongoDB.`);
}

main()
  .catch(error => { console.error(error.message); process.exitCode = 1; })
  .finally(async () => { if (mongoose.connection.readyState) await mongoose.disconnect(); });
