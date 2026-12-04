ALTER TABLE horse_power.orders ADD COLUMN roof_prism_number INTEGER CHECK (roof_prism_number BETWEEN 1 AND 9999);
