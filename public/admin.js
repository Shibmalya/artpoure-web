// =============================================================================
// ARTPOURE • PRIVATE ATELIER ADMIN PORTAL LOGIC
// Catalog manager with Firebase Storage uploads, Orders & Consultations
// =============================================================================

import {
    auth,
    db,
    storage,
    functions,
    httpsCallable,
    onAuthStateChanged,
    GoogleAuthProvider,
    signInWithPopup,
    signOut,
    collection,
    getDocs,
    doc,
    setDoc,
    getDoc,
    updateDoc,
    deleteDoc,
    onSnapshot,
    query,
    orderBy,
    serverTimestamp,
    ref,
    uploadBytes,
    getDownloadURL,
    deleteObject
} from './firebase-config.js';

// Authorized Admin Emails (must match firestore.rules and storage.rules)
const ADMIN_EMAILS = [
    "artpoure@gmail.com",
    "artpoure.official@gmail.com",
    "admin@artpoure.in",
    "shibmalyaananya@gmail.com",
    "shibmalyada@gmail.com",
    "deyananya98@gmail.com"
];

// Security helpers: HTML escaping & URL/hex sanitization for admin templates
function escapeHtml(val) {
    if (val === null || val === undefined) return '';
    return String(val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safeUrl(url, fallback = '') {
    if (typeof url !== 'string') return fallback;
    const trimmed = url.trim();
    if (!trimmed) return fallback;
    if (/^(https?:\/\/|data:image\/(png|jpe?g|webp|gif|svg\+xml);|blob:|\/|videos\/|images\/)/i.test(trimmed)) {
        return escapeHtml(trimmed);
    }
    return fallback;
}

function safeHex(val, fallback = '#1A1A1A') {
    if (typeof val !== 'string') return fallback;
    const trimmed = val.trim();
    return /^#[0-9A-Fa-f]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

// App State
const state = {
    user: null,
    products: [],
    orders: [],
    appointments: [],
    currentTab: 'dashboard',
    editingProductId: null,
    productFilterCategory: 'ALL',
    productSearchQuery: '',
    orderFilterStatus: 'ALL',
    orderSearchQuery: '',
    consultationFilterStatus: 'ALL',
    consultationSearchQuery: '',
    variantCounter: 0,
    modalPendingAction: null,
    currentRefundOrder: null,
    razorpaySubtab: 'payments',
    razorpaySearchQuery: '',
    razorpayPaymentFilter: 'ALL',
    razorpayData: {
        payments: [],
        settlements: [],
        refunds: [],
        links: []
    },
    razorpayLoaded: false,
    waitlistItems: [],
    waitlistFilterStatus: 'ALL',
    waitlistSearchQuery: '',
    waitlistUnsubscribe: null,
    firebaseStats: {
        totalUsers: 0,
        registeredUsers: 0,
        guestUsers: 0,
        liveViewersNow: 0
    }
};

// DOM Elements
const el = {
    authGate: document.getElementById('authGate'),
    unauthorizedScreen: document.getElementById('unauthorizedScreen'),
    unauthorizedEmailDisplay: document.getElementById('unauthorizedEmailDisplay'),
    unauthorizedSignOutBtn: document.getElementById('unauthorizedSignOutBtn'),
    adminApp: document.getElementById('adminApp'),
    googleSignInBtn: document.getElementById('googleSignInBtn'),
    authErrorMsg: document.getElementById('authErrorMsg'),
    adminUserAvatar: document.getElementById('adminUserAvatar'),
    adminUserName: document.getElementById('adminUserName'),
    adminUserEmail: document.getElementById('adminUserEmail'),
    signOutBtn: document.getElementById('signOutBtn'),
    navTabs: document.querySelectorAll('.nav-tab-btn'),
    tabSections: document.querySelectorAll('.admin-tab-section'),
    productsCountBadge: document.getElementById('productsCountBadge'),
    ordersCountBadge: document.getElementById('ordersCountBadge'),
    consultationsCountBadge: document.getElementById('consultationsCountBadge'),
    waitlistCountBadge: document.getElementById('waitlistCountBadge'),

    // Dashboard Tab
    refreshDashboardBtn: document.getElementById('refreshDashboardBtn'),
    refreshDashboardIcon: document.getElementById('refreshDashboardIcon'),
    dashTodayRevenue: document.getElementById('dashTodayRevenue'),
    dash30DaysRevenue: document.getElementById('dash30DaysRevenue'),
    dashAllTimeRevenue: document.getElementById('dashAllTimeRevenue'),
    dashAov: document.getElementById('dashAov'),
    dashLiveViewers: document.getElementById('dashLiveViewers'),
    dashRegisteredUsers: document.getElementById('dashRegisteredUsers'),
    dashGuestUsers: document.getElementById('dashGuestUsers'),
    dashPendingAppointments: document.getElementById('dashPendingAppointments'),
    dashWaitlistLeads: document.getElementById('dashWaitlistLeads'),
    dashCardConsultations: document.getElementById('dashCardConsultations'),
    dashCardWaitlist: document.getElementById('dashCardWaitlist'),
    dashPendingDispatchCount: document.getElementById('dashPendingDispatchCount'),
    dashShippedCount: document.getElementById('dashShippedCount'),
    dashDeliveredCount: document.getElementById('dashDeliveredCount'),
    dashCancelledCount: document.getElementById('dashCancelledCount'),
    dashboardConflictBanner: document.getElementById('dashboardConflictBanner'),
    dashboardConflictText: document.getElementById('dashboardConflictText'),
    dashboardConflictActionBtn: document.getElementById('dashboardConflictActionBtn'),
    dashTotalProducts: document.getElementById('dashTotalProducts'),
    dashTotalUnits: document.getElementById('dashTotalUnits'),
    dashOutOfStockCount: document.getElementById('dashOutOfStockCount'),
    dashLowStockEmpty: document.getElementById('dashLowStockEmpty'),
    dashLowStockList: document.getElementById('dashLowStockList'),

    // Products Tab
    toggleProductFormBtn: document.getElementById('toggleProductFormBtn'),
    toggleProductFormText: document.getElementById('toggleProductFormText'),
    productFormPanel: document.getElementById('productFormPanel'),
    closeProductFormBtn: document.getElementById('closeProductFormBtn'),
    formPanelTitle: document.getElementById('formPanelTitle'),
    productEditForm: document.getElementById('productEditForm'),
    cancelFormBtn: document.getElementById('cancelFormBtn'),
    variantsContainer: document.getElementById('variantsContainer'),
    addVariantBtn: document.getElementById('addVariantBtn'),
    formProgressFeedback: document.getElementById('formProgressFeedback'),
    formProgressMessage: document.getElementById('formProgressMessage'),
    saveProductBtn: document.getElementById('saveProductBtn'),
    productSearchInput: document.getElementById('productSearchInput'),
    productCategoryFilters: document.getElementById('productCategoryFilters'),
    productsLoadingSpinner: document.getElementById('productsLoadingSpinner'),
    productsEmptyState: document.getElementById('productsEmptyState'),
    productsGrid: document.getElementById('productsGrid'),

    // Orders Tab
    refreshOrdersBtn: document.getElementById('refreshOrdersBtn'),
    orderSearchInput: document.getElementById('orderSearchInput'),
    orderStatusFilters: document.getElementById('orderStatusFilters'),
    ordersLoadingSpinner: document.getElementById('ordersLoadingSpinner'),
    ordersEmptyState: document.getElementById('ordersEmptyState'),
    ordersList: document.getElementById('ordersList'),

    // Consultations Tab
    refreshConsultationsBtn: document.getElementById('refreshConsultationsBtn'),
    consultationSearchInput: document.getElementById('consultationSearchInput'),
    consultationStatusFilters: document.getElementById('consultationStatusFilters'),
    consultationsLoadingSpinner: document.getElementById('consultationsLoadingSpinner'),
    consultationsEmptyState: document.getElementById('consultationsEmptyState'),
    consultationsList: document.getElementById('consultationsList'),

    // Waitlist Tab
    waitlistFilterWaitingCount: document.getElementById('waitlistFilterWaitingCount'),
    waitlistSearchInput: document.getElementById('waitlistSearchInput'),
    waitlistStatusFilters: document.getElementById('waitlistStatusFilters'),
    waitlistLoadingSpinner: document.getElementById('waitlistLoadingSpinner'),
    waitlistEmptyState: document.getElementById('waitlistEmptyState'),
    waitlistList: document.getElementById('waitlistList'),
    refreshWaitlistBtn: document.getElementById('refreshWaitlistBtn'),

    // Modal & Toast
    toastContainer: document.getElementById('toastContainer'),
    confirmModal: document.getElementById('confirmModal'),
    confirmModalTitle: document.getElementById('confirmModalTitle'),
    confirmModalMessage: document.getElementById('confirmModalMessage'),
    confirmModalCancelBtn: document.getElementById('confirmModalCancelBtn'),
    confirmModalProceedBtn: document.getElementById('confirmModalProceedBtn'),

    // Refund Modal
    refundModal: document.getElementById('refundModal'),
    closeRefundModalBtn: document.getElementById('closeRefundModalBtn'),
    refundModalOrderId: document.getElementById('refundModalOrderId'),
    refundModalPaymentId: document.getElementById('refundModalPaymentId'),
    refundModalPaidAmount: document.getElementById('refundModalPaidAmount'),
    refundModalAlreadyRefundedRow: document.getElementById('refundModalAlreadyRefundedRow'),
    refundModalAlreadyRefunded: document.getElementById('refundModalAlreadyRefunded'),
    refundModalRemainingRefundable: document.getElementById('refundModalRemainingRefundable'),
    refundFullAmountBtn: document.getElementById('refundFullAmountBtn'),
    refundAmountInput: document.getElementById('refundAmountInput'),
    refundAmountValidationMsg: document.getElementById('refundAmountValidationMsg'),
    refundReasonInput: document.getElementById('refundReasonInput'),
    refundRestockCheckbox: document.getElementById('refundRestockCheckbox'),
    refundConflictHint: document.getElementById('refundConflictHint'),
    refundPartialRestockHint: document.getElementById('refundPartialRestockHint'),
    refundModalCancelBtn: document.getElementById('refundModalCancelBtn'),
    refundModalConfirmBtn: document.getElementById('refundModalConfirmBtn'),
    refundModalConfirmText: document.getElementById('refundModalConfirmText'),

    // Razorpay Hub
    refreshRazorpayHubBtn: document.getElementById('refreshRazorpayHubBtn'),
    refreshRazorpayIcon: document.getElementById('refreshRazorpayIcon'),
    openCreatePaymentLinkBtn: document.getElementById('openCreatePaymentLinkBtn'),
    kpiCapturedVolume: document.getElementById('kpiCapturedVolume'),
    kpiTotalSettled: document.getElementById('kpiTotalSettled'),
    kpiTotalRefunded: document.getElementById('kpiTotalRefunded'),
    kpiGatewayFees: document.getElementById('kpiGatewayFees'),
    rzpSubtabBtns: document.querySelectorAll('.rzp-subtab-btn'),
    rzpSubtabContents: document.querySelectorAll('.rzp-subtab-content'),
    razorpayLoadingSpinner: document.getElementById('razorpayLoadingSpinner'),
    razorpayLoadingText: document.getElementById('razorpayLoadingText'),
    rzpPaymentsCountBadge: document.getElementById('rzpPaymentsCountBadge'),
    rzpSettlementsCountBadge: document.getElementById('rzpSettlementsCountBadge'),
    rzpRefundsCountBadge: document.getElementById('rzpRefundsCountBadge'),
    rzpLinksCountBadge: document.getElementById('rzpLinksCountBadge'),
    rzpPaymentSearchInput: document.getElementById('rzpPaymentSearchInput'),
    rzpPaymentFilters: document.getElementById('rzpPaymentFilters'),
    rzpPaymentsEmptyState: document.getElementById('rzpPaymentsEmptyState'),
    rzpPaymentsList: document.getElementById('rzpPaymentsList'),
    rzpSettlementsEmptyState: document.getElementById('rzpSettlementsEmptyState'),
    rzpSettlementsList: document.getElementById('rzpSettlementsList'),
    rzpRefundsEmptyState: document.getElementById('rzpRefundsEmptyState'),
    rzpRefundsList: document.getElementById('rzpRefundsList'),
    rzpLinksEmptyState: document.getElementById('rzpLinksEmptyState'),
    rzpLinksList: document.getElementById('rzpLinksList'),

    // Create Payment Link Modal
    createPaymentLinkModal: document.getElementById('createPaymentLinkModal'),
    closeCreatePaymentLinkModalBtn: document.getElementById('closeCreatePaymentLinkModalBtn'),
    createPaymentLinkForm: document.getElementById('createPaymentLinkForm'),
    cancelCreatePaymentLinkBtn: document.getElementById('cancelCreatePaymentLinkBtn'),
    submitCreatePaymentLinkBtn: document.getElementById('submitCreatePaymentLinkBtn'),
    submitCreatePaymentLinkText: document.getElementById('submitCreatePaymentLinkText'),
    linkCustomerName: document.getElementById('linkCustomerName'),
    linkCustomerPhone: document.getElementById('linkCustomerPhone'),
    linkCustomerEmail: document.getElementById('linkCustomerEmail'),
    linkAmountInr: document.getElementById('linkAmountInr'),
    linkDescription: document.getElementById('linkDescription'),
    linkAcceptPartial: document.getElementById('linkAcceptPartial'),
    linkSuccessCard: document.getElementById('linkSuccessCard'),
    generatedLinkInput: document.getElementById('generatedLinkInput'),
    copyGeneratedLinkBtn: document.getElementById('copyGeneratedLinkBtn'),
    shareWhatsappBtn: document.getElementById('shareWhatsappBtn')
};

// =============================================================================
// TOAST NOTIFICATIONS
// =============================================================================
function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : '✦';
    toast.innerHTML = `<span style="color: var(--gold);">${icon}</span> <span>${escapeHtml(message)}</span>`;
    el.toastContainer.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// =============================================================================
// CONFIRMATION DIALOG MODAL
// =============================================================================
function showConfirmModal(title, message, onProceed) {
    el.confirmModalTitle.textContent = title;
    el.confirmModalMessage.textContent = message;
    state.modalPendingAction = onProceed;
    el.confirmModal.style.display = 'flex';
}

function hideConfirmModal() {
    el.confirmModal.style.display = 'none';
    state.modalPendingAction = null;
}

el.confirmModalCancelBtn.addEventListener('click', hideConfirmModal);
el.confirmModalProceedBtn.addEventListener('click', () => {
    if (typeof state.modalPendingAction === 'function') {
        state.modalPendingAction();
    }
    hideConfirmModal();
});

// =============================================================================
// AUTHENTICATION & ACCESS CONTROL
// =============================================================================
function checkAdminAuth(user) {
    if (!user) {
        el.authGate.style.display = 'flex';
        el.unauthorizedScreen.style.display = 'none';
        el.adminApp.style.display = 'none';
        return;
    }

    const email = (user.email || '').toLowerCase().trim();
    const isAllowed = ADMIN_EMAILS.some(allowed => allowed.toLowerCase().trim() === email);

    if (!isAllowed) {
        el.authGate.style.display = 'none';
        el.unauthorizedScreen.style.display = 'flex';
        el.unauthorizedEmailDisplay.textContent = `Signed in as: ${user.email}`;
        el.adminApp.style.display = 'none';
        return;
    }

    // Authorized Admin User
    state.user = user;
    el.authGate.style.display = 'none';
    el.unauthorizedScreen.style.display = 'none';
    el.adminApp.style.display = 'flex';

    el.adminUserName.textContent = user.displayName || 'Curator Admin';
    el.adminUserEmail.textContent = user.email;
    if (user.photoURL) {
        el.adminUserAvatar.src = user.photoURL;
        el.adminUserAvatar.style.display = 'block';
    }

    // Load initial data
    loadAllAdminData();
}

// Google Sign-In
el.googleSignInBtn.addEventListener('click', async () => {
    try {
        el.authErrorMsg.style.display = 'none';
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await signInWithPopup(auth, provider);
    } catch (err) {
        console.error("Google Sign-In Error:", err);
        el.authErrorMsg.textContent = `Authentication failed: ${err.message}`;
        el.authErrorMsg.style.display = 'block';
    }
});

// Sign-Out
function handleSignOut() {
    if (state.waitlistUnsubscribe) {
        state.waitlistUnsubscribe();
        state.waitlistUnsubscribe = null;
    }
    signOut(auth).then(() => {
        state.user = null;
        showToast("Signed out successfully", "info");
    }).catch(err => {
        showToast(`Sign out error: ${err.message}`, "error");
    });
}
el.signOutBtn.addEventListener('click', handleSignOut);
el.unauthorizedSignOutBtn.addEventListener('click', handleSignOut);

// Auth state observer
onAuthStateChanged(auth, user => {
    checkAdminAuth(user);
});

// =============================================================================
// TAB NAVIGATION
// =============================================================================
el.navTabs.forEach(btn => {
    btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        switchTab(tab);
    });
});

function switchTab(tabName) {
    state.currentTab = tabName;
    el.navTabs.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    el.tabSections.forEach(sec => {
        sec.classList.toggle('active', sec.id === `tab-${tabName}`);
    });
    if (tabName === 'dashboard') {
        updateDashboardOverview();
    } else if (tabName === 'razorpay' && !state.razorpayLoaded) {
        fetchRazorpayHubData();
    }
}

// =============================================================================
// LOAD ALL DATA
// =============================================================================
async function loadAllAdminData() {
    subscribeWaitlistRealtime();
    await Promise.all([
        fetchProducts(),
        fetchOrders(),
        fetchConsultations(),
        fetchFirebaseStats()
    ]);
    updateDashboardOverview();
}

// =============================================================================
// TAB 0: DASHBOARD (Live Executive Telemetry & Overview)
// =============================================================================

async function fetchFirebaseStats() {
    try {
        const getStatsCallable = httpsCallable(functions, 'getAdminFirebaseStats');
        const res = await getStatsCallable();
        if (res.data && res.data.success) {
            state.firebaseStats = {
                totalUsers: Number(res.data.totalUsers || 0),
                registeredUsers: Number(res.data.registeredUsers || 0),
                guestUsers: Number(res.data.guestUsers || 0),
                liveViewersNow: Number(res.data.liveViewersNow || 0)
            };
        }
    } catch (err) {
        console.warn("Could not fetch admin firebase stats:", err);
    }
}

function updateDashboardOverview() {
    if (!el.dashTodayRevenue) return;

    const now = new Date();
    const thirtyDaysAgoMs = now.getTime() - (30 * 24 * 60 * 60 * 1000);

    let todayRev = 0;
    let thirtyDaysRev = 0;
    let allTimeRev = 0;
    let payingOrdersCount = 0;

    let pendingDispatchCount = 0;
    let shippedCount = 0;
    let deliveredCount = 0;
    let cancelledCount = 0;
    const conflictedOrders = [];

    (state.orders || []).forEach(ord => {
        const stats = getOrderRefundStats(ord);
        const netOrderInr = Math.max(0, stats.paidAmountInr - stats.alreadyRefundedInr);

        const orderTimeMs = ord.createdAt?.seconds
            ? ord.createdAt.seconds * 1000
            : (ord.createdAt ? new Date(ord.createdAt).getTime() : 0);
        const orderDate = new Date(orderTimeMs);

        // Revenue calculations
        if (stats.paidAmountInr > 0 && !stats.isFullyRefunded) {
            payingOrdersCount++;
        }
        allTimeRev += netOrderInr;

        if (orderDate.getFullYear() === now.getFullYear() &&
            orderDate.getMonth() === now.getMonth() &&
            orderDate.getDate() === now.getDate()) {
            todayRev += netOrderInr;
        }

        if (orderTimeMs >= thirtyDaysAgoMs) {
            thirtyDaysRev += netOrderInr;
        }

        // Fulfillment status counts
        const status = (ord.status || 'CONFIRMED').toUpperCase();
        const payStatus = (ord.paymentStatus || '').toUpperCase();

        if (status === 'CONFLICT_REFUND_REQUIRED' || ord.stockConflict === true || ord.conflictRefundRequired === true) {
            conflictedOrders.push(ord);
        }

        if (status === 'CANCELLED' || payStatus === 'REFUNDED') {
            cancelledCount++;
        } else if (status === 'DELIVERED') {
            deliveredCount++;
        } else if (status === 'SHIPPED') {
            shippedCount++;
        } else {
            // CONFIRMED, PACKED, PROCESSING, PENDING
            pendingDispatchCount++;
        }
    });

    const aov = payingOrdersCount > 0 ? Math.round(allTimeRev / payingOrdersCount) : 0;

    // Render Revenue KPIs
    if (el.dashTodayRevenue) el.dashTodayRevenue.textContent = `₹${todayRev.toLocaleString('en-IN')}`;
    if (el.dash30DaysRevenue) el.dash30DaysRevenue.textContent = `₹${thirtyDaysRev.toLocaleString('en-IN')}`;
    if (el.dashAllTimeRevenue) el.dashAllTimeRevenue.textContent = `₹${allTimeRev.toLocaleString('en-IN')}`;
    if (el.dashAov) el.dashAov.textContent = `₹${aov.toLocaleString('en-IN')}`;

    // Render Stock Conflict Alert Banner
    if (el.dashboardConflictBanner) {
        if (conflictedOrders.length > 0) {
            el.dashboardConflictBanner.style.display = 'flex';
            if (el.dashboardConflictText) {
                el.dashboardConflictText.textContent = `${conflictedOrders.length} order${conflictedOrders.length === 1 ? '' : 's'} require${conflictedOrders.length === 1 ? 's' : ''} an immediate refund due to inventory stock depletion during checkout.`;
            }
        } else {
            el.dashboardConflictBanner.style.display = 'none';
        }
    }

    // Render Audience & Telemetry
    if (el.dashLiveViewers) el.dashLiveViewers.textContent = state.firebaseStats?.liveViewersNow ?? 0;
    if (el.dashRegisteredUsers) el.dashRegisteredUsers.textContent = state.firebaseStats?.registeredUsers ?? 0;
    if (el.dashGuestUsers) el.dashGuestUsers.textContent = state.firebaseStats?.guestUsers ?? 0;

    const pendingAppointments = (state.appointments || []).filter(a => (a.status || 'PENDING').toUpperCase() === 'PENDING').length;
    if (el.dashPendingAppointments) el.dashPendingAppointments.textContent = pendingAppointments;

    const unnotifiedWaitlist = (state.waitlistItems || []).filter(w => w.notified !== true).length;
    if (el.dashWaitlistLeads) el.dashWaitlistLeads.textContent = unnotifiedWaitlist;

    // Render Fulfillment Breakdown
    if (el.dashPendingDispatchCount) el.dashPendingDispatchCount.textContent = pendingDispatchCount;
    if (el.dashShippedCount) el.dashShippedCount.textContent = shippedCount;
    if (el.dashDeliveredCount) el.dashDeliveredCount.textContent = deliveredCount;
    if (el.dashCancelledCount) el.dashCancelledCount.textContent = cancelledCount;

    // Render Inventory Health & Low Stock Watchlist
    const totalSilhouettes = (state.products || []).length;
    let totalUnits = 0;
    let outOfStockCount = 0;
    const lowStockItems = [];

    (state.products || []).forEach(prod => {
        const variants = prod.variants || [];
        const prodStock = variants.reduce((sum, v) => sum + (typeof v.stockCount === 'number' ? v.stockCount : (v.inStock === false ? 0 : 1)), 0);
        totalUnits += prodStock;

        if (prodStock === 0) {
            outOfStockCount++;
        }

        if (prodStock <= 2) {
            lowStockItems.push({
                product: prod,
                totalStock: prodStock
            });
        }
    });

    if (el.dashTotalProducts) el.dashTotalProducts.textContent = totalSilhouettes;
    if (el.dashTotalUnits) el.dashTotalUnits.textContent = totalUnits.toLocaleString('en-IN');
    if (el.dashOutOfStockCount) el.dashOutOfStockCount.textContent = outOfStockCount;

    // Render Low Stock Cards
    lowStockItems.sort((a, b) => a.totalStock - b.totalStock);

    if (el.dashLowStockEmpty && el.dashLowStockList) {
        if (lowStockItems.length === 0) {
            el.dashLowStockEmpty.style.display = 'block';
            el.dashLowStockList.innerHTML = '';
        } else {
            el.dashLowStockEmpty.style.display = 'none';
            el.dashLowStockList.innerHTML = lowStockItems.map(item => {
                const p = item.product;
                const firstVar = (p.variants && p.variants[0]) || {};
                const thumb = p.imageUrl || firstVar.imageUrl || 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=600&q=80';
                const stock = item.totalStock;
                const formattedPrice = Number(p.priceInr || 0).toLocaleString('en-IN');
                const badgeClass = stock === 0 ? 'dash-stock-badge-out' : 'dash-stock-badge-low';
                const badgeLabel = stock === 0 ? 'Out of Stock' : (stock === 1 ? '1 Unit Left' : '2 Units Left');
                const safeThumb = safeUrl(thumb, 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=600&q=80');
                const safeTitle = escapeHtml(p.fullName || p.id);
                const safeId = escapeHtml(p.id);

                return `
                    <div class="dash-low-stock-card" data-product-id="${safeId}">
                        <img src="${safeThumb}" alt="${safeTitle}" class="dash-low-stock-thumb" loading="lazy">
                        <div class="dash-low-stock-info">
                            <h5 class="dash-low-stock-title" title="${safeTitle}">${safeTitle}</h5>
                            <div class="dash-low-stock-meta">
                                <span>₹${formattedPrice}</span>
                                <span>•</span>
                                <span class="${badgeClass}">${badgeLabel}</span>
                            </div>
                        </div>
                        <button class="btn-card-action edit-low-stock-btn" data-id="${safeId}" style="padding: 6px 12px; font-size: 11px; flex: initial;">✎ Edit</button>
                    </div>
                `;
            }).join('');

            const fallbackImg = 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=600&q=80';
            el.dashLowStockList.querySelectorAll('.dash-low-stock-thumb').forEach(img => {
                img.addEventListener('error', () => {
                    if (img.src !== fallbackImg) img.src = fallbackImg;
                }, { once: true });
            });

            el.dashLowStockList.querySelectorAll('.edit-low-stock-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = btn.dataset.id;
                    switchTab('products');
                    editProduct(id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                });
            });
        }
    }
}

