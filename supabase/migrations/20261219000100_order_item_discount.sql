ALTER TABLE horse_power.order_items ADD COLUMN discounted SMALLINT NOT NULL DEFAULT 0 CHECK (discounted IN (0,1));
INSERT INTO horse_power.migrations(version) VALUES(42) ON CONFLICT DO NOTHING;
