# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Working rules

These rules come from the project owner and apply to every change.

1. Understand the existing code before modifying it. Read the route, its callers in the UI, and the related `lib/` helpers.
2. Never remove existing functionality without permission. This includes routes that look unused (see "Legacy / unused code" below).
3. Avoid unnecessary code changes. Keep diffs scoped to the request, with no drive-by refactors or reformatting.
4. Reuse existing functions wherever possible: `connectDB`, `requireAdminAuth`, `getAuthUserFromCookies`, `stockManager`, `getNextOrderNumber`, `markOrderAsPaid`/`markOrderAdvancePaid`, `showToast` and `GlobalModal`.
5. Follow modular programming. Put shared server logic in `app/lib/`, not copied into routes.
6. Write clean, readable JavaScript (and Python, where it exists).
7. Explain the root cause before fixing a bug.
8. Always verify changes after implementing them. At minimum run `npm run build`, and exercise the affected flow in `npm run dev` where possible.
9. Never assume missing requirements. Ask.
10. Ask before making major architectural changes.

## Overview

SoulSeam is a fashion e-commerce site (soulseamofficial.com). It is a single Next.js 16 App Router app (React 19, Tailwind v4, deployed on Vercel as serverless functions) that contains the storefront, the admin panel and all backend API routes. Data lives in MongoDB through Mongoose, payments go through Razorpay, and media is stored on Cloudinary. The code is mostly JavaScript (`.js`/`.jsx`). TypeScript is configured but barely used. There is no state-management library.

## Commands

```bash
npm run dev      # dev server on :3000 (script uses Windows `set` syntax to disable Turbopack)
npm run build    # production build; the main way to catch errors
npm run lint     # eslint (flat config: next core-web-vitals + typescript)
npx eslint app/api/checkout/route.js   # lint a single file
```

There is no test suite. One-off MongoDB maintenance and migration scripts live in `scripts/` and run with `node scripts/<name>.mjs`, which needs `MONGODB_URI` set in the environment.

## Architecture

### Layout and conventions
- Everything lives under `app/`. Shared server code is in `app/lib/`, Mongoose models in `app/models/`, and shared UI in `app/components/`.
- Imports use `@/app/...`, which `tsconfig.json` maps to the repo root (`@/*` → `./*`). `jsconfig.json` has a conflicting `@/*` → `app/*` mapping. Follow the `@/app/...` convention. Some older files use relative imports instead.
- **API routes** (`app/api/**/route.js`) export HTTP-method functions and follow one pattern:
  1. `await connectDB()`
  2. the auth check
  3. the Mongoose query
  4. `NextResponse.json(...)`

  Dynamic params are awaited: `const { orderId } = await params`. Response shapes vary (`{ success, error }`, `{ message }`, `{ error }`). Before changing a shape, check what the calling page reads.
- **Pages** are almost all `"use client"` components that fetch `/api/*` in `useEffect`. Admin fetches pass `credentials: "include"`. Styling is Tailwind classes. Notifications use `showToast(message, type)` from `components/Toast.jsx`, and dialogs use `components/GlobalModal.jsx`. `POPUP_SCENARIOS.md` tracks planned and implemented popups by page.
- Several pages are very large single components, notably `app/checkout/page.jsx` (~4k lines) and `app/SoulSeamEcommerce.jsx`. Edit them surgically.

### Database
- `lib/db.js` `connectDB()` caches one connection on `global.mongoose` for serverless use. `MONGODB_URI` must name the `soulseam` database, or the function throws.
- **`autoIndex: false`**: Mongoose does not build schema indexes. Index changes need an explicit script (see `scripts/*index*.mjs`).
- Models register with `mongoose.models.X || mongoose.model(...)`. Two model filenames are lowercase: `models/product.js` and `models/coupon.js`.
- `findByIdAndUpdate` and `updateOne` skip schema validators by default. Pass `runValidators: true` when you write enum fields.

