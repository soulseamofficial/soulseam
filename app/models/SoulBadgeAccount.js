import mongoose from "mongoose";

// _id is the user's _id. Every change to a user's badges writes to this document first, so two
// orders paid at the same moment are counted one after the other.
const SoulBadgeAccountSchema = new mongoose.Schema(
  {
    _id: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    changes: { type: Number, default: 0 },
    totalBadges: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

export default mongoose.models.SoulBadgeAccount ||
  mongoose.model("SoulBadgeAccount", SoulBadgeAccountSchema, "soulbadge_accounts");
