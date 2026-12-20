const crypto = require("crypto");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const Razorpay = require("razorpay");
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");

if (!getApps().length) {
    initializeApp();
}
const db = getFirestore();

// Secrets managed securely via Cloud Secret Manager (v2)
// Loaded via: firebase functions:secrets:set RAZORPAY_KEY_SECRET
// Loaded via: firebase functions:secrets:set RAZORPAY_WEBHOOK_SECRET
const razorpayKeySecret = defineSecret("RAZORPAY_KEY_SECRET");
const razorpayWebhookSecret = defineSecret("RAZORPAY_WEBHOOK_SECRET");

const RAZORPAY_KEY_ID = "rzp_live_U24HQteyWphATZ";

// Authorized Admin Emails (must match firestore.rules and storage.rules)
const ADMIN_EMAILS = [
    "artpoure@gmail.com",
    "artpoure.official@gmail.com",
    "admin@artpoure.in",
    "shibmalyaananya@gmail.com",
    "shibmalyada@gmail.com",
    "deyananya98@gmail.com"
];

// Server-side authoritative catalog pricing (guarantees pricing integrity even if catalog collection is being indexed)
const SERVER_CATALOG_PRICING = {
    "saree-01": { priceInr: 18499, title: "Banarasi Handwoven Katan Silk Saree" },
    "saree-02": { priceInr: 24999, title: "Kanjeevaram Pure Gold Zari Silk Saree" },
    "saree-03": { priceInr: 12499, title: "Chanderi Handloom Floral Sheer Saree" },
    "jewel-01": { priceInr: 6899, title: "Kundan Polki Handcrafted Choker Set" },
    "jewel-02": { priceInr: 14500, title: "Temple Heritage Antique Gold Haram" },
    "jewel-03": { priceInr: 4200, title: "Meenakari Enamel Chandbali Earrings" },
    "clothes-01": { priceInr: 8999, title: "Raw Silk Embroidered Heritage Kurta Set" },
    "clothes-02": { priceInr: 16500, title: "Chanderi Silk Royal Kalidar Anarkali" },
    "clothes-03": { priceInr: 5499, title: "Tussar Silk Hand-Embroidered Dupatta" }
};

/**
 * Helper to fetch authoritative price for a product.
 * Always checks Firestore first; falls back to server catalog map.
 */
async function getAuthoritativeProduct(productId) {
    try {
        const docRef = db.collection("products").doc(productId);
        const snap = await docRef.get();
        if (snap.exists) {
            const data = snap.data();
            return {
                id: productId,
                priceInr: Number(data.priceInr || data.price || 0),
                title: data.editorialTitle || data.fullName || data.title || productId,
                category: data.category || "",
                variants: Array.isArray(data.variants) ? data.variants : [],
                inStock: data.inStock !== false
            };
        }
    } catch (e) {
        console.warn(`Firestore price lookup for ${productId} warning:`, e.message);
    }

    if (SERVER_CATALOG_PRICING[productId]) {
        return {
            id: productId,
            ...SERVER_CATALOG_PRICING[productId],
            category: "SAREES",
            variants: [],
            inStock: true
        };
    }

    return null;
}

/**
 * Collision-proof Order ID generation combining current year, base-36 timestamp,
 * and high-entropy cryptographic randomness (e.g., ART-2026-L5K8J9-8F2B).
 */
