-- New links cannot lead to these domains or their subdomains.
CREATE TABLE blocked_domains (
  domain text COLLATE "C" PRIMARY KEY CHECK (domain = lower(domain)),
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
-- There is at most one shared demo account.
CREATE UNIQUE INDEX users_one_demo_key ON users (role) WHERE role = 'demo';
