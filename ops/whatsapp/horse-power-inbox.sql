-- Apply only with explicit authorization on the definitive Horse Power database.
BEGIN;
CREATE TABLE horse_power.whatsapp_channels (
  tenant_id text NOT NULL REFERENCES horse_power.tenants(id) ON DELETE CASCADE,
  phone_number_id text NOT NULL UNIQUE CHECK (phone_number_id ~ '^[0-9]{1,32}$'),
  account_id text NOT NULL CHECK (account_id ~ '^[0-9]{1,32}$'),
  PRIMARY KEY (tenant_id, phone_number_id)
);

CREATE TABLE horse_power.whatsapp_conversations (
  tenant_id text NOT NULL,
  phone_number_id text NOT NULL,
  contact_phone text NOT NULL CHECK (contact_phone ~ '^[0-9]{7,15}$'),
  customer_id text,
  PRIMARY KEY (tenant_id, phone_number_id, contact_phone),
  FOREIGN KEY (tenant_id, phone_number_id)
    REFERENCES horse_power.whatsapp_channels(tenant_id, phone_number_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id)
    REFERENCES horse_power.customers(tenant_id, id)
);

CREATE TABLE horse_power.whatsapp_inbound_texts (
  tenant_id text NOT NULL,
  phone_number_id text NOT NULL,
  contact_phone text NOT NULL,
  message_id text NOT NULL,
  received_at timestamptz NOT NULL,
  body text NOT NULL,
  PRIMARY KEY (tenant_id, phone_number_id, message_id),
  FOREIGN KEY (tenant_id, phone_number_id, contact_phone)
    REFERENCES horse_power.whatsapp_conversations(tenant_id, phone_number_id, contact_phone) ON DELETE CASCADE
);

CREATE INDEX whatsapp_inbound_timeline ON horse_power.whatsapp_inbound_texts
  (tenant_id, phone_number_id, contact_phone, received_at, message_id);

ALTER TABLE horse_power.whatsapp_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE horse_power.whatsapp_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE horse_power.whatsapp_inbound_texts ENABLE ROW LEVEL SECURITY;

CREATE POLICY whatsapp_channels_tenant ON horse_power.whatsapp_channels TO horse_power_app
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
CREATE POLICY whatsapp_conversations_tenant ON horse_power.whatsapp_conversations TO horse_power_app
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));
CREATE POLICY whatsapp_inbound_texts_tenant ON horse_power.whatsapp_inbound_texts TO horse_power_app
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), ''));

REVOKE ALL ON horse_power.whatsapp_channels, horse_power.whatsapp_conversations,
  horse_power.whatsapp_inbound_texts FROM PUBLIC;
GRANT SELECT ON horse_power.whatsapp_channels, horse_power.whatsapp_conversations,
  horse_power.whatsapp_inbound_texts TO horse_power_app;
GRANT INSERT ON horse_power.whatsapp_conversations, horse_power.whatsapp_inbound_texts TO horse_power_app;

COMMIT;
