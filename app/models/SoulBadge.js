import mongoose from "mongoose";

// _id is the _id of the order that earned it: one badge per order, always.
// A badge added by an admin has an id of its own and no order.
const SoulBadgeSchema = new mongoose.Schema(
  {
    _id: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    orderNumber: { type: String, default: "" },
    status: { type: String, enum: ["ACTIVE", "CANCELLED"], default: "ACTIVE", required: true },
    cancelledAt: { type: Date, default: null }, // order cancelled, returned or refunded, or removed by an admin
    addedByAdmin: { type: Boolean },
    removedByAdmin: { type: Boolean },
    seen: { type: Boolean, default: false }, // the customer has seen the popup
  },
  { timestamps: true } // createdAt = when the badge was earned
);

export default mongoose.models.SoulBadge || mongoose.model("SoulBadge", SoulBadgeSchema, "soulbadges");
