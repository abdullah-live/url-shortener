-- "version" goes up with every change of a link. "cached_version" is the version that Redis has.
-- While they differ, the worker keeps trying to update Redis.
ALTER TABLE links
  ADD COLUMN version bigint NOT NULL DEFAULT 1,
  ADD COLUMN cached_version bigint NOT NULL DEFAULT 1;
--> statement-breakpoint
CREATE INDEX links_not_cached_idx ON links (id) WHERE cached_version < version;
--> statement-breakpoint
-- Before, deleting an account left its blocked links "blocked", so unblocking opened them again.
UPDATE links SET status = 'disabled'
  WHERE status = 'blocked' AND user_id IN (SELECT id FROM users WHERE deleted_at IS NOT NULL);
