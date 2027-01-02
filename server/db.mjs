import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function initDatabase(customDbPath) {
  const dbPath =
    customDbPath ?? process.env.DINCHARIYA_DB_PATH ?? path.join(__dirname, 'data', 'dinchariya.db');

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  const existingCols = db.prepare('PRAGMA table_info(users)').all();
  if (existingCols.length > 0 && !existingCols.some((c) => c.name === 'class_name')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      DROP TABLE IF EXISTS attendance_records;
      DROP TABLE IF EXISTS attendance_logs;
      DROP TABLE IF EXISTS timetable_entries;
      DROP TABLE IF EXISTS class_subjects;
      DROP TABLE IF EXISTS student_profiles;
      DROP TABLE IF EXISTS faculty_profiles;
      DROP TABLE IF EXISTS time_slots;
      DROP TABLE IF EXISTS subjects;
      DROP TABLE IF EXISTS classes;
      DROP TABLE IF EXISTS academic_sessions;
      DROP TABLE IF EXISTS sessions;
      DROP TABLE IF EXISTS users;
    `);
    db.exec('PRAGMA foreign_keys = ON;');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      class_name TEXT NOT NULL,
      branch TEXT NOT NULL DEFAULT '',
      semester INTEGER NOT NULL DEFAULT 1,
      target_percent INTEGER NOT NULL DEFAULT 75,
      google_sub TEXT,
      auth_provider TEXT NOT NULL DEFAULT 'password',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('Lecture', 'Lab', 'Tutorial')),
      color TEXT NOT NULL DEFAULT 'sky',
      present_count INTEGER NOT NULL DEFAULT 0,
      total_count INTEGER NOT NULL DEFAULT 0,
      target_override INTEGER,
      weight INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS time_slots (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      label TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS timetable_entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      slot_id TEXT NOT NULL,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      start_time TEXT NOT NULL DEFAULT '09:00',
      end_time TEXT NOT NULL DEFAULT '10:00',
      label TEXT NOT NULL DEFAULT '9:00 AM'
    );

    CREATE TABLE IF NOT EXISTS attendance_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      slot_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'cancelled')),
      note TEXT,
      reason TEXT,
      units INTEGER NOT NULL DEFAULT 1,
      timestamp INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS holidays (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      label TEXT NOT NULL,
      UNIQUE(user_id, date)
    );

    CREATE TABLE IF NOT EXISTS rate_limits (
      bucket_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shared_timetables (
      code TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      join_count INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_subjects_user ON subjects(user_id);
    CREATE INDEX IF NOT EXISTS idx_slots_user ON time_slots(user_id);
    CREATE INDEX IF NOT EXISTS idx_timetable_user ON timetable_entries(user_id);
    CREATE INDEX IF NOT EXISTS idx_logs_user ON attendance_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_holidays_user ON holidays(user_id);
  `);

  // Non-destructive migration for Google OAuth columns on existing SQLite DBs
  const userCols = db.prepare('PRAGMA table_info(users)').all();
  if (userCols.length > 0 && !userCols.some((c) => c.name === 'google_sub')) {
    db.exec("ALTER TABLE users ADD COLUMN google_sub TEXT;");
    db.exec("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'password';");
  }
  db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL;'
  );

  // Non-destructive migration for existing SQLite DBs created before day-wise timings
  const ttCols = db.prepare('PRAGMA table_info(timetable_entries)').all();
  if (ttCols.length > 0 && !ttCols.some((c) => c.name === 'start_time')) {
    db.exec(`
      ALTER TABLE timetable_entries ADD COLUMN start_time TEXT NOT NULL DEFAULT '09:00';
      ALTER TABLE timetable_entries ADD COLUMN end_time TEXT NOT NULL DEFAULT '10:00';
      ALTER TABLE timetable_entries ADD COLUMN label TEXT NOT NULL DEFAULT '9:00 AM';
    `);
    // Backfill timings from matching time_slots if present
    db.exec(`
      UPDATE timetable_entries
      SET start_time = COALESCE((SELECT start_time FROM time_slots ts WHERE ts.id = timetable_entries.slot_id), start_time),
          end_time = COALESCE((SELECT end_time FROM time_slots ts WHERE ts.id = timetable_entries.slot_id), end_time),
          label = COALESCE((SELECT label FROM time_slots ts WHERE ts.id = timetable_entries.slot_id), label);
    `);
  }

  // If old timetable_entries has FK on slot_id -> time_slots, rebuild table cleanly without that restrictive FK/UNIQUE
  const fks = db.prepare('PRAGMA foreign_key_list(timetable_entries)').all();
  if (fks.some((fk) => fk.table === 'time_slots')) {
    db.exec('PRAGMA foreign_keys = OFF;');
    db.exec(`
      CREATE TABLE timetable_entries_new (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        day TEXT NOT NULL,
        slot_id TEXT NOT NULL,
        subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
        start_time TEXT NOT NULL DEFAULT '09:00',
        end_time TEXT NOT NULL DEFAULT '10:00',
        label TEXT NOT NULL DEFAULT '9:00 AM'
      );
      INSERT INTO timetable_entries_new (id, user_id, day, slot_id, subject_id, start_time, end_time, label)
      SELECT id, user_id, day, slot_id, subject_id, start_time, end_time, label FROM timetable_entries;
      DROP TABLE timetable_entries;
      ALTER TABLE timetable_entries_new RENAME TO timetable_entries;
      CREATE INDEX IF NOT EXISTS idx_timetable_user ON timetable_entries(user_id);
    `);
    db.exec('PRAGMA foreign_keys = ON;');
  }

  // Non-destructive migration for subject weight & attendance reason/units
  const subCols = db.prepare('PRAGMA table_info(subjects)').all();
  if (subCols.length > 0 && !subCols.some((c) => c.name === 'weight')) {
    db.exec('ALTER TABLE subjects ADD COLUMN weight INTEGER NOT NULL DEFAULT 1;');
  }
  const logCols = db.prepare('PRAGMA table_info(attendance_logs)').all();
  if (logCols.length > 0 && !logCols.some((c) => c.name === 'reason')) {
    db.exec('ALTER TABLE attendance_logs ADD COLUMN reason TEXT;');
  }
  if (logCols.length > 0 && !logCols.some((c) => c.name === 'units')) {
    db.exec('ALTER TABLE attendance_logs ADD COLUMN units INTEGER NOT NULL DEFAULT 1;');
  }

  return db;
}

export function newId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}
