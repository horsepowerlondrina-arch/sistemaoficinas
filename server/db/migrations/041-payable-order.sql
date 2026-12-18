ALTER TABLE payables ADD COLUMN order_id TEXT REFERENCES orders(id);
CREATE INDEX idx_payables_order ON payables(tenant_id,order_id);
CREATE TRIGGER payable_order_tenant_insert BEFORE INSERT ON payables
 WHEN NEW.order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'OS não pertence à oficina.'); END;
CREATE TRIGGER payable_order_tenant_update BEFORE UPDATE OF order_id,tenant_id ON payables
 WHEN NEW.order_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM orders WHERE id=NEW.order_id AND tenant_id=NEW.tenant_id)
 BEGIN SELECT RAISE(ABORT,'OS não pertence à oficina.'); END;
INSERT INTO migrations(version) VALUES(41);
