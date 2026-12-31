'use strict';
// ბაზის და ფაილების ასლი tar.gz-ად stdout-ში (გაშვება: ./backup.sh). სერვერი ამ დროს მუშაობს.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const DATA = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nubo-backup-'));
let status = 1;
try {
  const db = new DatabaseSync(path.join(DATA, 'nubo.db'));
  db.exec('PRAGMA busy_timeout = 10000');
  db.exec(`VACUUM INTO '${path.join(tmp, 'nubo.db').replace(/'/g, "''")}'`);
  db.close();
  fs.symlinkSync(path.join(DATA, 'photos'), path.join(tmp, 'photos'));
  // -h: photos ბმულის მაგივრად თვითონ ფაილები ჩაიდება.
  status = spawnSync('tar', ['-czhf', '-', '-C', tmp, 'nubo.db', 'photos'], { stdio: ['ignore', 'inherit', 'inherit'] }).status;
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(status === 0 ? 0 : 1);
