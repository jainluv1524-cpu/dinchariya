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

  // If an older multi-role schema exists without `class_name` on `users`, migrate cleanly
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
      target_override INTEGER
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
      slot_id TEXT NOT NULL REFERENCES time_slots(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      UNIQUE(user_id, day, slot_id)
    );

    CREATE TABLE IF NOT EXISTS attendance_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject_id TEXT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      slot_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'cancelled')),
      note TEXT,
      timestamp INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_subjects_user ON subjects(user_id);
    CREATE INDEX IF NOT EXISTS idx_slots_user ON time_slots(user_id);
    CREATE INDEX IF NOT EXISTS idx_timetable_user ON timetable_entries(user_id);
    CREATE INDEX IF NOT EXISTS idx_logs_user ON attendance_logs(user_id);
  `);

  return db;
}

export function newId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function insertDefaultSlotsForUser(db, userId) {
  const ins = db.prepare(
    'INSERT INTO time_slots (id, user_id, start_time, end_time, label) VALUES (?, ?, ?, ?, ?)'
  );
  const defaults = [
    ['09:00', '10:00', '9:00 AM'],
    ['10:00', '11:00', '10:00 AM'],
    ['11:15', '12:15', '11:15 AM'],
    ['14:00', '16:00', '2:00 PM'],
  ];
  return defaults.map(([start, end, label]) => {
    const id = newId('slot');
    ins.run(id, userId, start, end, label);
    return { id, start, end, label };
  });
}
