# StudyTrack — Physical Database Documentation

**Course:** SIA101 – Systems Integration and Architecture
**Deliverable 7:** Physical database implementation
**DBMS:** MySQL 8.0+ (InnoDB engine, utf8mb4)
**Script:** `studytrack_database.sql`

## 1. How to run

1. Start MySQL (XAMPP → Start *MySQL*, then open phpMyAdmin or MySQL Workbench).
2. Open `studytrack_database.sql` and run the whole script (phpMyAdmin: *Import* tab or paste into *SQL*).
3. The script creates the `studytrack` database, all tables, sample data, views, a stored procedure and triggers.
4. Run the sample queries at the bottom of the script and take screenshots for your documentation.

Demo logins stored in `users`: `student/student123`, `teacher/teacher123`, `admin/admin123`.

## 2. Conceptual-to-physical mapping

| Conceptual entity | Physical table | Notes |
|---|---|---|
| User account | `users` | One table for all three roles (Student, Teacher, Administrator) |
| Student | `students` | Linked 1:1 to `users`; belongs to a section |
| Teacher | `teachers` | Linked 1:1 to `users` |
| Section | `sections` | e.g. BSIT 2A, BSIT 2B |
| Course / Subject | `courses` | Handled by one teacher |
| Class schedule | `class_schedules` | A course can meet on several days |
| Enrollment (Student–Course, M:N) | `enrollments` | Resolves the many-to-many relationship |
| Grade | `grades` | One per enrollment per grading period |
| Assignment | `assignments` | Posted by a teacher for a course |
| Announcement | `announcements` | School-wide posts |
| Notification | `notifications` | Per user; auto-generated when grades are saved |
| Settings | `system_settings` | Stores the passing grade (75) |

## 3. Entity relationship diagram

```mermaid
erDiagram
    users ||--o| students : "has profile"
    users ||--o| teachers : "has profile"
    users ||--o{ notifications : receives
    users ||--o{ announcements : posts
    sections ||--o{ students : contains
    teachers ||--o{ courses : handles
    teachers ||--o{ assignments : posts
    teachers ||--o{ grades : records
    courses ||--o{ class_schedules : "meets on"
    courses ||--o{ enrollments : has
    courses ||--o{ assignments : has
    students ||--o{ enrollments : enrolls
    enrollments ||--o{ grades : "graded in"
```

## 4. Data dictionary

**users** — `user_id` PK · `username` UNIQUE · `password_hash` · `role` (Student/Teacher/Administrator) · `is_active` · `created_at`

**sections** — `section_id` PK · `section_name` UNIQUE · `program` · `year_level` (CHECK 1–6)

**teachers** — `teacher_id` PK · `user_id` FK→users (UNIQUE) · `full_name` · `department`

**students** — `student_id` PK · `user_id` FK→users (UNIQUE) · `full_name` · `section_id` FK→sections · `status` (Active/Pending/Inactive) · `created_at`

**courses** — `course_code` PK · `course_name` · `units` (CHECK 1–6) · `teacher_id` FK→teachers

**class_schedules** — `schedule_id` PK · `course_code` FK→courses · `day_of_week` · `start_time` · `end_time` (CHECK > start) · `room` · UNIQUE(course, day, start)

**enrollments** — `enrollment_id` PK · `student_id` FK→students · `course_code` FK→courses · `school_term` · `enrolled_at` · UNIQUE(student, course, term)

**grades** — `grade_id` PK · `enrollment_id` FK→enrollments · `grading_period` · `score` DECIMAL(5,2) (CHECK 0–100) · `remarks` *(generated: Passing if ≥ 75)* · `recorded_by` FK→teachers · `recorded_at` · UNIQUE(enrollment, period)

**assignments** — `assignment_id` PK · `course_code` FK→courses · `title` · `description` · `due_date` · `posted_by` FK→teachers · `posted_at`

**announcements** — `announcement_id` PK · `title` · `body` · `posted_by_label` · `posted_by_user` FK→users · `posted_at`

**notifications** — `notification_id` PK · `user_id` FK→users · `type` · `title` · `message` · `is_read` · `created_at`

**system_settings** — `setting_key` PK · `setting_value` · `description`

## 5. Database objects beyond tables

| Object | Name | Purpose |
|---|---|---|
| View | `v_student_grades` | Full grade sheet joined across students, courses, teachers |
| View | `v_student_summary` | Overall average and passing count (dashboard cards) |
| View | `v_course_report` | Class average, highest, lowest, pass/fail (Academic Reports) |
| View | `v_class_schedule` | Weekly schedule with course and teacher |
| View | `v_assignments` | Assignments with computed status (Overdue / Due soon / Upcoming) |
| Procedure | `sp_save_grade` | Inserts or updates a grade (Manage Grades → Save) |
| Trigger | `trg_grade_after_insert` | Creates a Passing / Needs-attention notification |
| Trigger | `trg_grade_after_update` | Same, when a score changes |

## 6. Integrity rules implemented

- **Entity integrity:** every table has a primary key.
- **Referential integrity:** foreign keys with `ON UPDATE CASCADE` and `ON DELETE` rules (CASCADE, SET NULL or RESTRICT depending on the data).
- **Domain integrity:** `ENUM` types, `CHECK` constraints (scores 0–100, valid year level, end time after start time), `NOT NULL` and `DEFAULT` values.
- **Business rule:** passing grade is 75, stored in `system_settings` and enforced in `remarks` and the notification triggers.

## 7. Normalization

The design is in **3NF**: repeating data (course names, teacher names, section names) lives in its own table and is referenced by key; the Student–Course many-to-many relationship is resolved through `enrollments`; and `grades.remarks` is a derived value, generated by the DBMS rather than typed in.
