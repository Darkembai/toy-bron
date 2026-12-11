-- Броньды кім енгізгенін сақтау
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS by_name text;