// =============================================================================
// TAB 1: PRODUCTS (Catalog Manager)
// =============================================================================

async function fetchProducts() {
    el.productsLoadingSpinner.style.display = 'flex';
    el.productsEmptyState.style.display = 'none';
    el.productsGrid.innerHTML = '';

    try {
        const querySnapshot = await getDocs(collection(db, "products"));
        const items = [];
        querySnapshot.forEach(docSnap => {
            items.push({ id: docSnap.id, ...docSnap.data() });
        });
        state.products = items;
        el.productsCountBadge.textContent = items.length;
        renderProductsGrid();
        updateDashboardOverview();
    } catch (err) {
        console.error("Error fetching products:", err);
        showToast(`Could not load products: ${err.message}`, "error");
    } finally {
        el.productsLoadingSpinner.style.display = 'none';
    }
}

function renderProductsGrid() {
    const queryStr = state.productSearchQuery.toLowerCase().trim();
    const cat = state.productFilterCategory;

    const filtered = state.products.filter(p => {
        let matchesCategory = false;
        if (cat === 'ALL') {
            matchesCategory = true;
        } else if (cat === 'NEW_ARRIVALS') {
            matchesCategory = !!(p.inNewArrivals || p.isNewArrival);
        } else {
            matchesCategory = (p.category && p.category.toUpperCase() === cat);
        }

        const matchesSearch = !queryStr ||
            (p.fullName && p.fullName.toLowerCase().includes(queryStr)) ||
            (p.editorialTitle && p.editorialTitle.toLowerCase().includes(queryStr)) ||
            (p.id && p.id.toLowerCase().includes(queryStr));
        return matchesCategory && matchesSearch;
    });

    if (filtered.length === 0) {
        el.productsEmptyState.style.display = 'block';
        el.productsGrid.innerHTML = '';
        return;
    }

    el.productsEmptyState.style.display = 'none';
    el.productsGrid.innerHTML = filtered.map(prod => {
        const firstVariant = (prod.variants && prod.variants[0]) || {};
        const thumbnail = prod.imageUrl || firstVariant.imageUrl || 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=600&q=80';
        const variantsList = prod.variants || [];
        const formattedPrice = Number(prod.priceInr || 0).toLocaleString('en-IN');
        const isArrival = !!(prod.inNewArrivals || prod.isNewArrival);
        const totalStock = variantsList.reduce((sum, v) => sum + (typeof v.stockCount === 'number' ? v.stockCount : (v.inStock === false ? 0 : 1)), 0);

        const variantDots = variantsList.map(v => {
            const swatch = safeHex(v.swatchHex, '#1A1A1A');
            return `<span class="variant-dot" style="background-color: ${swatch};" title="${escapeHtml(v.colorName || 'Variant')}"></span>`;
        }).join('');

        const safeThumb = safeUrl(thumbnail, 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=600&q=80');
        const safeProdId = escapeHtml(prod.id);
        const safeFullName = escapeHtml(prod.fullName || prod.id);
        const safeEditorial = escapeHtml(prod.editorialTitle || '');
        const safeCategory = escapeHtml(prod.category || 'HEIRLOOM');

        return `
            <div class="product-admin-card" data-product-id="${safeProdId}">
                <div class="card-image-wrap">
                    <img src="${safeThumb}" alt="${safeFullName}" class="card-product-img" loading="lazy">
                    <span class="card-category-badge">${safeCategory}</span>
                    ${isArrival ? '<span class="card-category-badge" style="top: 36px; background: rgba(184, 134, 11, 0.95); color: #fff;">✦ NEW ARRIVAL</span>' : ''}
                    <span class="card-price-badge">₹${formattedPrice}</span>
                </div>
                <div class="card-body">
                    <span class="card-editorial-title">${safeEditorial}</span>
                    <h4 class="card-full-name">${safeFullName}</h4>
                    <div class="card-variants-row">
                        ${variantDots}
                        <span class="variant-count-text">${variantsList.length} color${variantsList.length === 1 ? '' : 's'}</span>
                        <span class="card-stock-badge ${totalStock > 0 ? 'in-stock' : 'out-of-stock'}">${totalStock > 0 ? `Stock: ${totalStock}` : 'OUT OF STOCK'}</span>
                    </div>
                    <div class="card-actions-bar" style="display: flex; flex-wrap: wrap; gap: 6px;">
                        <button class="btn-card-action edit-prod-btn" data-id="${safeProdId}">✎ Edit</button>
                        <button class="btn-card-action toggle-arrival-btn ${isArrival ? 'active' : ''}" data-id="${safeProdId}" style="${isArrival ? 'background: #B8860B; color: #fff; font-weight: 600;' : 'border-color: #B8860B; color: #5C4033;'}">
                            ${isArrival ? '✓ In New Arrivals' : '+ New Arrival'}
                        </button>
                        <button class="btn-card-action danger delete-prod-btn" data-id="${safeProdId}">✕</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    const fallbackProdImg = 'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=600&q=80';
    el.productsGrid.querySelectorAll('.card-product-img').forEach(img => {
        img.addEventListener('error', () => {
            if (img.src !== fallbackProdImg) img.src = fallbackProdImg;
        }, { once: true });
    });

    // Attach card action listeners
    el.productsGrid.querySelectorAll('.edit-prod-btn').forEach(btn => {
        btn.addEventListener('click', () => editProduct(btn.dataset.id));
    });
    el.productsGrid.querySelectorAll('.toggle-arrival-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const id = btn.dataset.id;
            const prod = state.products.find(p => p.id === id);
            if (!prod) return;
            const newStatus = !(prod.inNewArrivals || prod.isNewArrival);
            btn.disabled = true;
            btn.textContent = 'Updating...';
            try {
                await updateDoc(doc(db, "products", id), {
                    inNewArrivals: newStatus,
                    isNewArrival: newStatus,
                    updatedAt: serverTimestamp()
                });
                prod.inNewArrivals = newStatus;
                prod.isNewArrival = newStatus;
                showToast(`"${prod.fullName || id}" ${newStatus ? 'added to' : 'removed from'} New Arrivals!`, "success");
                renderProductsGrid();
            } catch (err) {
                console.error("Error updating New Arrivals status:", err);
                showToast(`Failed to update New Arrivals: ${err.message}`, "error");
                btn.disabled = false;
            }
        });
    });
    el.productsGrid.querySelectorAll('.delete-prod-btn').forEach(btn => {
        btn.addEventListener('click', () => confirmDeleteProduct(btn.dataset.id));
    });
}

// Product search and filter listeners
el.productSearchInput.addEventListener('input', e => {
    state.productSearchQuery = e.target.value;
    renderProductsGrid();
});

el.productCategoryFilters.querySelectorAll('.filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
        el.productCategoryFilters.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        state.productFilterCategory = pill.dataset.category;
        renderProductsGrid();
    });
});

// Toggle Add/Edit Product Panel
function openProductForm(isEditing = false) {
    el.productFormPanel.style.display = 'block';
    el.formPanelTitle.textContent = isEditing ? `Edit Heirloom (${state.editingProductId})` : 'Create New Heirloom Piece';
    el.toggleProductFormText.textContent = 'Close Editor';
    el.productFormPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeProductForm() {
    el.productFormPanel.style.display = 'none';
    el.toggleProductFormText.textContent = 'New Product';
    state.editingProductId = null;
    el.productEditForm.reset();
    document.getElementById('prodId').disabled = false;
    el.variantsContainer.innerHTML = '';
}

el.toggleProductFormBtn.addEventListener('click', () => {
    if (el.productFormPanel.style.display === 'none') {
        initNewProductForm();
        openProductForm(false);
    } else {
        closeProductForm();
    }
});

el.closeProductFormBtn.addEventListener('click', closeProductForm);
el.cancelFormBtn.addEventListener('click', closeProductForm);

// Auto-slugify product ID on new product input
document.getElementById('prodEditorialTitle').addEventListener('input', e => {
    if (!state.editingProductId) {
        const idInput = document.getElementById('prodId');
        if (!idInput.value || idInput.dataset.autoSlugified === 'true') {
            const slug = e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
            if (slug) {
                idInput.value = `${slug}-${Date.now().toString().slice(-4)}`;
                idInput.dataset.autoSlugified = 'true';
            }
        }
    }
});

// Render thumbnail gallery for a variant card
function renderVariantGallery(card) {
    const galleryEl = card.querySelector('.variant-gallery-preview');
    if (!galleryEl) return;
    const images = card._variantImages || [];

    if (images.length === 0) {
        galleryEl.innerHTML = `
            <div class="variant-gallery-empty-prompt">
                <span style="font-size: 16px;">📷</span>
                <span>No photos added yet. Select one or more files below.</span>
            </div>
        `;
        return;
    }

    galleryEl.innerHTML = images.map((img, idx) => `
        <div class="variant-gallery-item" data-index="${idx}">
            <img src="${safeUrl(img.url || img.previewUrl)}" alt="Photo ${idx + 1}">
            ${idx === 0 ? '<span class="primary-badge">Primary</span>' : ''}
            <button type="button" class="btn-remove-thumb" data-index="${idx}" title="Remove photo">✕</button>
        </div>
    `).join('');

    galleryEl.querySelectorAll('.btn-remove-thumb').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const removeIdx = parseInt(btn.dataset.index, 10);
            if (!isNaN(removeIdx) && card._variantImages) {
                card._variantImages.splice(removeIdx, 1);
                renderVariantGallery(card);
            }
        });
    });
}

// Dynamic Variants Builder with Multi-Photo Gallery Support
function createVariantCard(variantData = {}) {
    state.variantCounter++;
    const vId = variantData.id || `var-${state.variantCounter}`;
    const colorName = variantData.colorName || 'Royal Burgundy';
    const swatchHex = safeHex(variantData.swatchHex, '#800020');
    const canvasHex = safeHex(variantData.canvasHex, '#4A0E17');
    const stockCount = typeof variantData.stockCount === 'number'
        ? variantData.stockCount
        : (variantData.inStock === false ? 0 : 1);
    const inStock = stockCount > 0;

    // Collect initial images array from variantData
    const initialImages = Array.isArray(variantData.images) && variantData.images.length > 0
        ? variantData.images
        : (variantData.imageUrl ? [variantData.imageUrl] : []);

    const card = document.createElement('div');
    card.className = 'variant-card';
    card.dataset.variantId = vId;
    card._variantImages = initialImages.filter(Boolean).map(url => ({
        type: 'existing',
        url: url
    }));

    card.innerHTML = `
        <div class="variant-card-top">
            <span class="variant-index-badge">VARIANT • ${escapeHtml(vId.toUpperCase())}</span>
            <button type="button" class="btn-remove-variant">✕ Remove Variant</button>
        </div>
        <div class="variant-grid">
            <div class="form-field-group">
                <label>Color Name *</label>
                <input type="text" class="form-input variant-color-name" value="${escapeHtml(colorName)}" placeholder="e.g. Royal Burgundy" required>
            </div>
            <div class="form-field-group">
                <label>Swatch Hex</label>
                <div class="color-picker-group">
                    <input type="color" class="native-color-input variant-swatch-input" value="${swatchHex}">
                    <span class="color-hex-text variant-swatch-hex">${swatchHex}</span>
                </div>
            </div>
            <div class="form-field-group">
                <label>Canvas Tint Hex</label>
                <div class="color-picker-group">
                    <input type="color" class="native-color-input variant-canvas-input" value="${canvasHex}">
                    <span class="color-hex-text variant-canvas-hex">${canvasHex}</span>
                </div>
            </div>
            <div class="form-field-group variant-stock-group">
                <label>Available Stock (Units) *</label>
                <div class="variant-stock-row">
                    <input type="number" min="0" step="1" class="form-input variant-stock-input" value="${stockCount}">
                    <span class="variant-stock-badge ${inStock ? 'in-stock' : 'out-of-stock'}">
                        ${inStock ? 'IN STOCK' : 'OUT OF STOCK'}
                    </span>
                </div>
            </div>
        </div>

        <div class="variant-photo-section">
            <label style="font-size: 11px; font-weight: 600; color: var(--gold); text-transform: uppercase; letter-spacing: 0.5px;">Photos for this Color Variant (First is Primary Card Photo)</label>
            <div class="variant-gallery-preview"></div>
            <div class="variant-photo-inputs">
                <label style="font-size: 11px; font-weight: 600; color: var(--text-secondary);">Upload Photos (Select one or multiple files):</label>
                <input type="file" class="file-input-custom variant-file-input" accept="image/*" multiple>
                <div style="display: flex; gap: 8px; margin-top: 4px;">
                    <input type="url" class="form-input variant-add-url-input" placeholder="Or paste photo URL here...">
                    <button type="button" class="btn-secondary-action btn-sm variant-add-url-btn">+ Add URL</button>
                </div>
            </div>
        </div>
    `;

    renderVariantGallery(card);

    // Color picker change listeners
    const swatchInput = card.querySelector('.variant-swatch-input');
    const swatchHexSpan = card.querySelector('.variant-swatch-hex');
    swatchInput.addEventListener('input', e => {
        swatchHexSpan.textContent = e.target.value.toUpperCase();
    });

    const canvasInput = card.querySelector('.variant-canvas-input');
    const canvasHexSpan = card.querySelector('.variant-canvas-hex');
    canvasInput.addEventListener('input', e => {
        canvasHexSpan.textContent = e.target.value.toUpperCase();
    });

    // Stock input change listener
    const stockInput = card.querySelector('.variant-stock-input');
    const stockBadge = card.querySelector('.variant-stock-badge');
    stockInput.addEventListener('input', e => {
        const qty = Math.max(0, parseInt(e.target.value, 10) || 0);
        if (qty > 0) {
            stockBadge.textContent = 'IN STOCK';
            stockBadge.className = 'variant-stock-badge in-stock';
        } else {
            stockBadge.textContent = 'OUT OF STOCK';
            stockBadge.className = 'variant-stock-badge out-of-stock';
        }
    });

    // File input multi-selection listener
    const fileInput = card.querySelector('.variant-file-input');
    fileInput.addEventListener('change', e => {
        if (e.target.files && e.target.files.length > 0) {
            for (let i = 0; i < e.target.files.length; i++) {
                const file = e.target.files[i];
                card._variantImages.push({
                    type: 'file',
                    file: file,
                    previewUrl: URL.createObjectURL(file)
                });
            }
            renderVariantGallery(card);
            e.target.value = ''; // Reset so user can select more files if needed
        }
    });

    // Add URL button listener
    const addUrlInput = card.querySelector('.variant-add-url-input');
    const addUrlBtn = card.querySelector('.variant-add-url-btn');
    const addUrlAction = () => {
        const url = addUrlInput.value.trim();
        if (url) {
            card._variantImages.push({
                type: 'existing',
                url: url
            });
            addUrlInput.value = '';
            renderVariantGallery(card);
        }
    };
    addUrlBtn.addEventListener('click', addUrlAction);
    addUrlInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            addUrlAction();
        }
    });

    // Remove variant button
    card.querySelector('.btn-remove-variant').addEventListener('click', () => {
        if (el.variantsContainer.querySelectorAll('.variant-card').length <= 1) {
            showToast("Each product requires at least 1 color variant", "error");
            return;
        }
        card.remove();
    });

    el.variantsContainer.appendChild(card);
}

el.addVariantBtn.addEventListener('click', () => {
    createVariantCard({
        id: `var-${Date.now().toString().slice(-4)}`,
        colorName: 'Midnight Emerald',
        swatchHex: '#0D3822',
        canvasHex: '#082114',
        stockCount: 1,
        inStock: true
    });
});

function initNewProductForm() {
    state.editingProductId = null;
    el.productEditForm.reset();
    document.getElementById('prodId').disabled = false;
    document.getElementById('prodId').dataset.autoSlugified = 'false';
    const newArrivalsCheck = document.getElementById('prodInNewArrivals');
    if (newArrivalsCheck) newArrivalsCheck.checked = false;
    const isCuratedCheck = document.getElementById('prodIsCurated');
    if (isCuratedCheck) isCuratedCheck.checked = false;
    const isTrendingCheck = document.getElementById('prodIsTrending');
    if (isTrendingCheck) isTrendingCheck.checked = false;
    const genderSelect = document.getElementById('prodGender');
    if (genderSelect) genderSelect.value = 'WOMEN';
    const occasionTagsInput = document.getElementById('prodOccasionTags');
    if (occasionTagsInput) occasionTagsInput.value = '';

    el.variantsContainer.innerHTML = '';
    // Default first variant
    createVariantCard({
        id: 'var-1',
        colorName: 'Royal Burgundy',
        swatchHex: '#800020',
        canvasHex: '#4A0E17',
        stockCount: 1,
        inStock: true
    });
}

function editProduct(productId) {
    const prod = state.products.find(p => p.id === productId);
    if (!prod) return;

    state.editingProductId = productId;
    openProductForm(true);

    const idInput = document.getElementById('prodId');
    idInput.value = prod.id;
    idInput.disabled = true;

    document.getElementById('prodEditorialTitle').value = prod.editorialTitle || '';
    document.getElementById('prodFullName').value = prod.fullName || '';
    document.getElementById('prodCategory').value = prod.category || 'SAREES';
    const genderSelect = document.getElementById('prodGender');
    if (genderSelect) genderSelect.value = prod.gender || 'WOMEN';

    const newArrivalsCheck = document.getElementById('prodInNewArrivals');
    if (newArrivalsCheck) {
        newArrivalsCheck.checked = !!(prod.inNewArrivals || prod.isNewArrival);
    }
    const isCuratedCheck = document.getElementById('prodIsCurated');
    if (isCuratedCheck) {
        isCuratedCheck.checked = !!prod.isCurated;
    }
    const isTrendingCheck = document.getElementById('prodIsTrending');
    if (isTrendingCheck) {
        isTrendingCheck.checked = !!prod.isTrending;
    }
    const occasionTagsInput = document.getElementById('prodOccasionTags');
    if (occasionTagsInput) {
        occasionTagsInput.value = Array.isArray(prod.occasionTags) ? prod.occasionTags.join(', ') : (prod.occasionTags || '');
    }

    document.getElementById('prodPriceInr').value = prod.priceInr || '';
    document.getElementById('prodAvailableOptions').value = Array.isArray(prod.availableOptions) ? prod.availableOptions.join(', ') : (prod.availableOptions || '');
    document.getElementById('prodTopLeftSpec').value = prod.topLeftSpec || '';
    document.getElementById('prodTopRightSpec').value = prod.topRightSpec || '';
    document.getElementById('prodTrustBadge').value = prod.trustBadgeText || '';
    document.getElementById('prodDescription').value = prod.description || '';
    document.getElementById('prodDetails').value = prod.details || '';
    document.getElementById('prodCareInstructions').value = prod.careInstructions || '';

    el.variantsContainer.innerHTML = '';
    const variants = (prod.variants && prod.variants.length > 0) ? prod.variants : [{
        id: 'var-1',
        colorName: 'Standard',
        swatchHex: '#800020',
        canvasHex: '#4A0E17',
        imageUrl: prod.imageUrl || '',
        stockCount: 1,
        inStock: true
    }];

    variants.forEach(v => createVariantCard(v));
}

// Delete Product Confirmation
function confirmDeleteProduct(productId) {
    const prod = state.products.find(p => p.id === productId);
    const title = prod ? prod.fullName : productId;
    showConfirmModal(
        "Delete Heirloom Product",
        `Are you sure you want to permanently delete "${title}" (${productId}) from the Artpoure catalog? This action cannot be reversed.`,
        async () => {
            try {
                await deleteDoc(doc(db, "products", productId));
                showToast(`Deleted ${productId} successfully`, "success");
                await fetchProducts();
            } catch (err) {
                console.error("Error deleting product:", err);
                showToast(`Failed to delete product: ${err.message}`, "error");
            }
        }
    );
}

/**
 * Client-Side Image Compression using HTML Canvas before Firebase Storage upload.
 * Resizes proportionally if max(width, height) > maxDimension (default 1200px)
 * and exports as image/webp blob (quality 0.82) with fallback to original file.
 */
async function compressImageToWebP(file, maxDimension = 1200, quality = 0.82) {
    if (!file || !file.type.startsWith('image/')) return file;
    if (file.type.includes('svg')) return file;

    return new Promise((resolve) => {
        const img = new Image();
        const objectUrl = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(objectUrl);
            let { width, height } = img;
            if (width > maxDimension || height > maxDimension) {
                if (width > height) {
                    height = Math.round((height * maxDimension) / width);
                    width = maxDimension;
                } else {
                    width = Math.round((width * maxDimension) / height);
                    height = maxDimension;
                }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            canvas.toBlob((blob) => {
                if (blob && blob.size > 0 && blob.size < file.size) {
                    const baseName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;
                    const webpFile = new File([blob], `${baseName}.webp`, { type: 'image/webp' });
                    resolve(webpFile);
                } else {
                    // Fall back to original file if compression failed or didn't reduce size
                    resolve(file);
                }
            }, 'image/webp', quality);
        };
        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            resolve(file);
        };
        img.src = objectUrl;
    });
}

// Form Submission: Uploads to Firebase Storage + Writes to Firestore
el.productEditForm.addEventListener('submit', async e => {
    e.preventDefault();

    const prodId = document.getElementById('prodId').value.trim();
    const editorialTitle = document.getElementById('prodEditorialTitle').value.trim();
    const fullName = document.getElementById('prodFullName').value.trim();
    const category = document.getElementById('prodCategory').value.trim();
    const gender = document.getElementById('prodGender')?.value?.trim() || 'WOMEN';
    const priceInr = Number(document.getElementById('prodPriceInr').value);
    const availableOptionsRaw = document.getElementById('prodAvailableOptions').value.trim();
    const topLeftSpec = document.getElementById('prodTopLeftSpec').value.trim();
    const topRightSpec = document.getElementById('prodTopRightSpec').value.trim();
    const trustBadgeText = document.getElementById('prodTrustBadge').value.trim();
    const description = document.getElementById('prodDescription').value.trim();
    const details = document.getElementById('prodDetails').value.trim();
    const careInstructions = document.getElementById('prodCareInstructions').value.trim();

    if (!prodId || !fullName || !priceInr || priceInr <= 0) {
        showToast("Please fill in valid Product ID, Title, and Price.", "error");
        return;
    }

    const variantCards = Array.from(el.variantsContainer.querySelectorAll('.variant-card'));
    if (variantCards.length === 0) {
        showToast("Please add at least 1 color variant.", "error");
        return;
    }

    // Lock Form
    el.saveProductBtn.disabled = true;
    el.formProgressFeedback.style.display = 'flex';
    el.formProgressMessage.textContent = "Processing product & photos...";

    try {
        const variantsData = [];

        for (let i = 0; i < variantCards.length; i++) {
            const card = variantCards[i];
            const vId = card.dataset.variantId || `var-${i + 1}`;
            const colorName = card.querySelector('.variant-color-name').value.trim();
            const swatchHex = card.querySelector('.variant-swatch-input').value;
            const canvasHex = card.querySelector('.variant-canvas-input').value;
            const rawQty = card.querySelector('.variant-stock-input').value;
            const stockCount = Math.max(0, parseInt(rawQty, 10) || 0);
            const inStock = stockCount > 0;

            const imageItems = card._variantImages || [];
            if (imageItems.length === 0) {
                throw new Error(`Variant "${colorName}" requires at least 1 photo.`);
            }

            const resolvedUrls = [];
            for (let j = 0; j < imageItems.length; j++) {
                const item = imageItems[j];
                if (item.type === 'existing' && item.url) {
                    resolvedUrls.push(item.url);
                } else if (item.type === 'file' && item.file) {
                    el.formProgressMessage.textContent = `Compressing & uploading photo ${j + 1}/${imageItems.length} for variant "${colorName}"...`;
                    const fileToUpload = await compressImageToWebP(item.file, 1200, 0.82);
                    const fileExt = fileToUpload.type === 'image/webp' ? 'webp' : (fileToUpload.name.split('.').pop() || 'jpg');
                    const storagePath = `products/${prodId}/${vId}_${Date.now()}_${j}.${fileExt}`;
                    const storageRef = ref(storage, storagePath);
                    const snapshot = await uploadBytes(storageRef, fileToUpload);
                    const downloadUrl = await getDownloadURL(snapshot.ref);
                    resolvedUrls.push(downloadUrl);
                }
            }

            if (resolvedUrls.length === 0) {
                throw new Error(`Variant "${colorName}" requires at least 1 valid photo.`);
            }

            variantsData.push({
                id: vId,
                colorName: colorName || `Color ${i + 1}`,
                swatchHex: swatchHex,
                canvasHex: canvasHex,
                imageUrl: resolvedUrls[0],
                images: resolvedUrls,
                stockCount: stockCount,
                inStock: inStock
            });
        }

        el.formProgressMessage.textContent = "Saving product document in Firestore...";

        const availableOptions = availableOptionsRaw
            ? availableOptionsRaw.split(',').map(s => s.trim()).filter(Boolean)
            : ['Free Size'];

        const inNewArrivals = !!(document.getElementById('prodInNewArrivals')?.checked);
        const isCurated = !!(document.getElementById('prodIsCurated')?.checked);
        const isTrending = !!(document.getElementById('prodIsTrending')?.checked);
        const occasionTagsRaw = document.getElementById('prodOccasionTags')?.value?.trim() || '';
        const occasionTags = occasionTagsRaw
            ? occasionTagsRaw.split(',').map(s => s.trim()).filter(Boolean)
            : [];

        const productDoc = {
            id: prodId,
            editorialTitle: editorialTitle.toUpperCase(),
            fullName: fullName,
            category: category,
            gender: gender,
            isCurated: isCurated,
            isTrending: isTrending,
            occasionTags: occasionTags,
            inNewArrivals: inNewArrivals,
            isNewArrival: inNewArrivals,
            priceInr: priceInr,
            availableOptions: availableOptions,
            topLeftSpec: topLeftSpec,
            topRightSpec: topRightSpec,
            trustBadgeText: trustBadgeText,
            description: description,
            details: details,
            careInstructions: careInstructions,
            imageUrl: variantsData[0].imageUrl,
            variants: variantsData,
            updatedAt: serverTimestamp()
        };

        // Write to Firestore products collection
        await setDoc(doc(db, "products", prodId), productDoc, { merge: true });

        showToast(`Heirloom "${fullName}" saved successfully!`, "success");
        closeProductForm();
        await fetchProducts();

    } catch (err) {
        console.error("Save Product Error:", err);
        showToast(`Error saving product: ${err.message}`, "error");
    } finally {
        el.saveProductBtn.disabled = false;
        el.formProgressFeedback.style.display = 'none';
    }
});

// =============================================================================
// TAB 2: ORDERS (Fulfillment & Tracking)
// =============================================================================

async function fetchOrders() {
    el.ordersLoadingSpinner.style.display = 'flex';
    el.ordersEmptyState.style.display = 'none';
    el.ordersList.innerHTML = '';

    try {
        let querySnapshot;
        try {
            querySnapshot = await getDocs(query(collection(db, "orders"), orderBy("createdAt", "desc")));
        } catch (idxErr) {
            console.warn("Index warning, falling back to unordered fetch:", idxErr);
            querySnapshot = await getDocs(collection(db, "orders"));
        }

        const items = [];
        querySnapshot.forEach(docSnap => {
            items.push({ id: docSnap.id, ...docSnap.data() });
        });

        // Fallback in-memory sort by date descending
        items.sort((a, b) => {
            const timeA = a.createdAt?.seconds ? a.createdAt.seconds * 1000 : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
            const timeB = b.createdAt?.seconds ? b.createdAt.seconds * 1000 : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
            return timeB - timeA;
        });

        state.orders = items;
        el.ordersCountBadge.textContent = items.length;
        renderOrdersList();
        updateDashboardOverview();
    } catch (err) {
        console.error("Error fetching orders:", err);
        showToast(`Could not load orders: ${err.message}`, "error");
    } finally {
        el.ordersLoadingSpinner.style.display = 'none';
    }
}

function getOrderRefundStats(ord) {
    const isPartialCod = ord.paymentMethod === 'PARTIAL_COD' || ord.paymentMode === 'PARTIAL_COD';
    const paidAmountInr = isPartialCod
        ? Number(ord.advancePaidInr || (ord.pricing && ord.pricing.codAdvanceInr) || 0)
        : Number((ord.pricing && ord.pricing.grandTotalInr) || ord.grandTotalInr || 0);

    const alreadyRefundedInr = Number(ord.totalRefundedInr || ord.refundAmountInr || 0);
    const remainingRefundableInr = Math.max(0, paidAmountInr - alreadyRefundedInr);
    const rawPayStatus = (ord.paymentStatus || '').toUpperCase();
    const isFullyRefunded = rawPayStatus === 'REFUNDED' || (paidAmountInr > 0 && remainingRefundableInr <= 0);
    const isPartiallyRefunded = !isFullyRefunded && (rawPayStatus === 'PARTIALLY_REFUNDED' || (alreadyRefundedInr > 0 && remainingRefundableInr > 0));

    return { isPartialCod, paidAmountInr, alreadyRefundedInr, remainingRefundableInr, isFullyRefunded, isPartiallyRefunded };
}

function renderOrdersList() {
    const queryStr = state.orderSearchQuery.toLowerCase().trim();
    const filterStatus = state.orderFilterStatus;

    const filtered = state.orders.filter(ord => {
        const status = (ord.status || 'CONFIRMED').toUpperCase();
        const payMethod = (ord.paymentMethod || 'RAZORPAY').toUpperCase();
        const rawPayStatus = (ord.paymentStatus || '').toUpperCase();
        const payStatus = rawPayStatus || (payMethod === 'COD' ? 'PENDING_COD' : 'PENDING');

        let matchesFilter = false;
        if (filterStatus === 'ALL') matchesFilter = true;
        else if (filterStatus === 'PAID') matchesFilter = payStatus === 'PAID' || payStatus === 'COLLECTED';
        else if (filterStatus === 'PENDING') matchesFilter = payStatus === 'PENDING' || payStatus === 'PENDING_COD' || status === 'PENDING';
        else if (filterStatus === 'COD') matchesFilter = payMethod === 'COD';
        else if (filterStatus === 'SHIPPED') matchesFilter = status === 'SHIPPED';
        else if (filterStatus === 'DELIVERED') matchesFilter = status === 'DELIVERED';
        else if (filterStatus === 'REFUNDED') matchesFilter = payStatus === 'REFUNDED' || payStatus === 'PARTIALLY_REFUNDED';

        const matchesSearch = !queryStr ||
            (ord.id && ord.id.toLowerCase().includes(queryStr)) ||
            (ord.shippingAddress?.receiverName && ord.shippingAddress.receiverName.toLowerCase().includes(queryStr)) ||
            (ord.shippingAddress?.receiverPhone && ord.shippingAddress.receiverPhone.includes(queryStr));

        return matchesFilter && matchesSearch;
    });

    if (filtered.length === 0) {
        el.ordersEmptyState.style.display = 'block';
        el.ordersList.innerHTML = '';
        return;
    }

    el.ordersEmptyState.style.display = 'none';
    el.ordersList.innerHTML = filtered.map(ord => {
        const orderId = ord.orderId || ord.id;
        const dateStr = ord.createdAt?.seconds
            ? new Date(ord.createdAt.seconds * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
            : (ord.createdAt ? new Date(ord.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Recent');

        const addr = ord.shippingAddress || {};
        const fullAddr = [addr.houseFlat, addr.floor, addr.street, addr.area, addr.city, addr.pinCode].filter(Boolean).join(', ');

        const pricing = ord.pricing || {};
        const grandTotal = pricing.grandTotalInr || ord.grandTotalInr || 0;
        const formattedTotal = Number(grandTotal).toLocaleString('en-IN');

        const payMethod = ord.paymentMethod || 'RAZORPAY';
        const rawPayStatus = (ord.paymentStatus || '').toUpperCase();
        const payStatus = rawPayStatus || (payMethod === 'COD' ? 'PENDING_COD' : 'PENDING');
        const fulfillmentStatus = (ord.status || 'CONFIRMED').toUpperCase();
        const trackingNum = ord.trackingNumber || '';
        const courier = ord.courierName || '';

        const itemsList = ord.items || [];
        const itemsRows = itemsList.map(item => {
            const title = escapeHtml(item.fullName || item.title || item.productId || 'Heirloom');
            const color = escapeHtml(item.colorName || item.variantId || 'Standard');
            const qty = Math.max(1, Number(item.quantity || 1));
            const price = Number(item.unitPriceInr || item.priceInr || 0).toLocaleString('en-IN');
            return `
                <tr>
                    <td><strong>${title}</strong><br><small style="color: var(--gold);">${color}</small></td>
                    <td>${qty}</td>
                    <td>₹${price}</td>
                </tr>
            `;
        }).join('');

        const stats = getOrderRefundStats(ord);
        const hasConflict = Boolean(ord.stockConflict || fulfillmentStatus === 'CONFLICT_REFUND_REQUIRED');
        const rzpPayId = ord.razorpayPaymentId || '';
        const canRefund = rzpPayId.startsWith('pay_') && stats.remainingRefundableInr > 0 && (
            payStatus === 'PAID' ||
            payStatus === 'PARTIAL_PAID' ||
            payStatus === 'PARTIALLY_REFUNDED' ||
            hasConflict
        );

        let payStatusClass = 'pending';
        let payBadgeText = '';

        if (stats.isFullyRefunded) {
            payStatusClass = 'refunded';
            const shortRefundId = ord.razorpayRefundId || 'PROCESSED';
            payBadgeText = `REFUNDED • ₹${stats.alreadyRefundedInr.toLocaleString('en-IN')} (${shortRefundId})`;
        } else if (stats.isPartiallyRefunded) {
            payStatusClass = 'partially_refunded';
            payBadgeText = `PARTIALLY REFUNDED • ₹${stats.alreadyRefundedInr.toLocaleString('en-IN')} / ₹${stats.paidAmountInr.toLocaleString('en-IN')}`;
        } else if (payMethod === 'COD') {
            payStatusClass = (payStatus === 'COLLECTED' ? 'paid' : 'cod');
            payBadgeText = (payStatus === 'COLLECTED' ? 'COD: COLLECTED' : 'COD: PENDING_COD');
        } else if (payStatus === 'PARTIAL_PAID') {
            payStatusClass = 'pending';
            payBadgeText = `PARTIAL PAID (₹${Number(ord.advancePaidInr || 299).toLocaleString('en-IN')})`;
        } else if (payStatus === 'PAID' || payStatus === 'COLLECTED') {
            payStatusClass = 'paid';
            payBadgeText = 'PREPAID: PAID';
        } else {
            payStatusClass = 'pending';
            payBadgeText = 'PREPAID: PENDING';
        }

        const fulfillStatusClass = fulfillmentStatus.toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const safeDocId = escapeHtml(ord.id);
        const safeOrderId = escapeHtml(orderId);
        const safeReceiverName = escapeHtml(addr.receiverName || 'Guest Client');
        const safePhoneText = escapeHtml(addr.receiverPhone || 'No Phone');
        const safePhoneTel = escapeHtml(String(addr.receiverPhone || '').replace(/[^0-9+]/g, ''));
        const safeFullAddr = escapeHtml(fullAddr || 'No address details');
        const safeRzpPayId = escapeHtml(ord.razorpayPaymentId || '');

        return `
            <div class="order-card ${hasConflict ? 'has-conflict' : ''}" data-order-id="${safeDocId}">
                <div class="order-card-header">
                    <div class="order-id-wrap">
                        <span class="order-id-badge">${safeOrderId}</span>
                        <span class="order-date-text">• ${escapeHtml(dateStr)}</span>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <span class="status-badge ${payStatusClass}">${escapeHtml(payBadgeText)}</span>
                        <span class="status-badge ${fulfillStatusClass}">${escapeHtml(fulfillmentStatus)}</span>
                    </div>
                </div>

                ${hasConflict ? `
                    <div style="background: rgba(229, 57, 53, 0.18); border: 1.5px solid #E53935; border-radius: 8px; padding: 12px 16px; margin-bottom: 14px; color: #FFCDD2; font-size: 13px; font-weight: 600; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
                        <div>⚠️ <strong>STOCK CONFLICT DETECTED:</strong> ${escapeHtml(ord.conflictReason || '1-of-1 piece was claimed in another checkout. Please issue an immediate refund.')}</div>
                        ${canRefund ? `
                            <button type="button" class="btn-danger-action btn-sm issue-refund-btn" data-id="${safeDocId}" style="padding: 5px 14px; font-size: 12px;">
                                <span>💸 Issue Refund (₹${stats.remainingRefundableInr.toLocaleString('en-IN')})</span>
                            </button>
                        ` : ''}
                    </div>
                ` : ''}

                <div class="order-card-grid">
                    <div class="order-info-column">
                        <span class="order-info-label">Customer</span>
                        <span class="order-info-value"><strong>${safeReceiverName}</strong></span>
                        <span class="order-info-value"><a href="tel:${safePhoneTel}">📞 ${safePhoneText}</a></span>
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Shipping Destination</span>
                        <span class="order-info-value">${safeFullAddr}</span>
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Payment & Grand Total</span>
                        <span class="order-info-value" style="font-size: 16px; font-weight: 700; color: var(--gold);">₹${formattedTotal}</span>
                        <span class="order-info-value" style="font-size: 11px; color: var(--text-muted);">${safeRzpPayId ? `Razorpay ID: ${safeRzpPayId}` : (payMethod === 'COD' ? `Insured COD (${escapeHtml(payStatus)})` : escapeHtml(payMethod))}</span>
                    </div>
                </div>

                <!-- Itemized Products Table -->
                <table class="order-items-table">
                    <thead>
                        <tr>
                            <th>Item & Variant</th>
                            <th>Qty</th>
                            <th>Price</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${itemsRows}
                    </tbody>
                </table>

                <!-- Inline Fulfillment & Payment Status Manager -->
                <div class="order-fulfillment-box" style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <label style="font-size: 11px; font-weight: 600; color: var(--gold);">FULFILLMENT:</label>
                        <select class="fulfillment-select order-status-select" data-id="${safeDocId}">
                            <option value="CONFIRMED" ${fulfillmentStatus === 'CONFIRMED' ? 'selected' : ''}>CONFIRMED</option>
                            <option value="PACKED" ${fulfillmentStatus === 'PACKED' ? 'selected' : ''}>PACKED</option>
                            <option value="SHIPPED" ${fulfillmentStatus === 'SHIPPED' ? 'selected' : ''}>SHIPPED</option>
                            <option value="DELIVERED" ${fulfillmentStatus === 'DELIVERED' ? 'selected' : ''}>DELIVERED</option>
                            <option value="CANCELLED" ${fulfillmentStatus === 'CANCELLED' ? 'selected' : ''}>CANCELLED</option>
                            <option value="CONFLICT_REFUND_REQUIRED" ${fulfillmentStatus === 'CONFLICT_REFUND_REQUIRED' ? 'selected' : ''}>CONFLICT: REFUND REQUIRED</option>
                        </select>
                    </div>

                    <div style="display: flex; align-items: center; gap: 6px;">
                        <label style="font-size: 11px; font-weight: 600; color: var(--gold);">PAYMENT:</label>
                        <select class="fulfillment-select order-payment-status-select" data-id="${safeDocId}">
                            ${payMethod === 'COD' ? `
                                <option value="PENDING_COD" ${payStatus === 'PENDING_COD' ? 'selected' : ''}>COD: PENDING_COD</option>
                                <option value="COLLECTED" ${payStatus === 'COLLECTED' ? 'selected' : ''}>COD: COLLECTED</option>
                                <option value="CANCELLED" ${payStatus === 'CANCELLED' ? 'selected' : ''}>CANCELLED</option>
                            ` : `
                                <option value="PAID" ${payStatus === 'PAID' ? 'selected' : ''}>PREPAID: PAID</option>
                                <option value="PENDING" ${payStatus === 'PENDING' ? 'selected' : ''}>PREPAID: PENDING</option>
                                <option value="PARTIALLY_REFUNDED" ${payStatus === 'PARTIALLY_REFUNDED' ? 'selected' : ''}>PARTIALLY REFUNDED</option>
                                <option value="REFUNDED" ${payStatus === 'REFUNDED' ? 'selected' : ''}>REFUNDED</option>
                                <option value="FAILED" ${payStatus === 'FAILED' ? 'selected' : ''}>FAILED</option>
                            `}
                        </select>
                    </div>

                    <input type="text" class="fulfillment-input order-courier-input" placeholder="Courier (e.g. BlueDart)" value="${escapeHtml(courier)}" data-id="${safeDocId}" style="max-width: 140px;">
                    <input type="text" class="fulfillment-input order-tracking-input" placeholder="AWB / Tracking #" value="${escapeHtml(trackingNum)}" data-id="${safeDocId}" style="max-width: 140px;">

                    <button class="btn-primary-action btn-sm save-fulfillment-btn" data-id="${safeDocId}">
                        <span>Save Update</span>
                    </button>

                    ${(ord.razorpayOrderId && (payStatus === 'PENDING' || payStatus === 'PENDING_ADVANCE')) ? `
                        <button type="button" class="btn-secondary-action btn-sm sync-razorpay-btn" data-id="${safeDocId}" title="Reconcile live payment status with Razorpay" style="padding: 4px 10px; font-size: 11px;">
                            <span>↻ Sync Razorpay</span>
                        </button>
                    ` : ''}

                    ${canRefund ? `
                        <button type="button" class="btn-danger-action btn-sm issue-refund-btn" data-id="${safeDocId}" style="background: rgba(229, 57, 53, 0.2); border: 1px solid #E53935; color: #FFCDD2;">
                            <span>💸 Issue Refund ${stats.isPartiallyRefunded ? `(₹${stats.remainingRefundableInr.toLocaleString('en-IN')} Left)` : ''}</span>
                        </button>
                    ` : ''}

                    ${stats.isFullyRefunded ? `
                        <span style="font-size: 11px; color: #EF5350; font-weight: 600; padding: 4px 8px; background: rgba(239, 83, 80, 0.1); border-radius: 4px;">
                            ✓ Fully Refunded (₹${stats.alreadyRefundedInr.toLocaleString('en-IN')}) via Razorpay
                        </span>
                    ` : ''}

                    ${stats.isPartiallyRefunded ? `
                        <span style="font-size: 11px; color: #FFB74D; font-weight: 600; padding: 4px 8px; background: rgba(255, 183, 77, 0.1); border-radius: 4px;">
                            ℹ️ Refunded ₹${stats.alreadyRefundedInr.toLocaleString('en-IN')} • ₹${stats.remainingRefundableInr.toLocaleString('en-IN')} remaining
                        </span>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');

    // Attach fulfillment save listeners
    el.ordersList.querySelectorAll('.save-fulfillment-btn').forEach(btn => {
        btn.addEventListener('click', () => saveOrderFulfillment(btn.dataset.id));
    });

    // Attach sync razorpay listeners
    el.ordersList.querySelectorAll('.sync-razorpay-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const orderDocId = btn.dataset.id;
            btn.disabled = true;
            btn.innerHTML = '<span>Syncing...</span>';
            try {
                const razorpayAdminCallable = httpsCallable(functions, 'razorpayAdmin');
                const result = await razorpayAdminCallable({
                    action: 'reconcileOrder',
                    payload: { orderId: orderDocId }
                });
                const resData = result.data || {};
                if (resData.reconciled) {
                    showToast(`Order reconciled! Status: ${resData.paymentStatus} (${resData.razorpayPaymentId || ''})`, 'success');
                } else {
                    showToast(resData.message || 'No captured payment found yet on Razorpay.', 'info');
                }
                await fetchOrders();
            } catch (err) {
                console.error('Order reconcile error:', err);
                showToast(`Sync failed: ${err.message || err}`, 'error');
                btn.disabled = false;
                btn.innerHTML = '<span>↻ Sync Razorpay</span>';
            }
        });
    });

    // Attach refund trigger listeners
    el.ordersList.querySelectorAll('.issue-refund-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            openRefundModal(btn.dataset.id);
        });
    });
}

// Order fulfillment updates
async function saveOrderFulfillment(docId) {
    const card = el.ordersList.querySelector(`.order-card[data-order-id="${docId}"]`);
    if (!card) return;

    const statusSelect = card.querySelector('.order-status-select');
    const paymentStatusSelect = card.querySelector('.order-payment-status-select');
    const courierInput = card.querySelector('.order-courier-input');
    const trackingInput = card.querySelector('.order-tracking-input');
    const saveBtn = card.querySelector('.save-fulfillment-btn');

    const newStatus = statusSelect.value;
    const newPaymentStatus = paymentStatusSelect ? paymentStatusSelect.value : null;
    const courierVal = courierInput.value.trim();
    const trackingVal = trackingInput.value.trim();

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
        const updatePayload = {
            status: newStatus,
            courierName: courierVal,
            trackingNumber: trackingVal,
            updatedAt: serverTimestamp()
        };
        if (newPaymentStatus) {
            updatePayload.paymentStatus = newPaymentStatus;
            if (newPaymentStatus === 'COLLECTED' || newPaymentStatus === 'PAID') {
                updatePayload.paidAt = serverTimestamp();
            }
        }

        await updateDoc(doc(db, "orders", docId), updatePayload);

        showToast(`Order ${docId} updated: ${newStatus} (${newPaymentStatus || ''})`, "success");
        await fetchOrders();
    } catch (err) {
        console.error("Order fulfillment update error:", err);
        showToast(`Failed to update order: ${err.message}`, "error");
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Update';
    }
}

// =============================================================================
// RAZORPAY 1-CLICK REFUND ENGINE (Admin-Only Callable)
// =============================================================================

function openRefundModal(orderId) {
    const ord = state.orders.find(o => o.id === orderId || o.orderId === orderId);
    if (!ord) return;

    state.currentRefundOrder = ord;
    const stats = getOrderRefundStats(ord);
    const fulfillmentStatus = (ord.status || 'CONFIRMED').toUpperCase();
    const hasConflict = Boolean(ord.stockConflict || fulfillmentStatus === 'CONFLICT_REFUND_REQUIRED');

    el.refundModalOrderId.textContent = ord.orderId || ord.id;
    el.refundModalPaymentId.textContent = ord.razorpayPaymentId || 'N/A';

    el.refundModalPaidAmount.textContent = `₹${stats.paidAmountInr.toLocaleString('en-IN')}${stats.isPartialCod ? ' (Partial-COD Advance)' : ''}`;

    if (stats.alreadyRefundedInr > 0) {
        el.refundModalAlreadyRefunded.textContent = `₹${stats.alreadyRefundedInr.toLocaleString('en-IN')}`;
        el.refundModalAlreadyRefundedRow.style.display = 'flex';
    } else {
        el.refundModalAlreadyRefundedRow.style.display = 'none';
    }

    el.refundModalRemainingRefundable.textContent = `₹${stats.remainingRefundableInr.toLocaleString('en-IN')}`;

    el.refundAmountInput.max = stats.remainingRefundableInr;
    el.refundAmountInput.value = stats.remainingRefundableInr;
    el.refundFullAmountBtn.textContent = `Full Remaining (₹${stats.remainingRefundableInr.toLocaleString('en-IN')})`;

    if (hasConflict) {
        el.refundReasonInput.value = 'Stock conflict / item unavailable';
        el.refundRestockCheckbox.checked = false;
        if (el.refundConflictHint) el.refundConflictHint.style.display = 'block';
        if (el.refundPartialRestockHint) el.refundPartialRestockHint.style.display = 'none';
    } else if (stats.isPartiallyRefunded) {
        el.refundReasonInput.value = 'Goodwill adjustment / partial return';
        el.refundRestockCheckbox.checked = false;
        if (el.refundConflictHint) el.refundConflictHint.style.display = 'none';
        if (el.refundPartialRestockHint) el.refundPartialRestockHint.style.display = 'block';
    } else {
        el.refundReasonInput.value = 'Customer request / Order cancelled';
        el.refundRestockCheckbox.checked = true;
        if (el.refundConflictHint) el.refundConflictHint.style.display = 'none';
        if (el.refundPartialRestockHint) el.refundPartialRestockHint.style.display = 'none';
    }

    validateRefundAmount();
    el.refundModal.style.display = 'flex';
}

function validateRefundAmount() {
    if (!state.currentRefundOrder) return false;
    const stats = getOrderRefundStats(state.currentRefundOrder);
    const val = Number(el.refundAmountInput.value);

    if (!val || isNaN(val) || val < 1) {
        el.refundAmountValidationMsg.textContent = 'Please enter a refund amount of at least ₹1.';
        el.refundAmountValidationMsg.style.display = 'block';
        el.refundModalConfirmBtn.disabled = true;
        el.refundModalConfirmText.textContent = 'Invalid Amount';
        return false;
    }

    if (val > stats.remainingRefundableInr) {
        el.refundAmountValidationMsg.textContent = `Amount cannot exceed max refundable balance of ₹${stats.remainingRefundableInr.toLocaleString('en-IN')}.`;
        el.refundAmountValidationMsg.style.display = 'block';
        el.refundModalConfirmBtn.disabled = true;
        el.refundModalConfirmText.textContent = 'Amount Exceeds Balance';
        return false;
    }

    el.refundAmountValidationMsg.style.display = 'none';
    el.refundModalConfirmBtn.disabled = false;
    el.refundModalConfirmText.textContent = `Refund ₹${Math.round(val).toLocaleString('en-IN')}`;

    // Smart restock toggle: if partial refund (< max refundable), auto-uncheck restock (unless conflict)
    const fulfillmentStatus = (state.currentRefundOrder.status || 'CONFIRMED').toUpperCase();
    const hasConflict = Boolean(state.currentRefundOrder.stockConflict || fulfillmentStatus === 'CONFLICT_REFUND_REQUIRED');
    if (!hasConflict) {
        if (val < stats.remainingRefundableInr) {
            el.refundRestockCheckbox.checked = false;
            if (el.refundPartialRestockHint) el.refundPartialRestockHint.style.display = 'block';
        } else {
            el.refundRestockCheckbox.checked = true;
            if (el.refundPartialRestockHint) el.refundPartialRestockHint.style.display = 'none';
        }
    }

    return true;
}

function closeRefundModal() {
    if (el.refundModal) el.refundModal.style.display = 'none';
    state.currentRefundOrder = null;
}

async function executeRefund() {
    if (!state.currentRefundOrder) return;
    if (!validateRefundAmount()) return;

    const ord = state.currentRefundOrder;
    const requestedAmount = Math.round(Number(el.refundAmountInput.value));
    const reasonVal = el.refundReasonInput.value.trim() || 'Admin initiated refund';
    const shouldRestock = el.refundRestockCheckbox.checked;

    el.refundModalConfirmBtn.disabled = true;
    el.refundModalConfirmText.textContent = 'Processing Refund via Razorpay...';

    try {
        const issueOrderRefundCallable = httpsCallable(functions, 'issueOrderRefund');
        const result = await issueOrderRefundCallable({
            orderId: ord.id,
            refundAmountInr: requestedAmount,
            reason: reasonVal,
            restockInventory: shouldRestock
        });

        const data = result.data || {};
        const refundId = data.refundId || 'Processed';
        const refundAmt = data.refundAmountInr ? ` (₹${Number(data.refundAmountInr).toLocaleString('en-IN')})` : '';
        const remainingMsg = data.remainingRefundableInr > 0 ? ` • ₹${Number(data.remainingRefundableInr).toLocaleString('en-IN')} remaining` : ' • Fully Refunded';
        const restockMsg = data.restocked ? ' • Inventory Restocked' : '';

        showToast(`Refund processed successfully! ID: ${refundId}${refundAmt}${remainingMsg}${restockMsg}`, 'success');
        closeRefundModal();
        await fetchOrders();
    } catch (err) {
        console.error('Error issuing refund:', err);
        showToast(`Refund failed: ${err.message || err}`, 'error');
        el.refundModalConfirmBtn.disabled = false;
        validateRefundAmount();
    }
}

if (el.closeRefundModalBtn) {
    el.closeRefundModalBtn.addEventListener('click', closeRefundModal);
}
if (el.refundModalCancelBtn) {
    el.refundModalCancelBtn.addEventListener('click', closeRefundModal);
}
if (el.refundModalConfirmBtn) {
    el.refundModalConfirmBtn.addEventListener('click', executeRefund);
}
if (el.refundAmountInput) {
    el.refundAmountInput.addEventListener('input', validateRefundAmount);
}
if (el.refundFullAmountBtn) {
    el.refundFullAmountBtn.addEventListener('click', () => {
        if (!state.currentRefundOrder) return;
        const stats = getOrderRefundStats(state.currentRefundOrder);
        el.refundAmountInput.value = stats.remainingRefundableInr;
        validateRefundAmount();
    });
}

el.refreshOrdersBtn.addEventListener('click', fetchOrders);

el.orderSearchInput.addEventListener('input', e => {
    state.orderSearchQuery = e.target.value;
    renderOrdersList();
});

el.orderStatusFilters.querySelectorAll('.filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
        el.orderStatusFilters.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        state.orderFilterStatus = pill.dataset.status;
        renderOrdersList();
    });
});

// =============================================================================
// TAB 3: CONSULTATIONS (Atelier Appointments)
// =============================================================================

async function fetchConsultations() {
    el.consultationsLoadingSpinner.style.display = 'flex';
    el.consultationsEmptyState.style.display = 'none';
    el.consultationsList.innerHTML = '';

    try {
        let querySnapshot;
        try {
            querySnapshot = await getDocs(query(collection(db, "appointments"), orderBy("bookedAt", "desc")));
        } catch (idxErr) {
            console.warn("Index warning, falling back to unordered fetch:", idxErr);
            querySnapshot = await getDocs(collection(db, "appointments"));
        }

        const items = [];
        querySnapshot.forEach(docSnap => {
            items.push({ id: docSnap.id, ...docSnap.data() });
        });

        items.sort((a, b) => {
            const timeA = a.bookedAt ? new Date(a.bookedAt).getTime() : 0;
            const timeB = b.bookedAt ? new Date(b.bookedAt).getTime() : 0;
            return timeB - timeA;
        });

        state.appointments = items;
        el.consultationsCountBadge.textContent = items.length;
        renderConsultationsList();
        updateDashboardOverview();
    } catch (err) {
        console.error("Error fetching consultations:", err);
        showToast(`Could not load consultations: ${err.message}`, "error");
    } finally {
        el.consultationsLoadingSpinner.style.display = 'none';
    }
}

function renderConsultationsList() {
    const queryStr = state.consultationSearchQuery.toLowerCase().trim();
    const filterStatus = state.consultationFilterStatus;

    const filtered = state.appointments.filter(apt => {
        const status = (apt.status || 'CONFIRMED').toUpperCase();
        const matchesFilter = (filterStatus === 'ALL') || (status === filterStatus);
        const matchesSearch = !queryStr ||
            (apt.clientName && apt.clientName.toLowerCase().includes(queryStr)) ||
            (apt.clientPhone && apt.clientPhone.includes(queryStr)) ||
            (apt.preferredWeave && apt.preferredWeave.toLowerCase().includes(queryStr));
        return matchesFilter && matchesSearch;
    });

    if (filtered.length === 0) {
        el.consultationsEmptyState.style.display = 'block';
        el.consultationsList.innerHTML = '';
        return;
    }

    el.consultationsEmptyState.style.display = 'none';
    el.consultationsList.innerHTML = filtered.map(apt => {
        const aptId = escapeHtml(apt.id);
        const status = (apt.status || 'CONFIRMED').toUpperCase();
        const dateStr = apt.bookedAt ? new Date(apt.bookedAt).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : 'Recent';
        const statusClass = status.toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const safeTel = escapeHtml(String(apt.clientPhone || '').replace(/[^0-9+]/g, ''));

        return `
            <div class="consultation-card" data-apt-id="${aptId}">
                <div class="consultation-card-header">
                    <h4 class="client-name">${escapeHtml(apt.clientName || 'Bespoke Client')}</h4>
                    <span class="status-badge ${statusClass}">${escapeHtml(status)}</span>
                </div>

                <div class="consultation-detail-row">
                    <span class="consultation-detail-label">Client Phone</span>
                    <span class="consultation-detail-value"><a href="tel:${safeTel}">📞 ${escapeHtml(apt.clientPhone || 'No Phone')}</a></span>
                </div>

                <div class="consultation-detail-row">
                    <span class="consultation-detail-label">Preferred Appointment Date</span>
                    <span class="consultation-detail-value" style="color: var(--gold); font-weight: 600;">📅 ${escapeHtml(apt.preferredDate || 'Not specified')}</span>
                </div>

                <div class="consultation-detail-row">
                    <span class="consultation-detail-label">Preferred Weave / Silhouette</span>
                    <span class="consultation-detail-value">${escapeHtml(apt.preferredWeave || 'General Haute Couture Consultation')}</span>
                </div>

                <div class="consultation-detail-row">
                    <span class="consultation-detail-label">Booked On</span>
                    <span class="consultation-detail-value" style="font-size: 11px; color: var(--text-muted);">${escapeHtml(dateStr)}</span>
                </div>

                <div class="consultation-actions">
                    ${status !== 'COMPLETED' ? `<button class="btn-card-action complete-apt-btn" data-id="${aptId}">✓ Complete</button>` : ''}
                    ${status !== 'CANCELLED' ? `<button class="btn-card-action danger cancel-apt-btn" data-id="${aptId}">✕ Cancel</button>` : ''}
                    <button class="btn-card-action danger delete-apt-btn" data-id="${aptId}">🗑 Delete</button>
                </div>
            </div>
        `;
    }).join('');

    // Attach consultation action listeners
    el.consultationsList.querySelectorAll('.complete-apt-btn').forEach(btn => {
        btn.addEventListener('click', () => updateAppointmentStatus(btn.dataset.id, 'COMPLETED'));
    });
    el.consultationsList.querySelectorAll('.cancel-apt-btn').forEach(btn => {
        btn.addEventListener('click', () => updateAppointmentStatus(btn.dataset.id, 'CANCELLED'));
    });
    el.consultationsList.querySelectorAll('.delete-apt-btn').forEach(btn => {
        btn.addEventListener('click', () => confirmDeleteAppointment(btn.dataset.id));
    });
}

async function updateAppointmentStatus(aptId, newStatus) {
    try {
        await updateDoc(doc(db, "appointments", aptId), {
            status: newStatus,
            updatedAt: serverTimestamp()
        });
        showToast(`Consultation marked as ${newStatus}`, "success");
        await fetchConsultations();
    } catch (err) {
        console.error("Consultation update error:", err);
        showToast(`Failed to update consultation: ${err.message}`, "error");
    }
}

function confirmDeleteAppointment(aptId) {
    showConfirmModal(
        "Delete Consultation",
        `Are you sure you want to permanently delete appointment ${aptId}?`,
        async () => {
            try {
                await deleteDoc(doc(db, "appointments", aptId));
                showToast(`Consultation ${aptId} deleted`, "success");
                await fetchConsultations();
            } catch (err) {
                console.error("Error deleting consultation:", err);
                showToast(`Failed to delete consultation: ${err.message}`, "error");
            }
        }
    );
}

el.refreshConsultationsBtn.addEventListener('click', fetchConsultations);

el.consultationSearchInput.addEventListener('input', e => {
    state.consultationSearchQuery = e.target.value;
    renderConsultationsList();
});

el.consultationStatusFilters.querySelectorAll('.filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
        el.consultationStatusFilters.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        state.consultationFilterStatus = pill.dataset.status;
        renderConsultationsList();
    });
});

// =============================================================================
// TAB 4: RAZORPAY CONTROL HUB
// =============================================================================

function switchRazorpaySubtab(subtabName) {
    state.razorpaySubtab = subtabName;
    if (el.rzpSubtabBtns) {
        el.rzpSubtabBtns.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.subtab === subtabName);
        });
    }
    if (el.rzpSubtabContents) {
        el.rzpSubtabContents.forEach(sec => {
            const isMatch = sec.id === `rzpSubtab-${subtabName}`;
            sec.classList.toggle('active', isMatch);
            sec.style.display = isMatch ? 'block' : 'none';
        });
    }
    renderActiveRazorpaySubtab();
}

async function fetchRazorpayHubData() {
    if (!state.user) return;
    if (el.razorpayLoadingSpinner) el.razorpayLoadingSpinner.style.display = 'flex';
    if (el.refreshRazorpayIcon) el.refreshRazorpayIcon.classList.add('spin');

    try {
        const razorpayAdminCallable = httpsCallable(functions, 'razorpayAdmin');

        const [paymentsRes, settlementsRes, refundsRes, linksRes] = await Promise.allSettled([
            razorpayAdminCallable({ action: 'listPayments', payload: { count: 50 } }),
            razorpayAdminCallable({ action: 'listSettlements', payload: { count: 30 } }),
            razorpayAdminCallable({ action: 'listRefunds', payload: { count: 50 } }),
            razorpayAdminCallable({ action: 'listPaymentLinks', payload: { count: 30 } })
        ]);

        if (paymentsRes.status === 'fulfilled') {
            const data = paymentsRes.value.data || {};
            state.razorpayData.payments = Array.isArray(data.items) ? data.items : [];
        } else {
            console.warn("Could not list payments:", paymentsRes.reason);
        }

        if (settlementsRes.status === 'fulfilled') {
            const data = settlementsRes.value.data || {};
            state.razorpayData.settlements = Array.isArray(data.items) ? data.items : [];
        } else {
            console.warn("Could not list settlements:", settlementsRes.reason);
        }

        if (refundsRes.status === 'fulfilled') {
            const data = refundsRes.value.data || {};
            state.razorpayData.refunds = Array.isArray(data.items) ? data.items : [];
        } else {
            console.warn("Could not list refunds:", refundsRes.reason);
        }

        if (linksRes.status === 'fulfilled') {
            const data = linksRes.value.data || {};
            state.razorpayData.links = Array.isArray(data.payment_links) ? data.payment_links : [];
        } else {
            console.warn("Could not list payment links:", linksRes.reason);
        }

        state.razorpayLoaded = true;
        updateRazorpayKPIs();
        renderActiveRazorpaySubtab();
        showToast('Razorpay hub refreshed', 'info');
    } catch (err) {
        console.error("Error fetching Razorpay hub telemetry:", err);
        showToast(`Razorpay error: ${err.message || err}`, "error");
    } finally {
        if (el.razorpayLoadingSpinner) el.razorpayLoadingSpinner.style.display = 'none';
        if (el.refreshRazorpayIcon) el.refreshRazorpayIcon.classList.remove('spin');
    }
}

function updateRazorpayKPIs() {
    const payments = state.razorpayData.payments || [];
    const settlements = state.razorpayData.settlements || [];
    const refunds = state.razorpayData.refunds || [];
    const links = state.razorpayData.links || [];

    // KPI 1: Captured Volume
    const capturedVolume = payments
        .filter(p => (p.status || '').toLowerCase() === 'captured')
        .reduce((sum, p) => sum + (Number(p.amountInr) || 0), 0);

    // KPI 2: Total Settled
    const totalSettled = settlements
        .reduce((sum, s) => sum + (Number(s.amountInr) || 0), 0);

    // KPI 3: Total Refunded
    const totalRefunded = refunds
        .filter(r => (r.status || '').toLowerCase() === 'processed')
        .reduce((sum, r) => sum + (Number(r.amountInr) || 0), 0);

    // KPI 4: Gateway Fees + GST
    const gatewayFees = payments
        .filter(p => (p.status || '').toLowerCase() === 'captured')
        .reduce((sum, p) => sum + (Number(p.feeInr) || 0) + (Number(p.taxInr) || 0), 0);

    if (el.kpiCapturedVolume) el.kpiCapturedVolume.textContent = `₹${capturedVolume.toLocaleString('en-IN')}`;
    if (el.kpiTotalSettled) el.kpiTotalSettled.textContent = `₹${totalSettled.toLocaleString('en-IN')}`;
    if (el.kpiTotalRefunded) el.kpiTotalRefunded.textContent = `₹${totalRefunded.toLocaleString('en-IN')}`;
    if (el.kpiGatewayFees) el.kpiGatewayFees.textContent = `₹${gatewayFees.toLocaleString('en-IN')}`;

    if (el.rzpPaymentsCountBadge) el.rzpPaymentsCountBadge.textContent = payments.length;
    if (el.rzpSettlementsCountBadge) el.rzpSettlementsCountBadge.textContent = settlements.length;
    if (el.rzpRefundsCountBadge) el.rzpRefundsCountBadge.textContent = refunds.length;
    if (el.rzpLinksCountBadge) el.rzpLinksCountBadge.textContent = links.length;
}

function renderActiveRazorpaySubtab() {
    switch (state.razorpaySubtab) {
        case 'payments':
            renderRazorpayPayments();
            break;
        case 'settlements':
            renderRazorpaySettlements();
            break;
        case 'refunds':
            renderRazorpayRefunds();
            break;
        case 'links':
            renderRazorpayLinks();
            break;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// SUBTAB 1: PAYMENTS
// ─────────────────────────────────────────────────────────────────────────────
function renderRazorpayPayments() {
    const list = el.rzpPaymentsList;
    if (!list) return;

    const queryStr = (state.razorpaySearchQuery || '').toLowerCase().trim();
    const filterStatus = (state.razorpayPaymentFilter || 'ALL').toUpperCase();

    const items = state.razorpayData.payments.filter(p => {
        const status = (p.status || '').toUpperCase();
        const matchesFilter = (filterStatus === 'ALL') || (status === filterStatus);
        const matchesSearch = !queryStr ||
            (p.id && p.id.toLowerCase().includes(queryStr)) ||
            (p.order_id && p.order_id.toLowerCase().includes(queryStr)) ||
            (p.email && p.email.toLowerCase().includes(queryStr)) ||
            (p.contact && p.contact.includes(queryStr)) ||
            (p.vpa && p.vpa.toLowerCase().includes(queryStr)) ||
            (p.notes && Object.values(p.notes).some(val => String(val).toLowerCase().includes(queryStr)));
        return matchesFilter && matchesSearch;
    });

    if (items.length === 0) {
        if (el.rzpPaymentsEmptyState) el.rzpPaymentsEmptyState.style.display = 'block';
        list.innerHTML = '';
        return;
    }

    if (el.rzpPaymentsEmptyState) el.rzpPaymentsEmptyState.style.display = 'none';

    list.innerHTML = items.map(p => {
        const dateStr = p.created_at
            ? new Date(p.created_at * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
            : 'Recent';

        let methodDisplay = (p.method || 'Online').toUpperCase();
        if (p.method === 'upi') {
            methodDisplay = `UPI • ${p.vpa || 'App'}`;
        } else if (p.method === 'card') {
            const cardNetwork = p.card?.network || 'Card';
            const cardLast4 = p.card?.last4 ? `•••• ${p.card.last4}` : '';
            methodDisplay = `${cardNetwork} ${cardLast4}`.trim();
        } else if (p.method === 'netbanking') {
            methodDisplay = `Netbanking • ${p.bank || 'Bank'}`;
        } else if (p.method === 'wallet') {
            methodDisplay = `Wallet • ${p.wallet || 'Wallet'}`;
        }

        const statusClass = (p.status || 'pending').toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const amountFormatted = Number(p.amountInr || 0).toLocaleString('en-IN');
        const feesFormatted = Number(p.feeInr || 0) + Number(p.taxInr || 0);

        const isAuthorized = (p.status || '').toLowerCase() === 'authorized';
        const isCaptured = (p.status || '').toLowerCase() === 'captured';
        const safePayId = escapeHtml(p.id);
        const safeLinkedOrder = escapeHtml(p.order_id || p.notes?.orderId || 'Direct / Payment Link');
        const safeLinkedOrderAttr = escapeHtml(p.order_id || p.notes?.orderId || '');
        const safeContactTel = escapeHtml(String(p.contact || '').replace(/[^0-9+]/g, ''));

        return `
            <div class="rzp-card" data-payment-id="${safePayId}">
                <div class="rzp-card-header">
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        <span style="font-family: monospace; font-weight: 700; color: var(--gold); font-size: 14px;">${safePayId}</span>
                        <button type="button" class="rzp-copy-btn copy-id-btn" data-val="${safePayId}">Copy ID</button>
                        <span style="font-size: 12px; color: var(--text-muted);">${escapeHtml(dateStr)}</span>
                    </div>
                    <div style="display: flex; gap: 8px; align-items: center;">
                        <span class="status-badge ${statusClass}">${escapeHtml((p.status || '').toUpperCase())}</span>
                    </div>
                </div>

                <div class="rzp-card-grid">
                    <div class="order-info-column">
                        <span class="order-info-label">Amount</span>
                        <span style="font-size: 18px; font-weight: 700; color: var(--gold);">₹${amountFormatted}</span>
                        ${feesFormatted > 0 ? `<span style="font-size: 11px; color: var(--text-muted);">Fee + GST: ₹${feesFormatted.toLocaleString('en-IN')}</span>` : ''}
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Payment Method</span>
                        <span style="font-size: 13px; font-weight: 600; color: var(--text-primary);">${escapeHtml(methodDisplay)}</span>
                        ${p.rrn ? `<span style="font-size: 11px; color: var(--text-muted); font-family: monospace;">RRN: ${escapeHtml(p.rrn)}</span>` : ''}
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Customer / Contact</span>
                        <span style="font-size: 13px; color: var(--text-primary);">${escapeHtml(p.email || p.contact || 'Guest')}</span>
                        ${p.contact ? `<span style="font-size: 11px; color: var(--text-muted);"><a href="tel:${safeContactTel}" style="color: var(--gold); text-decoration: none;">📞 ${escapeHtml(p.contact)}</a></span>` : ''}
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Linked Order ID</span>
                        <span style="font-size: 12px; font-family: monospace; color: var(--text-primary);">${safeLinkedOrder}</span>
                        ${p.error_description ? `<span style="font-size: 11px; color: #EF5350;">Reason: ${escapeHtml(p.error_description)}</span>` : ''}
                    </div>
                </div>

                ${(isAuthorized || isCaptured) ? `
                    <div class="rzp-card-actions">
                        ${isAuthorized ? `
                            <button type="button" class="btn-primary-action btn-sm capture-payment-btn" data-id="${safePayId}" data-amount="${Number(p.amountInr || 0)}">
                                <span>⚡ Capture Payment (₹${amountFormatted})</span>
                            </button>
                        ` : ''}
                        ${isCaptured ? `
                            <button type="button" class="btn-danger-action btn-sm rzp-refund-btn" data-payment-id="${safePayId}" data-order-id="${safeLinkedOrderAttr}" style="background: rgba(229, 57, 53, 0.2); border: 1px solid #E53935; color: #FFCDD2;">
                                <span>💸 Issue Refund</span>
                            </button>
                        ` : ''}
                    </div>
                ` : ''}
            </div>
        `;
    }).join('');

    // Attach copy listeners
    list.querySelectorAll('.copy-id-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            navigator.clipboard.writeText(btn.dataset.val);
            showToast('Copied Payment ID to clipboard', 'info');
        });
    });

    // Attach capture listeners
    list.querySelectorAll('.capture-payment-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const pId = btn.dataset.id;
            const amt = Number(btn.dataset.amount);
            showConfirmModal(
                'Capture Authorized Payment',
                `Are you sure you want to capture payment ${pId} for ₹${amt.toLocaleString('en-IN')}?`,
                async () => {
                    try {
                        const razorpayAdminCallable = httpsCallable(functions, 'razorpayAdmin');
                        await razorpayAdminCallable({
                            action: 'capturePayment',
                            payload: { paymentId: pId, amountInr: amt }
                        });
                        showToast(`Payment ${pId} captured successfully!`, 'success');
                        await fetchRazorpayHubData();
                    } catch (err) {
                        console.error('Capture payment error:', err);
                        showToast(`Capture failed: ${err.message || err}`, 'error');
                    }
                }
            );
        });
    });

    // Attach refund listeners
    list.querySelectorAll('.rzp-refund-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const pId = btn.dataset.paymentId;
            const oId = btn.dataset.orderId;
            const matchingOrder = state.orders.find(o =>
                o.razorpayPaymentId === pId ||
                o.id === oId ||
                o.orderId === oId ||
                o.razorpayOrderId === oId
            );
            if (matchingOrder) {
                openRefundModal(matchingOrder.id);
            } else {
                showToast(`No linked Artpoure order found for payment ${pId}. Please locate the order in the Orders tab to issue a refund.`, 'info');
            }
        });
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// SUBTAB 2: SETTLEMENTS
// ─────────────────────────────────────────────────────────────────────────────
function renderRazorpaySettlements() {
    const list = el.rzpSettlementsList;
    if (!list) return;

    const items = state.razorpayData.settlements || [];
    if (items.length === 0) {
        if (el.rzpSettlementsEmptyState) el.rzpSettlementsEmptyState.style.display = 'block';
        list.innerHTML = '';
        return;
    }

    if (el.rzpSettlementsEmptyState) el.rzpSettlementsEmptyState.style.display = 'none';

    list.innerHTML = items.map(s => {
        const dateStr = s.created_at
            ? new Date(s.created_at * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
            : 'Recent';

        const amountFormatted = Number(s.amountInr || 0).toLocaleString('en-IN');
        const feesFormatted = Number(s.feesInr || 0).toLocaleString('en-IN');
        const taxFormatted = Number(s.taxInr || 0).toLocaleString('en-IN');
        const statusClass = (s.status || 'processed').toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const safeSettleId = escapeHtml(s.id);
        const safeUtr = escapeHtml(s.utr || '');

        return `
            <div class="rzp-card" data-settlement-id="${safeSettleId}">
                <div class="rzp-card-header">
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        <span style="font-family: monospace; font-weight: 700; color: var(--gold); font-size: 14px;">${safeSettleId}</span>
                        <span style="font-size: 12px; color: var(--text-muted);">${escapeHtml(dateStr)}</span>
                    </div>
                    <span class="status-badge ${statusClass}">${escapeHtml((s.status || 'PROCESSED').toUpperCase())}</span>
                </div>

                <div class="rzp-card-grid">
                    <div class="order-info-column">
                        <span class="order-info-label">Net Settled Amount</span>
                        <span style="font-size: 18px; font-weight: 700; color: var(--status-green);">₹${amountFormatted}</span>
                        <span style="font-size: 11px; color: var(--text-muted);">Credited to Artpoure account</span>
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Deductions (Fees & GST)</span>
                        <span style="font-size: 13px; color: var(--text-primary);">Fees: ₹${feesFormatted}</span>
                        <span style="font-size: 11px; color: var(--text-muted);">GST: ₹${taxFormatted}</span>
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Bank UTR Number</span>
                        <div style="display: flex; align-items: center; gap: 6px; margin-top: 2px;">
                            <span style="font-family: monospace; font-size: 13px; font-weight: 600; color: var(--text-primary);">${safeUtr || 'Pending Settlement'}</span>
                            ${safeUtr ? `<button type="button" class="rzp-copy-btn copy-utr-btn" data-utr="${safeUtr}">Copy UTR</button>` : ''}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    list.querySelectorAll('.copy-utr-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            navigator.clipboard.writeText(btn.dataset.utr);
            showToast('Copied UTR to clipboard', 'info');
        });
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// SUBTAB 3: REFUNDS
// ─────────────────────────────────────────────────────────────────────────────
function renderRazorpayRefunds() {
    const list = el.rzpRefundsList;
    if (!list) return;

    const items = state.razorpayData.refunds || [];
    if (items.length === 0) {
        if (el.rzpRefundsEmptyState) el.rzpRefundsEmptyState.style.display = 'block';
        list.innerHTML = '';
        return;
    }

    if (el.rzpRefundsEmptyState) el.rzpRefundsEmptyState.style.display = 'none';

    list.innerHTML = items.map(r => {
        const dateStr = r.created_at
            ? new Date(r.created_at * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
            : 'Recent';

        const amountFormatted = Number(r.amountInr || 0).toLocaleString('en-IN');
        const statusClass = (r.status || 'processed').toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const reason = r.notes?.reason || (r.notes && Object.values(r.notes).join(', ')) || 'Admin Initiated';
        const safeRefundId = escapeHtml(r.id);

        return `
            <div class="rzp-card" data-refund-id="${safeRefundId}">
                <div class="rzp-card-header">
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        <span style="font-family: monospace; font-weight: 700; color: #EF5350; font-size: 14px;">${safeRefundId}</span>
                        <button type="button" class="rzp-copy-btn copy-rfnd-btn" data-val="${safeRefundId}">Copy ID</button>
                        <span style="font-size: 12px; color: var(--text-muted);">${escapeHtml(dateStr)}</span>
                    </div>
                    <span class="status-badge ${statusClass}">${escapeHtml((r.status || 'PROCESSED').toUpperCase())}</span>
                </div>

                <div class="rzp-card-grid">
                    <div class="order-info-column">
                        <span class="order-info-label">Refund Amount</span>
                        <span style="font-size: 18px; font-weight: 700; color: #EF5350;">₹${amountFormatted}</span>
                        ${r.speed_processed ? `<span style="font-size: 11px; color: var(--text-muted);">Speed: ${escapeHtml(r.speed_processed)}</span>` : ''}
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Associated Payment</span>
                        <span style="font-size: 13px; font-family: monospace; color: var(--gold);">${escapeHtml(r.payment_id)}</span>
                        ${r.rrn ? `<span style="font-size: 11px; color: var(--text-muted); font-family: monospace;">Bank ARN/RRN: ${escapeHtml(r.rrn)}</span>` : ''}
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Reason / Notes</span>
                        <span style="font-size: 13px; color: var(--text-primary);">${escapeHtml(reason)}</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    list.querySelectorAll('.copy-rfnd-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            navigator.clipboard.writeText(btn.dataset.val);
            showToast('Copied Refund ID to clipboard', 'info');
        });
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// SUBTAB 4: PAYMENT LINKS
// ─────────────────────────────────────────────────────────────────────────────
function renderRazorpayLinks() {
    const list = el.rzpLinksList;
    if (!list) return;

    const items = state.razorpayData.links || [];
    if (items.length === 0) {
        if (el.rzpLinksEmptyState) el.rzpLinksEmptyState.style.display = 'block';
        list.innerHTML = '';
        return;
    }

    if (el.rzpLinksEmptyState) el.rzpLinksEmptyState.style.display = 'none';

    list.innerHTML = items.map(l => {
        const dateStr = l.created_at
            ? new Date(l.created_at * 1000).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
            : 'Recent';

        const amountFormatted = Number(l.amountInr || 0).toLocaleString('en-IN');
        const paidFormatted = Number(l.amountPaidInr || 0).toLocaleString('en-IN');
        const status = (l.status || 'created').toLowerCase();
        const statusClass = status === 'paid' ? 'paid' : (status === 'cancelled' || status === 'expired' ? 'cancelled' : 'pending');

        const cust = l.customer || {};
        let rawPhone = (cust.contact || '').replace(/[^0-9]/g, '');
        if (rawPhone.length === 12 && rawPhone.startsWith('91')) {
            rawPhone = rawPhone.slice(2);
        }

        const canCancel = (status === 'created' || status === 'partially_paid');
        const whatsappMsg = encodeURIComponent(`Namaste ${cust.name || 'Client'}, here is your bespoke payment link from Artpoure: ${l.short_url} for ₹${amountFormatted}.`);
        const safeLinkId = escapeHtml(l.id);
        const safeShortUrl = safeUrl(l.short_url || '');
        const safeCustTel = escapeHtml(String(cust.contact || '').replace(/[^0-9+]/g, ''));

        return `
            <div class="rzp-card" data-link-id="${safeLinkId}">
                <div class="rzp-card-header">
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        <span style="font-family: monospace; font-weight: 700; color: var(--gold); font-size: 14px;">${safeLinkId}</span>
                        <span style="font-size: 12px; color: var(--text-muted);">${escapeHtml(dateStr)}</span>
                    </div>
                    <span class="status-badge ${statusClass}">${escapeHtml((l.status || '').toUpperCase())}</span>
                </div>

                <div class="rzp-card-grid">
                    <div class="order-info-column">
                        <span class="order-info-label">Amount / Paid</span>
                        <span style="font-size: 18px; font-weight: 700; color: var(--gold);">₹${amountFormatted}</span>
                        <span style="font-size: 11px; color: var(--text-muted);">Paid: ₹${paidFormatted}</span>
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Customer</span>
                        <span style="font-size: 13px; font-weight: 600; color: var(--text-primary);">${escapeHtml(cust.name || 'Guest Client')}</span>
                        ${cust.contact ? `<span style="font-size: 11px; color: var(--text-muted);"><a href="tel:${safeCustTel}" style="color: var(--gold); text-decoration: none;">📞 ${escapeHtml(cust.contact)}</a></span>` : ''}
                    </div>

                    <div class="order-info-column">
                        <span class="order-info-label">Purpose / Description</span>
                        <span style="font-size: 13px; color: var(--text-primary);">${escapeHtml(l.description || 'Bespoke Order')}</span>
                        ${l.expire_by ? `<span style="font-size: 11px; color: var(--text-muted);">Expires: ${new Date(l.expire_by * 1000).toLocaleDateString('en-IN')}</span>` : ''}
                    </div>
                </div>

                <div class="rzp-card-actions">
                    <input type="text" readonly value="${safeShortUrl}" style="background: var(--bg-deep); border: 1px solid var(--border-subtle); color: #fff; padding: 6px 10px; border-radius: 4px; font-size: 12px; flex: 1; min-width: 160px; font-family: monospace;">
                    <button type="button" class="btn-secondary-action btn-sm copy-link-url-btn" data-url="${safeShortUrl}">
                        <span>Copy Link</span>
                    </button>
                    ${rawPhone ? `
                        <a href="https://wa.me/91${rawPhone}?text=${whatsappMsg}" target="_blank" rel="noopener noreferrer" class="btn-secondary-action btn-sm" style="color: #25D366; border-color: #25D366; text-decoration: none;">
                            <span>💬 WhatsApp</span>
                        </a>
                    ` : ''}
                    ${canCancel ? `
                        <button type="button" class="btn-card-action danger btn-sm cancel-link-btn" data-id="${safeLinkId}">
                            <span>Cancel Link</span>
                        </button>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');

    list.querySelectorAll('.copy-link-url-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            navigator.clipboard.writeText(btn.dataset.url);
            showToast('Copied payment link to clipboard', 'info');
        });
    });

    list.querySelectorAll('.cancel-link-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const linkId = btn.dataset.id;
            showConfirmModal(
                'Cancel Payment Link',
                `Are you sure you want to deactivate payment link ${linkId}? The client will no longer be able to complete payment through it.`,
                async () => {
                    try {
                        const razorpayAdminCallable = httpsCallable(functions, 'razorpayAdmin');
                        await razorpayAdminCallable({
                            action: 'cancelPaymentLink',
                            payload: { paymentLinkId: linkId }
                        });
                        showToast(`Payment link ${linkId} cancelled`, 'success');
                        await fetchRazorpayHubData();
                    } catch (err) {
                        console.error('Cancel link error:', err);
                        showToast(`Failed to cancel link: ${err.message || err}`, 'error');
                    }
                }
            );
        });
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// CREATE BESPOKE PAYMENT LINK MODAL
// ─────────────────────────────────────────────────────────────────────────────
function openCreatePaymentLinkModal() {
    if (el.createPaymentLinkForm) el.createPaymentLinkForm.reset();
    if (el.linkSuccessCard) el.linkSuccessCard.style.display = 'none';
    if (el.submitCreatePaymentLinkBtn) {
        el.submitCreatePaymentLinkBtn.disabled = false;
        el.submitCreatePaymentLinkText.textContent = 'Generate Payment Link';
    }
    if (el.createPaymentLinkModal) el.createPaymentLinkModal.style.display = 'flex';
}

function closeCreatePaymentLinkModal() {
    if (el.createPaymentLinkModal) el.createPaymentLinkModal.style.display = 'none';
}

async function handleCreatePaymentLinkSubmit(e) {
    e.preventDefault();

    const name = el.linkCustomerName ? el.linkCustomerName.value.trim() : '';
    const phone = el.linkCustomerPhone ? el.linkCustomerPhone.value.trim() : '';
    const email = el.linkCustomerEmail ? el.linkCustomerEmail.value.trim() : '';
    const amount = Number(el.linkAmountInr ? el.linkAmountInr.value : 0);
    const description = el.linkDescription ? el.linkDescription.value.trim() : '';
    const acceptPartial = Boolean(el.linkAcceptPartial ? el.linkAcceptPartial.checked : false);

    if (!name) {
        showToast('Please enter customer name.', 'error');
        return;
    }
    const cleanPhone = phone.replace(/[^0-9]/g, '');
    if (cleanPhone.length !== 10) {
        showToast('Please enter a valid 10-digit mobile number.', 'error');
        return;
    }
    if (!amount || amount < 1) {
        showToast('Amount must be at least ₹1.', 'error');
        return;
    }
    if (!description) {
        showToast('Please enter purpose / description.', 'error');
        return;
    }

    el.submitCreatePaymentLinkBtn.disabled = true;
    el.submitCreatePaymentLinkText.textContent = 'Generating Link...';

    try {
        const razorpayAdminCallable = httpsCallable(functions, 'razorpayAdmin');
        const result = await razorpayAdminCallable({
            action: 'createPaymentLink',
            payload: {
                customerName: name,
                customerPhone: cleanPhone,
                customerEmail: email || null,
                amountInr: Math.round(amount),
                description: description,
                acceptPartial: acceptPartial
            }
        });

        const data = result.data || {};
        const shortUrl = data.short_url;

        if (el.generatedLinkInput) el.generatedLinkInput.value = shortUrl || '';
        if (el.shareWhatsappBtn) {
            const waMsg = encodeURIComponent(`Namaste ${name}, here is your bespoke payment link from Artpoure: ${shortUrl} for ₹${Math.round(amount).toLocaleString('en-IN')} (${description}).`);
            el.shareWhatsappBtn.href = `https://wa.me/91${cleanPhone}?text=${waMsg}`;
        }
        if (el.linkSuccessCard) el.linkSuccessCard.style.display = 'block';

        showToast('Payment link created successfully!', 'success');
        el.submitCreatePaymentLinkText.textContent = 'Generated';

        // Refresh hub list in background
        fetchRazorpayHubData();
    } catch (err) {
        console.error('Error creating payment link:', err);
        showToast(`Failed to create link: ${err.message || err}`, 'error');
        el.submitCreatePaymentLinkBtn.disabled = false;
        el.submitCreatePaymentLinkText.textContent = 'Generate Payment Link';
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// RAZORPAY EVENT LISTENERS
// ─────────────────────────────────────────────────────────────────────────────
if (el.refreshRazorpayHubBtn) {
    el.refreshRazorpayHubBtn.addEventListener('click', fetchRazorpayHubData);
}

if (el.rzpSubtabBtns) {
    el.rzpSubtabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            switchRazorpaySubtab(btn.dataset.subtab);
        });
    });
}

if (el.rzpPaymentSearchInput) {
    el.rzpPaymentSearchInput.addEventListener('input', e => {
        state.razorpaySearchQuery = e.target.value;
        renderRazorpayPayments();
    });
}

if (el.rzpPaymentFilters) {
    el.rzpPaymentFilters.querySelectorAll('.filter-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            el.rzpPaymentFilters.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            state.razorpayPaymentFilter = pill.dataset.status;
            renderRazorpayPayments();
        });
    });
}

if (el.openCreatePaymentLinkBtn) {
    el.openCreatePaymentLinkBtn.addEventListener('click', openCreatePaymentLinkModal);
}
if (el.closeCreatePaymentLinkModalBtn) {
    el.closeCreatePaymentLinkModalBtn.addEventListener('click', closeCreatePaymentLinkModal);
}
if (el.cancelCreatePaymentLinkBtn) {
    el.cancelCreatePaymentLinkBtn.addEventListener('click', closeCreatePaymentLinkModal);
}
if (el.createPaymentLinkForm) {
    el.createPaymentLinkForm.addEventListener('submit', handleCreatePaymentLinkSubmit);
}
if (el.copyGeneratedLinkBtn) {
    el.copyGeneratedLinkBtn.addEventListener('click', () => {
        if (el.generatedLinkInput && el.generatedLinkInput.value) {
            navigator.clipboard.writeText(el.generatedLinkInput.value);
            showToast('Copied link to clipboard', 'info');
        }
    });
}

// =============================================================================
// TAB 5: WAITLIST (Atelier Client Priority Alerts)
// =============================================================================

function subscribeWaitlistRealtime() {
    if (state.waitlistUnsubscribe) {
        state.waitlistUnsubscribe();
        state.waitlistUnsubscribe = null;
    }

    if (el.waitlistLoadingSpinner) el.waitlistLoadingSpinner.style.display = 'flex';
    if (el.waitlistEmptyState) el.waitlistEmptyState.style.display = 'none';

    try {
        const q = query(collection(db, "waitlist"), orderBy("createdAt", "desc"));
        state.waitlistUnsubscribe = onSnapshot(q, (snapshot) => {
            const items = [];
            snapshot.forEach(docSnap => {
                items.push({ id: docSnap.id, ...docSnap.data() });
            });
            state.waitlistItems = items;

            const unnotifiedCount = items.filter(it => it.notified !== true).length;
            if (el.waitlistCountBadge) el.waitlistCountBadge.textContent = unnotifiedCount;
            if (el.waitlistFilterWaitingCount) el.waitlistFilterWaitingCount.textContent = unnotifiedCount;

            renderWaitlistList();
            updateDashboardOverview();
            if (el.waitlistLoadingSpinner) el.waitlistLoadingSpinner.style.display = 'none';
        }, (err) => {
            console.error("Waitlist real-time subscription error:", err);
            if (el.waitlistLoadingSpinner) el.waitlistLoadingSpinner.style.display = 'none';
            showToast(`Waitlist subscription error: ${err.message}`, "error");
        });
    } catch (err) {
        console.error("Error setting up waitlist subscription:", err);
        if (el.waitlistLoadingSpinner) el.waitlistLoadingSpinner.style.display = 'none';
        showToast(`Waitlist setup error: ${err.message}`, "error");
    }
}

function renderWaitlistList() {
    if (!el.waitlistList) return;

    const queryStr = (state.waitlistSearchQuery || '').toLowerCase().trim();
    const filterStatus = state.waitlistFilterStatus || 'ALL';

    const filtered = state.waitlistItems.filter(item => {
        const isNotified = item.notified === true;
        let matchesFilter = true;
        if (filterStatus === 'UNNOTIFIED') matchesFilter = !isNotified;
        if (filterStatus === 'NOTIFIED') matchesFilter = isNotified;

        const cat = (item.category || '').toLowerCase();
        const contact = (item.contact || '').toLowerCase();
        const uid = (item.userId || '').toLowerCase();
        const matchesSearch = !queryStr ||
            cat.includes(queryStr) ||
            contact.includes(queryStr) ||
            uid.includes(queryStr);

        return matchesFilter && matchesSearch;
    });

    if (filtered.length === 0) {
        if (el.waitlistEmptyState) el.waitlistEmptyState.style.display = 'block';
        el.waitlistList.innerHTML = '';
        return;
    }

    if (el.waitlistEmptyState) el.waitlistEmptyState.style.display = 'none';
    el.waitlistList.innerHTML = filtered.map(item => {
        const itemId = escapeHtml(item.id);
        const isNotified = item.notified === true;
        const category = escapeHtml((item.category || 'GENERAL').replace('-', ' ').toUpperCase());
        const rawContact = item.contact || 'No contact provided';
        const safeContact = escapeHtml(rawContact);
        const rawDigits = rawContact.replace(/\D/g, '');
        const isPhone = rawDigits.length >= 10;
        const phone10 = rawDigits.slice(-10);
        const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawContact);

        let createdDateStr = 'Recent';
        if (item.createdAt) {
            try {
                const dateObj = typeof item.createdAt.toDate === 'function'
                    ? item.createdAt.toDate()
                    : new Date(item.createdAt);
                if (!isNaN(dateObj.getTime())) {
                    createdDateStr = dateObj.toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                    });
                }
            } catch (e) {
                createdDateStr = 'Recent';
            }
        }

        const statusBadge = isNotified
            ? `<span class="status-badge completed">NOTIFIED</span>`
            : `<span class="status-badge pending">WAITING</span>`;

        let outreachBtnHtml = '';
        if (isPhone) {
            const waText = encodeURIComponent(`Namaste from Artpoure! The handloom ${item.category || ''} collection you joined the priority waitlist for has arrived. Explore our newest weaves now at artpoure.in`);
            const waUrl = `https://wa.me/91${phone10}?text=${waText}`;
            outreachBtnHtml = `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="btn-card-action btn-outreach-whatsapp">💬 WhatsApp</a>`;
        } else if (isEmail) {
            const subject = encodeURIComponent(`Artpoure Atelier: Priority Alert for ${item.category || ''}`);
            const body = encodeURIComponent(`Namaste,\n\nThe ${item.category || ''} collection you requested priority notification for has just been released at Artpoure Atelier.\n\nExplore our latest weaves: https://artpoure.in\n\nWarm regards,\nArtpoure Atelier Concierge`);
            const mailUrl = `mailto:${safeContact}?subject=${subject}&body=${body}`;
            outreachBtnHtml = `<a href="${mailUrl}" class="btn-card-action btn-outreach-email">✉ Email</a>`;
        }

        const toggleText = isNotified ? 'Mark Waiting' : '✓ Mark Notified';

        return `
            <div class="waitlist-card" data-item-id="${itemId}">
                <div class="waitlist-card-header">
                    <span class="waitlist-category-badge">✦ ${category}</span>
                    ${statusBadge}
                </div>

                <div class="waitlist-detail-row">
                    <span class="waitlist-detail-label">Client Contact</span>
                    <span class="waitlist-detail-value" style="font-weight: 600; color: var(--gold);">
                        ${isPhone ? `<a href="tel:${phone10}">📞 ${safeContact}</a>` : (isEmail ? `<a href="mailto:${safeContact}">✉ ${safeContact}</a>` : safeContact)}
                    </span>
                </div>

                <div class="waitlist-detail-row">
                    <span class="waitlist-detail-label">Requested On</span>
                    <span class="waitlist-detail-value" style="font-size: 11px; color: var(--text-muted);">${escapeHtml(createdDateStr)}</span>
                </div>

                ${item.userId ? `
                <div class="waitlist-detail-row">
                    <span class="waitlist-detail-label">User ID</span>
                    <span class="waitlist-detail-value" style="font-size: 11px; font-family: monospace; color: var(--text-muted);">${escapeHtml(item.userId)}</span>
                </div>
                ` : ''}

                <div class="waitlist-actions">
                    ${outreachBtnHtml}
                    <button class="btn-card-action toggle-waitlist-btn" data-id="${itemId}" data-notified="${isNotified}">
                        ${toggleText}
                    </button>
                    <button class="btn-card-action danger delete-waitlist-btn" data-id="${itemId}" data-contact="${safeContact}">
                        🗑 Delete
                    </button>
                </div>
            </div>
        `;
    }).join('');

    // Attach listeners
    el.waitlistList.querySelectorAll('.toggle-waitlist-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.id;
            const currentNotified = btn.dataset.notified === 'true';
            toggleWaitlistNotified(id, currentNotified);
        });
    });

    el.waitlistList.querySelectorAll('.delete-waitlist-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.dataset.id;
            const contact = btn.dataset.contact;
            confirmDeleteWaitlist(id, contact);
        });
    });
}

