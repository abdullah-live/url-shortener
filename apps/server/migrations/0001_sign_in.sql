CREATE TABLE users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Email and password hash are removed when the account is deleted.
  email text,
  password_hash text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'demo', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT users_sign_in_data CHECK (
    deleted_at IS NOT NULL OR (email IS NOT NULL AND password_hash IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX users_email_key ON users (lower(email));
--> statement-breakpoint
CREATE TABLE sessions (
  -- SHA-256 of the token. The token itself is only in the user's browser.
  token_hash bytea PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
--> statement-breakpoint
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);