| Model | Key points |
|---|---|
| `Order` | `paymentMethod` COD/ONLINE · `paymentStatus` PENDING/PAID/PARTIALLY_PAID/FAILED · `orderStatus` CREATED/CONFIRMED/SHIPPED/DELIVERED/CANCELLED · Razorpay ids, `paymentAttemptId` · `advancePaid`/`remainingCOD` · delivery fields · return and exchange sub-states · soft delete |
| `product` | `sizes[{ size: S/M/L/XL, stock }]` + `totalStock` (recalculated in pre-save only) · `isActive` |
| `User` | email or phone (at least one) · bcrypt `passwordHash` (`select: false`) · embedded `addresses[]` · `orderCount`, `firstOrderCouponUsed` · soft delete |
| `GuestUser` | `guestSessionId` + contact and shipping snapshot (collection `guest_users`) |
| `coupon` | `percentage`/`flat` · `minOrderAmount`, `maxDiscount`, `expiryDate` · `isFirstOrderCoupon`, `requiresLogin` |
| `OTP` | hashed OTP, TTL on `expiresAt`, at most 3 attempts, resend cooldown via `lastSentAt` |
| `Counter` | atomic sequence behind order numbers `SS0001`… (`lib/getNextOrderNumber.js`, never derived from counts) |
| `Settings` | singleton via `Settings.getSettings()`: `codAdvanceEnabled`, `codAdvanceAmount` |
| `OrphanPayment` | Razorpay payments that could not be matched to an order |
| `Review`, `Reel`, `Admin` | Reviews are unique per product + email. Reels also feed `/blogs`. |

