# SoulSeam – Drop 2 Changes

- **Date:** 2 January 2027
- **Branch:** `drop_2_changes`, changes since commit `7d76af9`
- **Size:** 40 changed files and 44 new files, plus this document
- **Status:** committed to `drop_2_changes`, not merged into `main`, not live

The live site still works the old way until this is merged into `main`.

## Contents

1. [Animations and hanging collection](#1-animations-and-hanging-collection)
2. [Track Your Order](#2-track-your-order)
3. [Order confirmation by WhatsApp and email](#3-order-confirmation-by-whatsapp-and-email)
4. [Customers by year](#4-customers-by-year)
5. [Automatic shipments and admin bell](#5-automatic-shipments-and-admin-bell)
6. [SoulBadges and first-time cashback](#6-soulbadges-and-first-time-cashback)
7. [Customer rewards management (admin)](#7-customer-rewards-management-admin)
8. [Security fix: admin login](#8-security-fix-admin-login)
9. [Database changes](#9-database-changes)
10. [New packages](#10-new-packages)
11. [Test results](#11-test-results)
12. [To do before and after going live](#12-to-do-before-and-after-going-live)
13. [Known limits](#13-known-limits)

---

## 1. Animations and hanging collection

**What changed**
- The home page has a new showcase: clothes hanging on a rail.
  - Mouse: hold it left or right of the middle and the rail moves.
  - Phone: swipe sideways. Scrolling the page up and down still works normally.
  - Clicking the piece in front opens its product page.
- New products added in the admin panel appear in the showcase automatically, as long as they have a photo. It shows up to 12 pieces.
- Headings, product cards and photos on the home page, and headings and cards on the collection page, appear with a soft animation while scrolling.
- The product page has a short opening animation.
- Visitors who turned on "reduce motion" on their device see a normal page without these animations.
- Product cards are no longer rebuilt on every scroll, so scrolling needs less work.

**Files**

| File | Change |
|---|---|
| `app/components/motion/CollectionShowcase.jsx` | New: the hanging rail |
| `app/components/motion/showcaseLooks.js` | New: which photos the rail shows |
| `app/components/motion/Reveal.jsx`, `SplitHeading.jsx`, `ImageReveal.jsx` | New: scroll animations |
| `app/components/motion/useMotion.js`, `motion.css` | New: shared animation code and styles |
| `app/SoulSeamEcommerce.jsx` | Home page uses the animations |
| `app/ExploreCollection.jsx` | Collection page uses the animations |
| `app/product/[id]/page.jsx` | Opening animation |

---

## 2. Track Your Order

**What changed**
- The Track Your Order window has a new black and gold design.
- Before, it only opened the Delhivery website. Now the customer enters the **Order ID and phone number** and sees the status: Placed, Confirmed, Shipped, Delivered.
- "Track Order" on the profile page opens the same window for that order.

**Safety**
- The phone number must match the order, because order numbers are easy to guess.
- A wrong phone and an unknown order give the same answer.
- The address, phone number and price are never shown.

**Files**

| File | Change |
|---|---|
| `app/components/TrackOrderModal.jsx` | New design and order check |
| `app/components/trackOrder.css` | New: styles |
| `app/api/orders/track/route.js` | New: finds the order status |
| `app/profile/page.jsx` | "Track Order" opens the window |

---

## 3. Order confirmation by WhatsApp and email

**What changed**
- When an order is confirmed, the customer gets one WhatsApp message and one email.
- They contain the name, order number, date, amount and a tracking link. The email also lists the products and any amount to pay on delivery.
- Each message is sent once. If WhatsApp or email is down for a moment, it is tried again, up to 5 times.
- If it is not clear whether a message arrived, it is not repeated automatically.
- The admin order card shows whether each message was sent, with a button to send it again if it was not.
- A message problem never stops an order or a payment.
- Orders from before this change get no message.
- Login code emails can now also be sent through Gmail (SMTP). Before, that option did not work.

**Files**

| File | Change |
|---|---|
| `app/lib/notifications/orderConfirmation.js` | New: sends once, tries again, saves the result |
| `app/lib/notifications/whatsapp.js` | New: WhatsApp sending |
| `app/lib/notifications/email.js` | New: Gmail (SMTP) sending |
| `app/lib/notifications/orderConfirmationEmail.js` | New: email design |
| `app/lib/notifications/sendError.js` | New: reasons a message was not sent |
| `app/lib/runAfterResponse.js` | New: does slow work after the customer has an answer |
| `app/api/admin/orders/notifications/route.js` | New: "send again" for the admin |
| `app/components/OrderNoticeStatus.jsx` | New: message status on the order card |
| `app/lib/email.js` | Login code emails through Gmail |
| `app/admin/(panel)/orders/page.jsx`, `app/api/admin/orders/route.js` | Show the message status |

---

## 4. Customers by year

**What changed**
- From 2027, each year has its own customer list in the database: `2027_users`, then `2028_users`, and so on.
- A customer is added when they have a confirmed order in that year (India time).
- If all their orders of that year are cancelled, they leave the list.
- **Dashboard:** a new "Year wise" section shows customers, orders and order value for each year. Clicking a year opens its customers.
- **Customers page:** a new "Ordered in" filter. Older years such as 2026 also work.
- The yearly list is an extra copy. The main `users` list is still the real customer record.

**Files**

| File | Change |
|---|---|
| `app/lib/yearlyCustomers.js` | New: builds and updates the yearly lists |
| `app/api/admin/stats/yearly/route.js` | New: totals per year |
| `app/api/admin/customers/route.js` | Year filter |
| `app/admin/(panel)/dashboard/page.jsx` | "Year wise" section |
| `app/admin/(panel)/customers/page.jsx` | "Ordered in" filter |

---

## 5. Automatic shipments and admin bell

**What changed**
- **Prepaid orders:** the Delhivery shipment is created automatically, once, when the order is confirmed.
- **COD orders:** nothing is automatic. The admin decides with "Create Shipment".
- **Bell in the admin panel:** shows today's shipments and the orders that need attention. New items are highlighted until the admin has seen them. It updates every minute.
- Cancelling an order that already has a shipment now reminds the admin to cancel it in Delhivery too.

**When a prepaid order is held for the admin**
- The product sold out while the customer was paying, or the stock could not be updated.
- The free SoulBadge product was not confirmed.
- The cashback was already used on another order.
- The amount paid does not match the product prices or the coupon.

If Delhivery refuses a shipment, it is not tried again automatically. The bell shows the reason and the admin can try again.

**Files**

| File | Change |
|---|---|
| `app/lib/shipments.js` | New: creates, holds and lists shipments |
| `app/api/admin/shipments/route.js` | New: data for the bell |
| `app/components/AdminShipmentBell.jsx` | New: the bell |
| `app/admin/(panel)/layout.jsx` | Shows the bell on every admin page |
| `app/api/admin/orders/[orderId]/create-shipment/route.js` | Uses the same shared code |
| `app/admin/(panel)/orders/page.jsx` | The bell can open one order directly |

---

## 6. SoulBadges and first-time cashback

**Before and after**

| | Before (live now) | After |
|---|---|---|
| When rewards are given | When the order is fully paid | When the order is **delivered** |
| Cashback | On every order with a T-shirt or shirt | **Once per customer**, on the first delivered order with a T-shirt or shirt |
| Cashback for 2 or more pieces | Always ₹250 | The highest amount in the order |
| SoulBadge | 1 per fully paid order | 1 per delivered order, from 1 January 2027 |

**Cashback amounts**

| First delivered order | Cashback | How it is given |
|---|---|---|
| 1 T-shirt | ₹200 | Wallet, automatic |
| 1 shirt | ₹250 | Wallet, automatic |
| 2 or more T-shirts | ₹200 | Popup: Add to Wallet / Use Now |
| T-shirt + shirt | ₹250 | Popup: Add to Wallet / Use Now |
| 2 or more shirts | ₹250 | Popup: Add to Wallet / Use Now |

"Use Now" gives a coupon that only this customer can use, once.

**Other rules**
- 5 SoulBadges = 1 free product.
- Other products earn a badge but no cashback, and do not use up the cashback offer.
- If the first order is cancelled, the customer can still earn the cashback later. The exception is when they already spent it.
- If an order is returned, its badge and cashback are taken back. The customer cannot earn first-time cashback again.
- Customers who had a T-shirt or shirt delivered before 2027, or already received cashback, do not get first-time cashback.
- Cashback and badges that were already given stay.
- Guests earn nothing, because they have no account.
- The server works out all amounts. Amounts sent by the browser are ignored.

**Screens**
- My Wallet shows the cashback status: Available, On its way, Claimed or Not eligible.
- The popups no longer appear right after payment. They appear on the home and profile pages after delivery.
- Product and checkout texts now say "first order" and "after delivery".

**Files**

| File | Change |
|---|---|
| `app/lib/deliveryRewards.js` | New: gives the rewards when an order is delivered |
| `app/lib/cashback.js`, `cashbackRules.js` | New cashback rules |
| `app/lib/soulBadges.js` | Badge on delivery |
| `app/api/admin/orders/sync-delivery/route.js` | Gives rewards when Delhivery reports "Delivered" |
| `app/api/wallet/quote/route.js` | Promises cashback only to customers who can still earn it |
| `app/checkout/page.jsx` | Old after-payment popups removed |
| `app/components/CashbackPopup.jsx`, `SoulBadgePopup.jsx`, `CheckoutCashback.jsx`, `MySoulBadges.jsx` | Texts and small clean-up |
| `app/components/MyWallet.jsx` | First-time cashback status |
| `app/product/[id]/page.jsx` | "…cashback on your first order!" |
| `app/api/admin/orders/[orderId]/mark-cod-paid/route.js` | Comment only |

### Files shared by sections 3 to 6

These are the places where an order is confirmed, delivered or cancelled:

| File | When it runs |
|---|---|
| `app/lib/razorpay.js` | A payment arrives |
| `app/api/checkout/route.js` | COD without advance, and free product orders |
| `app/api/admin/orders/create/route.js` | The admin creates an order |
| `app/api/admin/orders/[orderId]/status/route.js` | The admin changes the order status |

`CLAUDE.md` (project notes) is updated for all sections.

---

## 7. Customer rewards management (admin)

**What changed**
- New menu group in the admin panel: **Wallet Management**, **SoulBadge Management** and **Reward History**.
- **Wallet:** search customers by name, email or customer ID, filter by balance, add money, deduct money or correct a balance.
- **SoulBadges:** search customers, add badges, remove badges or correct the count. Also shows available and used free products.
- **Dashboard:** a separate "Customer Rewards" tab with total wallet balance, customers with a balance, total badges, customers with a free product, and the latest manual changes.
- Every manual change needs a reason and a confirmation.
- The customer sees the new balance or badge count when they open or return to the page, or within 30 seconds if it is already open. They see "Added by SoulSeam", not the reason or the admin.

**What is saved for every change**
- Customer, value before, change, value after, type, reason, admin, date and time, and a unique reference.
- The app can only add history entries. It cannot change or delete them.

**Rules**
- A balance or badge count can never go below 0.
- The same request sent twice is done once. Changes made at the same moment are all counted.
- Manual money is not cashback: it does not use up first-time cashback and shows no cashback popup.
- Adding, removing and adding badges again never gives a second free product for the same 5 badges.
- Limits for one change, to catch typing mistakes: ₹1,00,000 or 100 badges.

**Files**

| File | Change |
|---|---|
| `app/lib/adminRewards.js` | New: all changes, lists, totals and history |
| `app/lib/adminRoute.js` | New: admin check shared by the new routes |
| `app/lib/appendOnly.js` | New: history entries cannot be changed or deleted |
| `app/models/SoulBadgeAdjustment.js` | New: log of manual badge changes |
| `app/models/WalletTransaction.js`, `SoulBadge.js` | New types and fields for manual changes |
| `app/api/admin/rewards/` (6 `route.js` files) | New: admin APIs |
| `app/components/adminRewards/` (`RewardCustomers.jsx`, `RewardCustomerDetails.jsx`, `AdjustForm.jsx`, `RewardHistory.jsx`, `RewardsOverview.jsx`, `shared.jsx`) | New: admin screens |
| `app/admin/(panel)/rewards/` (3 `page.jsx` files) | New: the three pages |
| `app/admin/(panel)/layout.jsx`, `dashboard/page.jsx` | Menu group and dashboard section |
| `app/components/useFreshData.js` | New: keeps the customer's wallet and badges up to date |
| `app/components/MyWallet.jsx`, `MySoulBadges.jsx` | Show manual changes, refresh by themselves |
| `app/lib/cashback.js`, `soulBadges.js` | Hide admin details from the customer; share the reward count |

---

## 8. Security fix: admin login

- **Problem (live now):** when a COD order is marked as paid, the admin's ID was sent to that customer with their order list. This ID works as an admin login.
- **Fix 1:** the ID is no longer sent to customers.
- **Fix 2:** the admin login now uses a signed token, valid for 7 days. An admin ID alone no longer opens anything, so an ID that was already sent is useless once this is live.
- **After the deploy:** every admin has to log in once again, with the same email and password.

**Files**

| File | Change |
|---|---|
| `app/lib/adminToken.js` | New: creates and checks the token |
| `app/api/admin/login/route.js`, `app/lib/adminAuth.js` | Use the token |
| `proxy.js` | An old or expired login goes to the login page |
| `app/admin/(panel)/layout.jsx` | Clears a login that no longer works |
| `app/api/users/orders/route.js` | Admin IDs are not sent to customers |

---

## 9. Database changes

No existing data is deleted, and no migration script is needed. The new fields are in `app/models/Order.js` and `app/models/User.js`.

| Where | New | Used for |
|---|---|---|
| Order | `confirmationNotice` | Status of the WhatsApp and email messages |
| Order | `shipmentNotice` | Shipment status for the bell |
| User | `cashbackClaimedOrderId`, `cashbackClaimedAt` | Permanent mark: first-time cashback was given |
| New collection | `2027_users` (one more each year) | Customers by year |
| Wallet transaction | `balanceBefore`, `note`, `adminId`, `adminName` | Manual wallet changes |
| SoulBadge | `addedByAdmin`, `removedByAdmin` | Manual badge changes |
| New collection | `soulbadge_adjustments` | Log of manual badge changes |

---

## 10. New packages

In `package.json` and `package-lock.json`.

| Package | Used for |
|---|---|
| `gsap` | Animations |
| `nodemailer` | Sending email through Gmail |

---

## 11. Test results

The production build works. All checks were run on a temporary database with fake payment, courier and message services. No live data was used.

| Tests | Passed | Failed |
|---|---|---|
| Customer rewards management and admin login | 139 | 0 |
| Cashback and badge rules | 55 | 0 |
| Shop, checkout, payment, coupons, stock | 279 | 0 |
| WhatsApp and email messages | 43 | 0 |
| Customers by year | 38 | 0 |
| Shipments and bell | 40 | 0 |
| Track Your Order | 135 | 0 |
| Animations | 105 | 0 |
| **Total** | **834** | **0** |

Real WhatsApp messages, real emails and real Delhivery shipments have **not** been tested yet.

---

## 12. To do before and after going live

**Before: settings in Vercel** (never put the values in the code or in Git)

| Setting | For |
|---|---|
| `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` | WhatsApp. The names must be exactly these |
| `WHATSAPP_ORDER_TEMPLATE` | Name of the message template approved by Meta |
| `WHATSAPP_TEMPLATE_LANG` | Template language, only if it is not `en` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Gmail. `SMTP_PASS` is a Gmail App Password |
| `DELHIVERY_TOKEN`, `DELHIVERY_WAREHOUSE_NAME` | Shipments. Check that they are correct |

Without the WhatsApp or Gmail settings, orders still work, but that message is not sent.

**Important:** automatic shipments start as soon as this is live. Every prepaid order that is confirmed will create a real Delhivery shipment.

**After: one small real order**
- [ ] The WhatsApp message and the email arrive.
- [ ] The shipment appears in Delhivery and in the admin bell.
- [ ] Track Your Order shows the right status.
- [ ] After delivery, the badge and the cashback arrive.

---

## 13. Known limits

- "Delivered" from Delhivery is only noticed when an admin opens the Orders page, or sets the status. Rewards arrive at that moment.
- One person with two accounts could get first-time cashback twice.
- Older problem, not fixed: if two people order the same product at the same moment, one can get an error and must try again. Best fixed before a big sale.
- Older problem, not fixed: the admin panel is cramped on a phone.
