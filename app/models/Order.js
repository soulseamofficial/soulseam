import mongoose from "mongoose";

const OrderItemSchema = new mongoose.Schema(
  {
    productId: { type: String, required: true },
    name: { type: String, required: true },
    image: { type: String, default: "" },
    size: { type: String, default: "" },
    color: { type: String, default: "" },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const ShippingAddressSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    addressLine1: { type: String, required: true, trim: true },
    addressLine2: { type: String, trim: true, default: "" },
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true, default: "India" },
  },
  { _id: false }
);

const CouponSchema = new mongoose.Schema(
  {
    code: { type: String, trim: true },
    discount: { type: Number, default: 0 },
  },
  { _id: false }
);

// Cashback this order will give once it is fully paid (worked out by the server at creation)
const CashbackEarnSchema = new mongoose.Schema(
  {
    amount: { type: Number, min: 0 },
    mode: { type: String, enum: ["AUTO", "CHOICE"] },
    products: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  },
  { _id: false }
);

// Cashback the customer spent on this order. Already taken off totalAmount.
const CashbackUsedSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ["WALLET", "COUPON"] },
    rewardId: { type: mongoose.Schema.Types.ObjectId, ref: "CashbackReward" },
    couponCode: { type: String },
    amount: { type: Number, min: 0 },
    settled: { type: Boolean }, // taken from the wallet / coupon marked as redeemed
    returned: { type: Boolean }, // given back because the order was cancelled or returned
  },
  { _id: false }
);

// Free product from a SoulBadge reward. Added to items (at ₹0) only once the reward is redeemed.
const FreeProductSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ["PENDING", "REDEEMED", "DENIED", "RETURNED"] },
    reason: { type: String }, // why it was denied
    rewardId: { type: String },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
    name: { type: String },
    image: { type: String },
    size: { type: String },
    price: { type: Number, min: 0 }, // normal price = the discount given
  },
  { _id: false }
);

// One channel of the order confirmation message, see lib/notifications/orderConfirmation.js
const NoticeChannelSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ["PENDING", "SENDING", "SENT", "FAILED", "UNKNOWN", "SKIPPED"] },
    attempts: { type: Number },
    lastTryAt: { type: Date },
    nextTryAt: { type: Date },
    sentAt: { type: Date },
    messageId: { type: String },
    error: { type: String },
  },
  { _id: false }
);

// Shipment news for the admin bell, see lib/shipments.js
const ShipmentNoticeSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ["QUEUED", "CREATED", "HELD", "FAILED"] },
    auto: { type: Boolean },
    reason: { type: String }, // why it was held or failed
    at: { type: Date },
    startedAt: { type: Date },
    seen: { type: Boolean },
  },
  { _id: false }
);

const ConfirmationNoticeSchema = new mongoose.Schema(
  { queuedAt: { type: Date }, email: { type: NoticeChannelSchema }, whatsapp: { type: NoticeChannelSchema } },
  { _id: false }
);

const OrderSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    guestUserId: { type: mongoose.Schema.Types.ObjectId, ref: "GuestUser", default: null, index: true },

    items: { type: [OrderItemSchema], required: true, default: [] },
    shippingAddress: { type: ShippingAddressSchema, required: true },

    paymentMethod: {
      type: String,
      enum: ["COD", "ONLINE"],
      required: true,
    },
    paymentStatus: {
      type: String,
      enum: ["PENDING", "PAID", "PARTIALLY_PAID", "FAILED"],
      required: true,
    },
    orderStatus: {
      type: String,
      enum: ["CREATED", "CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED"],
      required: true,
      default: "CREATED",
    },
    cancellationReason: {
      type: String,
      default: null,
      trim: true,
    },

    coupon: { type: CouponSchema, default: null },
    subtotal: { type: Number, required: true, min: 0 },
    discount: { type: Number, required: true, min: 0, default: 0 },
    discountAmount: { type: Number, default: 0 }, // Alias for discount, for clarity
    shipping: { type: Number, default: 0 },
    totalAmount: { type: Number, required: true, min: 0 },
    finalTotal: { type: Number, default: 0 }, // Alias for totalAmount, for clarity

    // COD Advance Payment fields
    advanceAmount: { type: Number, default: 0, min: 0 }, // Expected advance amount (e.g., 100)
    advancePaid: { type: Number, default: 0, min: 0 }, // Actual advance paid
    remainingCOD: { type: Number, default: 0, min: 0 },
    
    // COD Collection tracking (for manual admin updates)
    codCollectedAt: { type: Date, default: null }, // Timestamp when COD was collected
    codCollectedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null }, // Admin who marked as paid

    // Order number (unique identifier like SS0001, SS0002, etc.)
    orderNumber: { 
      type: String, 
      required: true, 
      unique: true, 
      index: true 
    },

    // Payment attempt ID for tracking payment attempts
    // Comes from razorpay_order_id OR razorpay_payment_id
    // Used for idempotency checks in application logic
    // CRITICAL: unique + sparse ensures uniqueness only for non-null values
    // Field should NOT exist for COD orders (only ONLINE orders have payment attempts)
    paymentAttemptId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
      required: false // Not required - only set for ONLINE payment attempts
    },

    // Razorpay payment details (for ONLINE payments and COD advance)
    // Note: razorpayOrderId is optional during creation, set after Razorpay order is created
    razorpayOrderId: {
      type: String,
      required: false, // Optional during creation, will be set after Razorpay order creation
      default: null,
      unique: true,
      sparse: true, // Allow multiple nulls, but enforce uniqueness for non-null values
      index: true
    },
    razorpayPaymentId: { 
      type: String, 
      default: null,
      unique: true,
      sparse: true, // Allow multiple nulls, but enforce uniqueness for non-null values
      index: true
    },
    razorpaySignature: { type: String, default: null },
    
    // Payment timestamp
    paidAt: { type: Date, default: null },

    // Delhivery tracking details
    delhiveryWaybill: { type: String, default: null, index: true },
    delhiveryCourierName: { type: String, default: null },
    delhiveryDeliveryStatus: { type: String, default: null },
    delhiveryTrackingUrl: { type: String, default: null },
    delhiveryStatusLocation: { type: String }, // set by admin/orders/sync-delivery
    delhiveryStatusAt: { type: Date },
    delhiverySyncedAt: { type: Date },
    delhiverySent: { type: Boolean, default: false },
    delhiveryError: { type: String, default: null },
    isShipmentCreated: { type: Boolean, default: false, index: true },
    courierResponse: { type: mongoose.Schema.Types.Mixed, default: null },
    
    // Delivery provider and status (standardized fields)
    delivery_provider: { 
      type: String, 
      enum: ["DELHIVERY", "OTHER", null], 
      default: null,
      index: true,
    },
    delivery_status: {
      type: String,
      enum: ["CREATED", "NOT_SENT", "SENT", "IN_TRANSIT", "DELIVERED", "FAILED", null],
      default: null,
    },
    
    // Legacy Delhivery fields (for backward compatibility)
    delhiveryAWB: { type: String, default: null },
    delhiveryTrackingId: { type: String, default: null },
    delhiveryPartner: { type: String, default: null },

    // Legacy fields for backward compatibility with existing admin UI
    customer: {
      email: String,
      firstName: String,
      lastName: String,
      phone: String,
    },
    shippingAddressLegacy: {
      address: String,
      apt: String,
      city: String,
      state: String,
      pin: String,
      country: String,
    },
    payment: {
      method: {
        type: String,
        enum: ["not_selected", "COD", "Razorpay"],
        default: "not_selected",
      },
      status: {
        type: String,
        enum: ["not_selected", "pending", "paid"],
        default: "not_selected",
      },
      razorpayPaymentId: String,
    },
    legacyOrderStatus: {
      type: String,
      default: "created",
    },

    // Exchange-related fields (replaced return system)
    deliveredAt: { type: Date, default: null },
    exchangeRequested: { type: Boolean, default: false },
    exchangeRequestedAt: { type: Date, default: null },
    exchangeStatus: {
      type: String,
      enum: ["REQUESTED", "APPROVED", "REJECTED", "COMPLETED", null],
      default: null,
    },
    exchangeReason: { type: String, default: null, trim: true },
    exchangeType: {
      type: String,
      enum: ["SIZE", "COLOR", "DEFECT", "WRONG_ITEM", null],
      default: null,
    },
    exchangeVideo: {
      url: { type: String, default: null },
      uploadedAt: { type: Date, default: null },
    },
    exchangeApprovedAt: { type: Date, default: null },
    exchangeCompletedAt: { type: Date, default: null },

    // Return-related fields
    returnRequested: { type: Boolean, default: false },
    returnRequestedAt: { type: Date, default: null },
    returnStatus: {
      type: String,
      enum: ["REQUESTED", "APPROVED", "PICKUP_SCHEDULED", "COMPLETED", "REJECTED", null],
      default: null,
    },
    returnReason: { type: String, default: null, trim: true },
    returnVideoUrl: { type: String, default: null },
    returnApprovedAt: { type: Date, default: null },
    refundStatus: {
      type: String,
      enum: ["PENDING", "PROCESSING", "COMPLETED", "FAILED", null],
      default: null,
    },

    // Customer personal message/wishes
    orderMessage: {
      type: String,
      default: null,
      trim: true,
      maxlength: 250,
    },

    // Order source tracking
    orderSource: {
      type: String,
      enum: ["WEBSITE", "ADMIN", null],
      default: null,
      index: true,
    },

    // Cashback. No defaults on purpose: older orders stay exactly as they are.
    cashbackEarn: { type: CashbackEarnSchema },
    cashbackUsed: { type: CashbackUsedSchema },
    cashbackShortfall: { type: Number, min: 0 }, // discount given for cashback that was already spent elsewhere

    // Stock, see lib/orderStock.js. No default: older orders must not reduce stock now.
    stockStatus: { type: String, enum: ["PENDING", "REDUCED", "SHORT"] },
    stockShort: { type: [String], default: undefined }, // sold out while the customer was paying

    // SoulBadges. No defaults, for the same reason.
    earnsSoulBadge: { type: Boolean }, // the prices matched the database when it was placed
    freeProduct: { type: FreeProductSchema },

    // WhatsApp and email confirmation. No default: older orders must not get a message now.
    // select: false keeps it out of the customer's order list.
    confirmationNotice: { type: ConfirmationNoticeSchema, select: false },

    // No default: older orders must not be shipped automatically now.
    shipmentNotice: { type: ShipmentNoticeSchema, select: false },

    // Soft delete fields
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
  },
  { timestamps: true }
);

export default mongoose.models.Order || mongoose.model("Order", OrderSchema, "orders");
