CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE clients (
  phone TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  note TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE bookings (
  id SERIAL PRIMARY KEY,
  date TEXT NOT NULL,
  slot TEXT NOT NULL,
  r TEXT NOT NULL,
  h TEXT NOT NULL,
  rn TEXT,
  hn TEXT,
  type TEXT,
  g INTEGER NOT NULL,
  menu TEXT,
  pp INTEGER,
  extras JSONB DEFAULT '[]',
  total INTEGER NOT NULL,
  av INTEGER DEFAULT 0,
  name TEXT,
  phone TEXT REFERENCES clients(phone),
  c TEXT DEFAULT '',
  status TEXT DEFAULT 'reserved',
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (date, slot, r, h)
);

CREATE INDEX bookings_phone_idx ON bookings (phone);
CREATE INDEX bookings_date_idx ON bookings (date);
