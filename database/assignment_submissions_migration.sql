-- StudyTrack assignment file-submission migration
-- You normally do NOT need to run this: the server adds these columns by itself when it starts.
-- (Only run it by hand if you prefer to; it fails harmlessly with "Duplicate column" if they already exist.)
-- Run this once in phpMyAdmin after selecting the existing `studytrack` database.
ALTER TABLE submissions
  ADD COLUMN file_name VARCHAR(255) NULL AFTER submitted_at,
  ADD COLUMN stored_file VARCHAR(64) NULL AFTER file_name,
  ADD COLUMN mime_type VARCHAR(120) NULL AFTER stored_file;
