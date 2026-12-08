-- AI helper runs (PR 13a/13b): the CV tailor, the cover letter writer and the
-- interview coach, each on one application's job ad and one CV. Shaped like
-- analyses (0007). Only adds a table, so the live code keeps working while
-- this is applied. The interview coach is allowed now so 13b needs no migration.

CREATE TABLE helper_runs (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  application_id integer NOT NULL,
  document_id integer NOT NULL,
  helper text NOT NULL CHECK (helper IN ('cv_tailor', 'cover_letter', 'interview_coach')),
  status text NOT NULL CHECK (status IN ('succeeded', 'failed')),
  -- The validated output (succeeded) or a message for the user (failed), never both.
  output jsonb,
  error text,
  model text NOT NULL,
  prompt_version text NOT NULL,
  -- Unknown when the call failed before the model answered (a 429, a timeout).
  input_tokens integer CHECK (input_tokens >= 0),
  output_tokens integer CHECK (output_tokens >= 0),
  latency_ms integer CHECK (latency_ms >= 0),
  -- 0 on Groq's free tier; the price table can fill it for a paid model.
  cost_usd numeric(10, 6) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  -- sha256 of the CV text, the job ad text and the prompt version, for "out of date".
  inputs_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT helper_runs_output_when_succeeded CHECK ((status = 'succeeded') = (output IS NOT NULL)),
  CONSTRAINT helper_runs_error_when_failed CHECK ((status = 'failed') = (error IS NOT NULL)),
  -- Same owner as the application and the CV (the UNIQUE (id, user_id)
  -- targets come from 0007): the output quotes the CV, so someone else's
  -- would put their personal data into this user's run.
  CONSTRAINT helper_runs_application_same_user FOREIGN KEY (application_id, user_id)
    REFERENCES applications (id, user_id) ON DELETE CASCADE,
  CONSTRAINT helper_runs_document_same_user FOREIGN KEY (document_id, user_id)
    REFERENCES documents (id, user_id) ON DELETE CASCADE
);
-- "The latest runs of this application".
CREATE INDEX idx_helper_runs_application_id_created_at ON helper_runs (application_id, created_at DESC);
-- The daily cap: one user's helper runs in the last 24 hours.
CREATE INDEX idx_helper_runs_user_id_created_at ON helper_runs (user_id, created_at);
