ALTER TABLE horse_power.workshop_services ADD COLUMN partner_id TEXT;
ALTER TABLE horse_power.order_items ADD COLUMN partner_id TEXT, ADD COLUMN partner_name TEXT NOT NULL DEFAULT '';
ALTER TABLE horse_power.payables ADD COLUMN order_item_id TEXT, ADD COLUMN partner_id TEXT;
ALTER TABLE horse_power.workshop_services ADD CONSTRAINT workshop_service_partner_tenant_fk
  FOREIGN KEY(tenant_id,partner_id) REFERENCES horse_power.partners(tenant_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE horse_power.order_items ADD CONSTRAINT order_item_partner_tenant_fk
  FOREIGN KEY(tenant_id,partner_id) REFERENCES horse_power.partners(tenant_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE horse_power.payables ADD CONSTRAINT payable_partner_tenant_fk
  FOREIGN KEY(tenant_id,partner_id) REFERENCES horse_power.partners(tenant_id,id) DEFERRABLE INITIALLY DEFERRED;
-- A cancelled expense retains its original item identifier after the item has been removed.
CREATE UNIQUE INDEX idx_payables_active_order_item ON horse_power.payables(tenant_id,order_item_id)
  WHERE order_item_id IS NOT NULL AND status<>'cancelled';
INSERT INTO horse_power.migrations(version) VALUES(43) ON CONFLICT DO NOTHING;
