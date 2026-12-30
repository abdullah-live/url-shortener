#!/bin/sh
# Saves the database once a day, as soon as the system runs, and keeps the files for 14 days.
#   sh /backup.sh                  runs all the time (the "backup" container)
#   sh /backup.sh now              saves one backup now
#   sh /backup.sh restore <file>   used by "npm run restore"
set -eu
# New files are private from the start.
umask 077
cd /backups
DELETED=deleted-users.csv
export PGOPTIONS='-c client_min_messages=warning'

# Only the owner of the project folder can read the backups, also the older ones. This container
# works as root, so without "chown" that owner could not restore them. Drives of Windows ignore
# this: see README, "Backups".
protect() {
  owner="$(stat -c %u:%g "$0")"
  chmod 700 . && chown "$owner" . &&
    find . -maxdepth 1 -type f -exec chmod 600 {} + -exec chown "$owner" {} + ||
    echo 'The permissions of the backup folder were not changed'
}

# A backup still contains accounts that were deleted later. This list deletes them again after a
# restore. The time is part of it, because a new database can use the same number for someone else.
record_deleted() {
  psql -qAt --csv -c 'SELECT id, created_at FROM users WHERE deleted_at IS NOT NULL' > .deleted-new
  touch "$DELETED"
  sort -u "$DELETED" .deleted-new > .deleted-all
  rm .deleted-new
  mv .deleted-all "$DELETED"
}

backup() {
  name="$(date -u +%Y-%m-%dT%H%M%S).dump"
  pg_dump --format=custom --file=.unfinished
  # A file that cannot be read is not a backup.
  pg_restore --list .unfinished > /dev/null
  mv .unfinished "$name"
  # Only after a new backup worked, so a broken backup never removes the last good one.
  find . -maxdepth 1 -name '*.dump' -mtime +13 -delete
  echo "Saved $name"
}

# Fills a new database first. The current one is only renamed, and only if everything worked.
restore() {
  [ -f "$1" ] && [ -f "$DELETED" ] || { echo "$1 or $DELETED is missing"; exit 1; }
  # In a new shell, because an error would not stop a function here.
  sh "$0" deleted 2> /dev/null || echo 'The current database cannot be read. Using the saved list.'
  new="${PGDATABASE}_new"
  old="${PGDATABASE}_before_$(date -u +%Y%m%d%H%M%S)"
  psql -q -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"$new\"" -c "CREATE DATABASE \"$new\""
  pg_restore --exit-on-error --no-owner --dbname="$new" "$1"
  # The same steps as in account.service.ts.
  psql -q -d "$new" -v ON_ERROR_STOP=1 --single-transaction <<SQL
CREATE TEMP TABLE gone (id bigint, created_at timestamptz);
\copy gone FROM '$DELETED' CSV
UPDATE links SET status = 'disabled', updated_at = now()
  WHERE status <> 'disabled' AND user_id IN (SELECT id FROM users JOIN gone USING (id, created_at));
UPDATE users SET email = NULL, password_hash = NULL, deleted_at = now()
  FROM gone WHERE users.id = gone.id AND users.created_at = gone.created_at AND deleted_at IS NULL;
-- Everyone signs in again. A sign-out after the backup must not be undone.
DELETE FROM sessions;
SQL
  psql -q -d postgres -v ON_ERROR_STOP=1 --single-transaction \
    -c "ALTER DATABASE \"$PGDATABASE\" RENAME TO \"$old\"" \
    -c "ALTER DATABASE \"$new\" RENAME TO \"$PGDATABASE\""
  echo "Restored $1. The database from before is still there, with the name $old."
}

protect
case "${1:-}" in
  now) record_deleted; backup; protect ;;
  deleted) record_deleted; protect ;;
  restore) restore "$2" ;;
  *)
    trap 'exit 0' TERM INT
    while true; do
      # In a new shell, so that an error does not end this loop. It tries again in one minute.
      ls "$(date -u +%Y-%m-%d)"T*.dump > /dev/null 2>&1 || sh "$0" now || echo 'The backup failed'
      sh "$0" deleted || echo 'The list of deleted accounts was not saved'
      sleep 60 &
      wait $!
    done
    ;;
esac
