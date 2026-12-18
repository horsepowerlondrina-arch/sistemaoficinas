ALTER TABLE horse_power.payables ADD COLUMN order_id TEXT;
ALTER TABLE horse_power.payables ADD CONSTRAINT payable_order_tenant_fk
 FOREIGN KEY(tenant_id,order_id) REFERENCES horse_power.orders(tenant_id,id);
CREATE INDEX idx_payables_order ON horse_power.payables(tenant_id,order_id);
INSERT INTO horse_power.migrations(version) VALUES(41) ON CONFLICT DO NOTHING;
