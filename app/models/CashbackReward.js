import mongoose from "mongoose";

// _id is the _id of the order that earned it: one reward per order, always.
const CashbackRewardSchema = new mongoose.Schema(
  {
    _id: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    orderNumber: { type: String, default: "" },
    amount: { type: Number, required: true, min: 0 },
    products: { type: [mongoose.Schema.Types.Mixed], default: [] },
    cashbackType: { type: String, enum: ["WALLET", "COUPON", null], default: null },
    status: {
      type: String,
      enum: ["PENDING", "CREDITED_TO_WALLET", "AVAILABLE_COUPON", "REDEEMED", "EXPIRED", "CANCELLED"],
      required: true,
    },
    autoCredited: { type: Boolean, default: false }, // one-piece order: no choice, straight to the wallet
    seen: { type: Boolean, default: false }, // the customer has seen the "credited" popup
    couponCode: { type: String, default: null },
    expiresAt: { type: Date, default: null },
    claimedAt: { type: Date, default: null },
    redeemedAt: { type: Date, default: null },
    redeemedOrderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", default: null },
    // Set when the earning order was cancelled after the coupon had been spent
    earnedOrderCancelled: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export default mongoose.models.CashbackReward ||
  mongoose.model("CashbackReward", CashbackRewardSchema, "cashback_rewards");
