/**
 * Cashback rules. Change amounts here only.
 * One eligible piece in an order: its own amount, added to the wallet automatically.
 * Two or more eligible pieces: one flat reward, and the customer chooses wallet or coupon.
 */
export const CASHBACK_RULES = {
  types: {
    T_SHIRT: { label: "T-Shirt", amount: 200 },
    SHIRT: { label: "Shirt", amount: 250 },
  },
  multiMinPieces: 2,
  multiAmount: 250,
  couponValidDays: null, // null = the coupon never expires
};

/** "T_SHIRT", "SHIRT" or null. An exact category wins; otherwise the product name decides. */
export function getCashbackType({ name, category } = {}) {
  const fromText = (text) => {
    const value = String(text || "").toLowerCase().replace(/[\u2010-\u2015]/g, "-");
    if (/\bsweat[\s-]*shirts?\b/.test(value)) return null;
    if (/\bt[\s-]*shirts?\b|\btees?\b/.test(value)) return "T_SHIRT";
    if (/\bshirts?\b/.test(value)) return "SHIRT";
    return null;
  };
  return fromText(category) || fromText(name);
}

/** What one product earns on its own, or null. Safe to send to the browser. */
export function getProductCashback(product) {
  const type = getCashbackType(product);
  return type ? { type, ...CASHBACK_RULES.types[type] } : null;
}

/**
 * What an order earns.
 * @param {Array<{productId, name, category, quantity}>} lines - names and categories from the database
 * @returns {{amount: number, mode: "AUTO"|"CHOICE", products: Array}|null}
 */
export function calculateOrderCashback(lines) {
  const products = lines
    .map((line) => ({
      productId: String(line.productId),
      name: line.name,
      category: getCashbackType(line),
      quantity: line.quantity,
    }))
    .filter((line) => line.category);
  const pieces = products.reduce((sum, line) => sum + line.quantity, 0);

  if (pieces === 0) return null;
  if (pieces >= CASHBACK_RULES.multiMinPieces) {
    return { amount: CASHBACK_RULES.multiAmount, mode: "CHOICE", products };
  }
  return { amount: CASHBACK_RULES.types[products[0].category].amount, mode: "AUTO", products };
}
