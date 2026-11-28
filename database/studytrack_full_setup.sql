/* ==========================================================================
   SIA101 – Systems Integration and Architecture
   StudyTrack – Student Academic Performance Monitoring System
   COMPLETE DATABASE SETUP  (one file – replaces all earlier .sql files)

   DBMS : MySQL 8.0+ / MariaDB 10.5+ (InnoDB, utf8mb4) — works in XAMPP / phpMyAdmin
   HOW TO RUN : phpMyAdmin → "SQL" tab (or Import tab) → run this whole file once.
   WARNING    : it starts with DROP DATABASE, so it rebuilds "studytrack" from zero.

   WHAT IS INCLUDED
   - College grading (1.00 highest · 3.00 lowest passing · 5.00 failed · INC · DRP)
   - 1st / 2nd Semester, each with a Midterm and a Final grade
   - Automatic semester-grade calculator  (Midterm 50% + Final 50%, rounded to 2 decimals)
   - Activity submissions (Submitted / Late / Missing / Pending)

   CONTENTS
   1. Database creation
   2. Tables
   3. Functions (percentage -> college grade, midterm + final -> semester grade)
   4. Seed data
   5. Views
   6. Stored procedure
   7. Triggers (grade notification)
   8. Sample queries

   DEMO ACCOUNTS: student/student123 · teacher/teacher123 · admin/admin123

   GRADING SCALE
   97-100 = 1.00 | 94-96 = 1.25 | 91-93 = 1.50 | 88-90 = 1.75 | 85-87 = 2.00
   82-84  = 2.25 | 79-81 = 2.50 | 76-78 = 2.75 | 75    = 3.00 | below 75 = 5.00
   ========================================================================== */


/* 1. DATABASE CREATION
   -------------------------------------------------------------------------- */
DROP DATABASE IF EXISTS studytrack;
CREATE DATABASE studytrack
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
USE studytrack;


/* 2. TABLES
   -------------------------------------------------------------------------- */

/* System-wide settings (e.g. the lowest passing college grade) */
CREATE TABLE system_settings (
  setting_key    VARCHAR(50)  NOT NULL,
  setting_value  VARCHAR(100) NOT NULL,
  description    VARCHAR(255) NULL,
  CONSTRAINT pk_system_settings PRIMARY KEY (setting_key)
) ENGINE=InnoDB;

/* Login accounts for all three roles */
CREATE TABLE users (
  user_id        INT UNSIGNED AUTO_INCREMENT,
  username       VARCHAR(50)  NOT NULL,
  password_hash  CHAR(64)     NOT NULL,            -- SHA-256 hex (demo only; use bcrypt in production)
  role           ENUM('Student','Teacher','Administrator') NOT NULL,
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_users PRIMARY KEY (user_id),
  CONSTRAINT uq_users_username UNIQUE (username)
) ENGINE=InnoDB;

/* Class sections, e.g. BSIT 2A */
CREATE TABLE sections (
  section_id     INT UNSIGNED AUTO_INCREMENT,
  section_name   VARCHAR(20) NOT NULL,
  program        VARCHAR(20) NOT NULL DEFAULT 'BSIT',
  year_level     TINYINT UNSIGNED NOT NULL,
  CONSTRAINT pk_sections PRIMARY KEY (section_id),
  CONSTRAINT uq_sections_name UNIQUE (section_name),
  CONSTRAINT ck_sections_year CHECK (year_level BETWEEN 1 AND 6)
) ENGINE=InnoDB;

