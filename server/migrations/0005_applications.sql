-- The job hunt data: a posting (the job), an application (you applying to it)
-- and the history of its status changes. Only adds tables, so the code that is
-- live today keeps working while this is applied.

CREATE TABLE job_postings (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  company text NOT NULL CHECK (company <> ''),
  title text NOT NULL CHECK (title <> ''),
  url text,
  raw_text text,
  location text,
  seniority text CHECK (seniority IN ('intern', 'junior', 'mid', 'senior', 'lead')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Not for lookups (id alone is already unique): it is the target of the
  -- composite foreign key on applications below.
  CONSTRAINT job_postings_id_user_id_key UNIQUE (id, user_id)
);
-- Listing a user's postings, and deleting a user (the cascade looks rows up by user_id).
CREATE INDEX idx_job_postings_user_id ON job_postings (user_id);

CREATE TABLE applications (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  job_posting_id integer NOT NULL,
  status text NOT NULL DEFAULT 'saved'
    CHECK (status IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn')),
  applied_at timestamptz,
  next_action_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- One application per posting. A posting may have none (saved from a job alert).
  CONSTRAINT applications_job_posting_id_key UNIQUE (job_posting_id),
  -- The posting must belong to the same user. The database refuses a link to
  -- someone else's posting even if a route forgets to check.
  CONSTRAINT applications_posting_same_user FOREIGN KEY (job_posting_id, user_id)
    REFERENCES job_postings (id, user_id) ON DELETE CASCADE
);
-- The pipeline board: one user's applications, grouped or filtered by status.
CREATE INDEX idx_applications_user_id_status ON applications (user_id, status);
-- "What do I need to do next?": partial, so applications with nothing planned stay out of it.
CREATE INDEX idx_applications_user_id_next_action_at ON applications (user_id, next_action_at)
  WHERE next_action_at IS NOT NULL;

-- Append-only: one row per status change, never edited, so the history can be trusted.
CREATE TABLE application_events (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  application_id integer NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
  -- NULL on the first event, when the application is created.
  from_status text CHECK (from_status IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn')),
  to_status text NOT NULL CHECK (to_status IN ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT application_events_is_a_change CHECK (from_status IS DISTINCT FROM to_status)
);
-- One application's history, oldest first.
CREATE INDEX idx_application_events_application_id ON application_events (application_id, created_at);

-- Refuses UPDATE and DELETE on events. The only deletes allowed come from a
-- cascade (the application or the user was deleted): those run inside the
-- foreign key's own trigger, so pg_trigger_depth() is above 1.
CREATE FUNCTION application_events_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'application_events is append-only (% refused)', TG_OP;
END;
$$;

CREATE TRIGGER application_events_append_only
  BEFORE UPDATE OR DELETE ON application_events
  FOR EACH ROW EXECUTE FUNCTION application_events_append_only();
