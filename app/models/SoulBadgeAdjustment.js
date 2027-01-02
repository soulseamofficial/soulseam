import mongoose from "mongoose";
import { appendOnly } from "@/app/lib/appendOnly";

// Manual badge changes by an admin. _id is "BADGE:<request id>", so one request is never done twice.
// The badges themselves are in SoulBadge; this is the log of who changed them and why.
const SoulBadgeAdjustmentSchema = new mongoose.Schema(
  {
    _id: { type: String },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["ADMIN_ADD", "ADMIN_REMOVE", "CORRECTION"], required: true },
    countBefore: { type: Number, required: true, min: 0 },
    change: { type: Number, required: true }, // negative when badges were removed
    countAfter: { type: Number, required: true, min: 0 },
    badgeIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    note: { type: String, required: true },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", required: true },
    adminName: { type: String, required: true },
  },
  { timestamps: true }
);
SoulBadgeAdjustmentSchema.plugin(appendOnly);

export default mongoose.models.SoulBadgeAdjustment ||
  mongoose.model("SoulBadgeAdjustment", SoulBadgeAdjustmentSchema, "soulbadge_adjustments");
