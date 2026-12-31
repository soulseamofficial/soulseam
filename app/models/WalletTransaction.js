import mongoose from "mongoose";

// _id is "<kind>:<orderId>" (e.g. "CASHBACK:65f..."), so the same credit or debit
// can never be written twice for one order, even without extra indexes.
const WalletTransactionSchema = new mongoose.Schema(
  {
    _id: { type: String },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
    orderNumber: { type: String, default: "" },
    products: {
      type: [
        new mongoose.Schema(
          { productId: String, name: String, category: String, quantity: Number },
          { _id: false }
        ),
      ],
      default: [],
    },
    type: { type: String, enum: ["CREDIT", "DEBIT"], required: true },
    // CASHBACK: earned. SPENT: used at checkout. REVERSAL: order cancelled/refunded.
    // REFUND: wallet money given back because the order it paid for was cancelled.
    reason: { type: String, enum: ["CASHBACK", "SPENT", "REVERSAL", "REFUND"], required: true },
    amount: { type: Number, required: true, min: 0 },
    balanceAfter: { type: Number, required: true, min: 0 },
    // PARTIAL: less was moved than asked, because the balance would have gone below 0
    status: { type: String, enum: ["COMPLETED", "PARTIAL"], default: "COMPLETED" },
  },
  { timestamps: true }
);

export default mongoose.models.WalletTransaction ||
  mongoose.model("WalletTransaction", WalletTransactionSchema, "wallet_transactions");
