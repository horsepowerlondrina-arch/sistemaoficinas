ALTER TABLE order_items ADD COLUMN discounted INTEGER NOT NULL DEFAULT 0 CHECK (discounted IN (0,1));
INSERT INTO migrations(version) VALUES(42);
