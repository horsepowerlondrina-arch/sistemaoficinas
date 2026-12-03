-- Expand the local disposable PostgreSQL schema without changing existing orders.
ALTER TABLE horse_power.orders DROP CONSTRAINT orders_status_check;
ALTER TABLE horse_power.orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('quote','awaiting_approval','open','working','ready','completed','cancelled'));
