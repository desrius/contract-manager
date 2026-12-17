CREATE TABLE IF NOT EXISTS contract_share_invitations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contract_id TEXT REFERENCES contracts(id) ON DELETE CASCADE,
  invited_email TEXT NOT NULL,
  invitee_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  role TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'revoked')),
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS contract_share_owner_scope_idx
  ON contract_share_invitations(owner_id, contract_id, status);
CREATE INDEX IF NOT EXISTS contract_share_invitee_idx
  ON contract_share_invitations(invitee_user_id, status);
CREATE INDEX IF NOT EXISTS contract_share_email_idx
  ON contract_share_invitations(invited_email, status);