async function toggleWaitlistNotified(itemId, currentNotified) {
    const newNotified = !currentNotified;
    try {
        await updateDoc(doc(db, "waitlist", itemId), {
            notified: newNotified,
            notifiedAt: newNotified ? serverTimestamp() : null
        });
        showToast(newNotified ? "Marked as Notified" : "Marked as Waiting", "success");
    } catch (err) {
        console.error("Error updating waitlist status:", err);
        showToast(`Failed to update waitlist item: ${err.message}`, "error");
    }
}

function confirmDeleteWaitlist(itemId, contact) {
    showConfirmModal(
        "Delete Waitlist Entry",
        `Are you sure you want to permanently delete the waitlist entry for "${contact}"?`,
        async () => {
            try {
                await deleteDoc(doc(db, "waitlist", itemId));
                showToast("Waitlist entry deleted", "success");
            } catch (err) {
                console.error("Error deleting waitlist item:", err);
                showToast(`Failed to delete waitlist entry: ${err.message}`, "error");
            }
        }
    );
}

if (el.refreshWaitlistBtn) {
    el.refreshWaitlistBtn.addEventListener('click', () => {
        subscribeWaitlistRealtime();
        showToast("Re-syncing waitlist feed...", "info");
    });
}

if (el.waitlistSearchInput) {
    el.waitlistSearchInput.addEventListener('input', e => {
        state.waitlistSearchQuery = e.target.value;
        renderWaitlistList();
    });
}

