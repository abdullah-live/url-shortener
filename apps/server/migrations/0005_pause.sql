-- The owner can switch a link off for a while. This is not a value of "status", so that
-- pausing and resuming never removes the block of an admin.
ALTER TABLE links ADD COLUMN paused boolean NOT NULL DEFAULT false;
