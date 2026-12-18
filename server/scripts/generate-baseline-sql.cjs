#!/usr/bin/env node
/*
 * Generates SQL that baselines public.schema_migrations for a database that already contains the
 * schema, so `npm run migrate` does not re-apply old migrations.
 *
 * It only reads files in server/migrations and writes one SQL file. It never connects to a database
 * and never runs SQL. Table DDL, file selection, ordering and checksum follow server/scripts/migrate.cjs.
 *
 * Usage (from the repo root):
 *   node server/scripts/generate-baseline-sql.cjs --list
 *   node server/scripts/generate-baseline-sql.cjs --reviewed reviewed.txt --out baseline.sql
 *
 * reviewed.txt: one migration filename per line; blank lines and lines starting with # are ignored.
 * Nothing is included unless it is listed there. Files numbered 0048 or higher are always refused.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MIGRATIONS_DIR = path.resolve(__dirname, '..', 'migrations');
const LAST_BASELINE_NUMBER = 47; // 0048 and later must be applied by the runner, never baselined.

// Same table definition as server/scripts/migrate.cjs.
const TABLE_DDL = `CREATE TABLE IF NOT EXISTS public.schema_migrations (
  filename text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);`;

// What was seen on the development database (read-only review, 2026-12-18). Existence of an object
// only; it does not prove the whole migration ran. Anything not listed has NO recorded evidence.
const EVIDENCE = {
  '0008_shared_parties.sql': 'table parties exists',
  '0012_purchase_orders.sql': 'tables purchase_orders, purchase_order_lines exist',
  '0013_material_receipts.sql': 'tables material_receipts, material_receipt_lines exist',
  '0015_create_project_with_stages_rpc.sql': 'function create_project_with_stages exists',
  '0017_joint_development_support.sql': 'function create_project_with_stages_with_business_model exists',
  '0018_project_units.sql': 'table project_units exists',
  '0022_quotation_save_and_pdf_support.sql': 'function save_quotation exists',
  '0025_booking_receipt_unit_locking.sql': 'functions confirm_/cancel_booking_receipt_unit exist',
  '0026_atomic_receipt_allocation.sql': 'function apply_receipt_allocation exists',
  '0035_receipt_company_and_nullable_project.sql': 'index uq_company_level_receipt_number exists',
  '0036_idempotency_keys.sql': 'table idempotency_keys exists',
  '0040_count_quotations_when_generated.sql': 'trigger trg_documents_count_quotation_quota exists',
  '0044_project_source_quotation_integrity.sql': 'trigger trg_projects_source_validation exists',
  '0045_finance_void_audit_and_allocation_safety.sql': 'table payment_allocation_reversals and function remove_receipt_allocation exist',
  '0047_material_supply_project_type.sql': 'project type material_supply with 6 stage templates exists',
};

// Reasons a file needs a human decision even when its objects exist.
const CAUTION = {
  '0000': 'destructive reset (never baselined; runner skips it)',
  '0002_seed.sql': 'seed data: confirm the seed rows are present and not hand-edited',
  '0024_normalize_existing_emails.sql': 'data fix: confirm it ran',
  '0028_project_types_canonical_cleanup.sql': 'data fix: confirm project types match its end state',
  '0031_stage_template_master_data_sync.sql': 'data sync: confirm stage templates match its end state',
  '0039_reconcile_project_execution_status.sql': 'data fix: confirm it ran',
  '0046_receipt_document_sequence.sql': 'check document_sequences_document_type_check allows Quotation, BookingReceipt, Invoice, Receipt',
};

function parseArgs(argv) {
  const args = { list: false, reviewed: null, out: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--list') args.list = true;
    else if (argv[i] === '--reviewed') args.reviewed = argv[++i];
    else if (argv[i] === '--out') args.out = argv[++i];
    else fail(`Unknown argument: ${argv[i]}`);
  }
  return args;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

// Same filter and sort as migrate.cjs.
function runnerFiles() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter((name) => /^\d{4}_/.test(name) && name.endsWith('.sql'))
    .filter((name) => !name.includes('DESTRUCTIVE') && !name.includes('rollback'))
    .sort((a, b) => {
      const prefixA = Number(a.slice(0, 4));
      const prefixB = Number(b.slice(0, 4));
      if (prefixA !== prefixB) return prefixA - prefixB;
      return a.localeCompare(b);
    });
}

function checksumOf(filename) {
  const fullPath = path.join(MIGRATIONS_DIR, filename);
  const bytes = fs.readFileSync(fullPath);
  // The runner hashes the utf8-decoded string, so use the same input. For valid UTF-8 this equals
  // hashing the raw bytes; report it if the two ever differ.
  const runnerChecksum = crypto.createHash('sha256').update(fs.readFileSync(fullPath, 'utf8')).digest('hex');
  const byteChecksum = crypto.createHash('sha256').update(bytes).digest('hex');
  return { runnerChecksum, byteChecksum, crlf: bytes.includes(Buffer.from('\r\n')) };
}

function readReviewed(file) {
  return fs.readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
}

function describe(files) {
  const byPrefix = new Map();
  for (const f of files) byPrefix.set(f.slice(0, 4), (byPrefix.get(f.slice(0, 4)) || []).concat(f));
  const duplicates = [...byPrefix.entries()].filter(([, v]) => v.length > 1);
  const numbers = [...byPrefix.keys()].map(Number);
  const gaps = [];
  for (let n = Math.min(...numbers); n <= Math.max(...numbers); n += 1) {
    if (!byPrefix.has(String(n).padStart(4, '0'))) gaps.push(String(n).padStart(4, '0'));
  }
  return { duplicates, gaps };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const files = runnerFiles();
  const skipped = fs.readdirSync(MIGRATIONS_DIR).filter((n) => n.endsWith('.sql') && !files.includes(n));
  const { duplicates, gaps } = describe(files);

  console.log(`Runner would process ${files.length} files, in this order:`);
  const info = new Map();
  for (const f of files) {
    const c = checksumOf(f);
    info.set(f, c);
    const number = Number(f.slice(0, 4));
    const notes = [];
    if (number > LAST_BASELINE_NUMBER) notes.push('NOT BASELINED: apply with the runner');
    else if (EVIDENCE[f]) notes.push(`seen on dev DB: ${EVIDENCE[f]}`);
    else notes.push('NEEDS VERIFICATION: no evidence recorded');
    if (CAUTION[f]) notes.push(`CHECK: ${CAUTION[f]}`);
    if (c.runnerChecksum !== c.byteChecksum) notes.push('WARNING: utf8 checksum differs from raw-byte checksum');
    console.log(`  ${f}  ${c.runnerChecksum.slice(0, 12)}…${c.crlf ? '  [CRLF]' : ''}\n      ${notes.join(' | ')}`);
  }
  console.log(`\nSkipped like the runner (destructive/rollback): ${skipped.join(', ') || 'none'}`);
  console.log(`Duplicate numbers (sorted by filename within a number): ${duplicates.map(([k, v]) => `${k}: ${v.join(', ')}`).join('; ') || 'none'}`);
  console.log(`Missing numbers in the sequence: ${gaps.join(', ') || 'none'}`);

  if (args.list || !args.reviewed) {
    if (!args.list) console.log('\nNo --reviewed file given, so no SQL was generated.');
    return;
  }
  if (!args.out) fail('--out <file> is required with --reviewed.');

  const reviewed = readReviewed(args.reviewed);
  const problems = [];
  for (const name of reviewed) {
    if (!files.includes(name)) problems.push(`${name}: not a file the runner would apply`);
    else if (Number(name.slice(0, 4)) > LAST_BASELINE_NUMBER) problems.push(`${name}: 0048 and later must not be baselined`);
  }
  if (new Set(reviewed).size !== reviewed.length) problems.push('the reviewed list contains duplicates');
  if (problems.length) fail(`Refusing to generate SQL:\n  ${problems.join('\n  ')}`);
  if (!reviewed.length) fail('The reviewed list is empty.');

  const selected = files.filter((f) => reviewed.includes(f)); // runner order, not list order
  const unverified = selected.filter((f) => !EVIDENCE[f]);
  const lines = [
    '-- Baseline for public.schema_migrations. GENERATED FOR MANUAL REVIEW; NOT EXECUTED BY THE GENERATOR.',
    `-- Generated ${new Date().toISOString()} from ${selected.length} reviewed migration(s).`,
    '-- Checksums are sha256 of each file as the runner reads it (utf8). If a file changes, or line',
    '-- endings differ in the checkout the runner uses, its checksum changes and the runner will stop',
    '-- with "Migration checksum mismatch". Generate this from the same checkout the runner will use.',
    '-- Migrations 0048 and later are intentionally absent so the runner applies them.',
    `-- Selected without recorded evidence (verify against the target database): ${unverified.length ? unverified.join(', ') : 'none'}`,
    '',
    'BEGIN;',
    TABLE_DDL,
    'INSERT INTO public.schema_migrations (filename, checksum) VALUES',
    selected.map((f) => `  ('${f.replace(/'/g, "''")}', '${info.get(f).runnerChecksum}')`).join(',\n'),
    'ON CONFLICT (filename) DO NOTHING;',
    'COMMIT;',
    '',
  ];
  fs.writeFileSync(path.resolve(args.out), lines.join('\n'), 'utf8');
  console.log(`\nWrote ${selected.length} rows to ${path.resolve(args.out)}. Review it, then test on a database copy.`);
  if (unverified.length) console.log(`Included without recorded evidence: ${unverified.join(', ')}`);
}

main();
