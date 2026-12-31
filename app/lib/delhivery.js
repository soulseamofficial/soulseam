// Delhivery API. Env: DELHIVERY_TOKEN, DELHIVERY_BASE_URL, DELHIVERY_WAREHOUSE_NAME.
// Never log the token.

const DEFAULT_WEIGHT_GRAMS = 500;

function getConfig() {
  const token = process.env.DELHIVERY_TOKEN?.trim();
  if (!token) throw new Error("DELHIVERY_TOKEN is not set");
  const baseUrl = (process.env.DELHIVERY_BASE_URL?.trim() || "https://track.delhivery.com").replace(/\/+$/, "");
  return { baseUrl, headers: { Authorization: `Token ${token}`, Accept: "application/json" } };
}

/** Does Delhivery deliver to this pincode? Throws when Delhivery cannot be asked. */
export async function checkPincode(pin) {
  const { baseUrl, headers } = getConfig();
  const res = await fetch(`${baseUrl}/c/api/pin-codes/json/?filter_codes=${encodeURIComponent(pin)}`, {
    headers,
    signal: AbortSignal.timeout(10000),
    next: { revalidate: 86400 }, // a pincode's answer rarely changes
  });
  if (!res.ok) throw new Error(`Delhivery pincode check failed (${res.status})`);

  const data = await res.json();
  if (!Array.isArray(data?.delivery_codes)) throw new Error("Unexpected Delhivery pincode response");
  const info = data.delivery_codes[0]?.postal_code;
  const prepaid = info?.pre_paid === "Y";
  const cod = info?.cod === "Y";
  return { serviceable: prepaid || cod, codAvailable: cod };
}

export const NOT_DELIVERABLE_MESSAGE =
  "Sorry, we don't deliver to this pincode yet. Please choose another address.";

/** True only when Delhivery clearly says no. If it cannot be asked, orders must still go through. */
export async function isPincodeBlocked(pin) {
  if (!/^\d{6}$/.test(pin)) return false;
  try {
    return !(await checkPincode(pin)).serviceable;
  } catch (err) {
    console.error("Pincode check skipped:", err.message);
    return false;
  }
}

// Delhivery rejects these characters in the order data
const clean = (value) => String(value ?? "").replace(/[&#%;\\]/g, " ").replace(/\s+/g, " ").trim();

/** Cash the courier must collect: only what the customer has not paid yet. */
function getAmountToCollect(order) {
  if (order.paymentMethod !== "COD" || order.paymentStatus === "PAID") return 0;
  let amount = Number(order.remainingCOD);
  // Older admin-made COD orders were saved without a remaining amount
  if (!(amount > 0) && order.paymentStatus === "PENDING") {
    amount = Number(order.totalAmount) - (order.advancePaid || 0);
  }
  if (!(amount > 0)) throw new Error("Remaining COD amount is missing on this order");
  return amount;
}

/** Creates a real shipment. Returns { success, waybill, error, rawResponse, ... }. */
export async function sendOrderToDelhivery(order) {
  const { baseUrl, headers } = getConfig();
  const warehouse = process.env.DELHIVERY_WAREHOUSE_NAME?.trim();
  if (!warehouse) throw new Error("DELHIVERY_WAREHOUSE_NAME is not set");

  const address = order.shippingAddress || {};
  const amountToCollect = getAmountToCollect(order);

  const payload = {
    pickup_location: { name: warehouse },
    shipments: [
      {
        name: clean(address.fullName) || "Customer",
        add: clean([address.addressLine1, address.addressLine2].filter(Boolean).join(", ")),
        city: clean(address.city),
        state: clean(address.state),
        country: clean(address.country) || "India",
        pin: String(address.pincode || ""),
        phone: String(address.phone || ""),
        order: order.orderNumber || String(order._id),
        payment_mode: amountToCollect > 0 ? "COD" : "Prepaid",
        cod_amount: amountToCollect,
        total_amount: Number(order.totalAmount) || 0,
        products_desc: clean(order.items.map((i) => `${i.name} x${i.quantity}`).join(", ")),
        quantity: String(order.items.reduce((sum, i) => sum + (i.quantity || 1), 0)),
        weight: DEFAULT_WEIGHT_GRAMS,
      },
    ],
  };

  const res = await fetch(`${baseUrl}/api/cmu/create.json`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ format: "json", data: JSON.stringify(payload) }).toString(),
    signal: AbortSignal.timeout(30000),
    cache: "no-store",
  });

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { rmk: `Delhivery error (${res.status}): ${text.slice(0, 200)}` };
  }

  // Delhivery can answer 200, and even return a waybill, for a rejected package
  const pkg = data?.packages?.[0];
  const failed = !res.ok || data?.success === false || /fail/i.test(pkg?.status || "");
  if (failed || !pkg?.waybill) {
    const remarks = [pkg?.remarks].flat().filter(Boolean).join(", ");
    return {
      success: false,
      error: remarks || data?.rmk || data?.detail || `Delhivery did not create the shipment (${res.status})`,
      rawResponse: data,
    };
  }

  return {
    success: true,
    waybill: String(pkg.waybill),
    courier_name: "Delhivery",
    delivery_status: "CREATED",
    tracking_url: `https://www.delhivery.com/track/package/${pkg.waybill}`,
    rawResponse: data,
  };
}

/** Delhivery status -> our delivery_status. Null when we do not know the status. */
function mapStatus(type, status) {
  if (type === "DL") return /^delivered$/i.test(status) ? "DELIVERED" : "FAILED"; // DL + RTO = came back to us
  if (type === "RT" || type === "RTO" || type === "CN") return "FAILED";
  if (/^(manifested|not picked)$/i.test(status)) return "CREATED";
  if (/^(in transit|pending|dispatched)$/i.test(status)) return "IN_TRANSIT";
  return null;
}

/** Latest status for up to 50 waybills. Returns a Map of waybill -> status details. */
export async function trackShipments(waybills) {
  const { baseUrl, headers } = getConfig();
  const res = await fetch(
    `${baseUrl}/api/v1/packages/json/?waybill=${encodeURIComponent(waybills.join(","))}`,
    { headers, signal: AbortSignal.timeout(20000), cache: "no-store" }
  );
  if (!res.ok) throw new Error(`Delhivery tracking failed (${res.status})`);

  // Unknown waybills come back as an error without ShipmentData
  const data = await res.json();
  const result = new Map();
  for (const { Shipment } of data?.ShipmentData || []) {
    const s = Shipment?.Status;
    if (!Shipment?.AWB || !s?.Status) continue;
    const type = String(s.StatusType || "").toUpperCase();
    const returning = type === "RT" || type === "RTO" || (type === "DL" && !/^delivered$/i.test(s.Status));
    // Delhivery sends Indian time without a time zone
    const time = String(s.StatusDateTime || "").replace(/(\.\d{3})\d+/, "$1");
    const at = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(time) ? time : `${time}+05:30`);
    result.set(String(Shipment.AWB), {
      text: returning ? `Returning to you: ${s.Status}` : s.Status,
      location: s.StatusLocation || null,
      at: isNaN(at) ? null : at,
      deliveryStatus: mapStatus(type, s.Status),
    });
  }
  return result;
}