function generateCollisionFreeOrderId() {
    return `ART-${new Date().getFullYear()}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

/**
 * Constant-time hex string comparison to prevent timing side-channel attacks
 * on Razorpay HMAC-SHA256 signatures.
 */
function safeCompareHex(a, b) {
    if (typeof a !== "string" || typeof b !== "string") return false;
    const bufA = Buffer.from(a.trim().toLowerCase(), "utf8");
    const bufB = Buffer.from(b.trim().toLowerCase(), "utf8");
    if (bufA.length === 0 || bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Sanitizes free-form text input by stripping ASCII control characters and bounding length.
 */
function sanitizeText(val, maxLen = 120, fallback = "") {
    if (val === null || val === undefined) return fallback;
    const clean = String(val).replace(/[\u0000-\u001F\u007F]/g, " ").trim();
    if (!clean) return fallback;
    return clean.slice(0, maxLen);
}

/**
 * Normalizes and length-bounds customer shipping address payloads before writing to Firestore.
 */
function sanitizeShippingAddress(addr) {
    const src = (addr && typeof addr === "object") ? addr : {};
    const rawPhone = String(src.receiverPhone || "").replace(/[^0-9+]/g, "").slice(0, 15);
    const rawPin = String(src.pinCode || "").replace(/[^0-9]/g, "").slice(0, 10);
    return {
        receiverName: sanitizeText(src.receiverName, 80, "Customer"),
        receiverPhone: rawPhone,
        houseFlat: sanitizeText(src.houseFlat, 80, ""),
        floor: sanitizeText(src.floor, 40, ""),
        street: sanitizeText(src.street, 120, ""),
        area: sanitizeText(src.area, 80, ""),
        city: sanitizeText(src.city, 60, ""),
        pinCode: rawPin
    };
}

/**
 * Helper to release reservations acquired during order creation if the transaction fails midway.
 */
async function rollbackAcquiredReservations(acquiredList, userId) {
    if (!Array.isArray(acquiredList) || acquiredList.length === 0 || !userId) return;
    for (const item of acquiredList) {
        try {
            const pRef = db.collection("products").doc(item.productId);
            await db.runTransaction(async (tx) => {
                const snap = await tx.get(pRef);
                if (!snap.exists) return;
                const data = snap.data() || {};
                const variants = Array.isArray(data.variants) ? [...data.variants] : [];
                const now = Date.now();
                if (variants.length > 0) {
                    let idx = -1;
                    if (item.variantId) {
                        idx = variants.findIndex(v => v && v.id === item.variantId);
                    }
                    if (idx === -1) idx = 0;
                    if (variants[idx]) {
                        const v = variants[idx];
                        const updatedRes = (v.reservations || []).filter(r => r && r.userId !== userId && r.expiresAt > now);
                        const updatedV = { ...v, reservations: updatedRes };
                        if (item.isCustom && updatedV.reservedBy === userId) {
                            delete updatedV.reservedUntil;
                            delete updatedV.reservedBy;
                        }
                        variants[idx] = updatedV;
                        tx.update(pRef, { variants: variants, updatedAt: FieldValue.serverTimestamp() });
                    }
                } else {
                    const updatedRes = (data.reservations || []).filter(r => r && r.userId !== userId && r.expiresAt > now);
                    const updateData = { reservations: updatedRes, updatedAt: FieldValue.serverTimestamp() };
                    if (item.isCustom && data.reservedBy === userId) {
                        updateData.reservedUntil = FieldValue.delete();
                        updateData.reservedBy = FieldValue.delete();
                    }
                    tx.update(pRef, updateData);
                }
            });
        } catch (e) {
            console.warn(`Rollback reservation warning for product ${item.productId}:`, e.message);
        }
    }
}

/**
 * Atomically locks stock and decrements inventory upon payment confirmation
 * using Firestore transactions to prevent simultaneous checkout race conditions.
 * - For 1-of-1 ArtClusive / CUSTOM pieces: marks inStock: false and stockCount: 0.
 * - For catalog products: decrements stockCount by ordered quantity and marks inStock: false if stock reaches 0.
 * Prevents double-execution between verifyRazorpayPayment, razorpayWebhook, and COD confirmation.
 */
async function lockArtClusiveStockForOrder(orderRef, orderData) {
    if (!orderRef) return;
    if (orderData && orderData.stockLocked === true) {
        return;
    }

    try {
        await db.runTransaction(async (tx) => {
            const orderSnap = await tx.get(orderRef);
            if (!orderSnap.exists) return;
            const currentOrder = orderSnap.data() || {};
            if (currentOrder.stockLocked === true) {
                return; // Already locked idempotently
            }

            const items = currentOrder.items || (orderData && orderData.items) || [];
            if (!Array.isArray(items) || items.length === 0) {
                tx.update(orderRef, {
                    stockLocked: true,
                    stockLockedAt: FieldValue.serverTimestamp()
                });
                return;
            }

            // In Firestore transactions, all reads must occur before any writes
            const productEntries = [];
            for (const item of items) {
                const pid = item.productId || item.id;
                if (!pid) continue;
                const pRef = db.collection("products").doc(pid);
                const pSnap = await tx.get(pRef);
                productEntries.push({
                    ref: pRef,
                    snap: pSnap,
                    item: item
                });
            }

            let hasConflict = false;
            let conflictItemTitle = "";
            const productsToUpdate = [];

            for (const entry of productEntries) {
                if (!entry.snap.exists) continue;
                const pData = entry.snap.data() || {};
                const rawCategory = (pData.category || "").toString().trim().toUpperCase();
                const fullName = (pData.fullName || pData.editorialTitle || pData.title || "").toString();

                const isArtClusive = rawCategory === "CUSTOM" ||
                    rawCategory.includes("HAND") ||
                    fullName.toLowerCase().includes("hand-paint") ||
                    fullName.toLowerCase().includes("hand-print");

                const item = entry.item;
                const qty = Math.max(1, Number(item.quantity || 1));
                const variants = Array.isArray(pData.variants) ? [...pData.variants] : [];

                if (variants.length > 0) {
                    const targetVariantId = item.variantId || item.selectedVariantId;
                    const targetColorName = (item.variant || item.colorName || "").toString().trim().toLowerCase();

                    let matchedIdx = -1;
                    if (targetVariantId) {
                        matchedIdx = variants.findIndex(v => v && v.id === targetVariantId);
                    }
                    if (matchedIdx === -1 && targetColorName && targetColorName !== "standard") {
                        matchedIdx = variants.findIndex(v => v && (v.colorName || "").toString().trim().toLowerCase() === targetColorName);
                    }
                    if (matchedIdx === -1) {
                        matchedIdx = 0;
                    }

                    if (matchedIdx >= 0 && variants[matchedIdx]) {
                        const targetVariant = variants[matchedIdx];
                        const currentStock = typeof targetVariant.stockCount === "number"
                            ? targetVariant.stockCount
                            : (targetVariant.inStock === false ? 0 : 1);

                        if (isArtClusive) {
                            // If already claimed by another order and this order was not already stockLocked
                            if (targetVariant.inStock === false && currentOrder.stockLocked !== true) {
                                hasConflict = true;
                                conflictItemTitle = `${pData.title || item.title || entry.ref.id} (${targetVariant.colorName || 'Default'})`;
                                break;
                            }

                            const updatedVariant = { ...targetVariant, inStock: false, stockCount: 0 };
                            delete updatedVariant.reservedUntil;
                            delete updatedVariant.reservedBy;
                            if (Array.isArray(updatedVariant.reservations)) {
                                updatedVariant.reservations = updatedVariant.reservations.filter(r => r && r.userId !== currentOrder.userId);
                            }
                            variants[matchedIdx] = updatedVariant;
                        } else {
                            // Catalog piece: atomically decrement stockCount
                            if (currentStock < qty && currentOrder.stockLocked !== true) {
                                hasConflict = true;
                                conflictItemTitle = `${pData.title || item.title || entry.ref.id} (${targetVariant.colorName || 'Default'})`;
                                break;
                            }

                            const newStock = Math.max(0, currentStock - qty);
                            const updatedVariant = {
                                ...targetVariant,
                                stockCount: newStock,
                                inStock: newStock > 0
                            };
                            if (Array.isArray(updatedVariant.reservations)) {
                                updatedVariant.reservations = updatedVariant.reservations.filter(r => r && r.userId !== currentOrder.userId);
                            }
                            variants[matchedIdx] = updatedVariant;
                        }

                        // Sync product-level inStock with variant availability
                        const anyVariantInStock = variants.some(v => v && v.inStock === true && (typeof v.stockCount !== "number" || v.stockCount > 0));

                        productsToUpdate.push({
                            ref: entry.ref,
                            data: {
                                variants: variants,
                                inStock: anyVariantInStock,
                                updatedAt: FieldValue.serverTimestamp()
                            }
                        });
                    }
                } else {
                    const currentStock = typeof pData.stockCount === "number"
                        ? pData.stockCount
                        : (pData.inStock === false ? 0 : 1);

                    if (isArtClusive) {
                        if (pData.inStock === false && currentOrder.stockLocked !== true) {
                            hasConflict = true;
                            conflictItemTitle = pData.title || item.title || entry.ref.id;
                            break;
                        }

                        productsToUpdate.push({
                            ref: entry.ref,
                            data: {
                                inStock: false,
                                stockCount: 0,
                                reservedUntil: FieldValue.delete(),
                                reservedBy: FieldValue.delete(),
                                updatedAt: FieldValue.serverTimestamp()
                            }
                        });
                    } else {
                        if (currentStock < qty && currentOrder.stockLocked !== true) {
                            hasConflict = true;
                            conflictItemTitle = pData.title || item.title || entry.ref.id;
                            break;
                        }

                        const newStock = Math.max(0, currentStock - qty);
                        productsToUpdate.push({
                            ref: entry.ref,
                            data: {
                                stockCount: newStock,
                                inStock: newStock > 0,
                                updatedAt: FieldValue.serverTimestamp()
                            }
                        });
                    }
                }
            }

            if (hasConflict) {
                console.warn(`[STOCK CONFLICT] Order ${orderRef.id} conflict on ${conflictItemTitle}. Setting CONFLICT_REFUND_REQUIRED.`);
                tx.update(orderRef, {
                    status: "CONFLICT_REFUND_REQUIRED",
                    stockConflict: true,
                    conflictReason: `Artisanal piece '${conflictItemTitle}' is no longer available in the requested quantity. Immediate refund or review required.`,
                    conflictAt: FieldValue.serverTimestamp()
                });
                return;
            }

            // Apply all product stock updates
            for (const pUpdate of productsToUpdate) {
                tx.update(pUpdate.ref, pUpdate.data);
            }

            // Set stockLocked: true on the order document
            tx.update(orderRef, {
                stockLocked: true,
                stockLockedAt: FieldValue.serverTimestamp()
            });
            console.log(`[STOCK LOCKED] Order ${orderRef.id} successfully locked inventory.`);
        });
    } catch (err) {
        console.error(`Error in lockArtClusiveStockForOrder transaction for order ${orderRef.id}:`, err);
        throw err;
    }
}

/**
 * Releases stock reservation for non-CUSTOM products upon payment cancellation or failure.
 * STRICT POLICY: CUSTOM (ArtClusive 1-of-1) pieces maintain their 10-minute hold even on failure/cancellation.
 * All other catalog products have their reservation immediately removed.
 */
async function releaseReservationForOrder(orderRef, orderData, reason = "payment_cancelled") {
    if (!orderRef || !orderData) return;

    // Do not release if order was already confirmed or stock was finalized
    if (orderData.status === "CONFIRMED" || orderData.stockLocked === true) {
        return;
    }

    const items = orderData.items || [];
    const userId = orderData.userId;
    if (!Array.isArray(items) || items.length === 0 || !userId) {
        return;
    }

    try {
        await db.runTransaction(async (tx) => {
            const orderSnap = await tx.get(orderRef);
            if (!orderSnap.exists) return;
            const currentOrder = orderSnap.data() || {};
            if (currentOrder.status === "CONFIRMED" || currentOrder.stockLocked === true) {
                return;
            }

            // In Firestore transactions, all reads must occur before writes
            const productEntries = [];
            for (const item of items) {
                const pid = item.productId || item.id;
                if (!pid) continue;
                const pRef = db.collection("products").doc(pid);
                const pSnap = await tx.get(pRef);
                productEntries.push({
                    ref: pRef,
                    snap: pSnap,
                    item: item
                });
            }

            const now = Date.now();
            const productsToUpdate = [];

            for (const entry of productEntries) {
                if (!entry.snap.exists) continue;
                const pData = entry.snap.data() || {};
                const rawCategory = (pData.category || "").toString().trim().toUpperCase();

                // STRICT RULE: If product.category is "CUSTOM" (case-insensitive), DO NOT RELEASE early!
                // Leave reservedUntil / reservations intact so it expires naturally after 10 minutes.
                if (rawCategory === "CUSTOM") {
                    console.log(`[RESERVATION PRESERVED] 1-of-1 CUSTOM piece ${entry.ref.id} retains 10-minute hold.`);
                    continue;
                }

                // For all other categories: immediately remove orderData.userId's entry from variant.reservations
                // and prune any expired reservations (expiresAt <= now)
                const item = entry.item;
                const variants = Array.isArray(pData.variants) ? [...pData.variants] : [];

                if (variants.length > 0) {
                    const targetVariantId = item.variantId || item.selectedVariantId;
                    const targetColorName = (item.variant || item.colorName || "").toString().trim().toLowerCase();

                    let matchedIdx = -1;
                    if (targetVariantId) {
                        matchedIdx = variants.findIndex(v => v && v.id === targetVariantId);
                    }
                    if (matchedIdx === -1 && targetColorName && targetColorName !== "standard") {
                        matchedIdx = variants.findIndex(v => v && (v.colorName || "").toString().trim().toLowerCase() === targetColorName);
                    }
                    if (matchedIdx === -1) {
                        matchedIdx = 0;
                    }

                    if (matchedIdx >= 0 && variants[matchedIdx]) {
                        const targetVariant = variants[matchedIdx];
                        const currentRes = Array.isArray(targetVariant.reservations) ? targetVariant.reservations : [];
                        const cleanedRes = currentRes.filter(r => r && r.userId !== userId && r.expiresAt > now);

                        variants[matchedIdx] = {
                            ...targetVariant,
                            reservations: cleanedRes
                        };

                        productsToUpdate.push({
                            ref: entry.ref,
                            data: {
                                variants: variants,
                                updatedAt: FieldValue.serverTimestamp()
                            }
                        });
                    }
                } else {
                    const currentRes = Array.isArray(pData.reservations) ? pData.reservations : [];
                    const cleanedRes = currentRes.filter(r => r && r.userId !== userId && r.expiresAt > now);

                    productsToUpdate.push({
                        ref: entry.ref,
                        data: {
                            reservations: cleanedRes,
                            updatedAt: FieldValue.serverTimestamp()
                        }
                    });
                }
            }

            // Apply product updates
            for (const pUpdate of productsToUpdate) {
                tx.update(pUpdate.ref, pUpdate.data);
            }

            // Update order status
            tx.update(orderRef, {
                status: "PAYMENT_CANCELLED",
                paymentStatus: "CANCELLED",
                cancelledReason: reason,
                reservationReleasedAt: FieldValue.serverTimestamp()
            });

            console.log(`[RESERVATION RELEASED] Released non-custom reservations for order ${orderRef.id} (reason: ${reason}).`);
        });
    } catch (err) {
        console.error(`Error in releaseReservationForOrder for ${orderRef.id}:`, err);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Centralized Order Pricing & Merchandising Rules
// ─────────────────────────────────────────────────────────────────────────────
const DEFAULT_PRICING_CONFIG = {
    freeShippingThresholdInr: 2999,
    standardShippingFeeInr: 149,
    codTokenAmountInr: 299
};

/**
 * Authoritative server-side pricing calculator.
 * Computes subtotal, promo discount, insured express shipping, grand total,
 * and Cash on Delivery (COD) advance token / balance due.
 */
function calculateOrderPricing(subtotal, promoCode = "", options = {}) {
    const config = { ...DEFAULT_PRICING_CONFIG, ...options };
    const cleanSubtotal = Math.max(0, Math.round(Number(subtotal) || 0));

    // Promo code validation: FIRST10 gives 10% off (rounded)
    const cleanPromo = (promoCode || "").trim().toUpperCase();
    let discountInr = 0;
    if (cleanPromo === "FIRST10") {
        discountInr = Math.round(cleanSubtotal * 0.10);
    }

    // Shipping rules: Free shipping at or above threshold (₹2999), else flat shipping fee (₹149)
    let shippingInr = 0;
    if (cleanSubtotal > 0) {
        shippingInr = cleanSubtotal >= config.freeShippingThresholdInr ? 0 : config.standardShippingFeeInr;
    }

    const grandTotalInr = Math.max(0, cleanSubtotal - discountInr + shippingInr);
    const amountInPaise = Math.round(grandTotalInr * 100);

    // COD advance/token calculation (upfront token capped at grand total, remaining balance due on delivery)
    const codAdvanceInr = grandTotalInr > 0 ? Math.min(config.codTokenAmountInr, grandTotalInr) : 0;
    const codBalanceInr = Math.max(0, grandTotalInr - codAdvanceInr);

    return {
        subtotal: cleanSubtotal,
        subtotalInr: cleanSubtotal,
        discount: discountInr,
        discountInr: discountInr,
        shipping: shippingInr,
        shippingInr: shippingInr,
        freeShippingThresholdInr: config.freeShippingThresholdInr,
        standardShippingFeeInr: config.standardShippingFeeInr,
        grandTotal: grandTotalInr,
        grandTotalInr: grandTotalInr,
        amountInPaise: amountInPaise,
        promoCode: discountInr > 0 ? cleanPromo : null,
        codAdvanceInr: codAdvanceInr,
        codBalanceInr: codBalanceInr,
        balanceDueOnDeliveryInr: codBalanceInr
    };
}

/**
 * Helper to get Razorpay client instance using live key ID and secret.
 */
function getRazorpayClient() {
    const keySecret = razorpayKeySecret.value() || process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
        throw new HttpsError("internal", "Razorpay Key Secret is not configured in server environment.");
    }
    return new Razorpay({
        key_id: RAZORPAY_KEY_ID,
        key_secret: keySecret
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Idempotency Helper (Admin-SDK-only collection: idempotencyKeys)
// ─────────────────────────────────────────────────────────────────────────────
async function claimIdempotencyKey(scope, uid, rawKey) {
    const cleanKey = typeof rawKey === "string" ? rawKey.trim().replace(/[^A-Za-z0-9_-]/g, "") : "";
    if (cleanKey.length < 8 || cleanKey.length > 80) {
        return { ref: null, cachedResponse: null };
    }
    const docId = `${scope}_${uid}_${cleanKey}`.slice(0, 150);
    const ref = db.collection("idempotencyKeys").doc(docId);
    const now = Date.now();
    const lockWindowMs = 2 * 60 * 1000;

    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists) {
            const d = snap.data() || {};
            if (d.status === "COMPLETED" && d.response) {
                return { ref, cachedResponse: d.response };
            }
            if (d.status === "IN_PROGRESS" && now - Number(d.createdAtMs || 0) < lockWindowMs) {
                throw new HttpsError("aborted", "This request is already being processed. Please wait a moment.");
            }
        }
        tx.set(ref, {
            scope,
            uid,
            status: "IN_PROGRESS",
            createdAtMs: now,
            updatedAt: FieldValue.serverTimestamp()
        });
        return { ref, cachedResponse: null };
    });
}

async function completeIdempotencyKey(ref, response) {
    if (!ref) return;
    try {
        await ref.set({
            status: "COMPLETED",
            response,
            completedAtMs: Date.now(),
            updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
    } catch (e) {
        console.warn("Could not persist idempotency completion:", e.message);
    }
}

async function releaseIdempotencyKey(ref) {
    if (!ref) return;
    try {
        await ref.delete();
    } catch (e) {
        console.warn("Could not release idempotency lock:", e.message);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. CALLABLE: createRazorpayOrder
// ─────────────────────────────────────────────────────────────────────────────
exports.createRazorpayOrder = onCall(
    { secrets: [razorpayKeySecret], cors: true, maxInstances: 20, timeoutSeconds: 60 },
    async (request) => {
        // Enforce user authentication
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be securely signed in to create an order."
            );
        }

        const data = request.data || {};
        const clientItems = data.items || [];
        const shippingAddress = sanitizeShippingAddress(data.shippingAddress);
        const promoCode = sanitizeText(data.promoCode, 32, "").toUpperCase();

        if (!Array.isArray(clientItems) || clientItems.length === 0 || clientItems.length > 25) {
            throw new HttpsError("invalid-argument", "Cart must contain between 1 and 25 items.");
        }

        const uid = request.auth.uid;
        const idem = await claimIdempotencyKey("rzp_order", uid, data.idempotencyKey);
        if (idem.cachedResponse) {
            return idem.cachedResponse;
        }
        try {

        // Already claimed above with idempotency check

        if (promoCode === "FIRST10" && uid) {
            const userOrdersSnap = await db.collection("orders")
                .where("userId", "==", uid)
                .get();

            const hasUsedFirst10 = userOrdersSnap.docs.some(doc => {
                const d = doc.data() || {};
                const st = (d.status || "").toUpperCase();
                const isConfirmedOrder = st === "CONFIRMED" || st === "PACKED" || st === "SHIPPED" || st === "DELIVERED";
                return isConfirmedOrder && d.pricing && d.pricing.promoCode === "FIRST10";
            });

            if (hasUsedFirst10) {
                throw new HttpsError(
                    "failed-precondition",
                    "FIRST10 is valid only on your first completed order."
                );
            }
        }

        // Strictly re-calculate subtotal and reserve items inside ONE single atomic transaction
        // (performs all reads first, then all validations, then all writes)
        const { verifiedItems, subtotal } = await db.runTransaction(async (tx) => {
            const now = Date.now();
            const reservationDuration = 10 * 60 * 1000; // 10 minutes

            // 1. Collect all unique product IDs
            const productIds = [...new Set(clientItems.map(it => it.productId || it.id).filter(Boolean))];

            // 2. Perform ALL reads first (tx.get for each unique product)
            const snapEntries = await Promise.all(
                productIds.map(async (pid) => {
                    const ref = db.collection("products").doc(pid);
                    const snap = await tx.get(ref);
                    return { pid, ref, snap };
                })
            );

            // Build in-memory working copy for each product
            const productMap = new Map();
            for (const { pid, ref, snap } of snapEntries) {
                if (snap.exists) {
                    const data = snap.data() || {};
                    productMap.set(pid, {
                        ref,
                        exists: true,
                        data: { ...data },
                        variants: Array.isArray(data.variants) ? data.variants.map(v => ({ ...v })) : [],
                        isModified: false
                    });
                } else if (SERVER_CATALOG_PRICING[pid]) {
                    const fallback = SERVER_CATALOG_PRICING[pid];
                    productMap.set(pid, {
                        ref,
                        exists: false,
                        data: {
                            priceInr: fallback.priceInr,
                            title: fallback.title,
                            category: "SAREES",
                            inStock: true
                        },
                        variants: [],
                        isModified: false
                    });
                } else {
                    productMap.set(pid, null);
                }
            }

            // 3. Perform all validations & reservation updates in-memory
            let calculatedSubtotal = 0;
            const verified = [];

            for (const item of clientItems) {
                const pid = item && (item.productId || item.id);
                if (typeof pid !== "string" || !pid.trim() || pid.length > 128) {
                    throw new HttpsError("invalid-argument", "Invalid product identifier in cart.");
                }
                const qty = Math.max(1, Math.min(10, Math.floor(Number(item.quantity || 1)) || 1));
                const prodEntry = productMap.get(pid);

                if (!prodEntry || !prodEntry.data || Number(prodEntry.data.priceInr || prodEntry.data.price || 0) <= 0) {
                    throw new HttpsError(
                        "not-found",
                        `Artisanal piece with ID '${pid}' could not be verified in store catalog.`
                    );
                }

                const pData = prodEntry.data;
                const pVariants = prodEntry.variants;
                const productTitle = pData.editorialTitle || pData.fullName || pData.title || pid;
                const rawCategory = (pData.category || "").toString().trim().toUpperCase();
                const targetVariantId = item.variantId || item.selectedVariantId;
                const targetColorName = (item.variant || item.colorName || "").toString().trim().toLowerCase();

                let matchedVariant = null;
                let matchedIdx = -1;
                if (pVariants.length > 0) {
                    if (targetVariantId) {
                        matchedIdx = pVariants.findIndex(v => v && v.id === targetVariantId);
                    }
                    if (matchedIdx === -1 && targetColorName && targetColorName !== "standard") {
                        matchedIdx = pVariants.findIndex(v => v && (v.colorName || "").toString().trim().toLowerCase() === targetColorName);
                    }
                    if (matchedIdx === -1) {
                        matchedIdx = 0;
                    }
                    matchedVariant = pVariants[matchedIdx];
                }

                if (matchedVariant && (matchedVariant.inStock === false || (typeof matchedVariant.stockCount === "number" && matchedVariant.stockCount <= 0))) {
                    throw new HttpsError(
                        "failed-precondition",
                        `"${productTitle}" is currently out of stock.`
                    );
                }
                if (pData.inStock === false) {
                    throw new HttpsError(
                        "failed-precondition",
                        `"${productTitle}" is currently out of stock.`
                    );
                }

                if (rawCategory === "CUSTOM") {
                    if (matchedVariant) {
                        const isReservedByOther = (
                            matchedVariant.reservedUntil &&
                            matchedVariant.reservedUntil > now &&
                            matchedVariant.reservedBy &&
                            matchedVariant.reservedBy !== uid
                        ) || (
                            Array.isArray(matchedVariant.reservations) &&
                            matchedVariant.reservations.some(r => r && r.expiresAt > now && r.userId !== uid)
                        );

                        if (isReservedByOther) {
                            throw new HttpsError(
                                "failed-precondition",
                                "This 1-of-1 ArtClusive piece is currently in another client's checkout. Please check back in 10 minutes."
                            );
                        }

                        const activeReservations = (matchedVariant.reservations || []).filter(r => r && r.expiresAt > now && r.userId !== uid);
                        activeReservations.push({ userId: uid, expiresAt: now + reservationDuration, quantity: qty });

                        pVariants[matchedIdx] = {
                            ...matchedVariant,
                            reservedUntil: now + reservationDuration,
                            reservedBy: uid,
                            reservations: activeReservations
                        };
                        prodEntry.isModified = true;
                    } else {
                        const isReservedByOther = (
                            pData.reservedUntil &&
                            pData.reservedUntil > now &&
                            pData.reservedBy &&
                            pData.reservedBy !== uid
                        ) || (
                            Array.isArray(pData.reservations) &&
                            pData.reservations.some(r => r && r.expiresAt > now && r.userId !== uid)
                        );

                        if (isReservedByOther) {
                            throw new HttpsError(
                                "failed-precondition",
                                "This 1-of-1 ArtClusive piece is currently in another client's checkout. Please check back in 10 minutes."
                            );
                        }

                        const activeReservations = (pData.reservations || []).filter(r => r && r.expiresAt > now && r.userId !== uid);
                        activeReservations.push({ userId: uid, expiresAt: now + reservationDuration, quantity: qty });

                        pData.reservedUntil = now + reservationDuration;
                        pData.reservedBy = uid;
                        pData.reservations = activeReservations;
                        prodEntry.isModified = true;
                    }
                } else {
                    // Non-CUSTOM products: check available capacity against active reservations
                    if (matchedVariant) {
                        const stockCount = typeof matchedVariant.stockCount === "number"
                            ? matchedVariant.stockCount
                            : (matchedVariant.inStock === false ? 0 : 1);

                        if (stockCount <= 0 || matchedVariant.inStock === false) {
                            throw new HttpsError("failed-precondition", `"${productTitle}" is currently out of stock.`);
                        }

                        const currentReservations = (matchedVariant.reservations || []).filter(r => r && r.expiresAt > now && r.userId !== uid);
                        const activeReservedQty = currentReservations.reduce((sum, r) => sum + (Number(r.quantity) || 1), 0);
                        const availableCapacity = stockCount - activeReservedQty;

                        if (availableCapacity <= 0) {
                            throw new HttpsError(
                                "failed-precondition",
                                `All available units of "${productTitle}" are currently in checkout. Please try again in a few minutes.`
                            );
                        }
                        if (qty > availableCapacity) {
                            throw new HttpsError(
                                "failed-precondition",
                                `Only ${availableCapacity} unit(s) available for "${productTitle}". Please adjust your cart.`
                            );
                        }

                        currentReservations.push({
                            userId: uid,
                            expiresAt: now + reservationDuration,
                            quantity: qty
                        });

                        pVariants[matchedIdx] = {
                            ...matchedVariant,
                            reservations: currentReservations
                        };
                        prodEntry.isModified = true;
                    } else {
                        const stockCount = typeof pData.stockCount === "number"
                            ? pData.stockCount
                            : (pData.inStock === false ? 0 : 1);

                        if (stockCount <= 0 || pData.inStock === false) {
                            throw new HttpsError("failed-precondition", `"${productTitle}" is currently out of stock.`);
                        }

                        const currentReservations = (pData.reservations || []).filter(r => r && r.expiresAt > now && r.userId !== uid);
                        const activeReservedQty = currentReservations.reduce((sum, r) => sum + (Number(r.quantity) || 1), 0);
                        const availableCapacity = stockCount - activeReservedQty;

                        if (availableCapacity <= 0) {
                            throw new HttpsError(
                                "failed-precondition",
                                `All available units of "${productTitle}" are currently in checkout. Please try again in a few minutes.`
                            );
                        }
                        if (qty > availableCapacity) {
                            throw new HttpsError(
                                "failed-precondition",
                                `Only ${availableCapacity} unit(s) available for "${productTitle}". Please adjust your cart.`
                            );
                        }

                        currentReservations.push({
                            userId: uid,
                            expiresAt: now + reservationDuration,
                            quantity: qty
                        });

                        pData.reservations = currentReservations;
                        prodEntry.isModified = true;
                    }
                }

                const unitPrice = Number(pData.priceInr || pData.price || 0);
                const itemTotal = unitPrice * qty;
                calculatedSubtotal += itemTotal;

                verified.push({
                    productId: pid,
                    variantId: targetVariantId || (matchedVariant ? matchedVariant.id : ""),
                    title: productTitle,
                    variant: (matchedVariant && matchedVariant.colorName) || item.variant || item.colorName || "Standard",
                    quantity: qty,
                    unitPriceInr: unitPrice,
                    totalInr: itemTotal
                });
            }

            // 4. Perform ALL writes at the end of the transaction
            for (const prodEntry of productMap.values()) {
                if (prodEntry && prodEntry.exists && prodEntry.isModified) {
                    if (prodEntry.variants.length > 0) {
                        tx.update(prodEntry.ref, {
                            variants: prodEntry.variants,
                            updatedAt: FieldValue.serverTimestamp()
                        });
                    } else {
                        const updatePayload = {
                            reservations: prodEntry.data.reservations || [],
                            updatedAt: FieldValue.serverTimestamp()
                        };
                        if (prodEntry.data.reservedUntil) updatePayload.reservedUntil = prodEntry.data.reservedUntil;
                        if (prodEntry.data.reservedBy) updatePayload.reservedBy = prodEntry.data.reservedBy;
                        tx.update(prodEntry.ref, updatePayload);
                    }
                }
            }

            return { verifiedItems: verified, subtotal: calculatedSubtotal };
        });

        // Compute discount, shipping, and grand total via centralized pricing helper
        const pricing = calculateOrderPricing(subtotal, promoCode);
        const paymentMode = data.paymentMode === "PARTIAL_COD" ? "PARTIAL_COD" : "FULL_ONLINE";
        const isPartialCod = paymentMode === "PARTIAL_COD";
        const chargeAmountInPaise = isPartialCod ? (pricing.codAdvanceInr * 100) : pricing.amountInPaise;

        const firestoreOrderId = generateCollisionFreeOrderId();

        // Create Live Razorpay Order
        const razorpay = getRazorpayClient();
        let rzpOrder;
        try {
            rzpOrder = await razorpay.orders.create({
                amount: chargeAmountInPaise,
                currency: "INR",
                receipt: firestoreOrderId,
                notes: {
                    userId: request.auth.uid,
                    firestoreOrderId: firestoreOrderId,
                    paymentMode: paymentMode,
                    promoCode: pricing.promoCode || "NONE"
                }
            });
        } catch (err) {
            console.error("Razorpay order creation error:", err);
            throw new HttpsError("internal", `Failed to create live Razorpay order: ${err.message || err}`);
        }

        // Write pending order document into Firestore
        const orderDoc = {
            orderId: firestoreOrderId,
            userId: request.auth ? request.auth.uid : null,
            razorpayOrderId: rzpOrder.id,
            items: verifiedItems,
            pricing: pricing,
            shippingAddress: shippingAddress,
            status: "PENDING",
            paymentStatus: isPartialCod ? "PENDING_ADVANCE" : "PENDING",
            paymentMethod: isPartialCod ? "PARTIAL_COD" : "RAZORPAY",
            paymentMode: paymentMode,
            advancePaidInr: isPartialCod ? pricing.codAdvanceInr : pricing.grandTotalInr,
            balanceDueOnDeliveryInr: isPartialCod ? pricing.codBalanceInr : 0,
            createdAt: FieldValue.serverTimestamp()
        };

        await db.collection("orders").doc(firestoreOrderId).set(orderDoc);

        const responsePayload = {
            razorpayOrderId: rzpOrder.id,
            amount: rzpOrder.amount,
            currency: "INR",
            firestoreOrderId: firestoreOrderId,
            grandTotalInr: pricing.grandTotalInr,
            codAdvanceInr: pricing.codAdvanceInr,
            codBalanceInr: pricing.codBalanceInr,
            balanceDueOnDeliveryInr: pricing.codBalanceInr,
            paymentMode: paymentMode,
            pricing: pricing
        };
        await completeIdempotencyKey(idem.ref, responsePayload);
        return responsePayload;
        } catch (err) {
            await releaseIdempotencyKey(idem.ref);
            throw err;
        }
    }
);

// ─────────────────────────────────────────────────────────────────────────────
// 2. CALLABLE: verifyRazorpayPayment
// ─────────────────────────────────────────────────────────────────────────────
exports.verifyRazorpayPayment = onCall(
    { secrets: [razorpayKeySecret], cors: true, maxInstances: 20, timeoutSeconds: 60 },
    async (request) => {
        const data = request.data || {};
        const {
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature,
            firestoreOrderId
        } = data;

        if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature || !firestoreOrderId) {
            throw new HttpsError(
                "invalid-argument",
                "Missing required payment verification parameters."
            );
        }

        const keySecret = razorpayKeySecret.value() || process.env.RAZORPAY_KEY_SECRET;
        if (!keySecret) {
            throw new HttpsError("internal", "Server payment secret is missing.");
        }

        // Verify HMAC-SHA256 signature of razorpayOrderId|razorpayPaymentId
        const payload = `${razorpayOrderId}|${razorpayPaymentId}`;
        const expectedSignature = crypto
            .createHmac("sha256", keySecret)
            .update(payload)
            .digest("hex");

        if (!safeCompareHex(expectedSignature, razorpaySignature)) {
            console.error("Signature mismatch for order:", firestoreOrderId);
            throw new HttpsError(
                "permission-denied",
                "Payment signature verification failed. Potential tampering detected."
            );
        }

        // Update Firestore order status based on paymentMode
        const orderRef = db.collection("orders").doc(firestoreOrderId);
        const orderSnap = await orderRef.get();
        const currentData = orderSnap.exists ? orderSnap.data() : {};
        const isPartialCod = currentData.paymentMethod === "PARTIAL_COD" || currentData.paymentMode === "PARTIAL_COD";

        const updateData = {
            status: "CONFIRMED",
            paymentStatus: isPartialCod ? "PARTIAL_PAID" : "PAID",
            razorpayPaymentId: razorpayPaymentId,
            razorpaySignature: razorpaySignature,
            paidAt: FieldValue.serverTimestamp()
        };
        if (isPartialCod) {
            updateData.advancePaidInr = currentData.advancePaidInr !== undefined ? currentData.advancePaidInr : (currentData.pricing?.codAdvanceInr || 0);
            updateData.balanceDueOnDeliveryInr = currentData.balanceDueOnDeliveryInr !== undefined ? currentData.balanceDueOnDeliveryInr : (currentData.pricing?.codBalanceInr || 0);
        }

        await orderRef.update(updateData);

        // Auto-lock stock for 1-of-1 ArtClusive / CUSTOM pieces
        await lockArtClusiveStockForOrder(orderRef, currentData);

        // Clear user cart in Firestore if authenticated
        if (request.auth && request.auth.uid) {
            try {
                await db.collection("users").doc(request.auth.uid).collection("cart").get()
                    .then(snapshot => {
                        const batch = db.batch();
                        snapshot.docs.forEach(docSnap => batch.delete(docSnap.ref));
                        return batch.commit();
                    });
            } catch (cartErr) {
                console.warn("Cart clearing non-critical error:", cartErr.message);
            }
        }

        return {
            success: true,
            orderId: firestoreOrderId,
            paymentId: razorpayPaymentId,
            paymentStatus: isPartialCod ? "PARTIAL_PAID" : "PAID",
            paymentMethod: isPartialCod ? "PARTIAL_COD" : "RAZORPAY",
            advancePaidInr: isPartialCod ? (currentData.advancePaidInr || currentData.pricing?.codAdvanceInr || 0) : (currentData.pricing?.grandTotalInr || 0),
            balanceDueOnDeliveryInr: isPartialCod ? (currentData.balanceDueOnDeliveryInr || currentData.pricing?.codBalanceInr || 0) : 0,
            grandTotalInr: currentData.pricing?.grandTotalInr || currentData.grandTotal || 0,
            message: isPartialCod
                ? "Partial COD advance verified and order confirmed."
                : "Payment successfully verified and commission confirmed."
        };
    }
);

// ─────────────────────────────────────────────────────────────────────────────
// 3. CALLABLE: createCodOrder
// ─────────────────────────────────────────────────────────────────────────────
exports.createCodOrder = onCall(
    { cors: true, maxInstances: 20, timeoutSeconds: 60 },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError(
                "unauthenticated",
                "User must be securely signed in to create an order."
            );
        }

        const data = request.data || {};
        const clientItems = data.items || [];
        const shippingAddress = sanitizeShippingAddress(data.shippingAddress);
        const promoCode = sanitizeText(data.promoCode, 32, "").toUpperCase();

        if (!Array.isArray(clientItems) || clientItems.length === 0 || clientItems.length > 25) {
            throw new HttpsError("invalid-argument", "Cart must contain between 1 and 25 items.");
        }

        const uid = request.auth.uid;
        const idem = await claimIdempotencyKey("cod_order", uid, data.idempotencyKey);
        if (idem.cachedResponse) {
            return idem.cachedResponse;
        }
        try {

        if (promoCode === "FIRST10" && uid) {
            const userOrdersSnap = await db.collection("orders")
                .where("userId", "==", uid)
                .get();

            const hasUsedFirst10 = userOrdersSnap.docs.some(doc => {
                const d = doc.data() || {};
                const st = (d.status || "").toUpperCase();
                const isConfirmedOrder = st === "CONFIRMED" || st === "PACKED" || st === "SHIPPED" || st === "DELIVERED";
                return isConfirmedOrder && d.pricing && d.pricing.promoCode === "FIRST10";
            });

            if (hasUsedFirst10) {
                throw new HttpsError(
                    "failed-precondition",
                    "FIRST10 is valid only on your first completed order."
                );
            }
        }

        // Strictly re-calculate subtotal on the server using authoritative product prices
        let subtotal = 0;
        const verifiedItems = [];

        for (const item of clientItems) {
            const pid = item && (item.productId || item.id);
            if (typeof pid !== "string" || !pid.trim() || pid.length > 128) {
                throw new HttpsError("invalid-argument", "Invalid product identifier in cart.");
            }
            const qty = Math.max(1, Math.min(10, Math.floor(Number(item.quantity || 1)) || 1));
            const product = await getAuthoritativeProduct(pid);

            if (!product || product.priceInr <= 0) {
                throw new HttpsError(
                    "not-found",
                    `Artisanal piece with ID '${pid}' could not be verified in store catalog.`
                );
            }

            const targetVariantId = item.variantId || item.selectedVariantId;
            const targetColorName = (item.variant || item.colorName || "").toString().trim().toLowerCase();
            const rawCategory = (product.category || "").toString().trim().toUpperCase();

            // Check reservation and stock for CUSTOM pieces
            if (rawCategory === "CUSTOM") {
                const productRef = db.collection("products").doc(pid);
                await db.runTransaction(async (tx) => {
                    const pSnap = await tx.get(productRef);
                    if (!pSnap.exists) return;
                    const pData = pSnap.data() || {};
                    const pVariants = Array.isArray(pData.variants) ? pData.variants : [];
                    const now = Date.now();

                    let matchedVariant = null;
                    if (targetVariantId) {
                        matchedVariant = pVariants.find(v => v && v.id === targetVariantId);
                    }
                    if (!matchedVariant && targetColorName && targetColorName !== "standard") {
                        matchedVariant = pVariants.find(v => v && (v.colorName || "").toString().trim().toLowerCase() === targetColorName);
                    }
                    if (!matchedVariant && pVariants.length > 0) {
                        matchedVariant = pVariants[0];
                    }

                    if ((matchedVariant && matchedVariant.inStock === false) || pData.inStock === false) {
                        throw new HttpsError(
                            "failed-precondition",
                            "This 1-of-1 piece has already been claimed."
                        );
                    }

                    const isReservedByOther = (
                        matchedVariant &&
                        matchedVariant.reservedUntil &&
                        matchedVariant.reservedUntil > now &&
                        matchedVariant.reservedBy &&
                        matchedVariant.reservedBy !== uid
                    ) || (
                        matchedVariant &&
                        Array.isArray(matchedVariant.reservations) &&
                        matchedVariant.reservations.some(r => r && r.expiresAt > now && r.userId !== uid)
                    ) || (
                        pData.reservedUntil &&
                        pData.reservedUntil > now &&
                        pData.reservedBy &&
                        pData.reservedBy !== uid
                    ) || (
                        Array.isArray(pData.reservations) &&
                        pData.reservations.some(r => r && r.expiresAt > now && r.userId !== uid)
                    );

                    if (isReservedByOther) {
                        throw new HttpsError(
                            "failed-precondition",
                            "This 1-of-1 ArtClusive piece is currently in another client's checkout. Please check back in 10 minutes."
                        );
                    }
                });
            } else {
                // For non-CUSTOM catalog items, verify available stock and capacity inside transaction
                const productRef = db.collection("products").doc(pid);
                await db.runTransaction(async (tx) => {
                    const pSnap = await tx.get(productRef);
                    if (!pSnap.exists) return;
                    const pData = pSnap.data() || {};
                    const pVariants = Array.isArray(pData.variants) ? pData.variants : [];
                    const now = Date.now();

                    let matchedVariant = null;
                    if (targetVariantId) {
                        matchedVariant = pVariants.find(v => v && v.id === targetVariantId);
                    }
                    if (!matchedVariant && targetColorName && targetColorName !== "standard") {
                        matchedVariant = pVariants.find(v => v && (v.colorName || "").toString().trim().toLowerCase() === targetColorName);
                    }
                    if (!matchedVariant && pVariants.length > 0) {
                        matchedVariant = pVariants[0];
                    }

                    const selectedVariant = matchedVariant;
                    const stockCount = selectedVariant
                        ? (typeof selectedVariant.stockCount === "number" ? selectedVariant.stockCount : (selectedVariant.inStock === false ? 0 : 1))
                        : (typeof pData.stockCount === "number" ? pData.stockCount : (pData.inStock === false ? 0 : 1));

                    if (stockCount <= 0 || (selectedVariant && selectedVariant.inStock === false) || pData.inStock === false) {
                        throw new HttpsError(
                            "failed-precondition",
                            `"${product.title}" is currently out of stock.`
                        );
                    }

                    const currentReservations = (selectedVariant ? selectedVariant.reservations : pData.reservations) || [];
                    const activeReservations = currentReservations.filter(r => r && r.expiresAt > now && r.userId !== uid);
                    const activeReservedQty = activeReservations.reduce((sum, r) => sum + (Number(r.quantity) || 1), 0);
                    const availableCapacity = stockCount - activeReservedQty;

                    if (availableCapacity <= 0) {
                        throw new HttpsError(
                            "failed-precondition",
                            `All available units of "${product.title}" are currently in checkout. Please try again in a few minutes.`
                        );
                    }
                    if (availableCapacity < qty) {
                        throw new HttpsError(
                            "failed-precondition",
                            `Only ${availableCapacity} unit(s) available for "${product.title}". Please adjust your cart.`
                        );
                    }
                });
            }

            const itemTotal = product.priceInr * qty;
            subtotal += itemTotal;

            verifiedItems.push({
                productId: pid,
                variantId: targetVariantId || "",
                title: product.title,
                variant: item.variant || item.colorName || "Standard",
                quantity: qty,
                unitPriceInr: product.priceInr,
                totalInr: itemTotal
            });
        }

        // Compute discount, shipping, and grand total via centralized pricing helper
        const pricing = calculateOrderPricing(subtotal, promoCode);

        const firestoreOrderId = generateCollisionFreeOrderId();

        const orderDoc = {
            orderId: firestoreOrderId,
            userId: request.auth ? request.auth.uid : null,
            items: verifiedItems,
            pricing: pricing,
            shippingAddress: {
                receiverName: shippingAddress.receiverName || "Customer",
                receiverPhone: shippingAddress.receiverPhone || "",
                houseFlat: shippingAddress.houseFlat || "",
                floor: shippingAddress.floor || "",
                street: shippingAddress.street || "",
                area: shippingAddress.area || "",
                city: shippingAddress.city || "",
                pinCode: shippingAddress.pinCode || ""
            },
            paymentMethod: "COD",
            paymentStatus: "PENDING_COD",
            status: "CONFIRMED",
            createdAt: FieldValue.serverTimestamp()
        };

        await db.collection("orders").doc(firestoreOrderId).set(orderDoc);

        // Auto-lock stock for 1-of-1 ArtClusive / CUSTOM pieces if present
        await lockArtClusiveStockForOrder(db.collection("orders").doc(firestoreOrderId), orderDoc);

        // Clear user cart in Firestore if authenticated
        if (request.auth && request.auth.uid) {
            try {
                const cartSnap = await db.collection("users").doc(request.auth.uid).collection("cart").get();
                if (!cartSnap.empty) {
                    const batch = db.batch();
                    cartSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
                    await batch.commit();
                }
            } catch (cartErr) {
                console.warn("Could not clear user cart on COD order:", cartErr.message);
            }
        }

        const responsePayload = {
            success: true,
            firestoreOrderId: firestoreOrderId,
            pricing: pricing,
            grandTotalInr: pricing.grandTotalInr,
            codAdvanceInr: pricing.codAdvanceInr,
            codBalanceInr: pricing.codBalanceInr,
            balanceDueOnDeliveryInr: pricing.balanceDueOnDeliveryInr
        };
        await completeIdempotencyKey(idem.ref, responsePayload);
        return responsePayload;
        } catch (err) {
            await releaseIdempotencyKey(idem.ref);
            throw err;
        }
    }
);

// ─────────────────────────────────────────────────────────────────────────────
// 4. HTTP WEBHOOK: razorpayWebhook
// ─────────────────────────────────────────────────────────────────────────────
exports.razorpayWebhook = onRequest(
    { secrets: [razorpayWebhookSecret], maxInstances: 20, timeoutSeconds: 60 },
    async (req, res) => {
        if (req.method !== "POST") {
            return res.status(405).send("Method Not Allowed");
        }

        const signature = req.headers["x-razorpay-signature"];
        const webhookSecret = razorpayWebhookSecret.value() || process.env.RAZORPAY_WEBHOOK_SECRET;

        if (!signature || !webhookSecret) {
            console.error("Webhook signature or secret missing");
            return res.status(400).send("Webhook signature missing or unconfigured.");
        }

        const rawBody = req.rawBody ? req.rawBody.toString() : JSON.stringify(req.body);
        const expectedSignature = crypto
            .createHmac("sha256", webhookSecret)
            .update(rawBody)
            .digest("hex");

        if (!safeCompareHex(signature, expectedSignature)) {
            console.error("Webhook signature verification failed");
            return res.status(400).send("Invalid webhook signature.");
        }

        const event = req.body.event;
        const payload = req.body.payload || {};
        const rawEventId = String(req.headers["x-razorpay-event-id"] || "").trim().replace(/[^A-Za-z0-9_.-]/g, "");
        let eventClaimRef = null;
        if (rawEventId) {
            eventClaimRef = db.collection("processedWebhooks").doc(rawEventId.slice(0, 140));
            try {
                await eventClaimRef.create({
                    event: String(event || ""),
                    receivedAt: FieldValue.serverTimestamp(),
                    receivedAtMs: Date.now()
                });
            } catch (dupErr) {
                console.log(`Duplicate webhook ignored: ${rawEventId} (${event})`);
                return res.status(200).json({ status: "duplicate" });
            }
        }

        console.log(`Razorpay Webhook received event: ${event}`);

        // Handle payment.captured and order.paid idempotently
        if (event === "payment.captured" || event === "order.paid") {
            const paymentEntity = (payload.payment && payload.payment.entity) || {};
            const orderEntity = (payload.order && payload.order.entity) || {};

            const rzpOrderId = paymentEntity.order_id || orderEntity.id;
            const rzpPaymentId = paymentEntity.id;
            const receipt = orderEntity.receipt || (paymentEntity.notes && paymentEntity.notes.firestoreOrderId);

            if (rzpOrderId || receipt) {
                try {
                    let orderSnap;
                    if (receipt) {
                        orderSnap = await db.collection("orders").doc(receipt).get();
                    }
                    if (!orderSnap || !orderSnap.exists) {
                        const querySnap = await db.collection("orders")
                            .where("razorpayOrderId", "==", rzpOrderId)
                            .limit(1)
                            .get();
                        if (!querySnap.empty) {
                            orderSnap = querySnap.docs[0];
                        }
                    }

                    if (orderSnap && orderSnap.exists) {
                        const currentData = orderSnap.data();
                        const isPartialCod = currentData.paymentMethod === "PARTIAL_COD" || currentData.paymentMode === "PARTIAL_COD";
                        const targetStatus = isPartialCod ? "PARTIAL_PAID" : "PAID";
                        if (currentData.paymentStatus !== targetStatus && currentData.paymentStatus !== "PAID" && currentData.paymentStatus !== "COLLECTED") {
                            await orderSnap.ref.update({
                                status: "CONFIRMED",
                                paymentStatus: targetStatus,
                                razorpayPaymentId: rzpPaymentId || currentData.razorpayPaymentId || "webhook-confirmed",
                                webhookConfirmedAt: FieldValue.serverTimestamp()
                            });
                            console.log(`Order ${orderSnap.id} confirmed via webhook with paymentStatus ${targetStatus}.`);
                        }
                        // Lock 1-of-1 stock idempotently
                        await lockArtClusiveStockForOrder(orderSnap.ref, currentData);
                    }
                } catch (updateErr) {
                    console.error("Error updating order via webhook:", updateErr);
                }
            }
        }

        // Handle payment.failed: release reservation for non-CUSTOM items immediately
        if (event === "payment.failed") {
            const paymentEntity = (payload.payment && payload.payment.entity) || {};
            const orderEntity = (payload.order && payload.order.entity) || {};
            const rzpOrderId = paymentEntity.order_id || orderEntity.id;
            const receipt = orderEntity.receipt || (paymentEntity.notes && paymentEntity.notes.firestoreOrderId);
            const failReason = paymentEntity.error_description || "payment_failed";

            if (rzpOrderId || receipt) {
                try {
                    let orderSnap;
                    if (receipt) {
                        orderSnap = await db.collection("orders").doc(receipt).get();
                    }
                    if (!orderSnap || !orderSnap.exists) {
                        const querySnap = await db.collection("orders")
                            .where("razorpayOrderId", "==", rzpOrderId)
                            .limit(1)
                            .get();
                        if (!querySnap.empty) {
                            orderSnap = querySnap.docs[0];
                        }
                    }

                    if (orderSnap && orderSnap.exists) {
                        const currentData = orderSnap.data() || {};
                        await releaseReservationForOrder(orderSnap.ref, currentData, `webhook: ${failReason}`);
                    }
                } catch (failErr) {
                    console.error("Error releasing reservation on payment.failed webhook:", failErr);
                }
            }
        }

        // Handle refund.processed: sync refund status initiated from Razorpay Dashboard
        if (event === "refund.processed") {
            const refundEntity = (payload.refund && payload.refund.entity) || {};
            const rzpPaymentId = refundEntity.payment_id;
            const rzpRefundId = refundEntity.id;
            const refundAmountInr = Math.round((refundEntity.amount || 0) / 100);

            if (rzpPaymentId) {
                try {
                    const querySnap = await db.collection("orders")
                        .where("razorpayPaymentId", "==", rzpPaymentId)
                        .limit(1)
                        .get();
                    if (!querySnap.empty) {
                        const orderDoc = querySnap.docs[0];
                        const d = orderDoc.data() || {};
                        const isPartialCod = d.paymentMethod === "PARTIAL_COD" || d.paymentMode === "PARTIAL_COD";
                        const paidAmountInr = isPartialCod
                            ? Number(d.advancePaidInr || (d.pricing && d.pricing.codAdvanceInr) || 0)
                            : Number((d.pricing && d.pricing.grandTotalInr) || d.grandTotalInr || d.grandTotal || 0);

                        const currentTotalRefunded = Number(d.totalRefundedInr || d.refundAmountInr || 0);
                        const existingRefunds = Array.isArray(d.refunds) ? d.refunds : [];
                        const isAlreadyRecorded = existingRefunds.some(r => r && r.refundId === rzpRefundId) || d.razorpayRefundId === rzpRefundId;

                        const newTotalRefundedInr = isAlreadyRecorded ? currentTotalRefunded : (currentTotalRefunded + refundAmountInr);
                        const isFullyRefunded = paidAmountInr > 0 ? (newTotalRefundedInr >= paidAmountInr) : true;

                        const updatePayload = {
                            paymentStatus: isFullyRefunded ? "REFUNDED" : "PARTIALLY_REFUNDED",
                            totalRefundedInr: newTotalRefundedInr,
                            refundAmountInr: newTotalRefundedInr,
                            razorpayRefundId: rzpRefundId || d.razorpayRefundId || "webhook-refund",
                            webhookRefundedAt: FieldValue.serverTimestamp(),
                            updatedAt: FieldValue.serverTimestamp()
                        };
                        if (isFullyRefunded) {
                            updatePayload.status = "CANCELLED";
                        }
                        if (!isAlreadyRecorded && rzpRefundId) {
                            updatePayload.refunds = FieldValue.arrayUnion({
                                refundId: rzpRefundId,
                                amountInr: refundAmountInr,
                                reason: "Razorpay Dashboard webhook refund",
                                refundedBy: "razorpay_webhook",
                                refundedAt: new Date().toISOString()
                            });
                        }
                        await orderDoc.ref.update(updatePayload);
                        console.log(`Order ${orderDoc.id} updated via webhook: ${isFullyRefunded ? "REFUNDED" : "PARTIALLY_REFUNDED"} (₹${newTotalRefundedInr}/₹${paidAmountInr})`);
                    }
                } catch (refErr) {
                    console.error("Error processing refund.processed webhook:", refErr);
                }
            }
        }

        return res.status(200).json({ status: "ok" });
    }
);

// ─────────────────────────────────────────────────────────────────────────────
// 5. CALLABLE: releaseOrderReservation
// ─────────────────────────────────────────────────────────────────────────────
exports.releaseOrderReservation = onCall(
    { cors: true, maxInstances: 20, timeoutSeconds: 60 },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "Must be securely signed in to release order reservation.");
        }

        const data = request.data || {};
        const firestoreOrderId = typeof (data.firestoreOrderId || data.orderId) === "string"
            ? String(data.firestoreOrderId || data.orderId).trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 128)
            : "";
        const razorpayOrderId = typeof data.razorpayOrderId === "string"
            ? data.razorpayOrderId.trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 128)
            : "";
        const reason = sanitizeText(data.reason, 80, "payment_cancelled");

        if (!firestoreOrderId && !razorpayOrderId) {
            throw new HttpsError("invalid-argument", "Missing order identifier.");
        }

        let orderRef = null;
        let orderSnap = null;

        if (firestoreOrderId) {
            orderRef = db.collection("orders").doc(firestoreOrderId);
            orderSnap = await orderRef.get();
        }
        if ((!orderSnap || !orderSnap.exists) && razorpayOrderId) {
            const querySnap = await db.collection("orders")
                .where("razorpayOrderId", "==", razorpayOrderId)
                .limit(1)
                .get();
            if (!querySnap.empty) {
                orderSnap = querySnap.docs[0];
                orderRef = orderSnap.ref;
            }
        }

        if (!orderSnap || !orderSnap.exists) {
            throw new HttpsError("not-found", "Order could not be found.");
        }

        const orderData = orderSnap.data() || {};
        if (!orderData.userId || orderData.userId !== request.auth.uid) {
            throw new HttpsError("permission-denied", "Unauthorized: Caller does not match order owner.");
        }

        await releaseReservationForOrder(orderRef, orderData, reason);

        return {
            success: true,
            message: "Non-custom reservation released successfully."
        };
    }
);

// ─────────────────────────────────────────────────────────────────────────────
// 6. CALLABLE: issueOrderRefund (Admin-Only Razorpay Refund: Full or Partial + Restock)
// ─────────────────────────────────────────────────────────────────────────────
exports.issueOrderRefund = onCall(
    { secrets: [razorpayKeySecret], cors: true, maxInstances: 20, timeoutSeconds: 60 },
    async (request) => {
        // Strict Admin Auth Check
        if (
            !request.auth ||
            request.auth.token.email_verified !== true ||
            !request.auth.token.email ||
            !ADMIN_EMAILS.includes(request.auth.token.email.toLowerCase())
        ) {
            throw new HttpsError("permission-denied", "Admin privileges required.");
        }

        const data = request.data || {};
        const orderId = data.orderId;
        const reason = sanitizeText(data.reason, 200, "Admin initiated refund");
        const restockInventory = Boolean(data.restockInventory);
        const rawRefundAmountInr = data.refundAmountInr;
        const refundIdemKey = typeof data.idempotencyKey === "string"
            ? data.idempotencyKey.trim().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80)
            : "";

        if (!orderId) {
            throw new HttpsError("invalid-argument", "Missing order ID.");
        }

        const adminEmail = (request.auth.token.email || "").toLowerCase();
        const orderRef = db.collection("orders").doc(orderId);

        // Atomic lock + validation BEFORE calling Razorpay to prevent concurrent double refunds
        const lockResult = await db.runTransaction(async (tx) => {
            const snap = await tx.get(orderRef);
            if (!snap.exists) {
                throw new HttpsError("not-found", `Order with ID '${orderId}' not found.`);
            }
            const d = snap.data() || {};

            if (refundIdemKey && d.lastRefundIdempotencyKey === refundIdemKey && d.lastRefundResponse) {
                return { cachedResponse: d.lastRefundResponse };
            }

            const lockAtMs = Number(d.refundLockAtMs || 0);
            if (d.refundInProgress === true && Date.now() - lockAtMs < 2 * 60 * 1000) {
                throw new HttpsError("aborted", "A refund is already in progress for this order. Please wait.");
            }

            if (!d.razorpayPaymentId || !d.razorpayPaymentId.startsWith("pay_")) {
                throw new HttpsError("failed-precondition", "No valid Razorpay payment ID found on this order.");
            }

            const isPartialCod = d.paymentMethod === "PARTIAL_COD" || d.paymentMode === "PARTIAL_COD";
            const paidAmountInr = isPartialCod
                ? Number(d.advancePaidInr || (d.pricing && d.pricing.codAdvanceInr) || 0)
                : Number((d.pricing && d.pricing.grandTotalInr) || d.grandTotalInr || d.grandTotal || 0);

            const alreadyRefundedInr = Number(d.totalRefundedInr || d.refundAmountInr || 0);
            const remainingRefundableInr = Math.max(0, paidAmountInr - alreadyRefundedInr);

            if (remainingRefundableInr <= 0 || d.paymentStatus === "REFUNDED") {
                throw new HttpsError("failed-precondition", "This order has already been fully refunded.");
            }

            let requestedAmountInr;
            if (rawRefundAmountInr === undefined || rawRefundAmountInr === null || rawRefundAmountInr === "") {
                requestedAmountInr = remainingRefundableInr;
            } else {
                requestedAmountInr = Number(rawRefundAmountInr);
            }

            if (!Number.isFinite(requestedAmountInr) || requestedAmountInr < 1 || requestedAmountInr > remainingRefundableInr) {
                throw new HttpsError("invalid-argument", `Refund amount must be between ₹1 and ₹${remainingRefundableInr}.`);
            }
            requestedAmountInr = Math.round(requestedAmountInr);

            tx.update(orderRef, {
                refundInProgress: true,
                refundLockAtMs: Date.now(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return {
                cachedResponse: null,
                orderData: d,
                paidAmountInr,
                alreadyRefundedInr,
                remainingRefundableInr,
                requestedAmountInr
            };
        });

        if (lockResult.cachedResponse) {
            return lockResult.cachedResponse;
        }

        const { orderData, paidAmountInr, alreadyRefundedInr, remainingRefundableInr, requestedAmountInr } = lockResult;

        // Call Razorpay API with exact paise
        const razorpay = getRazorpayClient();
        let refund;
        try {
            refund = await razorpay.payments.refund(orderData.razorpayPaymentId, {
                amount: Math.round(requestedAmountInr * 100),
                speed: "normal",
                notes: {
                    orderId: orderId,
                    reason: reason,
                    issuedBy: adminEmail,
                    type: requestedAmountInr >= remainingRefundableInr ? "FULL" : "PARTIAL"
                }
            });
        } catch (err) {
            console.error("Razorpay refund execution error:", err);
            try {
                await orderRef.update({ refundInProgress: false, updatedAt: FieldValue.serverTimestamp() });
            } catch (_unlockErr) {
                console.warn("Could not clear refundInProgress lock:", _unlockErr.message);
            }
            throw new HttpsError("internal", `Razorpay refund failed: ${err.message || err}`);
        }

        const actualRefundedInr = Math.round((refund.amount || 0) / 100) || requestedAmountInr;

        let finalTotalRefundedInr = alreadyRefundedInr + actualRefundedInr;
        let isFullyRefunded = finalTotalRefundedInr >= paidAmountInr;
        let shouldRestock = false;

        // Firestore Order Update + Optional Atomic Restock inside Transaction
        await db.runTransaction(async (tx) => {
            const freshOrderSnap = await tx.get(orderRef);
            if (!freshOrderSnap.exists) {
                throw new HttpsError("not-found", "Order disappeared during transaction.");
            }
            const freshOrderData = freshOrderSnap.data() || {};
            const freshAlreadyRefunded = Number(freshOrderData.totalRefundedInr || freshOrderData.refundAmountInr || 0);
            finalTotalRefundedInr = freshAlreadyRefunded + actualRefundedInr;
            isFullyRefunded = finalTotalRefundedInr >= paidAmountInr;

            shouldRestock = restockInventory === true &&
                freshOrderData.stockLocked === true &&
                freshOrderData.stockRestocked !== true;

            const items = Array.isArray(freshOrderData.items) ? freshOrderData.items : [];
            const productWorkingMap = new Map();

            // Perform ALL reads first
            if (shouldRestock && items.length > 0) {
                const uniqueProductIds = [...new Set(items.map(it => it.productId || it.id).filter(Boolean))];
                for (const pid of uniqueProductIds) {
                    const pRef = db.collection("products").doc(pid);
                    const pSnap = await tx.get(pRef);
                    if (pSnap.exists) {
                        const pData = pSnap.data() || {};
                        productWorkingMap.set(pid, {
                            ref: pRef,
                            data: pData,
                            variants: Array.isArray(pData.variants) ? pData.variants.map(v => ({ ...v })) : [],
                            stockCount: typeof pData.stockCount === "number" ? pData.stockCount : 0
                        });
                    }
                }
            }

            // In-memory restock calculations
            if (shouldRestock && items.length > 0) {
                for (const item of items) {
                    const pid = item.productId || item.id;
                    const qty = Math.max(1, Number(item.quantity || 1));
                    const pEntry = productWorkingMap.get(pid);
                    if (!pEntry) continue;

                    const targetVariantId = item.variantId || item.selectedVariantId;
                    const targetColorName = (item.variant || item.colorName || "").toString().trim().toLowerCase();

                    if (pEntry.variants.length > 0) {
                        let matchedIdx = -1;
                        if (targetVariantId) {
                            matchedIdx = pEntry.variants.findIndex(v => v && v.id === targetVariantId);
                        }
                        if (matchedIdx === -1 && targetColorName && targetColorName !== "standard") {
                            matchedIdx = pEntry.variants.findIndex(v => v && (v.colorName || "").toString().trim().toLowerCase() === targetColorName);
                        }
                        if (matchedIdx === -1) {
                            matchedIdx = 0;
                        }

                        const v = pEntry.variants[matchedIdx];
                        if (v) {
                            const curStock = typeof v.stockCount === "number" ? v.stockCount : 0;
                            pEntry.variants[matchedIdx] = {
                                ...v,
                                stockCount: curStock + qty,
                                inStock: true
                            };
                        }
                    } else {
                        pEntry.stockCount += qty;
                    }
                }
            }

            // Perform ALL writes
            if (shouldRestock && productWorkingMap.size > 0) {
                for (const pEntry of productWorkingMap.values()) {
                    if (pEntry.variants.length > 0) {
                        const productHasStock = pEntry.variants.some(v => v && v.inStock === true && (typeof v.stockCount !== "number" || v.stockCount > 0));
                        tx.update(pEntry.ref, {
                            variants: pEntry.variants,
                            inStock: productHasStock,
                            updatedAt: FieldValue.serverTimestamp()
                        });
                    } else {
                        tx.update(pEntry.ref, {
                            stockCount: pEntry.stockCount,
                            inStock: pEntry.stockCount > 0,
                            updatedAt: FieldValue.serverTimestamp()
                        });
                    }
                }
            }

            const refundEntry = {
                refundId: refund.id,
                amountInr: actualRefundedInr,
                reason: reason,
                refundedBy: adminEmail,
                refundedAt: new Date().toISOString()
            };

            const responsePayload = {
                success: true,
                refundId: refund.id,
                refundAmountInr: actualRefundedInr,
                totalRefundedInr: finalTotalRefundedInr,
                remainingRefundableInr: Math.max(0, paidAmountInr - finalTotalRefundedInr),
                paymentStatus: isFullyRefunded ? "REFUNDED" : "PARTIALLY_REFUNDED",
                restocked: Boolean(shouldRestock)
            };

            const orderUpdate = {
                paymentStatus: isFullyRefunded ? "REFUNDED" : "PARTIALLY_REFUNDED",
                totalRefundedInr: finalTotalRefundedInr,
                refundAmountInr: finalTotalRefundedInr,
                razorpayRefundId: refund.id,
                refundReason: reason,
                refundedBy: adminEmail,
                refundedAt: FieldValue.serverTimestamp(),
                refundInProgress: false,
                refunds: FieldValue.arrayUnion(refundEntry),
                updatedAt: FieldValue.serverTimestamp()
            };
            if (refundIdemKey) {
                orderUpdate.lastRefundIdempotencyKey = refundIdemKey;
                orderUpdate.lastRefundResponse = responsePayload;
            }

            // Only mark order CANCELLED if fully refunded
            if (isFullyRefunded) {
                orderUpdate.status = "CANCELLED";
            }
            if (shouldRestock) {
                orderUpdate.stockRestocked = true;
            }

            tx.update(orderRef, orderUpdate);
        });

        return {
            success: true,
            refundId: refund.id,
            refundAmountInr: actualRefundedInr,
            totalRefundedInr: finalTotalRefundedInr,
            remainingRefundableInr: Math.max(0, paidAmountInr - finalTotalRefundedInr),
            paymentStatus: isFullyRefunded ? "REFUNDED" : "PARTIALLY_REFUNDED",
            restocked: Boolean(shouldRestock)
        };
    }
);

// ─────────────────────────────────────────────────────────────────────────────
// 7. CALLABLE: razorpayAdmin (Unified Admin-Only Razorpay Control Hub)
// ─────────────────────────────────────────────────────────────────────────────
exports.razorpayAdmin = onCall(
    { secrets: [razorpayKeySecret], cors: true, maxInstances: 20, timeoutSeconds: 60 },
    async (request) => {
        // Strict Admin Gate
        if (
            !request.auth ||
            request.auth.token.email_verified !== true ||
            !request.auth.token.email ||
            !ADMIN_EMAILS.includes(request.auth.token.email.toLowerCase())
        ) {
            throw new HttpsError("permission-denied", "Admin privileges required.");
        }

        const adminEmail = (request.auth.token.email || "").toLowerCase();
        const { action, payload = {} } = request.data || {};

        if (!action || typeof action !== "string") {
            throw new HttpsError("invalid-argument", "Missing or invalid 'action'.");
        }

        const razorpay = getRazorpayClient();

        try {
            switch (action) {
                case "listPayments": {
                    const query = {
                        count: Math.min(50, Math.max(1, Number(payload.count) || 25)),
                        skip: Math.max(0, Number(payload.skip) || 0)
                    };
                    if (payload.from) query.from = Number(payload.from);
                    if (payload.to) query.to = Number(payload.to);

                    const res = await razorpay.payments.all(query);
                    const rawItems = Array.isArray(res.items) ? res.items : (Array.isArray(res) ? res : []);
                    const payments = rawItems.map(p => ({
                        id: p.id,
                        order_id: p.order_id || null,
                        amountInr: Math.round((p.amount || 0) / 100),
                        status: p.status,
                        method: p.method,
                        vpa: p.vpa || null,
                        card: p.card ? {
                            last4: p.card.last4 || null,
                            network: p.card.network || null
                        } : null,
                        bank: p.bank || null,
                        wallet: p.wallet || null,
                        email: p.email || null,
                        contact: p.contact || null,
                        feeInr: typeof p.fee === "number" ? Math.round(p.fee / 100) : 0,
                        taxInr: typeof p.tax === "number" ? Math.round(p.tax / 100) : 0,
                        amountRefundedInr: typeof p.amount_refunded === "number" ? Math.round(p.amount_refunded / 100) : 0,
                        refund_status: p.refund_status || null,
                        rrn: (p.acquirer_data && (p.acquirer_data.rrn || p.acquirer_data.upi_transaction_id)) || null,
                        error_description: p.error_description || null,
                        notes: p.notes || {},
                        created_at: p.created_at
                    }));

                    return { count: res.count || payments.length, items: payments };
                }

                case "capturePayment": {
                    const paymentId = payload.paymentId;
                    const amountInr = Number(payload.amountInr);
                    if (!paymentId || !amountInr || amountInr < 1) {
                        throw new HttpsError("invalid-argument", "Valid 'paymentId' and 'amountInr' (>= 1) are required.");
                    }

                    const payment = await razorpay.payments.capture(paymentId, Math.round(amountInr * 100), "INR");
                    return {
                        success: true,
                        payment: {
                            id: payment.id,
                            order_id: payment.order_id || null,
                            amountInr: Math.round((payment.amount || 0) / 100),
                            status: payment.status,
                            method: payment.method,
                            created_at: payment.created_at
                        }
                    };
                }

                case "listRefunds": {
                    const query = {
                        count: Math.min(50, Math.max(1, Number(payload.count) || 25)),
                        skip: Math.max(0, Number(payload.skip) || 0)
                    };
                    if (payload.from) query.from = Number(payload.from);
                    if (payload.to) query.to = Number(payload.to);

                    const res = await razorpay.refunds.all(query);
                    const rawItems = Array.isArray(res.items) ? res.items : (Array.isArray(res) ? res : []);
                    const refunds = rawItems.map(r => ({
                        id: r.id,
                        payment_id: r.payment_id,
                        amountInr: Math.round((r.amount || 0) / 100),
                        status: r.status,
                        speed_processed: r.speed_processed || null,
                        rrn: (r.acquirer_data && (r.acquirer_data.rrn || r.acquirer_data.arn)) || null,
                        notes: r.notes || {},
                        created_at: r.created_at
                    }));

                    return { count: res.count || refunds.length, items: refunds };
                }

                case "listSettlements": {
                    const query = {
                        count: Math.min(50, Math.max(1, Number(payload.count) || 25)),
                        skip: Math.max(0, Number(payload.skip) || 0)
                    };
                    if (payload.from) query.from = Number(payload.from);
                    if (payload.to) query.to = Number(payload.to);

                    const res = await razorpay.settlements.all(query);
                    const rawItems = Array.isArray(res.items) ? res.items : (Array.isArray(res) ? res : []);
                    const settlements = rawItems.map(s => ({
                        id: s.id,
                        amountInr: Math.round((s.amount || 0) / 100),
                        status: s.status,
                        feesInr: typeof s.fees === "number" ? Math.round(s.fees / 100) : 0,
                        taxInr: typeof s.tax === "number" ? Math.round(s.tax / 100) : 0,
                        utr: s.utr || null,
                        created_at: s.created_at
                    }));

                    return { count: res.count || settlements.length, items: settlements };
                }

                case "listPaymentLinks": {
                    const query = {
                        count: Math.min(30, Math.max(1, Number(payload.count) || 20))
                    };
                    const res = await razorpay.paymentLink.all(query);
                    const rawLinks = Array.isArray(res.payment_links) ? res.payment_links : (Array.isArray(res.items) ? res.items : (Array.isArray(res) ? res : []));
                    const paymentLinks = rawLinks.map(l => ({
                        id: l.id,
                        short_url: l.short_url,
                        amountInr: Math.round((l.amount || 0) / 100),
                        amountPaidInr: Math.round((l.amount_paid || 0) / 100),
                        status: l.status,
                        description: l.description || "",
                        customer: l.customer || {},
                        created_at: l.created_at,
                        expire_by: l.expire_by || null
                    }));

                    return { count: res.count || paymentLinks.length, payment_links: paymentLinks };
                }

                case "createPaymentLink": {
                    const amountInr = Number(payload.amountInr);
                    const description = (payload.description || "").toString().trim();
                    const customerName = (payload.customerName || "").toString().trim();
                    const customerEmail = payload.customerEmail ? payload.customerEmail.toString().trim().toLowerCase() : null;

                    if (!amountInr || amountInr < 1) {
                        throw new HttpsError("invalid-argument", "Amount must be at least ₹1.");
                    }
                    if (!description) {
                        throw new HttpsError("invalid-argument", "Description is required.");
                    }
                    if (!customerName) {
                        throw new HttpsError("invalid-argument", "Customer name is required.");
                    }

                    let rawPhone = (payload.customerPhone || "").toString().replace(/[^0-9]/g, "");
                    if (rawPhone.length === 12 && rawPhone.startsWith("91")) {
                        rawPhone = rawPhone.slice(2);
                    }
                    if (rawPhone.length !== 10) {
                        throw new HttpsError("invalid-argument", "Customer phone must be a valid 10-digit mobile number.");
                    }
                    const formattedPhone = `+91${rawPhone}`;

                    const linkPayload = {
                        amount: Math.round(amountInr * 100),
                        currency: "INR",
                        accept_partial: Boolean(payload.acceptPartial),
                        description: description,
                        customer: {
                            name: customerName,
                            contact: formattedPhone,
                            ...(customerEmail ? { email: customerEmail } : {})
                        },
                        notify: {
                            sms: true,
                            email: Boolean(customerEmail)
                        },
                        reminder_enable: true,
                        notes: {
                            source: "artpoure_admin",
                            createdBy: adminEmail
                        }
                    };

                    const link = await razorpay.paymentLink.create(linkPayload);
                    return {
                        success: true,
                        id: link.id,
                        short_url: link.short_url,
                        status: link.status,
                        amountInr: amountInr
                    };
                }

                case "cancelPaymentLink": {
                    const paymentLinkId = payload.paymentLinkId;
                    if (!paymentLinkId) {
                        throw new HttpsError("invalid-argument", "Missing 'paymentLinkId'.");
                    }
                    await razorpay.paymentLink.cancel(paymentLinkId);
                    return { success: true, status: "cancelled" };
                }

                case "reconcileOrder": {
                    const orderId = payload.orderId;
                    if (!orderId) {
                        throw new HttpsError("invalid-argument", "Missing 'orderId'.");
                    }

                    const orderRef = db.collection("orders").doc(orderId);
                    const orderSnap = await orderRef.get();
                    if (!orderSnap.exists) {
                        throw new HttpsError("not-found", `Order '${orderId}' not found.`);
                    }

                    const orderData = orderSnap.data() || {};
                    let capturedPayment = null;

                    if (orderData.razorpayOrderId) {
                        const paymentsRes = await razorpay.orders.fetchPayments(orderData.razorpayOrderId);
                        const payments = Array.isArray(paymentsRes.items) ? paymentsRes.items : (Array.isArray(paymentsRes) ? paymentsRes : []);
                        capturedPayment = payments.find(p => p.status === "captured" || p.status === "paid");
                    } else if (orderData.razorpayPaymentId) {
                        const p = await razorpay.payments.fetch(orderData.razorpayPaymentId);
                        if (p && (p.status === "captured" || p.status === "paid")) {
                            capturedPayment = p;
                        }
                    }

                    const currentStatus = (orderData.status || "").toUpperCase();
                    const currentPayStatus = (orderData.paymentStatus || "").toUpperCase();
                    const isPending = currentStatus === "PENDING" || currentPayStatus === "PENDING" || currentPayStatus === "PENDING_ADVANCE";

                    if (capturedPayment && isPending) {
                        const isPartialCod = orderData.paymentMethod === "PARTIAL_COD" || orderData.paymentMode === "PARTIAL_COD";
                        const targetPayStatus = isPartialCod ? "PARTIAL_PAID" : "PAID";
                        const updatePayload = {
                            status: "CONFIRMED",
                            paymentStatus: targetPayStatus,
                            razorpayPaymentId: capturedPayment.id,
                            paidAt: FieldValue.serverTimestamp(),
                            updatedAt: FieldValue.serverTimestamp(),
                            reconciledAt: FieldValue.serverTimestamp(),
                            reconciledBy: adminEmail
                        };
                        if (isPartialCod && !orderData.advancePaidInr) {
                            updatePayload.advancePaidInr = Math.round((capturedPayment.amount || 0) / 100);
                        }

                        await orderRef.update(updatePayload);
                        await lockArtClusiveStockForOrder(orderRef, orderData);

                        return {
                            success: true,
                            reconciled: true,
                            paymentStatus: targetPayStatus,
                            razorpayPaymentId: capturedPayment.id
                        };
                    }

                    return {
                        success: true,
                        reconciled: false,
                        paymentStatus: orderData.paymentStatus || "PENDING",
                        razorpayPaymentId: capturedPayment ? capturedPayment.id : (orderData.razorpayPaymentId || null)
                    };
                }

                default:
                    throw new HttpsError("invalid-argument", `Unsupported action '${action}'.`);
            }
        } catch (err) {
            console.error(`razorpayAdmin error [${action}]:`, err);
            if (err instanceof HttpsError) throw err;
            throw new HttpsError(
                "internal",
                (err.error && err.error.description) || err.message || "Razorpay API request failed."
            );
        }
    }
);

// ─────────────────────────────────────────────────────────────────────────────
// 4. REST API Endpoints: /api/payments/...
// ─────────────────────────────────────────────────────────────────────────────
exports.api = onRequest(
    { secrets: [razorpayKeySecret, razorpayWebhookSecret], cors: true, maxInstances: 20 },
    async (req, res) => {
        const path = req.path || "";

        // POST /api/payments/create-order
        if (path === "/api/payments/create-order" || path === "/create-order") {
            if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
            try {
                const { items, shippingAddress, promoCode, paymentMode } = req.body || {};
                if (!Array.isArray(items) || items.length === 0 || items.length > 25) {
                    return res.status(400).json({ error: "Cart must contain between 1 and 25 items" });
                }

                const cleanShippingAddress = sanitizeShippingAddress(shippingAddress);
                const cleanPromoCode = sanitizeText(promoCode, 32, "").toUpperCase();

                let subtotal = 0;
                const verifiedItems = [];
                for (const item of items) {
                    const pid = item && (item.productId || item.id);
                    if (typeof pid !== "string" || !pid.trim() || pid.length > 128) {
                        return res.status(400).json({ error: "Invalid product identifier" });
                    }
                    const qty = Math.max(1, Math.min(10, Math.floor(Number(item.quantity || 1)) || 1));
                    const product = await getAuthoritativeProduct(pid);
                    if (!product) return res.status(404).json({ error: `Product ${pid} not found` });
                    const itemTotal = product.priceInr * qty;
                    subtotal += itemTotal;
                    verifiedItems.push({
                        productId: pid,
                        title: product.title,
                        quantity: qty,
                        unitPriceInr: product.priceInr,
                        totalInr: itemTotal
                    });
                }

                const pricing = calculateOrderPricing(subtotal, cleanPromoCode);
                const mode = paymentMode === "PARTIAL_COD" ? "PARTIAL_COD" : "FULL_ONLINE";
                const isPartialCod = mode === "PARTIAL_COD";
                const chargeAmountInPaise = isPartialCod ? (pricing.codAdvanceInr * 100) : pricing.amountInPaise;

                const firestoreOrderId = generateCollisionFreeOrderId();
                const razorpay = getRazorpayClient();
                const rzpOrder = await razorpay.orders.create({
                    amount: chargeAmountInPaise,
                    currency: "INR",
                    receipt: firestoreOrderId,
                    notes: {
                        paymentMode: mode,
                        firestoreOrderId: firestoreOrderId
                    }
                });

                await db.collection("orders").doc(firestoreOrderId).set({
                    orderId: firestoreOrderId,
                    razorpayOrderId: rzpOrder.id,
                    items: verifiedItems,
                    pricing: pricing,
                    shippingAddress: cleanShippingAddress,
                    status: "PENDING",
                    paymentStatus: isPartialCod ? "PENDING_ADVANCE" : "PENDING",
                    paymentMethod: isPartialCod ? "PARTIAL_COD" : "RAZORPAY",
                    paymentMode: mode,
                    advancePaidInr: isPartialCod ? pricing.codAdvanceInr : pricing.grandTotalInr,
                    balanceDueOnDeliveryInr: isPartialCod ? pricing.codBalanceInr : 0,
                    createdAt: FieldValue.serverTimestamp()
                });

                return res.status(200).json({
                    orderId: rzpOrder.id,
                    amount: rzpOrder.amount,
                    currency: "INR",
                    firestoreOrderId,
                    grandTotalInr: pricing.grandTotalInr,
                    codAdvanceInr: pricing.codAdvanceInr,
                    codBalanceInr: pricing.codBalanceInr,
                    balanceDueOnDeliveryInr: pricing.codBalanceInr,
                    paymentMode: mode,
                    pricing: pricing
                });
            } catch (err) {
                console.error("API create-order error:", err);
                return res.status(500).json({ error: err.message });
            }
        }

        // POST /api/payments/verify
        if (path === "/api/payments/verify" || path === "/verify") {
            if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
            try {
                const { razorpay_order_id, razorpay_payment_id, razorpay_signature, firestoreOrderId } = req.body || {};
                if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
                    return res.status(400).json({ error: "Missing required payment verification parameters" });
                }
                const keySecret = razorpayKeySecret.value() || process.env.RAZORPAY_KEY_SECRET;
                const payload = `${razorpay_order_id}|${razorpay_payment_id}`;
                const expectedSignature = crypto
                    .createHmac("sha256", keySecret)
                    .update(payload)
                    .digest("hex");

                if (!safeCompareHex(expectedSignature, razorpay_signature)) {
                    return res.status(400).json({ error: "Invalid payment signature" });
                }

                if (firestoreOrderId) {
                    const orderRef = db.collection("orders").doc(firestoreOrderId);
                    const orderSnap = await orderRef.get();
                    const currentData = orderSnap.exists ? orderSnap.data() : {};
                    const isPartialCod = currentData.paymentMethod === "PARTIAL_COD" || currentData.paymentMode === "PARTIAL_COD";
                    await orderRef.update({
                        status: "CONFIRMED",
                        paymentStatus: isPartialCod ? "PARTIAL_PAID" : "PAID",
                        razorpayPaymentId: razorpay_payment_id,
                        paidAt: FieldValue.serverTimestamp()
                    });
                    await lockArtClusiveStockForOrder(orderRef, currentData);
                }

                return res.status(200).json({ success: true, message: "Payment verified successfully" });
            } catch (err) {
                console.error("API verify error:", err);
                return res.status(500).json({ error: err.message });
            }
        }

        // Delegate webhook if sent to /api/payments/webhook
        if (path === "/api/payments/webhook" || path === "/webhook") {
            return exports.razorpayWebhook(req, res);
        }

        return res.status(404).json({ error: "Endpoint not found" });
    }
);

function assertAdminCaller(request) {
    if (
        !request.auth ||
        request.auth.token.email_verified !== true ||
        !request.auth.token.email ||
        !ADMIN_EMAILS.includes(request.auth.token.email.toLowerCase())
    ) {
        throw new HttpsError("permission-denied", "Admin privileges required.");
    }
}

async function listAllFirebaseUsers() {
    const users = [];
    let pageToken = undefined;
    do {
        const res = await getAuth().listUsers(1000, pageToken);
        users.push(...res.users);
        pageToken = res.pageToken;
    } while (pageToken && users.length < 5000);
    return users;
}

/**
 * Live Admin Firebase Stats Endpoint
 * Provides aggregated user counts, live viewers total, and live viewers per product.
 */
exports.getAdminFirebaseStats = onCall(
    { cors: true, maxInstances: 20 },
    async (request) => {
        // Strict Admin Auth Check (identical to issueOrderRefund / razorpayAdmin)
        assertAdminCaller(request);

        let totalUsers = 0;
        let registeredUsers = 0;
        let guestUsers = 0;

        try {
            const allUsers = await listAllFirebaseUsers();
            allUsers.forEach((u) => {
                const isRegistered = Boolean(u.email || u.phoneNumber || (u.providerData && u.providerData.length > 0));
                if (isRegistered) {
                    registeredUsers++;
                } else {
                    guestUsers++;
                }
            });
            totalUsers = allUsers.length;
        } catch (authErr) {
            console.error("Error listing users for stats:", authErr);
        }

        let liveViewersNow = 0;
        const viewersByProductMap = new Map();
        try {
            const twoMinutesAgoMs = Date.now() - 2 * 60 * 1000;
            const viewersSnap = await db.collectionGroup("viewers").get();
            viewersSnap.docs.forEach((doc) => {
                const d = doc.data() || {};
                let activeMs = 0;
                if (d.lastActive && typeof d.lastActive.toMillis === "function") {
                    activeMs = d.lastActive.toMillis();
                } else if (d.lastActive && typeof d.lastActive.toDate === "function") {
                    activeMs = d.lastActive.toDate().getTime();
                } else if (typeof d.lastActive === "number") {
                    activeMs = d.lastActive;
                } else if (d.lastActive) {
                    activeMs = new Date(d.lastActive).getTime();
                } else if (d.updatedAt && typeof d.updatedAt.toMillis === "function") {
                    activeMs = d.updatedAt.toMillis();
                }
                if (activeMs >= twoMinutesAgoMs) {
                    liveViewersNow++;
                    const productId = doc.ref.parent && doc.ref.parent.parent ? doc.ref.parent.parent.id : "";
                    if (productId) {
                        viewersByProductMap.set(productId, (viewersByProductMap.get(productId) || 0) + 1);
                    }
                }
            });
        } catch (vErr) {
            console.warn("Could not query viewers collectionGroup:", vErr.message);
            liveViewersNow = 0;
        }

        const liveViewersByProduct = Array.from(viewersByProductMap.entries())
            .map(([productId, count]) => ({ productId, count }))
            .sort((a, b) => b.count - a.count);

        return {
            totalUsers,
            registeredUsers,
            guestUsers,
            liveViewersNow,
            liveViewersByProduct
        };
    }
);

/**
 * Admin Users Directory Endpoint
 * Returns registered Firebase Auth accounts and aggregated/recent anonymous guest sessions.
 */
exports.getAdminUsers = onCall(
    { cors: true, maxInstances: 20 },
    async (request) => {
        assertAdminCaller(request);

        const toMillis = (val) => {
            if (!val) return 0;
            const ms = Date.parse(val);
            return Number.isFinite(ms) ? ms : 0;
        };

        const allUsers = await listAllFirebaseUsers();
        const registered = [];
        const guests = [];
        const oneDayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
        let recentGuestCount24h = 0;

        allUsers.forEach((u) => {
            const createdAtMs = toMillis(u.metadata && u.metadata.creationTime);
            const lastSignInMs = toMillis(u.metadata && u.metadata.lastSignInTime);
            const isRegistered = Boolean(u.email || u.phoneNumber || (u.providerData && u.providerData.length > 0));
            if (isRegistered) {
                const providers = (u.providerData || []).map((p) => p.providerId).filter(Boolean);
                registered.push({
                    uid: u.uid,
                    displayName: u.displayName || "",
                    email: u.email || "",
                    emailVerified: Boolean(u.emailVerified),
                    phoneNumber: u.phoneNumber || "",
                    photoUrl: u.photoURL || "",
                    providers,
                    createdAtMs,
                    lastSignInMs,
                    disabled: Boolean(u.disabled)
                });
            } else {
                const activityMs = Math.max(lastSignInMs, createdAtMs);
                if (activityMs >= oneDayAgoMs) {
                    recentGuestCount24h++;
                }
                guests.push({
                    uid: u.uid,
                    createdAtMs,
                    lastSignInMs
                });
            }
        });

        registered.sort((a, b) => Math.max(b.lastSignInMs, b.createdAtMs) - Math.max(a.lastSignInMs, a.createdAtMs));
        guests.sort((a, b) => Math.max(b.lastSignInMs, b.createdAtMs) - Math.max(a.lastSignInMs, a.createdAtMs));

        return {
            users: registered,
            guestCount: guests.length,
            recentGuestCount24h,
            recentGuests: guests.slice(0, 50)
        };
    }
);

/**
 * Enable/disable a non-admin Firebase Auth user account.
 */
exports.setAdminUserDisabled = onCall(
    { cors: true, maxInstances: 20 },
    async (request) => {
        assertAdminCaller(request);

        const uid = String((request.data && request.data.uid) || "").trim();
        const disabled = Boolean(request.data && request.data.disabled);
        if (!uid) {
            throw new HttpsError("invalid-argument", "User UID is required.");
        }
        if (uid === request.auth.uid) {
            throw new HttpsError("failed-precondition", "You cannot disable your own admin account.");
        }

        const targetUser = await getAuth().getUser(uid);
        if (targetUser.email && ADMIN_EMAILS.includes(targetUser.email.toLowerCase())) {
            throw new HttpsError("failed-precondition", "Allowlisted admin accounts cannot be disabled here.");
        }

        await getAuth().updateUser(uid, { disabled });
        return { ok: true, uid, disabled };
    }
);
