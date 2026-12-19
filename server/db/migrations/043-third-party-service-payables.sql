ALTER TABLE workshop_services ADD COLUMN partner_id TEXT REFERENCES partners(id);
ALTER TABLE order_items ADD COLUMN partner_id TEXT REFERENCES partners(id);
ALTER TABLE order_items ADD COLUMN partner_name TEXT NOT NULL DEFAULT '';
ALTER TABLE payables ADD COLUMN order_item_id TEXT;
ALTER TABLE payables ADD COLUMN partner_id TEXT REFERENCES partners(id);
CREATE UNIQUE INDEX idx_payables_active_order_item ON payables(tenant_id,order_item_id) WHERE order_item_id IS NOT NULL AND status<>'cancelled';
CREATE TRIGGER service_partner_tenant_insert BEFORE INSERT ON workshop_services
WHEN NEW.partner_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM partners WHERE id=NEW.partner_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'Parceiro de outra oficina.'); END;
CREATE TRIGGER service_partner_tenant_update BEFORE UPDATE OF partner_id,tenant_id ON workshop_services
WHEN NEW.partner_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM partners WHERE id=NEW.partner_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'Parceiro de outra oficina.'); END;
CREATE TRIGGER item_partner_tenant_insert BEFORE INSERT ON order_items
WHEN NEW.partner_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM partners WHERE id=NEW.partner_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'Parceiro de outra oficina.'); END;
CREATE TRIGGER item_partner_tenant_update BEFORE UPDATE OF partner_id,tenant_id ON order_items
WHEN NEW.partner_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM partners WHERE id=NEW.partner_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'Parceiro de outra oficina.'); END;
CREATE TRIGGER payable_partner_tenant_insert BEFORE INSERT ON payables
WHEN NEW.partner_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM partners WHERE id=NEW.partner_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'Parceiro de outra oficina.'); END;
CREATE TRIGGER payable_partner_tenant_update BEFORE UPDATE OF partner_id,tenant_id ON payables
WHEN NEW.partner_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM partners WHERE id=NEW.partner_id AND tenant_id=NEW.tenant_id)
BEGIN SELECT RAISE(ABORT,'Parceiro de outra oficina.'); END;
INSERT INTO migrations(version) VALUES(43);
