CREATE TABLE IF NOT EXISTS lecture_sessions (
  id UUID PRIMARY KEY,
  assignment_id INTEGER NOT NULL REFERENCES teaching_assignments(id) ON DELETE RESTRICT,
  teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  division_id INTEGER NOT NULL REFERENCES divisions(id) ON DELETE RESTRICT,
  batch_id INTEGER REFERENCES batches(id) ON DELETE SET NULL,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
  session_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  scheduled_slot_id INTEGER REFERENCES timetable_slots(id) ON DELETE SET NULL,
  replaced_slot_id INTEGER REFERENCES timetable_slots(id) ON DELETE SET NULL,
  is_extra BOOLEAN NOT NULL DEFAULT FALSE,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_session_scheduled_slot_date
  ON lecture_sessions (scheduled_slot_id, session_date)
  WHERE scheduled_slot_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_session_replaced_slot_date
  ON lecture_sessions (replaced_slot_id, session_date)
  WHERE replaced_slot_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_dept_date
  ON lecture_sessions (department_id, session_date);
CREATE INDEX IF NOT EXISTS idx_sessions_div_subj_date
  ON lecture_sessions (division_id, subject_id, session_date);
CREATE INDEX IF NOT EXISTS idx_sessions_teacher_date
  ON lecture_sessions (teacher_id, session_date);
