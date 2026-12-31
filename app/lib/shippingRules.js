/** Can this order be handed to the courier? Used by the admin page and the shipment API. */
export function isReadyToShip(order) {
  if (["PAID", "PARTIALLY_PAID"].includes(order.paymentStatus)) return true;
  // COD with no advance: the courier collects everything. If an advance is due, it must be paid first.
  return (
    order.paymentMethod === "COD" &&
    order.paymentStatus === "PENDING" &&
    order.orderStatus === "CONFIRMED" &&
    !(order.advanceAmount > 0)
  );
}