### Auth (two separate systems)
- **Customers**: the `user_token` cookie holds a JWT signed with `JWT_SECRET` (10-year expiry). Use `lib/auth.js`: `getAuthUserFromCookies()`, `signUserToken()` and `setUserAuthCookie()`. Guests verify an OTP over WhatsApp or email and check out as `GuestUser`. An order carries either `userId` or `guestUserId`.
- **Admin**: the `admin_token` cookie holds a JWT with `adminId`, signed with `JWT_SECRET` for 7 days (`lib/adminToken.js`). An admin `_id` is not a login. `proxy.js` (Next 16's replacement for middleware) guards only the `/admin/*` UI pages (signature check, no database), so **every `app/api/admin/*` route must call `requireAdminAuth(req)`** from `lib/adminAuth.js` itself. The admin panel layout also checks auth client-side by calling `/api/admin/stats`.

### Orders, payments and stock
The checkout page has three paths:
1. **Online prepaid**: `POST /api/orders/create` creates the order and a Razorpay order, with idempotency through `paymentAttemptId`. **Only the Razorpay webhook** (`api/webhooks/razorpay`) marks the order paid. `api/orders/[orderId]/verify-payment` only checks the signature and deliberately writes nothing. The webhook cannot reach `localhost`, so online orders placed in local dev stay `PENDING` unless the webhook is tunneled.
2. **COD with advance** (when `Settings.codAdvanceEnabled`): `POST /api/orders/create-cod-advance` takes the advance payment through Razorpay, then `markOrderAdvancePaid` runs.
3. **COD without advance**: `POST /api/checkout` (or `/api/checkout/guest`) creates the order directly inside a Mongo transaction.

- `lib/razorpay.js` (`markOrderAsPaid`, `markOrderAdvancePaid`) is the single source of truth for payment state transitions. Both the client verify call and the webhook use it, so it must stay idempotent. It also checks that the paid amount equals `order.totalAmount`. Unmatched payments go to `OrphanPayment`, which `api/admin/reconcile-orphan-payments` and `cleanup-payment-timeouts` handle.
- **Shipments** (`lib/shipments.js`): call `autoCreateShipment(orderId)` where an order is confirmed, after stock/cashback/badges. It ships **prepaid** orders (ONLINE + PAID + CONFIRMED) once, after the response; COD is always the admin's choice. Orders with a stock, cashback, free product or price problem are HELD with a reason. Never retried automatically. State is in `order.shipmentNotice` (`select: false`). The bell in the admin panel (`components/AdminShipmentBell.jsx`, `api/admin/shipments`) lists today's shipments and the held or failed ones.
- **Delivery status**: `api/admin/orders/sync-delivery` copies the Delhivery status onto orders when the admin orders page opens (at most once per 10 minutes per order) or on "Refresh Status". There is no cron. It moves orders forward to SHIPPED/DELIVERED only; returned parcels are shown but the admin sets the order status. `lib/shippingRules.js` decides which orders may ship.
- **Order confirmation messages** (`lib/notifications/orderConfirmation.js`): WhatsApp + email, once per order, when it first becomes CONFIRMED. Call `notifyOrderConfirmed(orderId)` where an order is confirmed; it never throws and sends after the response. Status per channel is in `order.confirmationNotice` (`select: false`). No cron: waiting retries run with the next order or the admin orders page. An unclear result (`UNKNOWN`) is never resent automatically.
- **Customers per year** (`lib/yearlyCustomers.js`): collections `2027_users`, `2028_users`, … hold one document per customer with a confirmed order that year (India time, by order date). It is a copy worked out from the orders, so never edit it by hand; `users` stays the real customer record. Call `recordYearlyCustomer(orderId)` where an order is confirmed or cancelled. Opening a year in the admin refreshes that whole year. Years before 2027 are only read from the orders.
- **Track Your Order** (`components/TrackOrderModal.jsx`): `api/orders/track` needs the Order ID **and** the phone on the order, because order numbers are easy to guess. It returns status only. The profile page passes its order straight to the same window.
- **Pay Now** (`api/orders/[orderId]/pay`) pays a COD order in full. The webhook tells it apart from the advance by the amount.
- Per-size stock changes go through `lib/stockManager.js`, which uses conditional atomic `$inc` updates so stock never goes negative. Do not write `sizes.stock` directly.
- **Delivered** is set by `admin/orders/[orderId]/status`, `sync-delivery` and admin order creation. Each must call `rewardDeliveredOrder(orderId)` (`lib/deliveryRewards.js`), which gives the SoulBadge and the first-time cashback.
- **First-time cashback** (`lib/cashback.js`, amounts in `cashbackRules.js`): once per customer, for the first delivered order with a T-shirt (₹200) or shirt (₹250); the highest amount, never multiplied. 1 eligible piece goes to the wallet, 2+ let the customer choose wallet or coupon. The permanent mark is `User.cashbackClaimedOrderId`; `2027_users` only holds a copy. Spending cashback is still settled when an order is confirmed.
- **SoulBadges** (`lib/soulBadges.js`, rules in `soulBadgeRules.js`): 1 delivered order = 1 badge (deliveries from 1 Jan 2027), 5 badges = 1 free product, picked from products with `isFreeReward` (set in admin/products). The free product joins `order.items` at ₹0 only when its reward is redeemed. Badges, cashback (`lib/cashback.js`) and stock are all settled at the same places; keep those calls together.
- **Manual wallet and badge changes** (`lib/adminRewards.js`, `api/admin/rewards/*`, pages `/admin/rewards/*`): `adjustWallet()` and `adjustBadges()` are the only way for an admin to change them. Each needs a reason and a request id (`ADMIN:<uuid>` in `wallet_transactions`, `BADGE:<uuid>` in `soulbadge_adjustments`), so a repeated request is done once. History models use the `appendOnly` plugin: never update or delete entries. They never touch first-time cashback.
- `normalizeItems()` is copied into `checkout`, `orders/create` and `orders/create-cod-advance`. Keep the copies in sync.
- Coupons: `api/coupons/apply` validates a code (active, expiry, minimum amount, first-order eligibility) and returns the discount. `api/coupons/eligible` lists the coupons that apply. The order-creation routes **do not** re-validate coupons or prices. They store `subtotal`/`discount`/`total` as sent by the client.

### Integrations

| Service | Where | Env vars |
|---|---|---|
| Razorpay | `lib/razorpay.js`, order and payment routes, `webhooks/razorpay`; script loaded in `app/layout.jsx` | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_WEBHOOK_SECRET` |
| WhatsApp Cloud API (Meta Graph v19) | `lib/notifications/whatsapp.js` (order confirmation, approved template only); `api/auth/whatsapp/send-otp`; in development without credentials the OTP is logged and shown in the UI | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_ORDER_TEMPLATE`, `WHATSAPP_TEMPLATE_LANG` |
| Email OTP | `lib/email.js`: Resend, then SendGrid, then SMTP, falling back to a console log in development | `RESEND_*`, `SENDGRID_*`, `SMTP_*` |
| Cloudinary | product, reel and review images; return and exchange videos (`lib/cloudinary.js`) | `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| Delhivery | `lib/shipments.js`: automatic for prepaid orders, `api/admin/orders/[orderId]/create-shipment` for COD | `DELHIVERY_TOKEN`, `DELHIVERY_BASE_URL`, `DELHIVERY_WAREHOUSE_NAME` (read in `lib/delhivery.js`) |
| Order confirmation email | `lib/notifications/email.js` (Gmail SMTP with an app password) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, optional `EMAIL_FROM`, `SITE_URL` (tracking link) |
| MSG91 SMS, Firebase email auth | `api/auth/phone/*`, `api/auth/email/*` | `MSG91_*`, `NEXT_PUBLIC_FIREBASE_*` |

## Fix plan (prioritized, verified Dec 2026)
Work top to bottom, **one item at a time**. For each item: explain the root cause, show the change, get the owner's approval, apply it, then verify (working rules 7–10). Mark items `[x]` when done. Items marked ⚠ need an owner decision before work starts.

> **Local `.env.local` uses LIVE Razorpay keys (`rzp_live_`) and the LIVE database.** Never place test orders or payments locally until P3 is done.

### Phase 0: Configuration only, no code (owner does these)
- [ ] **P1 · Rotate leaked secrets.** `MSG91_AUTH_KEY` and `ADMIN_ENTRY_KEY` still equal the values leaked in git history (commit `3125268` removed `.env copy`, which is still in history on `origin/main`). Rotate both in `.env.local` and Vercel. The other leaked secrets were replaced, but the old ones may still be live: the old MongoDB **user**, the old Razorpay live key, and the old Cloudinary account (it still hosts the live reel and review media, so give it a new secret and do **not** delete it). Production uses the same values as `.env.local` (confirmed by the owner).
  - **Progress (paused Dec 2026):** step 1 ✅ (production = `.env.local`) · **next: step 2**, delete the old MongoDB Atlas database user · then: 3 Razorpay old key · 4 MSG91 new key · 5 new `ADMIN_ENTRY_KEY` · 6 old Cloudinary account new secret · 7 verify the site.
- [ ] **P2 · WhatsApp env names.** The code reads `WHATSAPP_PHONE_NUMBER_ID`/`WHATSAPP_ACCESS_TOKEN` (`api/auth/whatsapp/send-otp/route.js:113-114`). `.env.local` has `PHONE_NUMBER_ID`/`WHATSAPP_TOKEN`. Rename them locally, and check the names in Vercel.
- [ ] **P3 · Safe test environment.** Use Razorpay **test** keys (`rzp_test_`) and a separate dev database locally, plus a tunnel (e.g. ngrok) so the Razorpay webhook can reach localhost. This is a prerequisite for verifying P6–P8.

### Phase 1: Security, small code changes
- [x] **P4 · Lock admin creation.** `api/admin/register` let anyone create an admin. Fixed: it now calls `requireAdminAuth` first, so only a logged-in admin can add admins. Verified locally: no cookie or a fake cookie gets 401, and the admin count is unchanged. **Not yet committed or deployed.** (`api/admin/bootstrap` is already safe: it refuses once any admin exists.)
- [ ] **P5 · ⚠ Unauthenticated legacy order routes.** `api/orders/update` lets anyone holding an order id overwrite payment fields, and `POST api/orders` creates arbitrary orders. No UI uses either. Owner decision: remove them, or guard them with `requireAdminAuth`.

### Phase 2: Money and inventory (needs P3 to verify)
- [ ] **P6 · Server-side pricing.** `orders/create` (`:192-194`, Razorpay amount `:436`), `create-cod-advance` and `checkout` (`:254-256`, item price `:57`) trust client prices, discounts and totals. Add one shared helper in `app/lib/` that loads Product prices, re-validates the coupon (reusing the `coupons/apply` rules) and recomputes the totals, then call it from all three routes.
- [x] **P7 · Stock for online and COD-advance orders.** Fixed: `lib/orderStock.js` reduces stock when an order is confirmed or paid (`stockStatus` on the order), including admin orders. Sold-out items are refused before payment. Cancelling an order that has not shipped puts its stock back (`cancelUnshippedOrder`); returned or shipped orders do **not**, the admin checks the item first.
- [ ] **P8 · First-order coupon usage.** `orderCount`/`firstOrderCouponUsed` are only updated in `checkout/route.js:692-710`. Add the same update in `lib/razorpay.js`, in the same place as P7.

### Phase 3: Restore broken features (both deleted in commit `590faeb`)
- [x] **P9 · Delhivery shipments.** Fixed: new `app/lib/delhivery.js`, and the admin button now calls `api/admin/orders/[orderId]/create-shipment`. The courier collects only `remainingCOD`, and Delhivery receives the `SS0001` order number. Tested against a fake Delhivery only; confirm with one real shipment.
- [x] **P10 · Pincode check.** Fixed: `api/delivery/check` is back and uses `lib/delhivery.js`. The lookup was verified against the real Delhivery API.

### Phase 4: Hardening (architectural; ask first)
- [x] **P11 · Signed admin session.** Fixed: the cookie is now a signed token. Before, it was the raw Admin `_id`, which also reached COD customers through `api/users/orders`. All admins log in once again after the deploy. **Not yet deployed.**
- [ ] **P12 · ⚠ `RTO_RETURNED` status.** `admin/orders/[orderId]/status/route.js:37` allows it, but the `Order.orderStatus` enum does not. Owner decision: add it to the enum, or remove it from the route.

### Phase 5: Code quality
- [ ] **P13 · ESLint errors (4).** `react-hooks/set-state-in-effect` in `components/SocialProof.jsx:20,105` and `product/[id]/page.jsx:488`, and `preserve-manual-memoization` at `product/[id]/page.jsx:507`. These cause extra re-renders, not crashes. The 126 warnings (mostly unused vars and `<img>`) are optional.
- [ ] **P14 · Dev script.** `set NEXT_DISABLE_TURBOPACK=1` has no effect in Next 16 (Turbopack still runs). If Turbopack crashes again, first delete `.next` (a stale copied `.next` caused the Dec 2026 crash). Switching to `next dev --webpack` is the owner's call.

## Legacy / unused code
No UI code calls these routes. Do not build on them, and do not delete them without permission:
- `api/orders` (POST), `api/orders/update`, `api/payment/verify`, `api/payments/create-order`, `api/razorpay`, `api/razorpay/verify`
- `api/coupons/active`, `api/coupons/first-order`, `api/auth/phone/*`, `api/auth/email/{login,register,send-verification}`
- `api/blogs`, `api/admin/users`, `api/admin/guest-users`

The stray file `app/admin/(panel)/products/Untitled` is not part of the app.
