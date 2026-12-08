ALTER TABLE orders ADD COLUMN public_updated_at TEXT;
INSERT INTO migrations(version) VALUES(39);
