CREATE TABLE api_keys (
  id          bigserial PRIMARY KEY,
  name        text NOT NULL,
  key_hash    char(64) NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz
);

-- A system name belongs to the key that first submitted it, so nobody can post under another team's name.
CREATE TABLE systems (
  name        text PRIMARY KEY,
  api_key_id  bigint NOT NULL REFERENCES api_keys(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE submissions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  system_name        text NOT NULL REFERENCES systems(name),
  benchmark_version  text NOT NULL,
  overall            numeric(5,2) NOT NULL,
  citation_f1        numeric(5,2) NOT NULL,
  answer_f1          numeric(5,2) NOT NULL,
  answered           int NOT NULL,
  total              int NOT NULL,
  report             jsonb NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX submissions_leaderboard_idx ON submissions (benchmark_version, system_name, overall DESC, created_at);
