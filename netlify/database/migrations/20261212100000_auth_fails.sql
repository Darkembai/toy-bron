-- Құпиясөзді таңдап көруден қорғау: қате кіру әрекеттері
CREATE TABLE IF NOT EXISTS auth_fails (
  ip TEXT NOT NULL,
  at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_fails_ip_idx ON auth_fails (ip, at);
