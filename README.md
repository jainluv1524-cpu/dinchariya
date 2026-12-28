# दिनChariya (DinChariya)

*path to your daily rhythm* — A student-only personal attendance register, **Bunk Ki Maths** calculator, timetable scanner/editor, and **Trip Simulator** with strict per-student data isolation.

## Features

- **Personal Student Accounts**: Sign up with your own free-text Class / Section, Branch, Semester, and Roll Number. Every student has an isolated, private register.
- **After-Class Prompt**: 1-tap **HAAN** / **NAHI** / **No Class** logging with undo support and live `%` preview.
- **Bunk Ki Maths Calculator**: Exact safe-bunk and recovery-class math per subject and overall, plus an interactive ruled scratchpad and What-If steppers.
- **Timetable & Photo Scan**: Color-coded weekly grid (desktop) and day view (mobile), Quick Paste importer, custom time slots, and photo pinning (with optional Gemini Vision OCR via your own API key).
- **Trip Simulator**: Animated SVG curve showing projected attendance crossing your target `%` line across any date range, with day-by-day checkboxes and a per-subject recovery plan.
- **Security & Privacy**: Built-in `node:sqlite` database, `scrypt` salted password hashing, SHA-256 hashed `HttpOnly` server-side sessions, and strict per-user IDOR protection on every API endpoint.

## Getting Started

```bash
npm install

# Terminal 1 — Start the backend API (http://127.0.0.1:3001)
npm run server

# Terminal 2 — Start the Vite dev server (http://localhost:5173)
npm run dev
```

## Scripts

- `npm run dev` — Run Vite frontend dev server (proxies `/api` to `127.0.0.1:3001`)
- `npm run server` — Run the Node + SQLite API server
- `npm run build` — Type-check and build production bundle
- `npm run test:security` — Run the automated privacy & IDOR test suite
