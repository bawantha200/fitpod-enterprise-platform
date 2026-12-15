-- The base schema already creates booking_passcodes. Add encrypted storage so
-- an issued code can be shown again without storing it in plaintext.
ALTER TABLE booking_passcodes
  ADD COLUMN IF NOT EXISTS passcode_ciphertext TEXT,
  ADD COLUMN IF NOT EXISTS passcode_iv TEXT,
  ADD COLUMN IF NOT EXISTS passcode_auth_tag TEXT;
