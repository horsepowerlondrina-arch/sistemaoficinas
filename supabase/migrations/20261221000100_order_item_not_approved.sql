ALTER TABLE horse_power.order_items ADD COLUMN not_approved SMALLINT NOT NULL DEFAULT 0 CHECK (not_approved IN (0,1));
INSERT INTO horse_power.migrations(version) VALUES(44) ON CONFLICT DO NOTHING;
