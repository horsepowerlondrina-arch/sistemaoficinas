import { can } from "./userAccess";
import type { Session } from "./types";

export function canChangeOrderStatus(session: Session, from: string, value: string) {
  if (!value || value === "awaiting_payment") return false;
    if (value === from) return false;
    if (value === "awaiting_approval" && from !== "quote") return false;
    if (from === "awaiting_approval" && !["quote", "open", "cancelled"].includes(value)) return false;
    if (!session.access && session.role !== "owner")
      return ["open", "working", "ready"].includes(from) && ["working", "ready"].includes(value);
    if (["quote", "awaiting_approval"].includes(from) && !["quote", "awaiting_approval", "cancelled"].includes(value) && !can(session, "orders.edit")) return false;
    return can(session, value === "cancelled" ? "orders.admin" : value === "completed" ? "orders.finalize" : (from === "completed" || (value === "quote" && from !== "awaiting_approval")) ? "orders.reopen" : "orders.status");
}

export function needsOrderApprovalDate(from: string, to: string) {
  return ["quote", "awaiting_approval"].includes(from) && !["quote", "awaiting_approval", "cancelled"].includes(to);
}
