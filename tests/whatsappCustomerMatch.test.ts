import assert from "node:assert/strict";
import { test } from "node:test";
import { matchWhatsAppCustomer } from "../server/services/whatsappCustomerMatch.js";

test("links an exact Brazilian mobile across formatting and country-code variants", () => {
  const sender = "5543991234567";
  const customer = { id: "fixture-a", phone: "(43) 99123-4567" };
  assert.deepEqual(matchWhatsAppCustomer(sender, [customer]), { kind: "matched", customerId: "fixture-a" });
  assert.deepEqual(matchWhatsAppCustomer(sender, [customer, { id: "fixture-b", phone: "+55 43 99123-4567" }]), { kind: "ambiguous" });
  assert.deepEqual(matchWhatsAppCustomer(sender, [{ ...customer, phone: "(41) 99123-4567" }]), { kind: "unmatched" });
  assert.deepEqual(matchWhatsAppCustomer(sender, [{ ...customer, phone: "9123-4567" }]), { kind: "unmatched" });
});
