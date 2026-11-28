# StudyTrack REST API — Documentation

Base URL: `http://localhost:3000/api/v1` · Format: JSON · Auth: `Authorization: Bearer <JWT>`

## 1. How the API follows RESTful architecture

| REST constraint | How StudyTrack applies it |
|---|---|
| **Client–server** | The browser UI (`public/`) and the API (`src/`) are separate; they only exchange HTTP + JSON. `public/api.js` is the single gateway. |
| **Stateless** | The server keeps no session. Each request carries its own JWT (`sub`, `role`, `studentId`, `teacherId`). Logging out = the client discards the token. |
| **Resource-based URIs** | Nouns, plural, hierarchical: `/students`, `/students/ST-2026-001`, `/assignments/3/submissions/ST-2026-001`. No verbs in paths. |
| **Uniform interface** | Standard methods: `GET` read · `POST` create · `PUT` set/replace · `PATCH` partial update · `DELETE` remove. |
| **Meaningful status codes** | `200 OK`, `201 Created` (+ `Location` header), `204 No Content`, `400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`, `503`. |
| **Consistent representations** | Every success is JSON; every error has the same shape (section 3). |
| **Layered / cacheable-ready** | Routes → validation → SQL (views, stored procedure). Read endpoints are plain `GET`s. |
| **Versioning** | All routes live under `/api/v1`. |

Security measures: JWT with expiry, role-based access control (`requireRole`), students can only read their own data, parameterised SQL only (no string concatenation → no SQL injection), login rate limit, request body size limit, HTML-escaping of user text in the UI.

## 2. Authentication & roles

`POST /auth/login` with `{ "username": "teacher", "password": "teacher123", "role": "Teacher" }` returns
```json
{ "token": "eyJ...", "tokenType": "Bearer", "expiresIn": "2h",
  "user": { "id": 2, "username": "teacher", "role": "Teacher", "fullName": "Mr. Santos", "teacherId": "TC-001", "studentId": null } }
```
Send the token on every other request. Permissions: **S** = Student, **T** = Teacher, **A** = Administrator.

## 3. Error format

```json
{ "error": { "status": 422, "code": "VALIDATION_FAILED",
             "message": "\"midterm\" must be a grade from 1.00 to 3.00, 5.00, \"INC\", \"DRP\", or null to clear it.",
             "details": [ { "field": "entries[2].midterm", "message": "invalid grade", "received": 4 } ] } }
```
Codes: `BAD_REQUEST` 400 · `UNAUTHORIZED` 401 · `FORBIDDEN` 403 · `NOT_FOUND` 404 · `CONFLICT` 409 · `VALIDATION_FAILED` 422 · `TOO_MANY_REQUESTS` 429 · `DATABASE_UNAVAILABLE` 503 · `INTERNAL_ERROR` 500.

## 4. Endpoints

| Method | Path | Who | Purpose | Success |
|---|---|---|---|---|
| GET | `/` , `/health` | public | API index / health check | 200 |
| POST | `/auth/login` | public | Log in, receive JWT | 200 |
| GET | `/auth/me` | all | Current user profile (restore session) | 200 |
| GET | `/meta` | public | School year, semesters, passing grade, "today" | 200 |
| GET | `/courses` | all | Subjects + teacher | 200 |
| GET | `/sections` | all | Class sections | 200 |
| GET | `/schedule` | all | Weekly class meetings (view `v_class_schedule`) | 200 |
| GET | `/students` `?section=&status=&q=` | T, A | List students | 200 |
| GET | `/students/:id` | T, A, own S | One student + activity/semester summaries | 200 |
| POST | `/students` | T, A | Create student (auto-enrolled in all courses) | 201 |
| PATCH | `/students/:id` | T, A | Update `fullName`, `section`, `status` | 200 |
| DELETE | `/students/:id` | A | Delete student (cascades) | 204 |
| GET | `/grades` `?semester=1st\|2nd\|all&studentId=&courseCode=&section=` | all (S: own only) | Midterm, final, **semester grade**, remarks (view `v_semester_report`) | 200 |
| PUT | `/students/:id/grades/:code?semester=1st` | T | Save one student's `midterm`/`final` | 200 |
| PATCH | `/courses/:code/grades?semester=1st` | T | Save a whole class sheet `{entries:[{studentId,midterm,final}]}` in one transaction | 200 |
| DELETE | `/students/:id/grades/:code/:period?semester=1st` | T | Clear one grade (`midterm`\|`final`) | 204 |
| GET | `/assignments` | all | Assignments with computed status | 200 |
| POST | `/assignments` | T | Post assignment (notifies enrolled students) | 201 |
| PATCH | `/assignments/:id` | T | Edit title/description/dueDate | 200 |
| DELETE | `/assignments/:id` | T | Remove | 204 |
| GET | `/submissions` `?studentId=` | all (S: own only) | Submission status rows | 200 |
| GET | `/assignments/:id/submissions` | T, A | Everyone's status for one assignment | 200 |
| PUT | `/assignments/:id/submissions/:studentId` | T | Set status `Submitted\|Late\|Missing\|Pending` | 200 |
| POST | `/assignments/:id/submit` | S | Hand in a file or picture (`fileName`, `mimeType`, `dataBase64`; max 5 MB) | 201 |
| DELETE | `/assignments/:id/submit` | S | Unsubmit: remove my handed-in file and set the status back to Pending | 204 |
| GET | `/assignments/:id/submissions/:studentId/file` | T, A (S: own file only) | Download / view the file a student handed in | 200 |
| DELETE | `/assignments/:id` | T | Delete an assignment, its submissions and the uploaded files | 204 |
| GET | `/announcements` | all | Newest first | 200 |
| POST | `/announcements` | T, A | Post (every other active account – students, teachers, administrators – gets a notification) | 201 |
| DELETE | `/announcements/:id` | A | Remove | 204 |
| GET | `/notifications` `?unread=true` | all | Own notifications | 200 |
| PATCH | `/notifications` | all | `{ "isRead": true }` → mark all read | 200 |
| PATCH | `/notifications/:id` | all | Mark one read/unread | 200 |
| DELETE | `/notifications/:id` | all | Remove own notification | 204 |
| GET | `/reports/overview?semester=` | T, A | Everything the Academic Reports page needs in one call: school summary, per-course figures, **Section A / Section B reported separately** (students, averages, pass rate, student list) and the grade distribution | 200 |
| GET | `/reports/summary?semester=` | T, A | Headline numbers (students, pass rate, failed…) | 200 |
| GET | `/reports/courses?semester=` | T, A | Class average, best/lowest, pass/fail (calculated from view `v_semester_report`) | 200 |
| GET | `/reports/sections?semester=` | T, A | Average per section per course | 200 |

