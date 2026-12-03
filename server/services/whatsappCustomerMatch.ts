interface CustomerPhone {
  id: string;
  phone: string;
}

function canonicalBrazilianMobile(phone: string): string | null {
  if (!/^[+\d\s().-]+$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, "");
  if (/^[1-9]{2}9\d{8}$/.test(digits) && !phone.trimStart().startsWith("+")) {
    return "55" + digits;
  }
  return /^55[1-9]{2}9\d{8}$/.test(digits) ? digits : null;
}

/** Pass only customers from the authenticated channel's workshop. */
export function matchWhatsAppCustomer(sender: string, customers: Iterable<CustomerPhone>) {
  const phone = canonicalBrazilianMobile(sender);
  if (!phone) return { kind: "unmatched" } as const;
  const matches = new Set<string>();
  for (const customer of customers) {
    if (canonicalBrazilianMobile(customer.phone) === phone) matches.add(customer.id);
  }
  if (matches.size > 1) return { kind: "ambiguous" } as const;
  const [customerId] = matches;
  return customerId ? { kind: "matched", customerId } as const : { kind: "unmatched" } as const;
}
