import mongoose from "mongoose";

// _id is the user's _id, so a user can never have two wallets.
// A user without a document here simply has a balance of 0.
const WalletSchema = new mongoose.Schema(
  {
    _id: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    balance: { type: Number, default: 0, min: 0 },
    // Reversed cashback that was already spent. Taken from later refunds to the wallet.
    owed: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

export default mongoose.models.Wallet || mongoose.model("Wallet", WalletSchema, "wallets");
