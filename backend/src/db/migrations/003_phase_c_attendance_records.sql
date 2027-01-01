CREATE TABLE IF NOT EXISTS attendance_records (
  id BIGSERIAL PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES lecture_sessions(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL CHECK (status IN ('present', 'absent')),
  method VARCHAR(20) NOT NULL CHECK (method IN ('scan', 'manual', 'auto_absent')),
  marked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_attendance_session
  ON attendance_records (session_id);

CREATE INDEX IF NOT EXISTS idx_attendance_student_status
  ON attendance_records (student_id, status);
