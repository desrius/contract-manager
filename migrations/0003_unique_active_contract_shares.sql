CREATE UNIQUE INDEX IF NOT EXISTS contract_share_active_specific_idx
  ON contract_share_invitations(owner_id, invited_email, contract_id)
  WHERE contract_id IS NOT NULL AND status IN ('pending', 'accepted');

CREATE UNIQUE INDEX IF NOT EXISTS contract_share_active_collection_idx
  ON contract_share_invitations(owner_id, invited_email)
  WHERE contract_id IS NULL AND status IN ('pending', 'accepted');
