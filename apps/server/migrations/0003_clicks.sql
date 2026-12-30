-- One row per click. Partitioned by day, so that old days can be dropped at once.
-- The worker creates the partitions (see src/clicks/partitions.service.ts).
CREATE TABLE clicks (
  event_id uuid NOT NULL,
  clicked_at timestamptz NOT NULL,
  -- No foreign key: it would cost a check on every insert, and links are never really deleted.
  link_id bigint NOT NULL,
  country text NOT NULL CHECK (country ~ '^([A-Z]{2}|unknown)$'),
  device text NOT NULL CHECK (device IN ('desktop', 'mobile', 'tablet', 'bot')),
  -- Empty if the visitor did not come from a website.
  referrer_host text NOT NULL CHECK (length(referrer_host) <= 253),
  -- Finds a click that is delivered twice. PostgreSQL requires the partition column in the key.
  PRIMARY KEY (clicked_at, event_id)
) PARTITION BY RANGE (clicked_at);
--> statement-breakpoint
-- Clicks per link and UTC day, counted by the worker. The dashboard reads only this table.
CREATE TABLE link_daily_stats (
  link_id bigint NOT NULL,
  day date NOT NULL,
  dimension text COLLATE "C" NOT NULL
    CHECK (dimension IN ('total', 'country', 'device', 'referrer')),
  value text COLLATE "C" NOT NULL,
  clicks bigint NOT NULL,
  PRIMARY KEY (link_id, dimension, day, value)
) PARTITION BY RANGE (day);
