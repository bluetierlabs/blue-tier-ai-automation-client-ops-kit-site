-- D1 schema for the EstiMate signing backend.
-- Apply with:  wrangler d1 execute estimate-signing --file=schema.sql
CREATE TABLE IF NOT EXISTS requests (
  token        TEXT PRIMARY KEY,   -- unguessable per-document id (also the signing link token)
  title        TEXT,
  signer_name  TEXT,
  signer_email TEXT NOT NULL,
  sender_email TEXT,               -- contractor's email (gets a copy)
  status       TEXT NOT NULL DEFAULT 'pending',  -- pending | completed | declined
  audit        TEXT NOT NULL DEFAULT '{}',        -- JSON: sent_at, viewed_at, signed_at, signer_ip, user_agent, consent, pdf_sha256
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
