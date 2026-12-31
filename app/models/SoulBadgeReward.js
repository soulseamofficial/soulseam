import mongoose from "mongoose";

// _id is "<userId>:<milestone>" (milestone 5, 10, 15...): one reward per milestone, always.
const SoulBadgeRewardSchema = new mongoose.Schema(
  {
    _id: { type: String },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    milestone: { type: Number, required: true },
    rewardType: { type: String, enum: ["FREE_PRODUCT"], default: "FREE_PRODUCT" },
    // LOCKED: a cancelled order took the badge count back below the milestone
    status: { type: String, enum: ["LOCKED", "AVAILABLE", "REDEEMED"], required: true },
    seen: { type: Boolean, default: false },
    // Filled in when redeemed
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null },
    productName: { type: String, default: null },
    size: { type: String, default: null },
    productPrice: { type: Number, default: null }, // what the customer saved
    redeemedAt: { type: Date, default: null },
    redeemedOrderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", default: null },
    redeemedOrderNumber: { type: String, default: null },
  },
  { timestamps: true }
);

export default mongoose.models.SoulBadgeReward ||
  mongoose.model("SoulBadgeReward", SoulBadgeRewardSchema, "soulbadge_rewards");