### Grade values
`midterm` / `final` accept a college grade `1.00–3.00` (max 2 decimals), `5.00`, `"INC"`, `"DRP"`, or `null` (clear). The **semester grade is never sent by the client** — the database function `fn_semester_grade` calculates it (50 % midterm + 50 % final, rounded to 2 decimals). Saving calls the stored procedure `sp_save_grade`, which fires the notification triggers.

### Examples
```http
PATCH /api/v1/courses/DBM201/grades?semester=1st
Authorization: Bearer <teacher token>
Content-Type: application/json

{ "entries": [ { "studentId": "ST-2026-006", "midterm": 1.5, "final": 2.0 },
               { "studentId": "ST-2026-003", "midterm": "INC", "final": null } ] }
```
→ `200 { "courseCode": "DBM201", "semester": "1st", "entries": 2, "saved": 3, "cleared": 1 }`

```http
POST /api/v1/students            { "fullName": "Maria Clara", "section": "BSIT 2A", "status": "Active" }
```
→ `201 Created`, `Location: /api/v1/students/ST-2026-007`

## 5. Front-end ↔ back-end integration map

| Screen / feature | Role | Requests made by the UI |
|---|---|---|
| Login, stay signed in on refresh | all | `POST /auth/login`, `GET /auth/me`, then `GET /meta, /courses, /schedule, /announcements, /assignments, /submissions, /notifications, /grades` (+ `/students` for staff) |
| Dashboard | all | counts/lists from the loaded resources; refreshed on open |
| My Grades + charts | S | `GET /grades?semester=all` |
| Class Schedule | all | `GET /schedule` |
| Assignments | all | `GET /assignments`, `GET /submissions`; **Post assignment** → `POST /assignments` (T) |
| Announcements | all | `GET /announcements`; **Post** → `POST /announcements` (T, A); **Delete** → `DELETE /announcements/:id` (A) |
| Notifications, unread badge | S | `GET /notifications`, `PATCH /notifications/:id`, `PATCH /notifications` |
| Students list | T, A | `GET /students`, **Add student** → `POST /students` |
| Student details window | T, A | status → `PATCH /students/:id` · activity status (T) → `PUT /assignments/:id/submissions/:studentId` · **Delete** → `DELETE /students/:id` (A) |
| Manage Grades (teacher) | T | `GET /grades`, **Save all grades** → `PATCH /courses/:code/grades?semester=` |
| Grade Records (admin, read-only, CSV export) | A | `GET /grades` |
| Academic Reports + charts | T, A | `GET /reports/overview` (re-fetched when the semester tab changes; if it fails, the page builds the same report in the browser and shows why) |
| Session expiry | all | any `401` → UI returns to the login screen |

## 6. Demo script (suggested for the presentation)

1. Open `http://localhost:3000/api/v1` and `/health` — show the API answers JSON on its own.
2. **Student** login → Dashboard, My Grades (GWA 2.58, one failed subject), Notifications (unread badge). Try a wrong password → 401 message.
3. In another browser window log in as **Teacher** → Manage Grades → section BSIT 2B → Database Management → enter Jessie's final `1.5` → *Save all grades*. Open DevTools → Network to show `PATCH /courses/DBM201/grades?semester=1st` with the JSON body and the `200` response.
4. Back in the **Student** window open Notifications — a database trigger created a notification from the teacher's save (for the student account's own grades, save a grade for *Ivan Navi*).
5. Teacher → Assignments → *Post assignment* (`POST /assignments` → `201`). Teacher → Students → *View details* → change an activity status (`PUT …/submissions/…`).
6. **Administrator** → Grade Records (read-only; the Save endpoints return `403` for this role) → Academic Reports (numbers aggregated by the database views) → Students → delete a student (`DELETE` → `204`).
7. Show a rejected request: in Postman send `midterm: 4` → `422 VALIDATION_FAILED`; call `GET /grades` without a token → `401`; Student token on `GET /students` → `403`.
8. Import `docs/StudyTrack.postman_collection.json` — the **Auth → Login** requests store the token automatically.

## 7. Configuration notes

* `DEMO_DATE=2026-10-10` makes assignment statuses (Closed / Due soon / Upcoming) match the sample data dated October 2026. Remove it to use the real date.
* `ENFORCE_COURSE_OWNERSHIP=true` restricts a teacher to the subjects assigned to them in `courses.teacher_id`. It is `false` by default because the seed data has one demo teacher (TC-001, SIA101) while the UI lets that teacher grade all five subjects.
* Passwords in the demo database are SHA-256 digests (Deliverable 7). A production system should use bcrypt/argon2.
