# StudyTrack — Deliverable 11: RESTful FE + BE Integration

**Course:** SIA101 – Systems Integration and Architecture
**Stack:** HTML/CSS/JavaScript front end · Node.js + Express REST API · MySQL 8 (InnoDB) · JWT authentication · Chart.js

The front end (UI) no longer uses hard-coded sample data or `localStorage`. Every screen reads and writes
through the REST API, and the API reads and writes the `studytrack` MySQL database built in Deliverable 7.

```
 Browser (public/)                    Node.js server (src/)                       MySQL
┌──────────────────────┐   HTTP/JSON  ┌─────────────────────────────┐   SQL    ┌──────────────────┐
│ index.html, styles   │ ───────────► │ Express  /api/v1/...        │ ───────► │ tables, views,   │
│ app.js  (UI logic)   │   Bearer JWT │  auth → routes → validation │ mysql2   │ stored procedure │
│ api.js  (REST client)│ ◄─────────── │  error handler (JSON)       │ ◄─────── │ and triggers     │
│ charts.js (Chart.js) │              │ + serves /public as static  │          │ (Deliverable 7)  │
└──────────────────────┘              └─────────────────────────────┘          └──────────────────┘
```

## 1. How to run

**Requirements:** Node.js 18+ and MySQL 8 (XAMPP's MySQL works).

1. **Database** – start MySQL, then run `database/studytrack_full_setup.sql` once (phpMyAdmin → *Import*).
   It drops and rebuilds the `studytrack` database with all demo data.
2. **Install** – in this folder run:
   ```
   npm install
   ```
3. **Configure** – copy `.env.example` to `.env`. For default XAMPP no change is needed
   (user `root`, empty password). Set `JWT_SECRET` to any long random text.
4. **Start**
   ```
   npm start
   ```
   Open **http://localhost:3000** (the server serves the front end and the API on the same address).

| Role | Username | Password |
|---|---|---|
| Student | `student` | `student123` |
| Teacher | `teacher` | `teacher123` |
| Administrator | `admin` | `admin123` |

Optional: `npm test` runs the unit tests (grade validation, dates). API check: open `http://localhost:3000/api/v1/health`.

## 2. Project structure

```
studytrack/
├─ database/studytrack_full_setup.sql   MySQL schema, seed data, views, procedure, triggers
├─ src/
│  ├─ server.js            starts the server and checks the DB connection
│  ├─ app.js               Express app: middleware, /api/v1 routes, static files, error handler
│  ├─ config.js, db.js     settings (.env) and MySQL connection pool
│  ├─ middleware/auth.js   JWT check + role-based access (requireRole)
│  ├─ routes/              one file per resource (auth, students, grades, assignments, ...)
│  └─ utils/               error format, validators, grade + date helpers
├─ public/                 the front end
│  ├─ index.html, styles.css, app.js, charts.js
│  └─ api.js               NEW – the only file that talks HTTP to the API
├─ tests/grades.test.js    unit tests (no DB needed)
└─ docs/
   ├─ API_DOCUMENTATION.md endpoints, REST principles, FE↔BE mapping, demo script
   ├─ StudyTrack.postman_collection.json
   └─ DATABASE_DOCUMENTATION.md
```

## 3. What changed in the front end

| Before (prototype) | Now (integrated) |
|---|---|
| Demo accounts checked in JavaScript | `POST /auth/login` → JWT, sent as `Authorization: Bearer` on every request |
| Grades, tasks, schedule … typed into `app.js` | Loaded by `GET` requests when a page opens |
| Grades/submissions saved in `localStorage` | `PATCH /courses/:code/grades`, `PUT /assignments/:id/submissions/:studentId` |
| Fake notifications and "128 students" | Real notifications (created by DB triggers) and counts from `/reports/summary` |
| "Add student / Post assignment" placeholders | Working forms → `POST /students`, `POST /assignments`, `POST /announcements` |

See `docs/API_DOCUMENTATION.md` for the complete endpoint list and a step-by-step demo script.

## 4. Repository and teamwork

- **Version control:** Git, hosted on GitHub. IDE: Visual Studio Code (shared settings are in `.vscode/`).
- **Workflow:** `main` is always working. Each task has its own `feature/…` branch and a Pull Request. See [CONTRIBUTING.md](CONTRIBUTING.md).
- **Automatic checks:** GitHub Actions (`.github/workflows/ci.yml`) runs `npm test` on every push and Pull Request.
- **Secrets:** `.env` is never committed. Copy `.env.example` instead.


## Assignment file submissions (added)

To enable student assignment uploads on an existing StudyTrack database:

1. Open phpMyAdmin and select the existing `studytrack` database.
2. Import `database/assignment_submissions_migration.sql` once. This adds file metadata columns to `submissions`; it does not drop or recreate tables.
3. Start MySQL in XAMPP, then run `npm start` from the project folder.
4. Open StudyTrack at `http://localhost:3000`.

Students can upload one supported document or picture per assignment (up to 5 MB). A later upload replaces the previous file for that student and assignment. Files are stored under `private_uploads/` on the server and are not served as public static files. Back up this folder along with the database.

Teachers can open **View submissions** on an assignment to review student statuses and download submitted files. Teachers can delete an assignment after confirming; deleting it also removes its submission records and uploaded files.

Announcements and notifications can be clicked to open a larger, readable message view.
