import mongoose from "mongoose";
import { appendOnly } from "@/app/lib/appendOnly";

// _id is "<kind>:<orderId>" (e.g. "CASHBACK:65f..."), so the same credit or debit
// can never be written twice for one order, even without extra indexes.
// Manual changes by an admin use "ADMIN:<request id>", see lib/adminRewards.js.
const WalletTransactionSchema = new mongoose.Schema(
  {
    _id: { type: String },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required() { return !this.adminId; } },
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
    // ADMIN_CREDIT, ADMIN_DEBIT, CORRECTION: changed by an admin.
    reason: {
      type: String,
      enum: ["CASHBACK", "SPENT", "REVERSAL", "REFUND", "ADMIN_CREDIT", "ADMIN_DEBIT", "CORRECTION"],
      required: true,
    },
    amount: { type: Number, required: true, min: 0 },
    balanceAfter: { type: Number, required: true, min: 0 },
    // PARTIAL: less was moved than asked, because the balance would have gone below 0
    status: { type: String, enum: ["COMPLETED", "PARTIAL"], default: "COMPLETED" },
    // Only for changes by an admin. Never sent to the customer.
    balanceBefore: { type: Number, min: 0 },
    note: { type: String },
    adminId: { type: mongoose.Schema.Types.ObjectId, ref: "Admin" },
    adminName: { type: String },
  },
  { timestamps: true }
);
WalletTransactionSchema.plugin(appendOnly);

export default mongoose.models.WalletTransaction ||
  mongoose.model("WalletTransaction", WalletTransactionSchema, "wallet_transactions");
