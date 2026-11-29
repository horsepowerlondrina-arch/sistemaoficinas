import type { DB } from "../db/transactions.js";
import type { Context } from "../auth/session.js";
import { requireAdmin } from "./payments.js";
import { normalizePage,pageWindow,substringPattern } from "../../shared/workspacePaging.js";
export async function checklistPage(db:DB,ctx:Context,requested:unknown,q:unknown,order:unknown) {
  requireAdmin(ctx);
  const search=typeof q==="string"?q.slice(0,250):"";
  const orderId=typeof order==="string"?order.slice(0,200):"";
  const from=` FROM checklists k LEFT JOIN orders o ON o.id=k.order_id AND o.tenant_id=k.tenant_id
    WHERE k.tenant_id=? AND (?=0 OR EXISTS(SELECT 1 FROM order_assignments a JOIN staff_accounts s ON s.tenant_id=a.tenant_id AND s.professional_id=a.professional_id WHERE a.tenant_id=k.tenant_id AND a.order_id=k.order_id AND a.removed_at IS NULL AND s.user_id=?))
    AND (?='' OR k.order_id=?) AND LOWER(COALESCE(k.plate,'')||' '||COALESCE(k.customer_name,'')||' '||COALESCE(k.vehicle_label,'')||' '||COALESCE(CAST(o.number AS TEXT),'')||' '||COALESCE(k.inspector,'')) LIKE ? ESCAPE '!'`;
  const args=[ctx.tenantId,ctx.access?.orderScope==="assigned"?1:0,ctx.userId,orderId,orderId,substringPattern(search)];
  const count=Number((await db.prepare("SELECT COUNT(*) count"+from).get(...args))?.count||0);
  const w=pageWindow(count,normalizePage(requested));
  const rows=await db.prepare(`SELECT k.id,k.order_id,k.customer_id,k.vehicle_id,k.customer_name,k.plate,k.vehicle_label,
    k.km,k.fuel_level,k.inspector,k.status,k.lookup_source,k.created_at,k.updated_at,k.completed_at,
    o.number order_number,o.kind order_kind,(SELECT COUNT(*) FROM checklist_photos p WHERE p.tenant_id=k.tenant_id AND p.checklist_id=k.id) photo_count`+
    from+" ORDER BY k.created_at DESC,k.id DESC LIMIT ? OFFSET ?").all(...args,w.pageSize,w.offset);
  return {rows,count,page:w.page,pageSize:w.pageSize};
}
export async function stockMovementPage(db:DB,ctx:Context,requested:unknown,q:unknown) {
  requireAdmin(ctx);
  const search=typeof q==="string"?q.slice(0,250):"";
  const assigned=ctx.access?.orderScope==="assigned";
  const ordersEnabled=ctx.modules?.orders!==false && (!ctx.access||ctx.access.permissions["orders.view"]);
  const from=` FROM stock_movements s JOIN catalog c ON c.id=s.catalog_id AND c.tenant_id=s.tenant_id JOIN users u ON u.id=s.user_id
    WHERE s.tenant_id=? AND (?=0 OR COALESCE(s.order_id,'')='' OR (?=1 AND EXISTS(
      SELECT 1 FROM order_assignments a JOIN staff_accounts st ON st.tenant_id=a.tenant_id AND st.professional_id=a.professional_id
      WHERE a.tenant_id=s.tenant_id AND a.order_id=s.order_id AND a.removed_at IS NULL AND st.user_id=?)))
    AND LOWER(c.name) LIKE ? ESCAPE '!'`;
  const args=[ctx.tenantId,assigned?1:0,ordersEnabled?1:0,ctx.userId,substringPattern(search)];
  const count=Number((await db.prepare("SELECT COUNT(*) count"+from).get(...args))?.count||0);
  const w=pageWindow(count,normalizePage(requested));
  const rows=await db.prepare("SELECT s.id,s.order_id,s.catalog_id,s.quantity,s.reason,s.created_at,c.name product_name,u.name user_name"+from+
    " ORDER BY s.created_at DESC,s.id DESC LIMIT ? OFFSET ?").all(...args,w.pageSize,w.offset);
  return {rows,count,page:w.page,pageSize:w.pageSize};
}