/* Teacher profiles (1:1 with a users row) */
CREATE TABLE teachers (
  teacher_id     VARCHAR(12)  NOT NULL,            -- e.g. TC-001
  user_id        INT UNSIGNED NULL,
  full_name      VARCHAR(100) NOT NULL,
  department     VARCHAR(60)  NULL,
  CONSTRAINT pk_teachers PRIMARY KEY (teacher_id),
  CONSTRAINT uq_teachers_user UNIQUE (user_id),
  CONSTRAINT fk_teachers_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;

/* Student profiles (1:1 with a users row) */
CREATE TABLE students (
  student_id     VARCHAR(15)  NOT NULL,            -- e.g. ST-2026-001
  user_id        INT UNSIGNED NULL,
  full_name      VARCHAR(100) NOT NULL,
  section_id     INT UNSIGNED NOT NULL,
  status         ENUM('Active','Pending','Inactive') NOT NULL DEFAULT 'Pending',
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_students PRIMARY KEY (student_id),
  CONSTRAINT uq_students_user UNIQUE (user_id),
  CONSTRAINT fk_students_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT fk_students_section FOREIGN KEY (section_id)
    REFERENCES sections (section_id) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE INDEX idx_students_section ON students (section_id);
CREATE INDEX idx_students_name    ON students (full_name);

/* Courses / subjects, each handled by one teacher */
CREATE TABLE courses (
  course_code    VARCHAR(10)  NOT NULL,            -- e.g. SIA101
  course_name    VARCHAR(100) NOT NULL,
  units          TINYINT UNSIGNED NOT NULL DEFAULT 3,
  teacher_id     VARCHAR(12)  NOT NULL,
  CONSTRAINT pk_courses PRIMARY KEY (course_code),
  CONSTRAINT fk_courses_teacher FOREIGN KEY (teacher_id)
    REFERENCES teachers (teacher_id) ON UPDATE CASCADE ON DELETE RESTRICT,
  CONSTRAINT ck_courses_units CHECK (units BETWEEN 1 AND 6)
) ENGINE=InnoDB;
CREATE INDEX idx_courses_teacher ON courses (teacher_id);

/* Weekly class meetings (a course can meet on several days) */
CREATE TABLE class_schedules (
  schedule_id    INT UNSIGNED AUTO_INCREMENT,
  course_code    VARCHAR(10)  NOT NULL,
  day_of_week    ENUM('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday') NOT NULL,
  start_time     TIME         NOT NULL,
  end_time       TIME         NOT NULL,
  room           VARCHAR(30)  NOT NULL,
  CONSTRAINT pk_class_schedules PRIMARY KEY (schedule_id),
  CONSTRAINT uq_schedule_slot UNIQUE (course_code, day_of_week, start_time),
  CONSTRAINT fk_schedule_course FOREIGN KEY (course_code)
    REFERENCES courses (course_code) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT ck_schedule_time CHECK (end_time > start_time)
) ENGINE=InnoDB;

/* Student enrollment in a course for a semester (resolves M:N).
   school_term separates the semesters: '1st Sem 2026-2027' / '2nd Sem 2026-2027' */
CREATE TABLE enrollments (
  enrollment_id  INT UNSIGNED AUTO_INCREMENT,
  student_id     VARCHAR(15)  NOT NULL,
  course_code    VARCHAR(10)  NOT NULL,
  school_term    VARCHAR(30)  NOT NULL DEFAULT '1st Sem 2026-2027',
  enrolled_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_enrollments PRIMARY KEY (enrollment_id),
  CONSTRAINT uq_enrollment UNIQUE (student_id, course_code, school_term),
  CONSTRAINT fk_enroll_student FOREIGN KEY (student_id)
    REFERENCES students (student_id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_enroll_course FOREIGN KEY (course_code)
    REFERENCES courses (course_code) ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB;
CREATE INDEX idx_enroll_course ON enrollments (course_code);

/* College grades per enrollment and grading period (Midterm / Final).
   grade_point : any grade from 1.00 to 3.00 with 2 decimals (e.g. 1.12), or 5.00; NULL when INC / DRP
   grade_status: Graded, INC (incomplete) or DRP (dropped)
   score       : the percentage the teacher typed (optional, for reference)
   remarks     : worked out automatically */
CREATE TABLE grades (
  grade_id        INT UNSIGNED AUTO_INCREMENT,
  enrollment_id   INT UNSIGNED NOT NULL,
  grading_period  ENUM('Prelim','Midterm','Prefinal','Final') NOT NULL DEFAULT 'Midterm',
  score           DECIMAL(5,2) NULL,
  grade_point     DECIMAL(3,2) NULL,
  grade_status    ENUM('Graded','INC','DRP') NOT NULL DEFAULT 'Graded',
  remarks         VARCHAR(20) GENERATED ALWAYS AS (
                    CASE WHEN grade_status = 'INC' THEN 'Incomplete'
                         WHEN grade_status = 'DRP' THEN 'Dropped'
                         WHEN grade_point <= 3.00 THEN 'Passed'
                         ELSE 'Failed' END
                  ) STORED,
  recorded_by     VARCHAR(12)  NULL,               -- teacher who saved the grade
  recorded_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
                               ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT pk_grades PRIMARY KEY (grade_id),
  CONSTRAINT uq_grade_period UNIQUE (enrollment_id, grading_period),
  CONSTRAINT fk_grades_enrollment FOREIGN KEY (enrollment_id)
    REFERENCES enrollments (enrollment_id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_grades_teacher FOREIGN KEY (recorded_by)
    REFERENCES teachers (teacher_id) ON UPDATE CASCADE ON DELETE SET NULL,
  CONSTRAINT ck_grades_score CHECK (score IS NULL OR score BETWEEN 0 AND 100),
  CONSTRAINT ck_grade_point CHECK
    (grade_point IS NULL OR grade_point BETWEEN 1.00 AND 3.00 OR grade_point = 5.00),
  CONSTRAINT ck_grade_entry CHECK
    ((grade_status = 'Graded' AND grade_point IS NOT NULL)
     OR (grade_status <> 'Graded' AND grade_point IS NULL))
) ENGINE=InnoDB;

/* Assignments / activities posted by teachers for a course */
CREATE TABLE assignments (
  assignment_id  INT UNSIGNED AUTO_INCREMENT,
  course_code    VARCHAR(10)  NOT NULL,
  title          VARCHAR(150) NOT NULL,
  description    TEXT         NULL,
  due_date       DATE         NOT NULL,
  posted_by      VARCHAR(12)  NULL,
  posted_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_assignments PRIMARY KEY (assignment_id),
  CONSTRAINT fk_assign_course FOREIGN KEY (course_code)
    REFERENCES courses (course_code) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_assign_teacher FOREIGN KEY (posted_by)
    REFERENCES teachers (teacher_id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;
CREATE INDEX idx_assign_due ON assignments (due_date);

/* Who handed in which activity (shown in the Activities column of the Students page) */
CREATE TABLE submissions (
  submission_id  INT UNSIGNED AUTO_INCREMENT,
  assignment_id  INT UNSIGNED NOT NULL,
  student_id     VARCHAR(15)  NOT NULL,
  status         ENUM('Submitted','Late','Missing','Pending') NOT NULL DEFAULT 'Pending',
  submitted_at   DATETIME     NULL,
  file_name      VARCHAR(255) NULL,                -- work a student handed in (picture, PDF, document ...)
  stored_file    VARCHAR(64)  NULL,                -- its name inside the server's private_uploads folder
  mime_type      VARCHAR(120) NULL,
  updated_by     VARCHAR(12)  NULL,                -- teacher who last changed the status
  updated_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT pk_submissions PRIMARY KEY (submission_id),
  CONSTRAINT uq_submission UNIQUE (assignment_id, student_id),
  CONSTRAINT fk_sub_assignment FOREIGN KEY (assignment_id)
    REFERENCES assignments (assignment_id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_sub_student FOREIGN KEY (student_id)
    REFERENCES students (student_id) ON UPDATE CASCADE ON DELETE CASCADE,
  CONSTRAINT fk_sub_teacher FOREIGN KEY (updated_by)
    REFERENCES teachers (teacher_id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;
CREATE INDEX idx_sub_status ON submissions (status);

/* School-wide announcements */
CREATE TABLE announcements (
  announcement_id INT UNSIGNED AUTO_INCREMENT,
  title           VARCHAR(150) NOT NULL,
  body            TEXT         NOT NULL,
  posted_by_label VARCHAR(60)  NOT NULL,           -- e.g. "Academic Office"
  posted_by_user  INT UNSIGNED NULL,
  posted_at       DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_announcements PRIMARY KEY (announcement_id),
  CONSTRAINT fk_announce_user FOREIGN KEY (posted_by_user)
    REFERENCES users (user_id) ON UPDATE CASCADE ON DELETE SET NULL
) ENGINE=InnoDB;
CREATE INDEX idx_announce_date ON announcements (posted_at);

/* Per-user notifications (auto-created when a grade is saved) */
CREATE TABLE notifications (
  notification_id INT UNSIGNED AUTO_INCREMENT,
  user_id         INT UNSIGNED NOT NULL,
  type            ENUM('Grade','Assignment','Announcement','System') NOT NULL,
  title           VARCHAR(150) NOT NULL,
  message         VARCHAR(500) NOT NULL,
  is_read         BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT pk_notifications PRIMARY KEY (notification_id),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id)
    REFERENCES users (user_id) ON UPDATE CASCADE ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE INDEX idx_notif_user_read ON notifications (user_id, is_read, created_at);


/* 3. FUNCTIONS
   -------------------------------------------------------------------------- */
DELIMITER $$

/* Percentage -> college grade  (88 -> 1.75, 64 -> 5.00) */
CREATE FUNCTION fn_percent_to_grade (p DECIMAL(5,2))
RETURNS DECIMAL(3,2)
DETERMINISTIC
BEGIN
  RETURN CASE
    WHEN p >= 97 THEN 1.00
    WHEN p >= 94 THEN 1.25
    WHEN p >= 91 THEN 1.50
    WHEN p >= 88 THEN 1.75
    WHEN p >= 85 THEN 2.00
    WHEN p >= 82 THEN 2.25
    WHEN p >= 79 THEN 2.50
    WHEN p >= 76 THEN 2.75
    WHEN p >= 75 THEN 3.00
    ELSE 5.00
  END;
END$$

/* The calculator: Midterm + Final -> Semester grade
   = (Midterm x 50%) + (Final x 50%), rounded to 2 decimals (1.185 -> 1.19).
   Above 3.00 = 5.00. */
CREATE FUNCTION fn_semester_grade (mid DECIMAL(3,2), fin DECIMAL(3,2))
RETURNS DECIMAL(3,2)
DETERMINISTIC
BEGIN
  DECLARE raw DECIMAL(6,3);
  IF mid IS NULL OR fin IS NULL THEN
    RETURN NULL;
  END IF;
  SET raw = (mid * 0.5) + (fin * 0.5);
  IF raw > 3.00 THEN
    RETURN 5.00;
  END IF;
  RETURN GREATEST(1.00, ROUND(raw, 2));
END$$

DELIMITER ;


/* 4. SEED DATA (mirrors the prototype's sample data)
   -------------------------------------------------------------------------- */
INSERT INTO system_settings VALUES
  ('passing_grade', '3.00', 'Lowest passing college grade (1.00 highest, 5.00 failed)');

/* Demo accounts: student/student123, teacher/teacher123, admin/admin123 */
INSERT INTO users (username, password_hash, role) VALUES
  ('student', SHA2('student123', 256), 'Student'),
  ('teacher', SHA2('teacher123', 256), 'Teacher'),
  ('admin',   SHA2('admin123',   256), 'Administrator');

INSERT INTO sections (section_name, year_level) VALUES
  ('BSIT 2A', 2),
  ('BSIT 2B', 2);

INSERT INTO teachers (teacher_id, user_id, full_name, department) VALUES
  ('TC-001', (SELECT user_id FROM users WHERE username='teacher'), 'Mr. Santos', 'SIA Department'),
  ('TC-002', NULL, 'Ms. Reyes',  'IT Department'),
  ('TC-003', NULL, 'Mr. Cruz',   'IT Department'),
  ('TC-004', NULL, 'Ms. Garcia', 'IT Department'),
  ('TC-005', NULL, 'Mr. Lim',    'IT Department');

INSERT INTO students (student_id, user_id, full_name, section_id, status) VALUES
  ('ST-2026-001', (SELECT user_id FROM users WHERE username='student'), 'Ivan Navi',
     (SELECT section_id FROM sections WHERE section_name='BSIT 2A'), 'Active'),
  ('ST-2026-002', NULL, 'Romej Del Rosario',
     (SELECT section_id FROM sections WHERE section_name='BSIT 2A'), 'Active'),
  ('ST-2026-003', NULL, 'Nyoks Nuevo',
     (SELECT section_id FROM sections WHERE section_name='BSIT 2B'), 'Active'),
  ('ST-2026-004', NULL, 'James Andoy Bontiago',
     (SELECT section_id FROM sections WHERE section_name='BSIT 2B'), 'Active'),
  ('ST-2026-005', NULL, 'Jie Berdan',
     (SELECT section_id FROM sections WHERE section_name='BSIT 2A'), 'Active'),
  ('ST-2026-006', NULL, 'Jessie K. Soho',
     (SELECT section_id FROM sections WHERE section_name='BSIT 2B'), 'Pending');

INSERT INTO courses (course_code, course_name, units, teacher_id) VALUES
  ('SIA101', 'Systems Integration & Architecture', 3, 'TC-001'),
  ('ITW202', 'Web Development',                    3, 'TC-002'),
  ('DBM201', 'Database Management',                3, 'TC-003'),
  ('HCI203', 'Human-Computer Interaction',         3, 'TC-004'),
  ('NET204', 'Networking Fundamentals',            3, 'TC-005');

INSERT INTO class_schedules (course_code, day_of_week, start_time, end_time, room) VALUES
  ('ITW202', 'Monday',    '08:00', '09:30', 'Laboratory 2'),
  ('ITW202', 'Wednesday', '08:00', '09:30', 'Laboratory 2'),
  ('DBM201', 'Monday',    '10:00', '11:30', 'Room 304'),
  ('DBM201', 'Thursday',  '10:00', '11:30', 'Room 304'),
  ('SIA101', 'Tuesday',   '13:00', '14:30', 'Room 205'),
  ('SIA101', 'Friday',    '13:00', '14:30', 'Room 205'),
  ('HCI203', 'Tuesday',   '15:00', '16:30', 'Room 301'),
  ('HCI203', 'Thursday',  '15:00', '16:30', 'Room 301');

/* Enroll every student in all five courses for the 1st semester (6 x 5 = 30 rows).
   2nd semester enrollments are created automatically by sp_save_grade. */
INSERT INTO enrollments (student_id, course_code, school_term)
SELECT s.student_id, c.course_code, '1st Sem 2026-2027'
FROM students s CROSS JOIN courses c;

/* Activities: 4 upcoming + 3 already closed (so some can be "Missing") */
INSERT INTO assignments (course_code, title, description, due_date, posted_by) VALUES
  ('SIA101', 'StudyTrack UI Prototype',     'Submit the working UI prototype.',   '2026-10-14', 'TC-001'),
  ('DBM201', 'Database ERD Documentation',  'Submit the ERD and documentation.',  '2026-10-16', 'TC-003'),
  ('ITW202', 'Responsive Website Activity', 'Build a responsive web page.',       '2026-10-18', 'TC-002'),
  ('HCI203', 'HCI Usability Reflection',    'Write a usability reflection.',      '2026-10-20', 'TC-004'),
  ('NET204', 'Network Topology Lab',        'Submit the topology diagram and report.', '2026-10-03', 'TC-005'),
  ('SIA101', 'Midterm Case Study',          'Submit the integration case study.', '2026-10-06', 'TC-001'),
  ('ITW202', 'Web Wireframe Exercise',      'Submit the wireframes.',             '2026-10-08', 'TC-002');

/* Who handed in what (Submitted / Late / Missing / Pending) */
INSERT INTO submissions (assignment_id, student_id, status)
SELECT a.assignment_id, s.student_id, x.status
FROM (
  SELECT 'ST-2026-001' AS sid, 'StudyTrack UI Prototype' AS title, 'Submitted' AS status
  UNION ALL
  SELECT 'ST-2026-001', 'Database ERD Documentation', 'Pending'
  UNION ALL
  SELECT 'ST-2026-001', 'Responsive Website Activity', 'Pending'
  UNION ALL
  SELECT 'ST-2026-001', 'HCI Usability Reflection', 'Pending'
  UNION ALL
  SELECT 'ST-2026-001', 'Network Topology Lab', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-001', 'Midterm Case Study', 'Missing'
  UNION ALL
  SELECT 'ST-2026-001', 'Web Wireframe Exercise', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-002', 'StudyTrack UI Prototype', 'Pending'
  UNION ALL
  SELECT 'ST-2026-002', 'Database ERD Documentation', 'Pending'
  UNION ALL
  SELECT 'ST-2026-002', 'Responsive Website Activity', 'Pending'
  UNION ALL
  SELECT 'ST-2026-002', 'HCI Usability Reflection', 'Pending'
  UNION ALL
  SELECT 'ST-2026-002', 'Network Topology Lab', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-002', 'Midterm Case Study', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-002', 'Web Wireframe Exercise', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-003', 'StudyTrack UI Prototype', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-003', 'Database ERD Documentation', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-003', 'Responsive Website Activity', 'Pending'
  UNION ALL
  SELECT 'ST-2026-003', 'HCI Usability Reflection', 'Pending'
  UNION ALL
  SELECT 'ST-2026-003', 'Network Topology Lab', 'Late'
  UNION ALL
  SELECT 'ST-2026-003', 'Midterm Case Study', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-003', 'Web Wireframe Exercise', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-004', 'StudyTrack UI Prototype', 'Pending'
  UNION ALL
  SELECT 'ST-2026-004', 'Database ERD Documentation', 'Pending'
  UNION ALL
  SELECT 'ST-2026-004', 'Responsive Website Activity', 'Pending'
  UNION ALL
  SELECT 'ST-2026-004', 'HCI Usability Reflection', 'Pending'
  UNION ALL
  SELECT 'ST-2026-004', 'Network Topology Lab', 'Missing'
  UNION ALL
  SELECT 'ST-2026-004', 'Midterm Case Study', 'Missing'
  UNION ALL
  SELECT 'ST-2026-004', 'Web Wireframe Exercise', 'Late'
  UNION ALL
  SELECT 'ST-2026-005', 'StudyTrack UI Prototype', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-005', 'Database ERD Documentation', 'Pending'
  UNION ALL
  SELECT 'ST-2026-005', 'Responsive Website Activity', 'Pending'
  UNION ALL
  SELECT 'ST-2026-005', 'HCI Usability Reflection', 'Pending'
  UNION ALL
  SELECT 'ST-2026-005', 'Network Topology Lab', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-005', 'Midterm Case Study', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-005', 'Web Wireframe Exercise', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-006', 'StudyTrack UI Prototype', 'Pending'
  UNION ALL
  SELECT 'ST-2026-006', 'Database ERD Documentation', 'Pending'
  UNION ALL
  SELECT 'ST-2026-006', 'Responsive Website Activity', 'Pending'
  UNION ALL
  SELECT 'ST-2026-006', 'HCI Usability Reflection', 'Pending'
  UNION ALL
  SELECT 'ST-2026-006', 'Network Topology Lab', 'Missing'
  UNION ALL
  SELECT 'ST-2026-006', 'Midterm Case Study', 'Submitted'
  UNION ALL
  SELECT 'ST-2026-006', 'Web Wireframe Exercise', 'Missing'
) AS x
JOIN assignments a ON a.title = x.title
JOIN students    s ON s.student_id = x.sid;

INSERT INTO announcements (title, body, posted_by_label, posted_by_user, posted_at) VALUES
  ('Midterm grade updates',
   'Teachers are updating midterm grades. Check your grade dashboard for new results.',
   'Academic Office', (SELECT user_id FROM users WHERE username='admin'), '2026-10-10 08:00:00'),
  ('Upcoming project consultations',
   'Please coordinate with your instructor for your group project consultation schedule.',
   'SIA Department',  (SELECT user_id FROM users WHERE username='admin'), '2026-10-09 08:00:00'),
  ('Reminder: submission deadlines',
   'Review your assignment list and submit coursework before the indicated due dates.',
   'Faculty Notice',  (SELECT user_id FROM users WHERE username='admin'), '2026-10-08 08:00:00');

/* Midterm and Final grades, typed as percentages and converted to college grades.
   (Inserted BEFORE the trigger exists, so there is no notification spam.)
   Jessie (ST-2026-006) has no Final yet, so her semester grade shows "In progress". */
CREATE TEMPORARY TABLE tmp_grades (student_id VARCHAR(15), course_code VARCHAR(10), score DECIMAL(5,2));

INSERT INTO tmp_grades VALUES
  ('ST-2026-001','SIA101',88),
  ('ST-2026-001','ITW202',92),
  ('ST-2026-001','DBM201',78),
  ('ST-2026-001','HCI203',64),
  ('ST-2026-001','NET204',85),
  ('ST-2026-002','SIA101',81),
  ('ST-2026-002','ITW202',86),
  ('ST-2026-002','DBM201',80),
  ('ST-2026-002','HCI203',79),
  ('ST-2026-002','NET204',88),
  ('ST-2026-003','SIA101',90),
  ('ST-2026-003','ITW202',84),
  ('ST-2026-003','DBM201',87),
  ('ST-2026-003','HCI203',91),
  ('ST-2026-003','NET204',82),
  ('ST-2026-004','SIA101',76),
  ('ST-2026-004','ITW202',89),
  ('ST-2026-004','DBM201',73),
  ('ST-2026-004','HCI203',85),
  ('ST-2026-004','NET204',80),
  ('ST-2026-005','SIA101',84),
  ('ST-2026-005','ITW202',80),
  ('ST-2026-005','DBM201',88),
  ('ST-2026-005','HCI203',82),
  ('ST-2026-005','NET204',90),
  ('ST-2026-006','SIA101',86),
  ('ST-2026-006','ITW202',91),
  ('ST-2026-006','DBM201',83),
  ('ST-2026-006','HCI203',78),
  ('ST-2026-006','NET204',87);

INSERT INTO grades (enrollment_id, grading_period, score, grade_point, grade_status, recorded_by)
SELECT e.enrollment_id, 'Midterm', t.score, fn_percent_to_grade(t.score), 'Graded', c.teacher_id
FROM tmp_grades t
JOIN enrollments e ON e.student_id = t.student_id AND e.course_code = t.course_code
                  AND e.school_term = '1st Sem 2026-2027'
JOIN courses c     ON c.course_code = t.course_code;

DELETE FROM tmp_grades;

INSERT INTO tmp_grades VALUES
  ('ST-2026-001','SIA101',90),
  ('ST-2026-001','ITW202',93),
  ('ST-2026-001','DBM201',80),
  ('ST-2026-001','HCI203',70),
  ('ST-2026-001','NET204',86),
  ('ST-2026-002','SIA101',83),
  ('ST-2026-002','ITW202',88),
  ('ST-2026-002','DBM201',82),
  ('ST-2026-002','HCI203',81),
  ('ST-2026-002','NET204',89),
  ('ST-2026-003','SIA101',91),
  ('ST-2026-003','ITW202',85),
  ('ST-2026-003','DBM201',86),
  ('ST-2026-003','HCI203',93),
  ('ST-2026-003','NET204',84),
  ('ST-2026-004','SIA101',78),
  ('ST-2026-004','ITW202',90),
  ('ST-2026-004','DBM201',76),
  ('ST-2026-004','HCI203',87),
  ('ST-2026-004','NET204',82),
  ('ST-2026-005','SIA101',85),
  ('ST-2026-005','ITW202',82),
  ('ST-2026-005','DBM201',89),
  ('ST-2026-005','HCI203',84),
  ('ST-2026-005','NET204',91);

INSERT INTO grades (enrollment_id, grading_period, score, grade_point, grade_status, recorded_by)
SELECT e.enrollment_id, 'Final', t.score, fn_percent_to_grade(t.score), 'Graded', c.teacher_id
FROM tmp_grades t
JOIN enrollments e ON e.student_id = t.student_id AND e.course_code = t.course_code
                  AND e.school_term = '1st Sem 2026-2027'
JOIN courses c     ON c.course_code = t.course_code;

DROP TEMPORARY TABLE tmp_grades;


/* 5. VIEWS
   -------------------------------------------------------------------------- */

/* Grade sheet: one row per student / course / period (Midterm or Final) */
CREATE VIEW v_student_grades AS
SELECT st.student_id, st.full_name AS student_name, sec.section_name,
       e.school_term, c.course_code, c.course_name, t.full_name AS teacher_name,
       g.grading_period, g.grade_point, g.grade_status, g.remarks, g.recorded_at
FROM grades g
JOIN enrollments e  ON e.enrollment_id = g.enrollment_id
JOIN students st    ON st.student_id   = e.student_id
JOIN sections sec   ON sec.section_id  = st.section_id
JOIN courses c      ON c.course_code   = e.course_code
JOIN teachers t     ON t.teacher_id    = c.teacher_id;

/* One row per student per subject per semester, midterm and final side by side */
CREATE VIEW v_semester_grades AS
SELECT st.student_id, st.full_name AS student_name, sec.section_name,
       e.enrollment_id, e.school_term,
       CASE WHEN e.school_term LIKE '1st%' THEN '1st Semester'
            WHEN e.school_term LIKE '2nd%' THEN '2nd Semester'
            ELSE e.school_term END                                            AS semester,
       c.course_code, c.course_name, t.full_name AS teacher_name,
       MAX(CASE WHEN g.grading_period = 'Midterm' THEN g.grade_point  END)    AS midterm_grade,
       MAX(CASE WHEN g.grading_period = 'Midterm' THEN g.grade_status END)    AS midterm_status,
       MAX(CASE WHEN g.grading_period = 'Final'   THEN g.grade_point  END)    AS final_grade,
       MAX(CASE WHEN g.grading_period = 'Final'   THEN g.grade_status END)    AS final_status
FROM enrollments e
JOIN students st   ON st.student_id  = e.student_id
JOIN sections sec  ON sec.section_id = st.section_id
JOIN courses c     ON c.course_code  = e.course_code
JOIN teachers t    ON t.teacher_id   = c.teacher_id
LEFT JOIN grades g ON g.enrollment_id = e.enrollment_id
GROUP BY st.student_id, st.full_name, sec.section_name, e.enrollment_id, e.school_term,
         c.course_code, c.course_name, t.full_name;

/* ... plus the calculated semester grade and remarks (used by My Grades / Grade Records) */
CREATE VIEW v_semester_report AS
SELECT s.*,
       fn_semester_grade(s.midterm_grade, s.final_grade) AS semester_grade,
       CASE WHEN s.midterm_status = 'DRP' OR s.final_status = 'DRP' THEN 'Dropped'
            WHEN s.midterm_status = 'INC' OR s.final_status = 'INC' THEN 'Incomplete'
            WHEN s.midterm_status IS NULL AND s.final_status IS NULL THEN 'Not graded'
            WHEN s.midterm_grade IS NULL OR s.final_grade IS NULL     THEN 'In progress'
            WHEN fn_semester_grade(s.midterm_grade, s.final_grade) <= 3.00 THEN 'Passed'
            ELSE 'Failed' END AS remarks
FROM v_semester_grades s;

/* Dashboard summary per student per semester: GWA and subject counts */
CREATE VIEW v_student_summary AS
SELECT student_id, student_name, section_name, school_term, semester,
       ROUND(AVG(semester_grade), 2)   AS gwa,
       SUM(remarks = 'Passed')         AS passed_subjects,
       SUM(remarks = 'Failed')         AS failed_subjects,
       SUM(remarks = 'Incomplete')     AS incomplete_subjects,
       SUM(remarks = 'Dropped')        AS dropped_subjects,
       SUM(remarks = 'In progress')    AS in_progress_subjects,
       COUNT(*)                        AS total_subjects
FROM v_semester_report
GROUP BY student_id, student_name, section_name, school_term, semester;

/* Academic report per course per semester (Academic Reports page) */
CREATE VIEW v_course_report AS
SELECT course_code, course_name, teacher_name, school_term, semester,
       ROUND(AVG(semester_grade), 2)   AS class_average,
       MIN(semester_grade)             AS best_grade,      -- lowest number = best
       MAX(semester_grade)             AS lowest_grade,
       SUM(remarks = 'Passed')         AS passed,
       SUM(remarks = 'Failed')         AS failed,
       SUM(remarks = 'Incomplete')     AS incomplete,
       SUM(remarks = 'Dropped')        AS dropped,
       SUM(remarks = 'In progress')    AS in_progress
FROM v_semester_report
GROUP BY course_code, course_name, teacher_name, school_term, semester;

/* Weekly schedule with course and teacher details */
CREATE VIEW v_class_schedule AS
SELECT cs.day_of_week, cs.start_time, cs.end_time, cs.room,
       c.course_code, c.course_name, t.full_name AS teacher_name
FROM class_schedules cs
JOIN courses c  ON c.course_code = cs.course_code
JOIN teachers t ON t.teacher_id  = c.teacher_id;

/* Assignments with a computed status label */
CREATE VIEW v_assignments AS
SELECT a.assignment_id, a.title, c.course_name, a.due_date,
       CASE WHEN a.due_date < CURDATE()                        THEN 'Overdue'
            WHEN a.due_date <= DATE_ADD(CURDATE(), INTERVAL 3 DAY) THEN 'Due soon'
            ELSE 'Upcoming' END AS status
FROM assignments a
JOIN courses c ON c.course_code = a.course_code;

/* Every student's status for every activity */
CREATE VIEW v_student_activities AS
SELECT st.student_id, st.full_name AS student_name, sec.section_name,
       a.assignment_id, a.title AS activity, a.course_code, a.due_date, sb.status
FROM submissions sb
JOIN assignments a ON a.assignment_id = sb.assignment_id
JOIN students st   ON st.student_id   = sb.student_id
JOIN sections sec  ON sec.section_id  = st.section_id;

/* What the "Activities" column on the Students page shows */
CREATE VIEW v_student_activity_summary AS
SELECT student_id, student_name, section_name,
       COUNT(*)                              AS total_activities,
       SUM(status IN ('Submitted','Late'))   AS submitted,
       SUM(status = 'Late')                  AS late,
       SUM(status = 'Missing')               AS missing,
       SUM(status = 'Pending')               AS pending
FROM v_student_activities
GROUP BY student_id, student_name, section_name;


/* 6. STORED PROCEDURE – save (insert or update) one midterm or final grade
   Used by the Manage Grades page when a teacher presses "Save all grades".
   If the student has no enrollment for that semester yet (e.g. 2nd Semester),
   it is created automatically.
     p_school_term : '1st Sem 2026-2027' or '2nd Sem 2026-2027'
     p_period      : 'Midterm' or 'Final'
     p_grade_point : 1.00 – 3.00 or 5.00 (ignored for INC / DRP)
     p_status      : 'Graded', 'INC' or 'DRP'
   -------------------------------------------------------------------------- */
DELIMITER $$
CREATE PROCEDURE sp_save_grade (
  IN p_student_id  VARCHAR(15),
  IN p_course_code VARCHAR(10),
  IN p_school_term VARCHAR(30),
  IN p_period      VARCHAR(10),
  IN p_grade_point DECIMAL(3,2),
  IN p_status      VARCHAR(6),
  IN p_teacher_id  VARCHAR(12)
)
BEGIN
  DECLARE v_enrollment INT UNSIGNED;

  IF p_period NOT IN ('Midterm','Final') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Period must be Midterm or Final.';
  END IF;
  IF p_status NOT IN ('Graded','INC','DRP') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Status must be Graded, INC or DRP.';
  END IF;

  SELECT enrollment_id INTO v_enrollment
  FROM enrollments
  WHERE student_id = p_student_id AND course_code = p_course_code AND school_term = p_school_term
  LIMIT 1;

  IF v_enrollment IS NULL THEN
    INSERT INTO enrollments (student_id, course_code, school_term)
    VALUES (p_student_id, p_course_code, p_school_term);
    SET v_enrollment = LAST_INSERT_ID();
  END IF;

  INSERT INTO grades (enrollment_id, grading_period, grade_point, grade_status, recorded_by)
  VALUES (v_enrollment, p_period,
          IF(p_status = 'Graded', p_grade_point, NULL), p_status, p_teacher_id)
  ON DUPLICATE KEY UPDATE
    grade_point  = VALUES(grade_point),
    grade_status = VALUES(grade_status),
    recorded_by  = VALUES(recorded_by);
END$$
DELIMITER ;


/* 7. TRIGGERS – automatic grade notification
   "Grade status alerts are triggered when a teacher saves a grade."
   -------------------------------------------------------------------------- */
DELIMITER $$

CREATE TRIGGER trg_grade_after_insert
AFTER INSERT ON grades
FOR EACH ROW
BEGIN
  DECLARE v_user   INT UNSIGNED;
  DECLARE v_course VARCHAR(100);
  DECLARE v_pass   DECIMAL(3,2);
  DECLARE v_result VARCHAR(20);

  SELECT st.user_id, c.course_name INTO v_user, v_course
  FROM enrollments e
  JOIN students st ON st.student_id = e.student_id
  JOIN courses c   ON c.course_code = e.course_code
  WHERE e.enrollment_id = NEW.enrollment_id;

  SELECT CAST(setting_value AS DECIMAL(3,2)) INTO v_pass
  FROM system_settings WHERE setting_key = 'passing_grade';

  SET v_result = CASE WHEN NEW.grade_status = 'INC' THEN 'Incomplete'
                      WHEN NEW.grade_status = 'DRP' THEN 'Dropped'
                      WHEN NEW.grade_point <= v_pass THEN 'Passed'
                      ELSE 'Failed' END;

  IF v_user IS NOT NULL THEN
    INSERT INTO notifications (user_id, type, title, message)
    VALUES (v_user, 'Grade',
            CONCAT(v_result, ' — ', v_course),
            CONCAT('Your ', NEW.grading_period, ' grade is ',
                   IF(NEW.grade_status = 'Graded', FORMAT(NEW.grade_point, 2), NEW.grade_status),
                   ' (', v_result, '). Passing grade is ', FORMAT(v_pass, 2), ' or better.'));
  END IF;
END$$

CREATE TRIGGER trg_grade_after_update
AFTER UPDATE ON grades
FOR EACH ROW
BEGIN
  DECLARE v_user   INT UNSIGNED;
  DECLARE v_course VARCHAR(100);
  DECLARE v_pass   DECIMAL(3,2);
  DECLARE v_result VARCHAR(20);

  IF NOT (NEW.grade_point <=> OLD.grade_point AND NEW.grade_status = OLD.grade_status) THEN
    SELECT st.user_id, c.course_name INTO v_user, v_course
    FROM enrollments e
    JOIN students st ON st.student_id = e.student_id
    JOIN courses c   ON c.course_code = e.course_code
    WHERE e.enrollment_id = NEW.enrollment_id;

    SELECT CAST(setting_value AS DECIMAL(3,2)) INTO v_pass
    FROM system_settings WHERE setting_key = 'passing_grade';

    SET v_result = CASE WHEN NEW.grade_status = 'INC' THEN 'Incomplete'
                        WHEN NEW.grade_status = 'DRP' THEN 'Dropped'
                        WHEN NEW.grade_point <= v_pass THEN 'Passed'
                        ELSE 'Failed' END;

    IF v_user IS NOT NULL THEN
      INSERT INTO notifications (user_id, type, title, message)
      VALUES (v_user, 'Grade',
              CONCAT(v_result, ' — ', v_course),
              CONCAT('Your ', NEW.grading_period, ' grade was updated to ',
                     IF(NEW.grade_status = 'Graded', FORMAT(NEW.grade_point, 2), NEW.grade_status),
                     ' (', v_result, ').'));
    END IF;
  END IF;
END$$

DELIMITER ;

/* Seed a couple of non-grade notifications for the demo student */
INSERT INTO notifications (user_id, type, title, message, created_at) VALUES
  ((SELECT user_id FROM users WHERE username='student'), 'Assignment',
   'New assignment posted', 'StudyTrack UI Prototype is due October 14, 2026.', '2026-10-09 15:15:00'),
  ((SELECT user_id FROM users WHERE username='student'), 'Announcement',
   'New school announcement', 'Midterm grade updates are now available.', '2026-10-09 08:00:00');


/* 8. SAMPLE QUERIES (for demonstration / screenshots)
   -------------------------------------------------------------------------- */

-- Q1. Login check (returns the role if the credentials are valid)
SELECT user_id, role FROM users
WHERE username = 'student' AND password_hash = SHA2('student123', 256) AND is_active = TRUE;

-- Q2. "My Grades" page, 1st semester, for the demo student
--     expected semester grades: 1.75, 1.50, 2.63, 5.00, 2.00
SELECT course_code, course_name, midterm_grade, final_grade, semester_grade, remarks
FROM v_semester_report
WHERE student_id = 'ST-2026-001' AND semester = '1st Semester';

-- Q3. Dashboard stats for a student (expected: GWA 2.58, 4 passed, 1 failed)
SELECT gwa, passed_subjects, failed_subjects, total_subjects
FROM v_student_summary
WHERE student_id = 'ST-2026-001' AND semester = '1st Semester';

-- Q4. Teacher grade sheet: all students in one course, one semester
SELECT student_id, student_name, section_name, midterm_grade, final_grade, semester_grade, remarks
FROM v_semester_report
WHERE course_code = 'DBM201' AND semester = '1st Semester'
ORDER BY student_name;

-- Q5. Academic report: class average and pass/fail count per course
SELECT course_code, class_average, passed, failed, in_progress
FROM v_course_report WHERE semester = '1st Semester';

-- Q6. Weekly class schedule
SELECT * FROM v_class_schedule
ORDER BY FIELD(day_of_week,'Monday','Tuesday','Wednesday','Thursday','Friday'), start_time;

-- Q7. Notifications of the demo student, newest first
SELECT type, title, message, is_read, created_at
FROM notifications
WHERE user_id = (SELECT user_id FROM users WHERE username = 'student')
ORDER BY created_at DESC;

-- Q8. Students with a failed subject (1st semester)
SELECT DISTINCT student_id, student_name, course_name, midterm_grade, final_grade, semester_grade
FROM v_semester_report WHERE semester = '1st Semester' AND remarks = 'Failed';

-- Q9. Activities column of the Students page
SELECT * FROM v_student_activity_summary ORDER BY student_id;

-- Q10. Students who are missing an activity (for follow-up)
SELECT student_name, section_name, activity, due_date
FROM v_student_activities WHERE status = 'Missing' ORDER BY student_name, due_date;

/* -- Try these yourself (they change data, so they are commented out):

   -- Teacher enters Jessie's SIA101 final (fires the notification trigger)
   CALL sp_save_grade('ST-2026-006', 'SIA101', '1st Sem 2026-2027', 'Final', 1.75, 'Graded', 'TC-001');

   -- Teacher starts the 2nd semester (this also creates the enrollment); semester grade = 1.19
   CALL sp_save_grade('ST-2026-001', 'SIA101', '2nd Sem 2026-2027', 'Midterm', 1.12, 'Graded', 'TC-001');
   CALL sp_save_grade('ST-2026-001', 'SIA101', '2nd Sem 2026-2027', 'Final',   1.25, 'Graded', 'TC-001');
   SELECT semester, midterm_grade, final_grade, semester_grade, remarks
   FROM v_semester_report WHERE student_id = 'ST-2026-001' AND course_code = 'SIA101';
*/
