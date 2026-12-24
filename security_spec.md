# GetServe / LahoreTask Firestore Security Specification

## 1. Data Invariants
### Core Service Folders (Solar Service, Mobile Car Wash, City Courier)
- Every `users/{userId}` document belongs exclusively to the authenticated user whose `request.auth.uid == userId` and cannot be listed or read by any other user.
- Every `bookings/{bookingId}` document belongs exclusively to `userId == request.auth.uid` (plus authorized Admins and active Workers).
- Bookings can only be created in status `'Upcoming'` with server-verified `request.time` timestamps (`createdAt == request.time`, `updatedAt == request.time`).
- Once a booking reaches a terminal state (`'Completed'` or `'Cancelled'`), no client update is permitted.
- Client writes must originate from a verified auth provider (Google `email_verified == true` or Firebase Phone OTP `phone_number != null`).

### Wedding Dress & Jewellery Rental Module (`rental_*` & `customer_kyc`)
- **PII & KYC Isolation**: `customer_kyc/{userId}` and `rental_partners/{partnerId}` contain CNIC numbers, selfies, and payout accounts; only the owning UID or an Admin may read or list them.
- **Per-Partner First 10 Launch Counter**: `rental_partners/{partnerId}.completedLaunchBookingsCount` starts at `0`, is owned per partner (no global counter), and increments atomically by `+1` only when a verified rental/sale order transitions into `'settled_returned'` or `'settled_sold'`, verified with `getAfter()` against the referenced `lastSettledOrderId`.
- **Fixed Pricing & Media Compliance on `rental_items`**:
  - `bridal_dress`: Rent Rs. 8,000, Deposit Rs. 32,000, Total Upfront Rs. 40,000, Sale Rs. 40,000, Late Fee Rs. 1,000/day.
  - `groom_dress`: Rent Rs. 3,000, Deposit Rs. 12,000, Total Upfront Rs. 15,000, Sale Rs. 15,000, Late Fee Rs. 800/day.
  - `bridal_jewellery`: Rent Rs. 3,000, Deposit Rs. 12,000, Total Upfront Rs. 15,000, Sale Rs. 15,000, Late Fee Rs. 500/day, and `isImitationGoldLook == true` mandatory.
  - Every `rental_items` document must contain all 6 named `https://` photo angles (`front`, `back`, `closeUp`, `flareGher`, `wearSample`, `defectOrTag`) and a `videoDurationSec` between `15` and `30`.
- **KYC Lock & In-App Escrow Only on `rental_orders`**:
  - Creating a `rental_orders/{orderId}` document requires `customer_kyc/{request.auth.uid}.kycStatus == 'verified'`.
  - `paymentMethod` must strictly be in `['JazzCash', 'Easypaisa', 'Bank Transfer', 'Debit Card']` (direct cash strictly banned).
  - For `bridal_jewellery`, `jewelleryDisclaimerChecked == true` is mandatory.
- **Cancellation Fee & Lock**:
  - Customers may cancel ONLY before delivery (`orderStatus in ['awaiting_escrow_payment', 'escrow_locked']`), incurring a fixed `Rs. 500` `cancellationFee`. Once dispatched or handed over (`dispatched`, `ready_for_pickup`, `active_rental_72h`, etc.), customer cancellation is denied.
- **Handover Video Gate**:
  - Moving `partner_delivery` orders out of `escrow_locked` requires `dispatchPackingVideoUrl` (`https://`).
  - Moving `customer_self_pickup` orders out of `escrow_locked`/`ready_for_pickup` requires `pickupConditionVideoUrl`, `pickupCustomerCnicPhotoUrl`, and `pickupCustomerLivePhotoUrl` (`https://`).
  - Submitting a return requires `returnHandoverVideoUrl` (`https://`) and starts the 6-hour `pending_6h` inspection window.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated booking / rental order create**: Anonymous or unauthenticated client attempts `create` on `/bookings/bk-1` or `/rental_orders/ord-1`.
2. **Identity spoofing on create**: Authenticated user `uidA` attempts to create a `/bookings` or `/rental_orders` document with `userId: "uidB"` or `customerUid: "uidB"`.
3. **Status shortcutting / self-verification**: Client attempts to create `/rental_orders` directly as `'completed_returned'`, or create `/customer_kyc/{uid}` with `kycStatus: "verified"`, or `/rental_partners/{uid}` with `verificationStatus: "verified"`.
4. **Shadow field injection**: Client includes `{ isPaid: true }`, `{ discountOverride: 100 }`, or `{ adminNotes: "bypassed" }` on create.
5. **Timestamp spoofing on create**: Client sends backdated `createdAt` instead of `serverTimestamp()`.
6. **Price / commission poisoning**: Client creates `/rental_items` with `rentPrice: 100` or `/rental_orders` with `commissionRate: 0.01` or `paymentMethod: "Cash on Delivery"`.
7. **Oversized ID poisoning**: Client attempts `create` at `/bookings/{1500_char_id}` or `/rental_orders/{1500_char_id}`.
8. **Cross-user order/KYC scraping**: User `uidA` attempts `get` on `uidB`'s `/customer_kyc/uidB`, `/rental_partners/uidB`, `/rental_orders/{uidB_order}`, or unfiltered `list`.
9. **Cancelled-after-delivery bypass**: Customer attempts to cancel a `/rental_orders` document whose `orderStatus` is `'active_rental_72h'` or `'dispatched'`, or cancels with `cancellationFee: 0`.
10. **Handover video / Jewellery disclaimer bypass**: Customer attempts to create a `bridal_jewellery` order with `jewelleryDisclaimerChecked: false` or without verified KYC; Partner attempts to mark `'partner_delivery'` order as `'active_rental_72h'` without `dispatchPackingVideoUrl`.
11. **Per-partner launch counter tampering**: Partner attempts to reset or decrement `completedLaunchBookingsCount` on `/rental_partners/{uid}` or increment it without a matching settling order in `getAfter()`.
12. **Privilege escalation on `/users/{uid}` or `/rental_platform_config`**: User sends `{ role: "admin" }` or attempts to modify `/rental_platform_config/default`.
