const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
    console.error('DATABASE_URL is required. Refusing to run migrations.');
    process.exit(1);
}

const migrationsDir = path.resolve(__dirname, '..', 'migrations');
const psqlArgs = ['-v', 'ON_ERROR_STOP=1', '-d', databaseUrl];

function runPsql(args) {
    const result = spawnSync('psql', args, { stdio: 'inherit', env: process.env });
    if (result.error) {
        console.error('psql is required to run migrations:', result.error.message);
        process.exit(1);
    }
    if (result.status !== 0) process.exit(result.status || 1);
}

runPsql([...psqlArgs, '-c', `CREATE TABLE IF NOT EXISTS public.schema_migrations (
  filename text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);`]);

const files = fs.readdirSync(migrationsDir)
    .filter((name) => /^\d{4}_/.test(name) && name.endsWith('.sql'))
    .filter((name) => !name.includes('DESTRUCTIVE') && !name.includes('rollback'))
    .sort((a, b) => {
        const prefixA = Number(a.slice(0, 4));
        const prefixB = Number(b.slice(0, 4));
        if (prefixA !== prefixB) return prefixA - prefixB;
        return a.localeCompare(b);
    });

for (const filename of files) {
    const fullPath = path.join(migrationsDir, filename);
    const sql = fs.readFileSync(fullPath, 'utf8');
    const checksum = crypto.createHash('sha256').update(sql).digest('hex');

    const escapedFilename = filename.replace(/'/g, "''");
    const escapedChecksum = checksum.replace(/'/g, "''");
    const check = spawnSync('psql', [...psqlArgs, '-tAc', `SELECT checksum FROM public.schema_migrations WHERE filename = '${escapedFilename}'`], {
        encoding: 'utf8',
        env: process.env,
    });

    if (check.status !== 0) {
        console.error(`Could not inspect migration state for ${filename}`);
        process.exit(check.status || 1);
    }

    const existing = check.stdout.trim();
    if (existing) {
        if (existing !== checksum) {
            console.error(`Migration checksum mismatch: ${filename}`);
            process.exit(1);
        }
        continue;
    }

    console.log(`Applying ${filename}`);
    const wrapped = `BEGIN;\\i '${fullPath.replace(/'/g, "''")}'\nINSERT INTO public.schema_migrations (filename, checksum) VALUES ('${escapedFilename}', '${escapedChecksum}') ON CONFLICT (filename) DO NOTHING;\nCOMMIT;`;
    runPsql([...psqlArgs, '-c', wrapped]);
}

console.log('Migrations are up to date.');
