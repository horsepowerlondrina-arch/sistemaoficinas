ALTER TABLE order_items ADD COLUMN not_approved INTEGER NOT NULL DEFAULT 0 CHECK (not_approved IN (0,1));
INSERT INTO migrations(version) VALUES(44);