if (el.waitlistStatusFilters) {
    el.waitlistStatusFilters.querySelectorAll('.filter-pill').forEach(pill => {
        pill.addEventListener('click', () => {
            el.waitlistStatusFilters.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
            pill.classList.add('active');
            state.waitlistFilterStatus = pill.dataset.filter;
            renderWaitlistList();
        });
    });
}

// Dashboard Listeners
if (el.refreshDashboardBtn) {
    el.refreshDashboardBtn.addEventListener('click', async () => {
        if (el.refreshDashboardIcon) el.refreshDashboardIcon.style.animation = 'spin 0.8s linear infinite';
        showToast("Refreshing live business telemetry...", "info");
        try {
            await Promise.all([
                fetchProducts(),
                fetchOrders(),
                fetchConsultations(),
                fetchFirebaseStats()
            ]);
            updateDashboardOverview();
            showToast("Dashboard telemetry up to date", "success");
        } catch (err) {
            console.error("Dashboard refresh error:", err);
            showToast("Failed to refresh some metrics", "error");
        } finally {
            if (el.refreshDashboardIcon) el.refreshDashboardIcon.style.animation = '';
        }
    });
}

if (el.dashCardConsultations) {
    el.dashCardConsultations.addEventListener('click', () => {
        switchTab('consultations');
    });
}

if (el.dashCardWaitlist) {
    el.dashCardWaitlist.addEventListener('click', () => {
        switchTab('waitlist');
    });
}

if (el.dashboardConflictActionBtn) {
    el.dashboardConflictActionBtn.addEventListener('click', () => {
        switchTab('orders');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    });
}

