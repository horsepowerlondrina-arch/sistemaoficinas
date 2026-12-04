ALTER TABLE orders ADD COLUMN roof_prism_number INTEGER CHECK (roof_prism_number BETWEEN 1 AND 9999);
INSERT INTO migrations(version) VALUES(38);
