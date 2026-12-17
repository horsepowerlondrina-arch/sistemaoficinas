ALTER TABLE horse_power.suppliers ADD COLUMN IF NOT EXISTS segment TEXT NOT NULL DEFAULT '';
CREATE TABLE horse_power.partners (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES horse_power.tenants(id),
 segment TEXT NOT NULL DEFAULT '',
 name TEXT NOT NULL, trade_name TEXT NOT NULL DEFAULT '', document TEXT,
 phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
 address TEXT NOT NULL DEFAULT '', number TEXT NOT NULL DEFAULT '', complement TEXT NOT NULL DEFAULT '',
 district TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '',
 postal_code TEXT NOT NULL DEFAULT '', seller TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,document)
);
CREATE INDEX idx_partners_tenant_name ON horse_power.partners(tenant_id,name);
ALTER TABLE horse_power.partners ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_scope ON horse_power.partners FOR ALL TO horse_power_app
  USING (tenant_id = NULLIF(current_setting('app.tenant_id',true),''))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id',true),''));
REVOKE ALL ON horse_power.partners FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON horse_power.partners TO horse_power_app;
INSERT INTO horse_power.migrations(version) VALUES(40) ON CONFLICT DO NOTHING;
DO $retention$
DECLARE definition text; marker text:='''horse_power.audit_events'',''horse_power.capture_sessions''';
BEGIN
  IF to_regprocedure('platform_admin.retention_delete_workshop(text,date)') IS NULL THEN
    RETURN;
  END IF;
  SELECT pg_get_functiondef('platform_admin.retention_delete_workshop(text,date)'::regprocedure) INTO definition;
  IF definition IS NULL OR position(marker IN definition)=0 THEN
    RAISE EXCEPTION 'Revise a rotina de retenção antes de incluir parceiros.';
  END IF;
  EXECUTE replace(definition,marker,chr(39)||'horse_power.partners'||chr(39)||','||marker);
END $retention$;
