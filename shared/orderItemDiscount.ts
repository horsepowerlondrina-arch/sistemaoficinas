type PricedItem = { [key: string]: unknown; price?: number; quantity?: number; discounted?: number | boolean };
export const itemGross = (item: PricedItem) => Number(item.price || 0) * Number(item.quantity || 0);
export const itemNet = (item: PricedItem) => item.discounted ? 0 : itemGross(item);
export const itemDiscountTotal = (items: PricedItem[]) => items.reduce((sum, item) => sum + (item.discounted ? itemGross(item) : 0), 0);
export const generalDiscount = (discount: number, items: PricedItem[]) => Math.max(0, Number(discount || 0) - itemDiscountTotal(items));
