-- Келіп кеткен, бірақ бронь жасамаған адамдар (әкімші 12 сағаттан кейін қайта хабарласады)
CREATE TABLE IF NOT EXISTS leads (
  id SERIAL PRIMARY KEY,
  r TEXT,
  rn TEXT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  date TEXT,
  g INTEGER DEFAULT 0,
  reason TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  status TEXT DEFAULT 'open',
  remind_at TIMESTAMPTZ DEFAULT now(),
  by_name TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leads_status_idx ON leads (status, remind_at);
