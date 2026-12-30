CREATE TABLE links (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Random codes and custom names share this column, so they can never clash.
  -- "C" compares plain bytes: fast, and capital letters matter.
  code text COLLATE "C" NOT NULL CHECK (code ~ '^[A-Za-z0-9-]{4,32}$'),
  user_id bigint NOT NULL REFERENCES users (id),
  destination_url text NOT NULL CHECK (length(destination_url) <= 2048),
  is_custom boolean NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'disabled')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Deleted links stay in the table, so their code is never given to anyone else.
  deleted_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX links_code_key ON links (code);
--> statement-breakpoint
CREATE INDEX links_user_id_idx ON links (user_id, id DESC) WHERE deleted_at IS NULL;
