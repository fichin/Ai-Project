-- AI fit analyses (PR 12): one CV compared with one application's job ad.
-- Only adds a table and two UNIQUE constraints, so the code that is live
-- today keeps working while this is applied.

-- Targets for the two-column foreign keys below (like job_postings in 0005):
-- they let the database check that an analysis, its application and its CV
-- all belong to the same user.
ALTER TABLE applications ADD CONSTRAINT applications_id_user_id_key UNIQUE (id, user_id);
ALTER TABLE documents ADD CONSTRAINT documents_id_user_id_key UNIQUE (id, user_id);

CREATE TABLE analyses (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  application_id integer NOT NULL,
  document_id integer NOT NULL,
  status text NOT NULL CHECK (status IN ('succeeded', 'failed')),
  -- The validated report (succeeded) or a message for the user (failed), never both.
  report jsonb,
  error text,
  model text NOT NULL,
  prompt_version text NOT NULL,
  -- Unknown when the call failed before the model answered (a 429, a timeout).
  input_tokens integer CHECK (input_tokens >= 0),
  output_tokens integer CHECK (output_tokens >= 0),
  latency_ms integer CHECK (latency_ms >= 0),
  -- 0 on Groq's free tier; the price table can fill it for a paid model.
  cost_usd numeric(10, 6) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  -- sha256 of the CV text, the job ad text and the prompt version: a report
  -- whose inputs changed since can be shown as out of date.
  inputs_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT analyses_report_when_succeeded CHECK ((status = 'succeeded') = (report IS NOT NULL)),
  CONSTRAINT analyses_error_when_failed CHECK ((status = 'failed') = (error IS NOT NULL)),
  -- Same owner as the application, so a route bug can't attach someone
  -- else's application. Deleting the application deletes its analyses.
  CONSTRAINT analyses_application_same_user FOREIGN KEY (application_id, user_id)
    REFERENCES applications (id, user_id) ON DELETE CASCADE,
  -- Same owner as the CV too: a report quotes the CV, so someone else's CV
  -- would put their personal data into this user's report. Deleting the CV
  -- deletes its analyses.
  CONSTRAINT analyses_document_same_user FOREIGN KEY (document_id, user_id)
    REFERENCES documents (id, user_id) ON DELETE CASCADE
);
-- "The latest report of this application".
CREATE INDEX idx_analyses_application_id_created_at ON analyses (application_id, created_at DESC);
-- The daily cap: one user's analyses in the last 24 hours.
CREATE INDEX idx_analyses_user_id_created_at ON analyses (user_id, created_at);
