/**
 * ARTPOURE • HAUTE ETHNIC EDITORIAL WEB APPLICATION
 * Modular ES6 implementation matching Android Jetpack Compose Architecture
 */

import {
    auth,
    db,
    functions,
    httpsCallable,
    collection,
    addDoc,
    getDocs,
    doc,
    setDoc,
    getDoc,
    deleteDoc,
    query,
    where,
    serverTimestamp,
    onAuthStateChanged,
    signInAnonymously,
    signOut,
    GoogleAuthProvider,
    signInWithPopup,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    updateProfile,
    linkWithPopup,
    linkWithCredential,
    EmailAuthProvider,
    onSnapshot
} from './firebase-config.js';

// --- AUTHENTICATION SESSION HELPER ---
export async function ensureAuthSession() {
    if (!auth.currentUser) {
        try {
            await signInAnonymously(auth);
            console.log("Initialized anonymous auth session for guest:", auth.currentUser?.uid);
        } catch (err) {
            console.error("Anonymous authentication error:", err);
            throw err;
        }
    }
    return auth.currentUser;
}
window.ensureAuthSession = ensureAuthSession;

// Security helpers: HTML escaping & URL/hex sanitization for storefront templates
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
    // Block protocol-relative //evil.com and SVG data-URIs
    if (/^(https?:\/\/|data:image\/(png|jpe?g|webp|gif);|blob:|\/(?!\/)|videos\/|images\/)/i.test(trimmed)) {
        return escapeHtml(trimmed);
    }
    return fallback;
}

function safeReadJson(key, fallback, expectedType = 'any') {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        if (expectedType === 'array') return Array.isArray(parsed) ? parsed : fallback;
        if (expectedType === 'object') return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : fallback;
        return parsed ?? fallback;
    } catch (_) {
        try { localStorage.removeItem(key); } catch (__) {}
        return fallback;
    }
}

function safeHex(val, fallback = '#2A2825') {
    if (typeof val !== 'string') return fallback;
    const trimmed = val.trim();
    return /^#[0-9A-Fa-f]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

function applyDataBackgrounds(root = document) {
    if (!root) return;
    root.querySelectorAll('[data-bg]').forEach((node) => {
        const bg = safeHex(node.getAttribute('data-bg'), '');
        if (bg) node.style.backgroundColor = bg;
    });
}

document.addEventListener('click', async (e) => {
    if (e.target && e.target.closest('#guestBtn, .btn-guest')) {
        try {
            localStorage.setItem('artpoure_guest_mode', 'true');
            await ensureAuthSession();
        } catch (err) {
            console.error("Guest login click error:", err);
        }
    }
});

// --- DATA STRUCTURES (Exact 1:1 match with Kotlin models) ---
const FALLBACK_PRODUCTS = [
    {
        id: "saree-01",
        editorialTitle: "BANARASI",
        fullName: "Handwoven Katan Silk Banarasi Saree",
        category: "SAREES",
        priceInr: 18999,
        description: "Pure Katan silk Banarasi crafted with intricate antique zari work and fine handloom artistry.",
        details: "100% Pure Silk • Kadwa Weave • Dry Clean Only • 6.5m with blouse",
        imageUrl: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=800&q=80",
        variants: [
            {
                id: "var-1a",
                colorName: "Royal Burgundy",
                swatchHex: "#800020",
                canvasHex: "#4A0E17",
                imageUrl: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=800&q=80",
                images: [
                    "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=1000&q=85",
                    "https://images.unsplash.com/photo-1609357605129-26f69add5d6e?auto=format&fit=crop&w=1000&q=85",
                    "https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=1000&q=85"
                ],
                inStock: true
            },
            {
                id: "var-1b",
                colorName: "Midnight Emerald",
                swatchHex: "#0D3822",
                canvasHex: "#082114",
                imageUrl: "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?auto=format&fit=crop&w=800&q=80",
                images: [
                    "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?auto=format&fit=crop&w=1000&q=85",
                    "https://images.unsplash.com/photo-1609357605129-26f69add5d6e?auto=format&fit=crop&w=1000&q=85",
                    "https://images.unsplash.com/photo-1610030469668-932d0c2e92c6?auto=format&fit=crop&w=1000&q=85"
                ],
                inStock: true
            },
            {
                id: "var-1c",
                colorName: "Obsidian Charcoal",
                swatchHex: "#1A1A1A",
                canvasHex: "#101010",
                imageUrl: "https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=800&q=80",
                images: [
                    "https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=1000&q=85",
                    "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=1000&q=85"
                ],
                inStock: true
            }
        ]
    },
    {
        id: "saree-02",
        editorialTitle: "KANJEEVARAM",
        fullName: "Heritage Temple Border Kanjeevaram Silk",
        category: "SAREES",
        priceInr: 24999,
        description: "Heavy Korvai woven Kanjeevaram featuring pure silver zari dipped in 24k gold, passed through master looms.",
        details: "Pure Mulberry Silk • Korvai Technique • GI Tagged • 6.3m length",
        imageUrl: "https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=800&q=80",
        variants: [
            { id: "var-2a", colorName: "Sunset Vermilion", swatchHex: "#C0392B", canvasHex: "#6E1B1B", imageUrl: "https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=800&q=80", inStock: true },
            { id: "var-2b", colorName: "Peacock Royal Blue", swatchHex: "#1B365D", canvasHex: "#0E1E38", imageUrl: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=800&q=80", inStock: true }
        ]
    },
    {
        id: "clothes-01",
        editorialTitle: "ANARKALI",
        fullName: "Royal Embroidered Chiffon Anarkali Set",
        category: "CLOTHES",
        priceInr: 16999,
        description: "3-piece designer floor-length Anarkali with intricate Zardozi hand-embroidery on pure silk chiffon.",
        details: "Pure Silk Chiffon • Zardozi Embroidery • Dupatta & Churidar Included",
        imageUrl: "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?auto=format&fit=crop&w=800&q=80",
        variants: [
            { id: "var-3a", colorName: "Mint Aqua", swatchHex: "#5FA79E", canvasHex: "#2C5B55", imageUrl: "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?auto=format&fit=crop&w=800&q=80", inStock: true },
            { id: "var-3b", colorName: "Rose Gold Blush", swatchHex: "#B76E79", canvasHex: "#5C3138", imageUrl: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=800&q=80", inStock: true }
        ]
    },
    {
        id: "jewel-01",
        editorialTitle: "KUNDAN",
        fullName: "Temple Architecture Uncut Diamond Polki Choker",
        category: "JEWELLERY",
        priceInr: 28999,
        description: "Handcrafted 22k gold plated silver choker with uncut polki diamonds and Zambian emerald beads.",
        details: "925 Silver Base • 22k Gold Foil • Natural Zambian Emeralds",
        imageUrl: "https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=800&q=80",
        variants: [
            { id: "var-4a", colorName: "Antique Gold & Emerald", swatchHex: "#8C6D3F", canvasHex: "#3D2E14", imageUrl: "https://images.unsplash.com/photo-1535632066927-ab7c9ab60908?auto=format&fit=crop&w=800&q=80", inStock: true },
            { id: "var-4b", colorName: "Royal Sapphire Blue", swatchHex: "#0F52BA", canvasHex: "#0A295C", imageUrl: "https://images.unsplash.com/photo-1599643478518-a784e5dc4c8f?auto=format&fit=crop&w=800&q=80", inStock: true }
        ]
    },
    {
        id: "kids-01",
        editorialTitle: "LEHENGA",
        fullName: "Handcrafted Banarasi Silk Kids Lehenga Set",
        category: "KIDS",
        priceInr: 6499,
        description: "Festive pure silk brocade lehenga choli set tailored with cotton inner lining for gentle comfort and radiant elegance.",
        details: "Pure Silk Brocade • 3-Piece Set • Age 4-12",
        imageUrl: "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?auto=format&fit=crop&w=800&q=80",
        variants: [
            { id: "var-k1a", colorName: "Crimson", swatchHex: "#6B1D26", canvasHex: "#6B1D26", imageUrl: "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?auto=format&fit=crop&w=800&q=80", inStock: true },
            { id: "var-k1b", colorName: "Emerald", swatchHex: "#2E4A3E", canvasHex: "#2E4A3E", imageUrl: "https://images.unsplash.com/photo-1617627143750-d86bc21e42bb?auto=format&fit=crop&w=800&q=80", inStock: true }
        ]
    },
    {
        id: "footwear-01",
        editorialTitle: "MOJARI",
        fullName: "Royal Zardozi Handcrafted Velvet Mojaris",
        category: "FOOTWEAR",
        priceInr: 3999,
        description: "Hand-stitched pure leather Jodhpuri mojaris with deep velvet upper embroidered in royal gold dabka and zari.",
        details: "Handmade Leather Sole • Cushioned Insole • Micro Velvet",
        imageUrl: "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?auto=format&fit=crop&w=800&q=80",
        variants: [
            { id: "var-f1a", colorName: "Crimson", swatchHex: "#6B1D26", canvasHex: "#6B1D26", imageUrl: "https://images.unsplash.com/photo-1583391733956-3750e0ff4e8b?auto=format&fit=crop&w=800&q=80", inStock: true },
            { id: "var-f1b", colorName: "Antique Gold", swatchHex: "#8C6D3F", canvasHex: "#8C6D3F", imageUrl: "https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=800&q=80", inStock: true }
        ]
    }
];

// --- APP STATE ---
const state = {
    products: [],
    selectedCategory: 'FOR_YOU',
    selectedSubCategory: null,
    isSubCategoryDrawerExpanded: false,
    userGender: localStorage.getItem('artpoure_gender') || 'WOMEN',
    searchQuery: '',
    selectedVariants: {}, // productId -> variantIndex
    wishlist: new Set(safeReadJson('artpoure_wishlist', [], 'array')),
    cart: safeReadJson('artpoure_cart', [], 'array').filter(item => item && item.product && item.variant && Number.isFinite(Number(item.quantity)) && Number(item.quantity) > 0),
    appointments: safeReadJson('artpoure_appointments', [], 'array'),
    orders: safeReadJson('artpoure_orders', [], 'array'),
    theme: localStorage.getItem('artpoure_theme') || 'light',
    appliedPromoCode: localStorage.getItem('artpoure_promo_code') || null,
    selectedPaymentMethod: 'RAZORPAY',
    deliveryAddress: safeReadJson('artpoure_delivery_address', null, 'object') || {
        id: '',
        label: 'Home',
        houseFlat: '',
        street: '',
        area: '',
        city: '',
        pinCode: '',
        fullDisplay: 'Select delivery location',
        isGps: false
    },
    savedAddresses: safeReadJson('artpoure_saved_address_list', [], 'array')
};

// --- DOM ELEMENTS ---
const elements = {
    headerWrapper: document.getElementById('headerWrapper'),
    categoryChips: document.getElementById('categoryChips'),
    productGrid: document.getElementById('productGrid'),
    bottomNavPill: document.getElementById('bottomNavPill'),
    searchToggleBtn: document.getElementById('searchToggleBtn'),
    searchContainer: document.getElementById('searchContainer'),
    searchInput: document.getElementById('searchInput'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    wishlistHeaderBtn: document.getElementById('wishlistHeaderBtn'),
    wishlistBadge: document.getElementById('wishlistBadge'),
    wishlistDrawerOverlay: document.getElementById('wishlistDrawerOverlay'),
    closeWishlistBtn: document.getElementById('closeWishlistBtn'),
    wishlistItemsList: document.getElementById('wishlistItemsList'),
    wishlistCountLabel: document.getElementById('wishlistCountLabel'),
    wishlistContinueBtn: document.getElementById('wishlistContinueBtn'),
    cartBadge: document.getElementById('cartBadge'),
    cartDrawerOverlay: document.getElementById('cartDrawerOverlay'),
    cartTab: document.getElementById('cartTab'),
    artclusiveTab: document.getElementById('artclusiveTab'),
    collectionTab: document.getElementById('collectionTab'),
    mainContent: document.querySelector('.main-content'),
    artclusivePage: document.getElementById('artclusivePage'),
    vaultGrid: document.getElementById('vaultGrid'),
    openConsultationBtn: document.getElementById('openConsultationBtn'),
    closeConsultationBtn: document.getElementById('closeConsultationBtn'),
    consultationOverlay: document.getElementById('consultationOverlay'),
    submitConsultationBtn: document.getElementById('submitConsultationBtn'),
    closeCartBtn: document.getElementById('closeCartBtn'),
    cartItemsList: document.getElementById('cartItemsList'),
    cartTotalSum: document.getElementById('cartTotalSum'),
    starburstCanvas: document.getElementById('starburstCanvas'),
    floatingBrandPill: document.getElementById('floatingBrandPill'),
    floatingBrandTitle: document.getElementById('floatingBrandTitle'),
    brandTitle: document.querySelector('.brand-title'),
    brandTagline: document.querySelector('.brand-tagline'),
    // Checkout Elements (1:1 with Android CheckoutScreen.kt)
    checkoutPage: document.getElementById('checkoutPage'),
    checkoutEmptyState: document.getElementById('checkoutEmptyState'),
    checkoutEmptyBrowseBtn: document.getElementById('checkoutEmptyBrowseBtn'),
    checkoutBackBtn: document.getElementById('checkoutBackBtn'),
    proceedCheckoutBtn: document.getElementById('proceedCheckoutBtn'),
    checkoutReceiverName: document.getElementById('checkoutReceiverName'),
    checkoutReceiverPhone: document.getElementById('checkoutReceiverPhone'),
    checkoutHouseFlat: document.getElementById('checkoutHouseFlat'),
    checkoutFloor: document.getElementById('checkoutFloor'),
    checkoutStreet: document.getElementById('checkoutStreet'),
    checkoutArea: document.getElementById('checkoutArea'),
    checkoutCity: document.getElementById('checkoutCity'),
    checkoutPinCode: document.getElementById('checkoutPinCode'),
    errReceiverName: document.getElementById('errReceiverName'),
    errReceiverPhone: document.getElementById('errReceiverPhone'),
    errHouseFlat: document.getElementById('errHouseFlat'),
    errStreet: document.getElementById('errStreet'),
    errArea: document.getElementById('errArea'),
    errCity: document.getElementById('errCity'),
    errPinCode: document.getElementById('errPinCode'),
    payOptionUpi: document.getElementById('payOptionUpi'),
    payOptionCod: document.getElementById('payOptionCod'),
    checkoutItemPreviews: document.getElementById('checkoutItemPreviews'),
    checkoutPromoInput: document.getElementById('checkoutPromoInput'),
    checkoutPromoBtn: document.getElementById('checkoutPromoBtn'),
    promoFeedback: document.getElementById('promoFeedback'),
    summarySubtotal: document.getElementById('summarySubtotal'),
    summaryDiscountRow: document.getElementById('summaryDiscountRow'),
    summaryPromoLabel: document.getElementById('summaryPromoLabel'),
    summaryDiscount: document.getElementById('summaryDiscount'),
    summaryShipping: document.getElementById('summaryShipping'),
    summaryGrandTotal: document.getElementById('summaryGrandTotal'),
    summaryCodRow: document.getElementById('summaryCodRow'),
    summaryCodAdvanceRow: document.getElementById('summaryCodAdvanceRow'),
    summaryCodAdvance: document.getElementById('summaryCodAdvance'),
    summaryCodBalance: document.getElementById('summaryCodBalance'),
    placeOrderBtn: document.getElementById('placeOrderBtn'),
    placeOrderBtnText: document.getElementById('placeOrderBtnText'),
    orderSuccessModal: document.getElementById('orderSuccessModal'),
    orderSuccessId: document.getElementById('orderSuccessId'),
    orderSuccessMeta: document.getElementById('orderSuccessMeta'),
    returnToStoreBtn: document.getElementById('returnToStoreBtn'),
    // Order & Consultation History Elements
    historyHeaderBtn: document.getElementById('historyHeaderBtn'),
    historyOverlay: document.getElementById('historyOverlay'),
    closeHistoryBtn: document.getElementById('closeHistoryBtn'),
    tabAppointmentsBtn: document.getElementById('tabAppointmentsBtn'),
    tabOrdersBtn: document.getElementById('tabOrdersBtn'),
    tabAppointmentsContent: document.getElementById('tabAppointmentsContent'),
    tabOrdersContent: document.getElementById('tabOrdersContent'),
    appointmentsList: document.getElementById('appointmentsList'),
    ordersList: document.getElementById('ordersList'),
    // Consultation Date Elements
    consultDate: document.getElementById('consultDate'),
    consultDateError: document.getElementById('consultDateError'),
    chipDateTomorrow: document.getElementById('chipDateTomorrow'),
    chipDateTwoDays: document.getElementById('chipDateTwoDays'),
    // Delivery Location & Saved Address Elements
    locationLayer: document.getElementById('locationLayer'),
    locationPill: document.getElementById('locationPill'),
    currentAddress: document.getElementById('currentAddress'),
    addressModalOverlay: document.getElementById('addressModalOverlay'),
    closeAddressModalBtn: document.getElementById('closeAddressModalBtn'),
    useCurrentLocationBtn: document.getElementById('useCurrentLocationBtn'),
    gpsActiveBadge: document.getElementById('gpsActiveBadge'),
    gpsStatusText: document.getElementById('gpsStatusText'),
    gpsIconBubble: document.getElementById('gpsIconBubble'),
    toggleAddAddressBtn: document.getElementById('toggleAddAddressBtn'),
    newAddressForm: document.getElementById('newAddressForm'),
    newAddrLabel: document.getElementById('newAddrLabel'),
    newAddrHouse: document.getElementById('newAddrHouse'),
    newAddrStreet: document.getElementById('newAddrStreet'),
    newAddrArea: document.getElementById('newAddrArea'),
    newAddrCity: document.getElementById('newAddrCity'),
    newAddrPin: document.getElementById('newAddrPin'),
    cancelNewAddrBtn: document.getElementById('cancelNewAddrBtn'),
    saveNewAddrBtn: document.getElementById('saveNewAddrBtn'),
    savedAddressesList: document.getElementById('savedAddressesList'),
    // Select on Map & Interactive Map Picker Elements
    selectOnMapBtn: document.getElementById('selectOnMapBtn'),
    bottomSelectOnMapBtn: document.getElementById('bottomSelectOnMapBtn'),
    checkoutSavedAddrBtn: document.getElementById('checkoutSavedAddrBtn'),
    checkoutSelectOnMapBtn: document.getElementById('checkoutSelectOnMapBtn'),
    mapPickerOverlay: document.getElementById('mapPickerOverlay'),
    leafletMapContainer: document.getElementById('leafletMapContainer'),
    editorialMapPin: document.getElementById('editorialMapPin'),
    closeMapPickerBtn: document.getElementById('closeMapPickerBtn'),
    mapSearchInput: document.getElementById('mapSearchInput'),
    mapSearchClearBtn: document.getElementById('mapSearchClearBtn'),
    mapSearchSpinner: document.getElementById('mapSearchSpinner'),
    mapSuggestionsList: document.getElementById('mapSuggestionsList'),
    mapCurrentLocBtn: document.getElementById('mapCurrentLocBtn'),
    mapResolvedTitle: document.getElementById('mapResolvedTitle'),
    mapResolvedSubtitle: document.getElementById('mapResolvedSubtitle'),
    mapDistanceAlert: document.getElementById('mapDistanceAlert'),
    confirmMapLocationBtn: document.getElementById('confirmMapLocationBtn'),
    // Profile Modal Elements (1:1 with Android ProfileScreen.kt)
    profileHeaderBtn: document.getElementById('profileHeaderBtn'),
    profileModalOverlay: document.getElementById('profileModalOverlay'),
    closeProfileBtn: document.getElementById('closeProfileBtn'),
    profileAvatarWrapper: document.getElementById('profileAvatarWrapper'),
    profileAvatarImg: document.getElementById('profileAvatarImg'),
    profileAvatarFallback: document.getElementById('profileAvatarFallback'),
    profileAvatarInput: document.getElementById('profileAvatarInput'),
    profileUserName: document.getElementById('profileUserName'),
    editProfileNameBtn: document.getElementById('editProfileNameBtn'),
    profileUserEmail: document.getElementById('profileUserEmail'),
    profileStatusBadge: document.getElementById('profileStatusBadge'),
    profileUserPhone: document.getElementById('profileUserPhone'),
    editProfilePhoneBtn: document.getElementById('editProfilePhoneBtn'),
    menuOrderHistory: document.getElementById('menuOrderHistory'),
    menuSavedAddresses: document.getElementById('menuSavedAddresses'),
    profileAddressCountSub: document.getElementById('profileAddressCountSub'),
    menuWishlist: document.getElementById('menuWishlist'),
    menuShareApp: document.getElementById('menuShareApp'),
    menuThemeSetting: document.getElementById('menuThemeSetting'),
    btnToggleProfileTheme: document.getElementById('btnToggleProfileTheme'),
    profileThemeSub: document.getElementById('profileThemeSub'),
    menuNotificationSetting: document.getElementById('menuNotificationSetting'),
    profileNotifToggle: document.getElementById('profileNotifToggle'),
    profileNotifSub: document.getElementById('profileNotifSub'),
    profileAuthBtn: document.getElementById('profileAuthBtn'),
    profileAuthBtnText: document.getElementById('profileAuthBtnText'),
    // Welcome Auth Modal Elements
    welcomeAuthOverlay: document.getElementById('welcomeAuthOverlay'),
    closeWelcomeAuthBtn: document.getElementById('closeWelcomeAuthBtn'),
    welcomeTabSignIn: document.getElementById('welcomeTabSignIn'),
    welcomeTabSignUp: document.getElementById('welcomeTabSignUp'),
    welcomeAuthForm: document.getElementById('welcomeAuthForm'),
    welcomeEmailInput: document.getElementById('welcomeEmailInput'),
    welcomePasswordInput: document.getElementById('welcomePasswordInput'),
    welcomeAuthError: document.getElementById('welcomeAuthError'),
    welcomeEmailSubmitBtn: document.getElementById('welcomeEmailSubmitBtn'),
    welcomeGoogleBtn: document.getElementById('welcomeGoogleBtn'),
    continueAsGuestBtn: document.getElementById('continueAsGuest')
};

// --- INITIALIZATION ---
async function init() {
    applyTheme(state.theme);
    setupScrollPhysics();
    setupEventListeners();
    setupWelcomeAuthListeners();
    setupMapPickerListeners();
    updateCurrentAddressDisplay();
    updateProfileModalDisplay();

    let initialAuthChecked = false;
    onAuthStateChanged(auth, async (user) => {
        if (user && !user.isAnonymous) {
            const prevUid = localStorage.getItem('artpoure_active_uid');
            const priorAnonUid = localStorage.getItem('artpoure_prior_anonymous_uid');
            if (prevUid && prevUid !== user.uid && !priorAnonUid) {
                clearAccountLocalState();
            }
            localStorage.setItem('artpoure_active_uid', user.uid);
            localStorage.removeItem('artpoure_guest_mode');
            closeWelcomeAuthModal();
            updateProfileModalDisplay();
            await preserveAndMergeGuestData(priorAnonUid, user.uid);
        } else {
            updateProfileModalDisplay();
        }
        if (!initialAuthChecked) {
            initialAuthChecked = true;
            const hasChosenGuest = localStorage.getItem('artpoure_guest_mode') === 'true';
            if ((!user || user.isAnonymous) && !hasChosenGuest) {
                openWelcomeAuthModal();
            }
        }
    });
    await fetchCatalog();
    setupHeroShowcase();
    renderSubCategories(state.selectedCategory);
    renderCatalog();
    renderVaultPieces();
    setupArtClusiveModalEvents();
    renderAppointmentsList();
    renderOrdersList();
    updateBadges();
    setupHistoryNavigation();
}

// --- AVAILABILITY & LIVE INVENTORY SOURCE OF TRUTH HELPERS ---
function isVariantAvailable(variant) {
    if (!variant) return false;
    const inStock = variant.inStock !== false;
    const stockCount = typeof variant.stockCount === 'number' ? variant.stockCount : (inStock ? 1 : 0);
    return inStock && stockCount > 0;
}

function getVariantStockCount(variant) {
    if (!variant) return 0;
    const inStock = variant.inStock !== false;
    return typeof variant.stockCount === 'number' ? variant.stockCount : (inStock ? 1 : 0);
}

function hasOutOfStockCartItems() {
    return state.cart.some(item => {
        const liveProd = state.products.find(p => p.id === item.product.id) || item.product;
        const variants = liveProd.variants || [];
        const liveVar = variants.find(v => v.id === item.variant.id) || variants[0] || item.variant;
        const available = isVariantAvailable(liveVar);
        const maxStock = getVariantStockCount(liveVar);
        return !available || item.quantity > maxStock;
    });
}

// --- FETCH PRODUCTS & REAL-TIME INVENTORY LISTENER ---
function applyCatalogSnapshot(items) {
    state.products = items.length > 0 ? items : FALLBACK_PRODUCTS;
    state.products.forEach(p => {
        if (state.selectedVariants[p.id] === undefined) {
            state.selectedVariants[p.id] = 0;
        }
    });

    renderCatalog();
    renderCuratedPicks();
    renderVaultPieces();
    renderCartDrawer();
    renderCheckoutSummary();

    if (currentEditorialProduct) {
        const refreshed = state.products.find(p => p.id === currentEditorialProduct.id);
        if (refreshed) {
            currentEditorialProduct = refreshed;
            updateEditorialPageContent();
        }
    }
}

async function fetchCatalog() {
    try {
        const querySnapshot = await getDocs(collection(db, "products"));
        const items = [];
        querySnapshot.forEach((docSnap) => {
            items.push({ id: docSnap.id, ...docSnap.data() });
        });
        applyCatalogSnapshot(items);
    } catch (error) {
        console.warn("Firestore offline or empty. Utilizing curated catalog:", error);
        applyCatalogSnapshot(FALLBACK_PRODUCTS);
    }

    try {
        onSnapshot(collection(db, "products"), (querySnapshot) => {
            const items = [];
            querySnapshot.forEach((docSnap) => {
                items.push({ id: docSnap.id, ...docSnap.data() });
            });
            if (items.length > 0) {
                applyCatalogSnapshot(items);
            }
        }, (err) => {
            console.warn("Real-time products snapshot warning:", err);
        });
    } catch (snapErr) {
        console.warn("Could not bind real-time products listener:", snapErr);
    }
}

const SUB_CATEGORIES = {
    WOMEN: [
        { id: 'all-women', label: 'All' },
        { id: 'sarees', label: 'Sarees' },
        { id: 'kurta-sets', label: 'Kurta sets' },
        { id: 'dresses', label: 'Dresses' },
        { id: 'tops-jeans', label: 'Tops and jeans' },
        { id: 'lehengas', label: 'Lehengas' }
    ],
    MEN: [
        { id: 'all-men', label: 'All' },
        { id: 'sherwanis', label: 'Sherwanis' },
        { id: 'men-kurta', label: 'Kurta sets' },
        { id: 'nehru-jackets', label: 'Nehru Jackets' },
        { id: 'shirts-trousers', label: 'Shirts & Trousers' },
        { id: 'mojaris', label: 'Mojaris' }
    ],
    KIDS: [
        { id: 'all-kids', label: 'All' },
        { id: 'kids-festive', label: 'Festive Sets' },
        { id: 'kids-kurta', label: 'Kurta Pyjamas' },
        { id: 'kids-lehenga', label: 'Lehengas' },
        { id: 'kids-dresses', label: 'Dresses' }
    ],
    FOOTWEAR: [
        { id: 'all-footwear', label: 'All' },
        { id: 'juttis', label: 'Juttis' },
        { id: 'mojaris-footwear', label: 'Mojaris' },
        { id: 'heels', label: 'Heels & Mules' },
        { id: 'sandals', label: 'Kolhapuris & Sandals' }
    ],
    ACCESSORIES: [
        { id: 'all-accessories', label: 'All' },
        { id: 'jewellery-acc', label: 'Jewellery' },
        { id: 'dupattas', label: 'Dupattas & Shawls' },
        { id: 'clutches', label: 'Clutches & Potlis' }
    ],
    FOR_YOU: [
        { id: 'all-for-you', label: 'All' },
        { id: 'curated-picks', label: 'Curated Picks' },
        { id: 'new-arrivals', label: 'New Arrivals' },
        { id: 'trending', label: 'Trending' }
    ]
};

function getSubCategoryIconSvg(subId) {
    if (subId.startsWith('all-')) {
        return `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5z"/></svg>`;
    }
    if (subId.includes('saree') || subId.includes('dress') || subId.includes('lehenga')) {
        return `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M13.94 8.31C13.62 7.52 12.85 7 12 7s-1.62.52-1.94 1.31L7 16h3v6h4v-6h3l-3.06-7.69zM12 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>`;
    }
    if (subId.includes('kurta') || subId.includes('clutch') || subId.includes('dupatta')) {
        return `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>`;
    }
    if (subId.includes('sherwani') || subId.includes('jacket') || subId.includes('nehru')) {
        return `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M14 7h-4c-1.1 0-2 .9-2 2v6h2v7h4v-7h2V9c0-1.1-.9-2-2-2zM12 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>`;
    }
    if (subId.includes('kids')) {
        return `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><circle cx="14.5" cy="10.5" r="1.25"/><circle cx="9.5" cy="10.5" r="1.25"/><path d="M12 17c2.01 0 3.74-1.23 4.5-3h-9c.76 1.77 2.49 3 4.5 3zm10.94-5.66c-.25-1.51-1.36-2.74-2.81-3.17-.53-1.12-1.28-2.1-2.19-2.91C16.36 3.85 14.28 3 12 3s-4.36.85-5.94 2.26c-.92.81-1.67 1.8-2.19 2.91-1.45.43-2.56 1.65-2.81 3.17-.04.21-.06.43-.06.66s.02.45.06.66c.25 1.51 1.36 2.74 2.81 3.17.52 1.11 1.27 2.09 2.17 2.89C7.62 20.14 9.69 21 12 21s4.38-.86 5.96-2.27c.9-.8 1.65-1.78 2.17-2.89 1.45-.43 2.56-1.66 2.81-3.17.04-.21.06-.43.06-.66s-.02-.46-.06-.67z"/></svg>`;
    }
    if (subId.includes('top') || subId.includes('shirt') || subId.includes('trouser')) {
        return `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.38 3.46L16 2 12 5.5 8 2l-4.38 1.46a2 2 0 0 0-1.34 1.9V10a2 2 0 0 0 1.2 1.84L6 13v8a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-8l2.14-1.16A2 2 0 0 0 21.34 10V5.36a2 2 0 0 0-.96-1.9z"/></svg>`;
    }
    if (subId.includes('footwear') || subId.includes('jutti') || subId.includes('mojari') || subId.includes('heel') || subId.includes('sandal')) {
        return `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 5.5c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zM9.8 8.9L7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3C14.8 12 16.8 13 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6l1.8-.7z"/></svg>`;
    }
    if (subId.includes('jewel') || subId.includes('acc')) {
        return `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3H5L2 9l10 12L22 9l-3-6zM9.62 8l1.5-3h1.76l1.5 3H9.62zM11 10v6.68L5.44 10H11zm2 0h5.56L13 16.68V10z"/></svg>`;
    }
    return `<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M19 9l1.25-2.75L23 5l-2.75-1.25L19 1l-1.25 2.75L15 5l2.75 1.25L19 9zm-7.5.5L9 4 6.5 9.5 1 12l5.5 2.5L9 20l2.5-5.5L17 12l-5.5-2.5z"/></svg>`;
}

function renderSubCategories(category) {
    const list = SUB_CATEGORIES[category] || [];
    const container = document.getElementById('subCategoryChips');
    if (!container) return;

    container.innerHTML = list.map(sub => {
        const isActive = (state.selectedSubCategory === sub.id) || (!state.selectedSubCategory && sub.id.startsWith('all-'));
        const iconSvg = getSubCategoryIconSvg(sub.id);
        return `<button class="sub-category-chip ${isActive ? 'active' : ''}" data-subid="${escapeHtml(sub.id)}">${iconSvg}<span>${escapeHtml(sub.label)}</span></button>`;
    }).join('');
}

// --- LOCAL USER AFFINITY RECORDING (Matching Android StoreViewModel) ---
function recordProductAffinity(product) {
    if (!product) return;
    try {
        let affinityTags = safeReadJson('artpoure_affinity_tags', [], 'array');
        let affinityCats = safeReadJson('artpoure_affinity_cats', [], 'array');
        if (product.category && !affinityCats.includes(product.category)) {
            affinityCats.push(product.category);
            localStorage.setItem('artpoure_affinity_cats', JSON.stringify(affinityCats.slice(-20)));
        }
        if (product.occasionTags && Array.isArray(product.occasionTags)) {
            product.occasionTags.forEach(t => {
                if (typeof t !== 'string') return;
                const tl = t.toLowerCase();
                if (!affinityTags.includes(tl)) affinityTags.push(tl);
            });
            localStorage.setItem('artpoure_affinity_tags', JSON.stringify(affinityTags.slice(-30)));
        }
    } catch (_) {}
}

// --- HYBRID CURATED PICKS RANKING (Zero-Empty Fallback matching StoreViewModel.kt) ---
function computeCuratedPicks(products) {
    if (!products || products.length === 0) return [];

    const affinityTags = safeReadJson('artpoure_affinity_tags', [], 'array');
    const affinityCats = safeReadJson('artpoure_affinity_cats', [], 'array');

    const wishProducts = products.filter(p => state.wishlist && state.wishlist.has(p.id));
    wishProducts.forEach(p => {
        if (p.category && !affinityCats.includes(p.category)) affinityCats.push(p.category);
        if (p.occasionTags && Array.isArray(p.occasionTags)) {
            p.occasionTags.forEach(t => {
                const tl = t.toLowerCase();
                if (!affinityTags.includes(tl)) affinityTags.push(tl);
            });
        }
    });

    const now = Date.now();
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
    const gender = (state.userGender || 'WOMEN').toUpperCase();

    const scored = products.map(product => {
        let score = 0;
        if (product.isCurated) score += 50;
        const isCustomOrHandcrafted = product.category === 'CUSTOM' ||
            product.category === 'HAND_PRINTED' ||
            product.category === 'HAND_PAINTED' ||
            (product.fullName && (product.fullName.toLowerCase().includes('hand-paint') || product.fullName.toLowerCase().includes('hand-print') || product.fullName.toLowerCase().includes('handcrafted')));
        if (isCustomOrHandcrafted) score += 20;

        const updatedTime = product.updatedAtMillis || (product.updatedAt?.seconds ? product.updatedAt.seconds * 1000 : 0);
        if (updatedTime > 0 && (now - updatedTime) <= fourteenDaysMs) score += 10;

        const matchesAffinityCat = affinityCats.includes(product.category);
        const matchesAffinityTag = product.occasionTags && Array.isArray(product.occasionTags) &&
            product.occasionTags.some(t => affinityTags.includes(t.toLowerCase()));
        if (matchesAffinityCat || matchesAffinityTag) score += 25;

        const pGender = (product.gender || 'WOMEN').toUpperCase();
        if (pGender === gender || pGender === 'UNISEX') score += 5;

        return { product, score };
    }).sort((a, b) => b.score - a.score).map(x => x.product);

    const highlighted = scored.filter(p => p.isCurated || p.isTrending || p.category === 'CUSTOM' || (p.fullName && p.fullName.toLowerCase().includes('hand-paint')));
    if (highlighted.length > 0) {
        return highlighted.slice(0, 10);
    } else {
        const customPieces = products.filter(p => p.category === 'CUSTOM' || (p.fullName && p.fullName.toLowerCase().includes('hand-paint')));
        const newest = [...products].sort((a, b) => (b.updatedAtMillis || 0) - (a.updatedAtMillis || 0));
        const combined = [...customPieces, ...newest, ...products];
        const unique = [];
        const seen = new Set();
        for (const item of combined) {
            if (!seen.has(item.id)) {
                seen.add(item.id);
                unique.push(item);
            }
        }
        return unique.slice(0, 10);
    }
}

function renderCuratedPicks() {
    const section = document.getElementById('curatedPicksSection');
    const rail = document.getElementById('curatedPicksRail');
    const countEl = document.getElementById('curatedPicksCount');
    if (!section || !rail) return;

    const isSubCategorySelected = !!state.selectedSubCategory;
    if (isSubCategorySelected || state.products.length === 0) {
        section.style.display = 'none';
        return;
    }

    const curated = computeCuratedPicks(state.products);
    if (curated.length === 0) {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';
    if (countEl) countEl.textContent = `${curated.length} EDITS`;

    rail.innerHTML = curated.map(product => {
        const activeIdx = state.selectedVariants[product.id] || 0;
        const variant = product.variants[activeIdx] || product.variants[0];
        const isArtclusive = product.category === 'CUSTOM' ||
            product.category === 'HAND_PRINTED' ||
            product.category === 'HAND_PAINTED' ||
            (product.fullName && product.fullName.toLowerCase().includes('hand-paint'));
        const badgeLabel = isArtclusive ? '1-OF-1 ARTCLUSIVE' : (product.isCurated ? "CURATOR'S PICK" : 'SIGNATURE EDIT');
        const isSoldOut = !isVariantAvailable(variant);
        const safeProdId = escapeHtml(product.id);
        const safeFullName = escapeHtml(product.fullName);
        const safeEditorial = escapeHtml(product.editorialTitle);
        const safeImg = safeUrl(variant.imageUrl || product.imageUrl);
        const safeCanvas = safeHex(variant.canvasHex, '#1C1A18');

        return `
            <div class="curated-rail-card ${isSoldOut ? 'curated-card-sold-out' : ''}" data-curated-id="${safeProdId}" title="${safeFullName}">
                <div class="curated-card-media" data-bg="${safeCanvas}">
                    <img src="${safeImg}" class="${isSoldOut ? 'card-img-dimmed' : ''}" alt="${safeFullName}" loading="lazy">
                    <div class="curated-badge-pill ${isArtclusive ? 'gold-badge' : ''}">${badgeLabel}</div>
                    ${isSoldOut ? `<div class="curated-out-of-stock-badge">OUT OF STOCK</div>` : ''}
                    <div class="curated-card-overlay">
                        <div class="curated-card-title">${safeEditorial}</div>
                        <div class="curated-card-sub">${safeFullName}</div>
                        <div class="curated-card-bottom-row">
                            <div class="curated-card-price">₹${Number(product.priceInr || 0).toLocaleString('en-IN')}</div>
                            ${!isSoldOut && getVariantStockCount(variant) >= 1 && getVariantStockCount(variant) <= 3 ? `<div class="curated-scarcity-pill">Only ${getVariantStockCount(variant)} in stock</div>` : ''}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');
    applyDataBackgrounds(rail);

    rail.querySelectorAll('.curated-rail-card').forEach(card => {
        card.addEventListener('click', () => {
            const prodId = card.dataset.curatedId;
            const product = state.products.find(p => p.id === prodId);
            if (!product) return;
            recordProductAffinity(product);
            const isArtclusive = product.category === 'CUSTOM' ||
                product.category === 'HAND_PRINTED' ||
                product.category === 'HAND_PAINTED' ||
                (product.fullName && product.fullName.toLowerCase().includes('hand-paint'));
            if (isArtclusive) {
                const rect = card.getBoundingClientRect();
                navigateToArtClusiveProduct(product, rect);
            } else {
                openEditorialPage(product);
            }
        });
    });
}

// --- WAITLIST MODAL & SUBMISSION (Matching Android StoreViewModel) ---
export function openWaitlistModal(categoryName = '') {
    const overlay = document.getElementById('waitlistModalOverlay');
    const formView = document.getElementById('waitlistFormView');
    const successView = document.getElementById('waitlistSuccessView');
    const title = document.getElementById('waitlistTitle');
    const desc = document.getElementById('waitlistDesc');
    const input = document.getElementById('waitlistContact');
    const err = document.getElementById('waitlistContactError');
    if (!overlay) return;

    if (formView) formView.style.display = 'block';
    if (successView) successView.style.display = 'none';

    const formattedCat = (categoryName || state.selectedSubCategory || state.selectedCategory || 'this collection').replace('-', ' ').toUpperCase();
    if (title) title.textContent = `${formattedCat} WAITLIST`;
    if (desc) desc.textContent = `We are currently curating handloom masterweaves for ${formattedCat}. Leave your WhatsApp number or email to receive private concierge priority upon arrival.`;
    if (input) {
        input.value = state.userPhone || (auth.currentUser?.phoneNumber ? auth.currentUser.phoneNumber.replace('+91', '') : '') || '';
    }
    if (err) err.style.display = 'none';

    overlay.classList.remove('u-hidden');
    overlay.style.display = 'flex';
    overlay.dataset.targetCategory = categoryName || state.selectedSubCategory || state.selectedCategory;
    overlay.dataset.formattedCat = formattedCat;
    pushViewHash('waitlist', '#waitlist');
}
window.openWaitlistModal = openWaitlistModal;

export function closeWaitlistModal(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'waitlist') {
        history.back();
        return;
    }
    const overlay = document.getElementById('waitlistModalOverlay');
    const formView = document.getElementById('waitlistFormView');
    const successView = document.getElementById('waitlistSuccessView');
    const err = document.getElementById('waitlistContactError');
    if (overlay) {
        overlay.style.display = 'none';
        overlay.classList.add('u-hidden');
    }
    if (formView) formView.style.display = 'block';
    if (successView) successView.style.display = 'none';
    if (err) err.style.display = 'none';
}
window.closeWaitlistModal = closeWaitlistModal;

export async function submitWaitlist() {
    const overlay = document.getElementById('waitlistModalOverlay');
    const formView = document.getElementById('waitlistFormView');
    const successView = document.getElementById('waitlistSuccessView');
    const successMsg = document.getElementById('waitlistSuccessMessage');
    const input = document.getElementById('waitlistContact');
    const err = document.getElementById('waitlistContactError');
    const submitBtn = document.getElementById('submitWaitlistBtn');
    if (!input || !submitBtn) return;

    const contact = input.value.trim().slice(0, 120);
    const digitsOnly = contact.replace(/\D/g, '');
    const isPhoneValid = digitsOnly.length === 10;
    const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);

    if (!isPhoneValid && !isEmailValid) {
        if (err) {
            err.textContent = "Please enter a valid 10-digit mobile number or email address.";
            err.style.display = 'block';
        }
        return;
    }
    if (err) err.style.display = 'none';

    submitBtn.disabled = true;
    submitBtn.textContent = "SAVING...";

    try {
        await ensureAuthSession();
        const rawCategory = overlay?.dataset.targetCategory || state.selectedSubCategory || state.selectedCategory || 'GENERAL';
        const cleanCategory = String(rawCategory).trim().slice(0, 50) || 'GENERAL';
        const formattedCat = overlay?.dataset.formattedCat || cleanCategory;
        const docData = {
            category: cleanCategory,
            contact: contact,
            userId: auth.currentUser ? auth.currentUser.uid : null,
            createdAt: serverTimestamp()
        };

        await addDoc(collection(db, "waitlist"), docData);

        if (successMsg) {
            successMsg.textContent = `We've reserved your priority alert for ${formattedCat}. We will notify ${contact} the moment the collection arrives.`;
        }
        if (formView) formView.style.display = 'none';
        if (successView) successView.style.display = 'block';
    } catch (error) {
        console.error("Waitlist Submission Error:", error);
        if (err) {
            err.textContent = `Error: ${error.message}`;
            err.style.display = 'block';
        } else {
            showToast(`Failed to join waitlist: ${error.message}`, "error");
        }
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "NOTIFY ME";
    }
}
window.submitWaitlist = submitWaitlist;

// --- RENDER PRODUCT GRID ---
function renderCatalog() {
    const query = state.searchQuery.toLowerCase().trim();
    const isNewArrivals = state.selectedSubCategory === 'new-arrivals';
    const filtered = state.products.filter(item => {
        const cat = state.selectedCategory;
        const gender = (state.userGender || 'WOMEN').toUpperCase();
        let matchesCategory = false;

        const isCustomOrHandcrafted = item.category === 'CUSTOM' ||
            item.category === 'HAND_PRINTED' ||
            item.category === 'HAND_PAINTED' ||
            (item.fullName && (item.fullName.toLowerCase().includes('hand-paint') || item.fullName.toLowerCase().includes('hand-print')));

        if (isNewArrivals) {
            matchesCategory = true;
        } else if (cat === 'FOR_YOU') {
            if (gender === 'MEN' || gender === 'MALE') {
                matchesCategory = item.category === 'MEN' ||
                    item.editorialTitle.includes('SHERWANI') ||
                    item.fullName.includes("Men's") ||
                    (item.category === 'FOOTWEAR' && item.fullName.includes('Mojari')) ||
                    (isCustomOrHandcrafted && item.fullName.includes("Men's"));
            } else if (gender === 'WOMEN' || gender === 'FEMALE') {
                matchesCategory = item.category === 'WOMEN' ||
                    item.category === 'SAREES' ||
                    item.category === 'JEWELLERY' ||
                    (item.category === 'CLOTHES' && !item.editorialTitle.includes('SHERWANI') && !item.fullName.includes("Men's")) ||
                    (item.category === 'FOOTWEAR' && item.fullName.includes('Jutti')) ||
                    (isCustomOrHandcrafted && !item.fullName.includes("Men's"));
            } else {
                matchesCategory = true;
            }
        } else if (cat === 'ALL') {
            matchesCategory = true;
        } else if (cat === 'WOMEN') {
            matchesCategory = item.category === 'WOMEN' ||
                item.category === 'SAREES' ||
                item.category === 'ACCESSORIES' ||
                item.category === 'JEWELLERY' ||
                (item.category === 'CLOTHES' && !item.editorialTitle.includes('SHERWANI') && !item.fullName.includes("Men's")) ||
                (item.category === 'FOOTWEAR' && !item.fullName.includes("Men's")) ||
                (isCustomOrHandcrafted && !item.fullName.includes("Men's"));
        } else if (cat === 'MEN') {
            matchesCategory = item.category === 'MEN' ||
                item.editorialTitle.includes('SHERWANI') ||
                item.fullName.includes("Men's") ||
                (isCustomOrHandcrafted && item.fullName.includes("Men's"));
        } else if (cat === 'KIDS') {
            matchesCategory = item.category === 'KIDS' || item.fullName.includes('Kids');
        } else if (cat === 'FOOTWEAR') {
            matchesCategory = item.category === 'FOOTWEAR' || item.fullName.includes('Mojari') || item.fullName.includes('Jutti');
        } else if (cat === 'ACCESSORIES') {
            matchesCategory = item.category === 'ACCESSORIES' || item.category === 'JEWELLERY';
        } else {
            matchesCategory = item.category === cat || isCustomOrHandcrafted;
        }

        if (state.selectedSubCategory && !isNewArrivals) {
            const sub = state.selectedSubCategory;
            let matchesSub = false;
            if (sub === 'sarees') matchesSub = item.category === 'SAREES' || item.fullName.toLowerCase().includes('saree');
            else if (sub === 'kurta-sets') matchesSub = item.fullName.toLowerCase().includes('kurta') || item.fullName.toLowerCase().includes('kurti') || item.editorialTitle.includes('CHIKANKARI');
            else if (sub === 'dresses') matchesSub = item.fullName.toLowerCase().includes('anarkali') || item.fullName.toLowerCase().includes('dress') || item.fullName.toLowerCase().includes('gown') || item.editorialTitle.includes('ANARKALI');
            else if (sub === 'tops-jeans') matchesSub = item.fullName.toLowerCase().includes('tunic') || item.fullName.toLowerCase().includes('tops') || item.fullName.toLowerCase().includes('pants') || item.editorialTitle.includes('SEPARATES');
            else if (sub === 'lehengas' || sub === 'kids-lehenga') matchesSub = item.fullName.toLowerCase().includes('lehenga') || item.editorialTitle.includes('LEHENGA');
            else if (sub === 'sherwanis') matchesSub = item.editorialTitle.includes('SHERWANI');
            else if (sub === 'men-kurta') matchesSub = item.fullName.toLowerCase().includes('kurta') || item.editorialTitle.includes('SHERWANI');
            else if (sub === 'mojaris' || sub === 'mojaris-footwear') matchesSub = item.fullName.toLowerCase().includes('mojari');
            else if (sub === 'juttis') matchesSub = item.fullName.toLowerCase().includes('jutti');
            else if (sub === 'jewellery-acc') matchesSub = item.category === 'JEWELLERY';
            else matchesSub = true;

            if (!matchesSub) return false;
        }

        const matchesSearch = !query ||
            item.fullName.toLowerCase().includes(query) ||
            item.editorialTitle.toLowerCase().includes(query);
        return matchesCategory && matchesSearch;
    });

    // Toggle Hero Slide: Hide if specific sub-category is selected OR if 0 items exist
    const heroShowcase = document.querySelector('.hero-showcase');
    if (heroShowcase) {
        heroShowcase.style.display = (state.selectedSubCategory || filtered.length === 0) ? 'none' : 'block';
    }

    // Toggle ArtClusive Atelier Banner: Show on For You / All when no subcategory selected
    const artclusiveBanner = document.getElementById('artclusiveHomeBanner');
    if (artclusiveBanner) {
        const showBanner = !state.selectedSubCategory && (state.selectedCategory === 'FOR_YOU' || state.selectedCategory === 'ALL') && filtered.length > 0;
        artclusiveBanner.style.display = showBanner ? 'block' : 'none';
    }

    // Render Curated Picks Rail
    renderCuratedPicks();

    // Toggle Curated Collection Header & Section Card: Hide glass box if 0 items exist
    const collectionSection = document.getElementById('curatedCollectionSection');
    if (collectionSection) {
        collectionSection.classList.toggle('is-empty', filtered.length === 0);
    }
    const collectionHeaderRow = document.querySelector('.collection-header-row');
    if (collectionHeaderRow) {
        collectionHeaderRow.style.display = filtered.length === 0 ? 'none' : 'flex';
    }

    const collectionCount = document.getElementById('collectionCount');
    if (collectionCount) {
        collectionCount.textContent = `${filtered.length} PIECES`;
    }

    if (filtered.length === 0) {
        const catName = state.selectedSubCategory || state.selectedCategory;
        const safeCatDisplay = escapeHtml(String(catName || '').replace('-', ' ').toUpperCase());
        const safeCatAttr = escapeHtml(catName);
        elements.productGrid.innerHTML = `
            <div class="coming-soon-card">
                <div class="coming-soon-sparkle">✦</div>
                <div class="coming-soon-tag">ARTPOURE STUDIO</div>
                <h2 class="coming-soon-title">COMING SOON</h2>
                <p class="coming-soon-desc">
                    We are currently preparing new handloom and hand-painted sarees for <strong>${safeCatDisplay}</strong>.
                </p>
                <div class="coming-soon-actions">
                    <button class="empty-action-btn empty-btn-gold" id="btnEmptyWaitlist" data-category="${safeCatAttr}" type="button">
                        ✦ NOTIFY ME ON LAUNCH
                    </button>
                    <button class="empty-action-btn empty-btn-outline" id="btnEmptyConsult" type="button">
                        BOOK CONSULTATION
                    </button>
                    <button class="empty-action-btn empty-btn-subtle" id="btnEmptyExplore" type="button">
                        EXPLORE ALL COLLECTIONS
                    </button>
                </div>
            </div>
        `;
        document.getElementById('btnEmptyWaitlist')?.addEventListener('click', (e) => {
            const cat = e.currentTarget.dataset.category || state.selectedCategory;
            openWaitlistModal(cat);
        });
        document.getElementById('btnEmptyConsult')?.addEventListener('click', () => {
            openConsultationModal();
        });
        document.getElementById('btnEmptyExplore')?.addEventListener('click', () => {
            state.selectedCategory = 'FOR_YOU';
            state.selectedSubCategory = null;
            document.querySelectorAll('.category-chip').forEach(p => p.classList.toggle('active', p.dataset.category === 'FOR_YOU'));
            renderSubCategories('FOR_YOU');
            renderCatalog();
        });
        return;
    }

    elements.productGrid.innerHTML = filtered.map(product => {
        const activeIdx = state.selectedVariants[product.id] || 0;
        const variant = product.variants[activeIdx] || product.variants[0];
        const isWishlisted = state.wishlist.has(product.id);
        const isSoldOut = !isVariantAvailable(variant);
        const imgUrl = variant.imageUrl || product.imageUrl || '';
        const rawVideoUrl = (variant.videoUrl || product.videoUrl || '').trim();
        const hasVideo = rawVideoUrl.startsWith('http://') || rawVideoUrl.startsWith('https://');
        const safeProdId = escapeHtml(product.id);
        const safeFullName = escapeHtml(product.fullName);
        const safeEditorial = escapeHtml(product.editorialTitle);
        const safeImg = safeUrl(imgUrl);
        const safeVideo = hasVideo ? safeUrl(rawVideoUrl) : '';
        const safeCanvas = safeHex(variant.canvasHex, '#2A2825');

        return `
            <article class="product-card ${isSoldOut ? 'product-card-sold-out' : ''}" data-id="${safeProdId}">
                <div class="card-image-box" data-bg="${safeCanvas}">
                    <img class="product-card-img ${isSoldOut ? 'card-img-dimmed' : ''}" src="${safeImg}" alt="${safeFullName}" loading="lazy">
                    ${safeVideo ? `
                        <video class="product-card-video ${isSoldOut ? 'card-img-dimmed' : ''}" src="${safeVideo}" poster="${safeImg}" autoplay loop muted playsinline preload="metadata"></video>
                        <div class="card-video-badge" aria-label="Video product">
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
                            <span>VIDEO</span>
                        </div>
                    ` : ''}
                    ${isSoldOut ? `<div class="card-out-of-stock-badge">OUT OF STOCK</div>` : ''}
                    <button class="wishlist-btn ${isWishlisted ? 'active' : ''}" data-wishlist-id="${safeProdId}" title="Save to Wishlist">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="${isWishlisted ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path>
                        </svg>
                    </button>
                </div>
                <div class="card-info">
                    <div>
                        <h2 class="card-title">${safeEditorial}</h2>
                        <p class="card-subtitle">${safeFullName}</p>
                    </div>
                    <div class="card-bottom-row">
                        <div class="card-price-group">
                            <div class="swatch-group">
                                ${product.variants.map((v, i) => `
                                    <div class="swatch-dot ${i === activeIdx ? 'active' : ''}"
                                         data-bg="${safeHex(v.swatchHex, '#1A1A1A')}"
                                         data-product-id="${safeProdId}"
                                         data-variant-idx="${i}"
                                         title="${escapeHtml(v.colorName)}"></div>
                                `).join('')}
                            </div>
                            <span class="card-price">₹${Number(product.priceInr || 0).toLocaleString('en-IN')}</span>
                        </div>
                        <div class="card-action-group">
                            ${!isSoldOut && getVariantStockCount(variant) >= 1 && getVariantStockCount(variant) <= 3 ? `<div class="card-scarcity-pill">Only ${getVariantStockCount(variant)} in stock</div>` : ''}
                            <button class="quick-add-btn ${isSoldOut ? 'btn-sold-out' : ''}" data-add-id="${safeProdId}" ${isSoldOut ? 'disabled aria-disabled="true"' : ''} title="${isSoldOut ? 'Out of Stock' : 'Add to Bag'}">
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"></path>
                                    <line x1="3" y1="6" x2="21" y2="6"></line>
                                    <path d="M16 10a4 4 0 0 1-8 0"></path>
                                </svg>
                            </button>
                        </div>
                    </div>
                </div>
            </article>
        `;
    }).join('');
    applyDataBackgrounds(elements.productGrid);

    attachCardEventListeners();
    elements.productGrid.querySelectorAll('.product-card-video').forEach(vid => {
        vid.addEventListener('error', () => {
            vid.style.display = 'none';
            const badge = vid.parentElement?.querySelector('.card-video-badge');
            if (badge) badge.style.display = 'none';
        }, { once: true });
    });
}

// --- CARD EVENTS (Swatches, Wishlist, Quick Add) ---
function attachCardEventListeners() {
    // Color Swatch Selection
    document.querySelectorAll('.swatch-dot').forEach(dot => {
        dot.addEventListener('click', (e) => {
            e.stopPropagation();
            const prodId = dot.dataset.productId;
            const varIdx = parseInt(dot.dataset.variantIdx, 10);
            state.selectedVariants[prodId] = varIdx;
            renderCatalog();
        });
    });

    // Wishlist Toggle
    document.querySelectorAll('.wishlist-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.dataset.wishlistId;
            if (state.wishlist.has(id)) {
                state.wishlist.delete(id);
            } else {
                state.wishlist.add(id);
            }
            localStorage.setItem('artpoure_wishlist', JSON.stringify([...state.wishlist]));
            updateBadges();
            renderCatalog();
        });
    });

    // Quick Add to Bag
    document.querySelectorAll('.quick-add-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (btn.disabled) return;
            const id = btn.dataset.addId;
            const product = state.products.find(p => p.id === id);
            const variantIdx = state.selectedVariants[id] || 0;
            const variant = product?.variants?.[variantIdx] || product?.variants?.[0];
            if (!isVariantAvailable(variant)) return;

            btn.classList.add('animating');
            const originalSvg = btn.innerHTML;
            btn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
            setTimeout(() => {
                btn.classList.remove('animating');
                btn.innerHTML = originalSvg;
            }, 650);
            addToCart(id);
        });
    });

    // Product Card Click: if handcrafted/handprinted saree, trigger Starburst into ArtClusive and open saree modal
    document.querySelectorAll('.product-card').forEach(card => {
        card.style.cursor = 'pointer';
        card.addEventListener('click', (e) => {
            if (e.target.closest('.swatch-dot') || e.target.closest('.wishlist-btn') || e.target.closest('.quick-add-btn')) {
                return;
            }
            const id = card.dataset.id || card.dataset.productId;
            const item = state.products.find(p => p.id === id);
            if (!item) return;

            openEditorialPage(item);
        });
    });

    // Hero CTA button & Hero card click -> opens Full Editorial Page
    const heroCtaBtn = document.getElementById('heroCtaBtn');
    if (heroCtaBtn && !heroCtaBtn.dataset.bound) {
        heroCtaBtn.dataset.bound = 'true';
        heroCtaBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const pool = getHeroShowcasePool();
            const product = pool[currentHeroIndex];
            if (product) openEditorialPage(product);
        });
    }
}

// --- CART STATE MANAGEMENT ---
function addToCart(productId) {
    const product = state.products.find(p => p.id === productId);
    if (!product) return;

    const variantIdx = state.selectedVariants[productId] || 0;
    const variant = (product.variants && product.variants[variantIdx]) || (product.variants && product.variants[0]);
    if (!variant || !isVariantAvailable(variant)) {
        console.warn("Attempted to add out-of-stock piece to bag:", productId, variant?.id);
        return;
    }

    const maxStock = getVariantStockCount(variant);
    const existingIndex = state.cart.findIndex(item => item.product.id === productId && item.variant.id === variant.id);
    if (existingIndex > -1) {
        if (state.cart[existingIndex].quantity >= maxStock) {
            console.warn("Maximum available stock reached for:", variant?.id);
            return;
        }
        state.cart[existingIndex].quantity += 1;
    } else {
        state.cart.push({ product, variant, quantity: 1 });
    }

    localStorage.setItem('artpoure_cart', JSON.stringify(state.cart));
    updateBadges();
    openCartDrawer();
}

function updateCartQuantity(index, delta) {
    if (!state.cart[index]) return;
    if (delta > 0) {
        const item = state.cart[index];
        const liveProd = state.products.find(p => p.id === item.product.id) || item.product;
        const variants = liveProd.variants || [];
        const liveVar = variants.find(v => v.id === item.variant.id) || variants[0] || item.variant;
        const maxStock = getVariantStockCount(liveVar);
        if (!isVariantAvailable(liveVar) || item.quantity >= maxStock) {
            console.warn("Cannot increase quantity beyond available stock");
            return;
        }
    }
    state.cart[index].quantity += delta;
    if (state.cart[index].quantity <= 0) {
        state.cart.splice(index, 1);
    }
    localStorage.setItem('artpoure_cart', JSON.stringify(state.cart));
    updateBadges();
    renderCartDrawer();
    if (elements.checkoutPage && elements.checkoutPage.style.display !== 'none') {
        renderCheckoutSummary();
    }
}

function openCartDrawer() {
    renderCartDrawer();
    elements.cartDrawerOverlay?.classList.add('open');
    elements.cartDrawerOverlay?.setAttribute('aria-hidden', 'false');
    pushViewHash('cart', '#bag');
}

function closeCartDrawer(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'cart') {
        history.back();
        return;
    }
    elements.cartDrawerOverlay?.classList.remove('open');
    elements.cartDrawerOverlay?.setAttribute('aria-hidden', 'true');
}

function openWishlistDrawer() {
    renderWishlistDrawer();
    elements.wishlistDrawerOverlay?.classList.add('open');
    elements.wishlistDrawerOverlay?.setAttribute('aria-hidden', 'false');
    pushViewHash('wishlist', '#wishlist');
}

function closeWishlistDrawer(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'wishlist') {
        history.back();
        return;
    }
    elements.wishlistDrawerOverlay?.classList.remove('open');
    elements.wishlistDrawerOverlay?.setAttribute('aria-hidden', 'true');
}

function renderWishlistDrawer() {
    const list = elements.wishlistItemsList;
    const countLabel = elements.wishlistCountLabel;
    if (!list) return;
    const saved = state.products.filter(p => state.wishlist.has(p.id));
    if (countLabel) countLabel.textContent = String(saved.length);
    if (saved.length === 0) {
        list.innerHTML = `
            <div class="cart-empty-msg">
                <p class="cart-empty-title">YOUR WISHLIST IS EMPTY</p>
                <p class="cart-empty-sub">Tap the heart on any saree to save it here.</p>
            </div>
        `;
        return;
    }
    list.innerHTML = saved.map(product => {
        const variant = (product.variants && product.variants[state.selectedVariants[product.id] || 0]) || (product.variants && product.variants[0]) || {};
        const isSoldOut = !isVariantAvailable(variant);
        const safeId = escapeHtml(product.id);
        return `
            <div class="cart-item-card wishlist-item-card" data-wishlist-open-id="${safeId}">
                <img src="${safeUrl(variant.imageUrl || product.imageUrl)}" class="cart-item-img ${isSoldOut ? 'card-img-dimmed' : ''}" alt="${escapeHtml(product.fullName || product.editorialTitle)}">
                <div class="cart-item-info">
                    <p class="cart-item-title">${escapeHtml(product.editorialTitle)}</p>
                    <p class="cart-item-variant-sub">${escapeHtml(product.fullName || '')}</p>
                    <p class="cart-item-price">₹${Number(product.priceInr || 0).toLocaleString('en-IN')}</p>
                    <div class="wishlist-item-actions">
                        <button type="button" class="wishlist-move-btn" data-wishlist-view-id="${safeId}">VIEW</button>
                        <button type="button" class="wishlist-remove-btn" data-wishlist-remove-id="${safeId}">REMOVE</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
    list.querySelectorAll('[data-wishlist-remove-id]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const id = btn.dataset.wishlistRemoveId;
            state.wishlist.delete(id);
            localStorage.setItem('artpoure_wishlist', JSON.stringify([...state.wishlist]));
            updateBadges();
            renderWishlistDrawer();
            renderCatalog();
        });
    });
    list.querySelectorAll('[data-wishlist-view-id], .wishlist-item-card').forEach(el => {
        el.addEventListener('click', (e) => {
            if (e.target.closest('[data-wishlist-remove-id]')) return;
            const id = el.dataset.wishlistViewId || el.dataset.wishlistOpenId;
            const prod = state.products.find(p => p.id === id);
            if (!prod) return;
            closeWishlistDrawer(true);
            openEditorialPage(prod, { replace: true });
        });
    });
}

function renderCartDrawer() {
    if (state.cart.length === 0) {
        elements.cartItemsList.innerHTML = `
            <div class="cart-empty-msg">
                <p class="cart-empty-title">YOUR BAG IS EMPTY</p>
                <p class="cart-empty-sub">Explore our hand-painted sarees and Indian handlooms.</p>
            </div>
        `;
        elements.cartTotalSum.textContent = "₹0";
        if (elements.proceedCheckoutBtn) {
            elements.proceedCheckoutBtn.disabled = false;
            elements.proceedCheckoutBtn.textContent = "PROCEED TO CHECKOUT";
            elements.proceedCheckoutBtn.classList.remove('btn-sold-out');
        }
        return;
    }

    let total = 0;
    let anyOutOfStock = false;
    elements.cartItemsList.innerHTML = state.cart.map((item, index) => {
        const itemTotal = item.product.priceInr * item.quantity;
        total += itemTotal;

        // Cross-check live stock
        const liveProd = state.products.find(p => p.id === item.product.id) || item.product;
        const variants = liveProd.variants || [];
        const liveVar = variants.find(v => v.id === item.variant.id) || variants[0] || item.variant;
        const available = isVariantAvailable(liveVar);
        const maxStock = getVariantStockCount(liveVar);
        const isOutOfStock = !available || item.quantity > maxStock;
        if (isOutOfStock) anyOutOfStock = true;

        return `
            <div class="cart-item-card ${isOutOfStock ? 'cart-item-out-of-stock' : ''}">
                <img src="${safeUrl(item.variant.imageUrl)}" class="cart-item-img ${isOutOfStock ? 'card-img-dimmed' : ''}" alt="${escapeHtml(item.product.fullName)}">
                <div class="cart-item-info">
                    <p class="cart-item-title">${escapeHtml(item.product.editorialTitle)}</p>
                    <p class="cart-item-variant-sub">${escapeHtml(item.variant.colorName)}</p>
                    ${isOutOfStock ? `<div class="cart-item-stock-warning">OUT OF STOCK — Remove to continue</div>` : ''}
                    <p class="cart-item-price">₹${itemTotal.toLocaleString('en-IN')}</p>
                    <div class="cart-qty-row">
                        <button type="button" class="cart-qty-btn" data-index="${index}" data-delta="-1" aria-label="Decrease quantity">−</button>
                        <span class="cart-qty-val">${item.quantity}</span>
                        <button type="button" class="cart-qty-btn" data-index="${index}" data-delta="1" aria-label="Increase quantity" ${isOutOfStock || item.quantity >= maxStock ? 'disabled' : ''}>+</button>
                        <button type="button" class="cart-item-remove-btn" data-remove-index="${index}">REMOVE</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    elements.cartTotalSum.textContent = `₹${total.toLocaleString('en-IN')}`;

    if (elements.proceedCheckoutBtn) {
        if (anyOutOfStock) {
            elements.proceedCheckoutBtn.disabled = true;
            elements.proceedCheckoutBtn.textContent = "REMOVE OUT OF STOCK ITEMS";
            elements.proceedCheckoutBtn.classList.add('btn-sold-out');
        } else {
            elements.proceedCheckoutBtn.disabled = false;
            elements.proceedCheckoutBtn.textContent = "PROCEED TO CHECKOUT";
            elements.proceedCheckoutBtn.classList.remove('btn-sold-out');
        }
    }

    elements.cartItemsList.querySelectorAll('.cart-qty-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (btn.disabled) return;
            const index = parseInt(btn.dataset.index, 10);
            const delta = parseInt(btn.dataset.delta, 10);
            updateCartQuantity(index, delta);
        });
    });

    elements.cartItemsList.querySelectorAll('[data-remove-index]').forEach(btn => {
        btn.addEventListener('click', () => {
            const index = parseInt(btn.dataset.removeIndex, 10);
            if (!Number.isNaN(index)) removeCartItem(index);
        });
    });
}

function removeCartItem(index) {
    if (!state.cart[index]) return;
    state.cart.splice(index, 1);
    localStorage.setItem('artpoure_cart', JSON.stringify(state.cart));
    updateBadges();
    renderCartDrawer();
    if (elements.checkoutPage && !elements.checkoutPage.classList.contains('u-hidden') && elements.checkoutPage.style.display !== 'none') {
        if (state.cart.length === 0) {
            openCheckoutScreen({ fromHistory: true });
        } else {
            renderCheckoutSummary();
            restorePlaceOrderBtn();
        }
    }
}

function updateBadges() {
    const wishCount = state.wishlist.size;
    if (elements.wishlistBadge) {
        elements.wishlistBadge.textContent = wishCount;
        elements.wishlistBadge.style.display = wishCount > 0 ? 'flex' : 'none';
    }
    const cartCount = state.cart.reduce((sum, item) => sum + item.quantity, 0);
    if (elements.cartBadge) {
        elements.cartBadge.textContent = cartCount;
        elements.cartBadge.style.display = cartCount > 0 ? 'flex' : 'none';
    }
    const editorialCartBadge = document.getElementById('editorialCartBadge');
    if (editorialCartBadge) {
        editorialCartBadge.textContent = cartCount;
        editorialCartBadge.style.display = cartCount > 0 ? 'flex' : 'none';
    }
}

// --- AUTO-CYCLING NEW ARRIVALS HERO (Matches Android Jetpack Compose HorizontalPager) ---
let heroCycleTimer = null;
let currentHeroIndex = 0;

function getHeroShowcasePool() {
    if (!state.products || state.products.length === 0) return [];
    const bespoke = state.products.filter(p =>
        p.category === 'CUSTOM' ||
        p.category === 'HAND_PRINTED' ||
        p.category === 'HAND_PAINTED' ||
        (p.fullName && (p.fullName.toLowerCase().includes('hand-paint') || p.fullName.toLowerCase().includes('hand-print'))) ||
        (p.editorialTitle && p.editorialTitle.toLowerCase().includes('hand'))
    );
    const regular = state.products.filter(p => !bespoke.includes(p));
    return [...bespoke, ...regular];
}

function setupHeroShowcase() {
    const heroCard = document.getElementById('heroCard');
    const heroIndicators = document.getElementById('heroIndicators');
    const collectionCount = document.getElementById('collectionCount');

    const pool = getHeroShowcasePool();
    if (!heroCard || pool.length === 0) return;

    if (collectionCount) {
        collectionCount.textContent = `${state.products.length} PIECES`;
    }

    // Build indicators
    if (heroIndicators) {
        heroIndicators.innerHTML = pool.map((_, i) => `
            <div class="hero-indicator-dot ${i === currentHeroIndex ? 'active' : ''}" data-index="${i}"></div>
        `).join('');

        heroIndicators.querySelectorAll('.hero-indicator-dot').forEach(dot => {
            dot.addEventListener('click', () => {
                const idx = parseInt(dot.dataset.index, 10);
                showHeroIndex(idx);
                restartHeroCycle();
            });
        });
    }

    showHeroIndex(currentHeroIndex);
    startHeroCycle();

    heroCard.style.cursor = 'pointer';
    heroCard.onclick = (e) => {
        if (e.target.closest('.hero-indicator-dot')) return;
        const currentPool = getHeroShowcasePool();
        const currentProd = currentPool[currentHeroIndex];
        if (!currentProd) return;
        openEditorialPage(currentProd);
    };
}

function showHeroIndex(index) {
    const pool = getHeroShowcasePool();
    if (pool.length === 0) return;
    currentHeroIndex = (index + pool.length) % pool.length;
    const product = pool[currentHeroIndex];
    const activeVarIdx = state.selectedVariants[product.id] || 0;
    const variant = (product.variants && product.variants[activeVarIdx]) || (product.variants && product.variants[0]) || {};

    const heroCard = document.getElementById('heroCard');
    const heroModelImg = document.getElementById('heroModelImg');
    const heroTitle = document.getElementById('heroTitle');
    const heroSub = document.getElementById('heroSub');
    const heroPrice = document.getElementById('heroPrice');
    const heroPageCounter = document.getElementById('heroPageCounter');

    if (heroCard) {
        heroCard.style.backgroundColor = variant.canvasHex || '#4A0E17';
        heroCard.style.overflow = 'hidden';
    }
    if (heroTitle) heroTitle.textContent = product.editorialTitle || '';
    if (heroSub) heroSub.textContent = product.details || product.fullName || '';
    if (heroPrice) heroPrice.textContent = `₹${(product.priceInr || 0).toLocaleString('en-IN')}`;
    if (heroPageCounter) {
        const total = pool.length.toString().padStart(2, '0');
        const curr = (currentHeroIndex + 1).toString().padStart(2, '0');
        heroPageCounter.textContent = `${curr} / ${total}`;
    }
    if (heroModelImg) {
        heroModelImg.src = variant.imageUrl || product.imageUrl || '';
        heroModelImg.alt = product.fullName || '';
        heroModelImg.style.objectFit = 'cover';
        heroModelImg.style.objectPosition = 'top center';
        heroModelImg.style.margin = '0';
    }

    // Update indicator dots
    document.querySelectorAll('.hero-indicator-dot').forEach((dot, i) => {
        dot.classList.toggle('active', i === currentHeroIndex);
    });
}

function startHeroCycle() {
    if (heroCycleTimer) clearInterval(heroCycleTimer);
    heroCycleTimer = setInterval(() => {
        showHeroIndex(currentHeroIndex + 1);
    }, 2800);
}

function restartHeroCycle() {
    if (heroCycleTimer) clearInterval(heroCycleTimer);
    startHeroCycle();
}

// --- ZERO-CLS GPU SCROLL PHYSICS (Hysteresis + Scroll-Direction Awareness) ---
let headerHeightRaf = 0;
function syncHeaderHeightVar() {
    if (!elements.headerWrapper) return;
    if (headerHeightRaf) cancelAnimationFrame(headerHeightRaf);
    headerHeightRaf = requestAnimationFrame(() => {
        const h = Math.round(elements.headerWrapper.getBoundingClientRect().height);
        if (h > 40) {
            document.documentElement.style.setProperty('--header-height', `${h}px`);
        }
    });
}

function setHeaderCollapsed(collapsed) {
    if (!elements.headerWrapper) return;
    elements.headerWrapper.classList.toggle('scrolled', collapsed);
    elements.floatingBrandPill?.classList.toggle('visible', collapsed);
    elements.bottomNavPill?.classList.toggle('compact', collapsed);
}

function setupScrollPhysics() {
    syncHeaderHeightVar();
    window.addEventListener('resize', syncHeaderHeightVar, { passive: true });
    if (typeof ResizeObserver === 'function' && elements.headerWrapper) {
        new ResizeObserver(() => {
            if (!elements.headerWrapper.classList.contains('scrolled')) {
                syncHeaderHeightVar();
            }
        }).observe(elements.headerWrapper);
    }

    if (elements.floatingBrandPill) {
        elements.floatingBrandPill.addEventListener('click', () => {
            setHeaderCollapsed(false);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    }

    let lastScrollY = window.scrollY;
    let anchorY = window.scrollY;
    let isCollapsed = false;
    let ticking = false;

    const update = () => {
        ticking = false;
        const currentY = Math.max(0, window.scrollY || 0);
        const delta = currentY - lastScrollY;
        const searchOpen = elements.searchContainer?.classList.contains('active');
        const inCheckout = document.body.classList.contains('checkout-mode');

        if (searchOpen || inCheckout || currentY <= 56) {
            if (isCollapsed) {
                isCollapsed = false;
                setHeaderCollapsed(false);
            }
            anchorY = currentY;
            lastScrollY = currentY;
            return;
        }

        // Reset direction anchor whenever direction reverses
        if (delta > 0 && currentY < anchorY) anchorY = currentY;
        if (delta < 0 && currentY > anchorY) anchorY = currentY;

        const travel = currentY - anchorY;

        if (!isCollapsed && currentY > 130 && travel > 18) {
            isCollapsed = true;
            setHeaderCollapsed(true);
            anchorY = currentY;
        } else if (isCollapsed && travel < -26) {
            isCollapsed = false;
            setHeaderCollapsed(false);
            anchorY = currentY;
        }

        lastScrollY = currentY;
    };

    window.addEventListener('scroll', () => {
        if (!ticking) {
            ticking = true;
            requestAnimationFrame(update);
        }
    }, { passive: true });
}

// --- THEME SWITCHER (Light / Dark Mode) & AMBIENT VIDEO ENGINE ---
function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('artpoure_theme', theme);
    state.theme = theme;
    updateAmbientVideo();
}

function updateAmbientVideo() {
    const video = document.getElementById('ambientVideo');
    if (!video) return;

    const isArtclusive = document.body.classList.contains('artclusive-mode');
    const isDark = state.theme === 'dark';

    let targetSrc = '';
    if (isArtclusive) {
        // ArtClusive background videos: exclusive_light.mp4 for dark mode, exclusive_dark.mp4 for light mode
        targetSrc = isDark ? 'videos/exclusive_light.mp4' : 'videos/exclusive_dark.mp4';
    } else {
        targetSrc = isDark ? 'videos/dark_moody_loop.mp4' : 'videos/light_airy_loop.mp4';
    }

    const currentSource = video.querySelector('source');
    if (currentSource && currentSource.getAttribute('src') !== targetSrc) {
        currentSource.setAttribute('src', targetSrc);
        video.load();
        video.play().catch(e => console.warn('Ambient video autoplay note:', e));
    }
}

// --- EVENT LISTENERS ---
function setupEventListeners() {
    // Category tabs
    elements.categoryChips.addEventListener('click', (e) => {
        const target = e.target.closest('.category-chip');
        if (!target) return;
        const cat = target.dataset.category;
        const categoriesLayer = document.getElementById('categoriesLayer');

        if (state.selectedCategory === cat) {
            // Toggle drawer contraction / expansion
            state.isSubCategoryDrawerExpanded = !state.isSubCategoryDrawerExpanded;
            if (categoriesLayer) {
                categoriesLayer.classList.toggle('drawer-open', state.isSubCategoryDrawerExpanded);
            }
        } else {
            document.querySelectorAll('.category-chip').forEach(c => c.classList.remove('active'));
            target.classList.add('active');
            state.selectedCategory = cat;
            state.selectedSubCategory = null;
            state.isSubCategoryDrawerExpanded = true;
            if (categoriesLayer) {
                categoriesLayer.classList.add('drawer-open');
            }
            renderSubCategories(cat);
            renderCatalog();
        }
    });

    // Sub-category click handler
    const subCategoryChips = document.getElementById('subCategoryChips');
    if (subCategoryChips) {
        subCategoryChips.addEventListener('click', (e) => {
            const target = e.target.closest('.sub-category-chip');
            if (!target) return;
            const subId = target.dataset.subid;
            state.selectedSubCategory = subId.startsWith('all-') ? null : subId;
            document.querySelectorAll('.sub-category-chip').forEach(c => c.classList.remove('active'));
            target.classList.add('active');
            renderCatalog();
        });
    }

    // Auto-collapse drawer on scrolling down
    window.addEventListener('scroll', () => {
        if (window.scrollY > 40 && state.isSubCategoryDrawerExpanded) {
            state.isSubCategoryDrawerExpanded = false;
            const categoriesLayer = document.getElementById('categoriesLayer');
            if (categoriesLayer) {
                categoriesLayer.classList.remove('drawer-open');
            }
        }
    });

    // Search Toggle
    elements.searchToggleBtn.addEventListener('click', () => {
        elements.searchContainer.classList.toggle('active');
        if (elements.searchContainer.classList.contains('active')) {
            elements.searchInput.focus();
        } else {
            state.searchQuery = '';
            elements.searchInput.value = '';
            renderCatalog();
        }
    });

    elements.searchInput.addEventListener('input', (e) => {
        state.searchQuery = e.target.value;
        renderCatalog();
    });

    // Theme toggle
    elements.themeToggleBtn.addEventListener('click', () => {
        const next = state.theme === 'light' ? 'dark' : 'light';
        applyTheme(next);
    });

    // Bottom Navigation switching between Collection & ArtClusive
    elements.collectionTab.addEventListener('click', () => {
        showCollectionView(false);
    });

    if (elements.artclusiveTab) {
        elements.artclusiveTab.addEventListener('click', () => {
            const rect = elements.artclusiveTab.getBoundingClientRect();
            triggerStarburstTransition(rect, () => {
                showArtClusiveView(false);
            });
        });
    }

    if (elements.wishlistHeaderBtn) {
        elements.wishlistHeaderBtn.addEventListener('click', openWishlistDrawer);
    }
    if (elements.closeWishlistBtn) {
        elements.closeWishlistBtn.addEventListener('click', () => closeWishlistDrawer());
    }
    if (elements.wishlistDrawerOverlay) {
        elements.wishlistDrawerOverlay.addEventListener('click', (e) => {
            if (e.target === elements.wishlistDrawerOverlay) closeWishlistDrawer();
        });
    }
    if (elements.wishlistContinueBtn) {
        elements.wishlistContinueBtn.addEventListener('click', () => closeWishlistDrawer());
    }

    elements.cartTab.addEventListener('click', () => {
        if (state.cart.length > 0) {
            openCheckoutScreen();
        } else {
            openCartDrawer();
        }
    });

    elements.closeCartBtn.addEventListener('click', () => {
        closeCartDrawer();
    });

    elements.cartDrawerOverlay.addEventListener('click', (e) => {
        if (e.target === elements.cartDrawerOverlay) {
            closeCartDrawer();
        }
    });

    // Checkout Navigation & Interactions
    if (elements.proceedCheckoutBtn) {
        elements.proceedCheckoutBtn.addEventListener('click', () => {
            if (hasOutOfStockCartItems()) {
                alert("Please remove sold out items from your shopping bag before proceeding to checkout.");
                return;
            }
            openCheckoutScreen();
        });
    }

    if (elements.checkoutBackBtn) {
        elements.checkoutBackBtn.addEventListener('click', () => {
            closeCheckoutScreen();
        });
    }

    if (elements.checkoutEmptyBrowseBtn) {
        elements.checkoutEmptyBrowseBtn.addEventListener('click', () => {
            closeCheckoutScreen();
        });
    }

    // Payment Option Switching
    if (elements.payOptionUpi) {
        elements.payOptionUpi.addEventListener('click', () => {
            selectPaymentMethod('RAZORPAY');
        });
    }
    if (elements.payOptionCard) {
        elements.payOptionCard.addEventListener('click', () => {
            selectPaymentMethod('RAZORPAY');
        });
    }
    if (elements.payOptionCod) {
        elements.payOptionCod.addEventListener('click', () => {
            selectPaymentMethod('COD');
        });
    }

    // Bespoke Custom Commission Token link dynamic generator
    const bespokeAmountInput = document.getElementById('bespokeTokenAmount');
    const bespokePayLink = document.getElementById('bespokePayLink');
    if (bespokeAmountInput && bespokePayLink) {
        bespokeAmountInput.addEventListener('input', (e) => {
            const val = Math.max(100, Number(e.target.value) || 5000);
            bespokePayLink.href = `https://razorpay.me/@shibmalyaananya/${val}`;
        });
    }

    // Promo Code Application
    if (elements.checkoutPromoBtn) {
        elements.checkoutPromoBtn.addEventListener('click', () => {
            applyCheckoutPromo();
        });
    }
    if (elements.checkoutPromoInput) {
        elements.checkoutPromoInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                applyCheckoutPromo();
            }
        });
    }

    // Place Order Validation & Submission
    if (elements.placeOrderBtn) {
        elements.placeOrderBtn.addEventListener('click', () => {
            validateAndPlaceOrder();
        });
    }

    // Return to Store from Order Success Modal
    if (elements.returnToStoreBtn) {
        elements.returnToStoreBtn.addEventListener('click', () => {
            if (elements.orderSuccessModal) {
                elements.orderSuccessModal.style.display = 'none';
                elements.orderSuccessModal.classList.add('u-hidden');
            }
            closeCheckoutScreen();
        });
    }

    // Live Input Validation Clearing (Ensures responsive error dismissal as user types)
    const attachLiveValidator = (inputEl, errorEl, validatorFn) => {
        if (!inputEl) return;
        inputEl.addEventListener('input', () => {
            if (validatorFn(inputEl.value)) {
                inputEl.classList.remove('input-invalid');
                if (errorEl) errorEl.style.display = 'none';
            }
        });
    };

    const normalizeIndianMobileInput = (raw) => {
        let digits = String(raw || '').replace(/\D/g, '');
        if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
        else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
        else if (digits.length > 10 && digits.startsWith('91')) digits = digits.slice(-10);
        return digits.slice(0, 10);
    };

    attachLiveValidator(elements.checkoutReceiverName, elements.errReceiverName, v => v.trim().length > 0);
    if (elements.checkoutReceiverPhone) {
        elements.checkoutReceiverPhone.addEventListener('input', (e) => {
            e.target.value = normalizeIndianMobileInput(e.target.value);
            if (/^\d{10}$/.test(e.target.value)) {
                elements.checkoutReceiverPhone.classList.remove('input-invalid');
                if (elements.errReceiverPhone) elements.errReceiverPhone.style.display = 'none';
            }
        });
    }
    attachLiveValidator(elements.checkoutHouseFlat, elements.errHouseFlat, v => v.trim().length > 0);
    attachLiveValidator(elements.checkoutStreet, elements.errStreet, v => v.trim().length > 0);
    attachLiveValidator(elements.checkoutArea, elements.errArea, v => v.trim().length > 0);
    attachLiveValidator(elements.checkoutCity, elements.errCity, v => v.trim().length > 0);
    if (elements.checkoutPinCode) {
        elements.checkoutPinCode.addEventListener('input', (e) => {
            e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6);
            if (/^\d{6}$/.test(e.target.value)) {
                elements.checkoutPinCode.classList.remove('input-invalid');
                if (elements.errPinCode) elements.errPinCode.style.display = 'none';
            }
        });
    }

    // Consultation Modal
    if (elements.openConsultationBtn && elements.consultationOverlay) {
        elements.openConsultationBtn.addEventListener('click', () => {
            const nameInput = document.getElementById('consultName');
            const phoneInput = document.getElementById('consultPhone');
            const nameError = document.getElementById('consultNameError');
            const phoneError = document.getElementById('consultPhoneError');
            if (nameError) nameError.style.display = 'none';
            if (phoneError) phoneError.style.display = 'none';
            if (nameInput) nameInput.classList.remove('input-invalid');
            if (phoneInput) phoneInput.classList.remove('input-invalid');

            // Auto-fetch profile name and number only if user has explicitly provided them (never hardcode personal fallbacks)
            const currentUser = auth.currentUser;
            const profileName = (currentUser && currentUser.displayName) || localStorage.getItem('user_profile_name') || '';
            const rawProfilePhone = (currentUser && currentUser.phoneNumber) || localStorage.getItem('user_profile_phone') || '';
            const cleanProfilePhone = rawProfilePhone.replace(/\D/g, '').slice(-10);

            if (nameInput && !nameInput.value.trim() && profileName) {
                nameInput.value = profileName;
            }
            if (phoneInput && !phoneInput.value.trim() && cleanProfilePhone) {
                phoneInput.value = cleanProfilePhone;
            }

            // Initialize consultation date to tomorrow
            const tomorrow = new Date();
            tomorrow.setDate(tomorrow.getDate() + 1);
            const tomorrowStr = tomorrow.toISOString().split('T')[0];
            const dateInput = document.getElementById('consultDate');
            if (dateInput) {
                dateInput.min = tomorrowStr;
                if (!dateInput.value) {
                    dateInput.value = tomorrowStr;
                }
            }

            openConsultationModal();
        });
    }

    const consultPhoneEl = document.getElementById('consultPhone');
    if (consultPhoneEl) {
        consultPhoneEl.addEventListener('input', (e) => {
            // Strip +91 / leading 0 cleanly and preserve the 10-digit Indian mobile number
            e.target.value = normalizeIndianMobileInput(e.target.value);
            const phoneError = document.getElementById('consultPhoneError');
            if (e.target.value.length === 10) {
                if (phoneError) phoneError.style.display = 'none';
                e.target.classList.remove('input-invalid');
            }
        });
    }

    const consultNameEl = document.getElementById('consultName');
    if (consultNameEl) {
        consultNameEl.addEventListener('input', (e) => {
            const nameError = document.getElementById('consultNameError');
            if (e.target.value.trim().length > 0) {
                if (nameError) nameError.style.display = 'none';
                e.target.classList.remove('input-invalid');
            }
        });
    }

    const consultDateEl = document.getElementById('consultDate');
    if (consultDateEl) {
        consultDateEl.addEventListener('change', (e) => {
            const dateError = document.getElementById('consultDateError');
            if (e.target.value) {
                if (dateError) dateError.style.display = 'none';
                e.target.classList.remove('input-invalid');
            }
        });
    }

    const chipDateTomorrow = document.getElementById('chipDateTomorrow');
    if (chipDateTomorrow) {
        chipDateTomorrow.addEventListener('click', () => {
            const d = new Date();
            d.setDate(d.getDate() + 1);
            const dateInput = document.getElementById('consultDate');
            if (dateInput) {
                dateInput.value = d.toISOString().split('T')[0];
                const dateError = document.getElementById('consultDateError');
                if (dateError) dateError.style.display = 'none';
                dateInput.classList.remove('input-invalid');
            }
        });
    }

    const chipDateTwoDays = document.getElementById('chipDateTwoDays');
    if (chipDateTwoDays) {
        chipDateTwoDays.addEventListener('click', () => {
            const d = new Date();
            d.setDate(d.getDate() + 2);
            const dateInput = document.getElementById('consultDate');
            if (dateInput) {
                dateInput.value = d.toISOString().split('T')[0];
                const dateError = document.getElementById('consultDateError');
                if (dateError) dateError.style.display = 'none';
                dateInput.classList.remove('input-invalid');
            }
        });
    }

    if (elements.closeConsultationBtn && elements.consultationOverlay) {
        elements.closeConsultationBtn.addEventListener('click', () => {
            closeConsultationModal();
        });
    }
    if (elements.consultationOverlay) {
        elements.consultationOverlay.addEventListener('click', (e) => {
            if (e.target === elements.consultationOverlay) {
                closeConsultationModal();
            }
        });
    }

    // Order & Consultation History Header & Modal Listeners
    if (elements.historyHeaderBtn) {
        elements.historyHeaderBtn.addEventListener('click', () => {
            openHistoryModal('appointments');
        });
    }
    if (elements.closeHistoryBtn && elements.historyOverlay) {
        elements.closeHistoryBtn.addEventListener('click', () => {
            closeHistoryModal();
        });
    }
    if (elements.historyOverlay) {
        elements.historyOverlay.addEventListener('click', (e) => {
            if (e.target === elements.historyOverlay) {
                closeHistoryModal();
            }
        });
    }
    if (elements.tabAppointmentsBtn) {
        elements.tabAppointmentsBtn.addEventListener('click', () => {
            switchHistoryTab('appointments');
        });
    }
    if (elements.tabOrdersBtn) {
        elements.tabOrdersBtn.addEventListener('click', () => {
            switchHistoryTab('orders');
        });
    }

    if (elements.submitConsultationBtn && elements.consultationOverlay) {
        elements.submitConsultationBtn.addEventListener('click', async () => {
            const nameInput = document.getElementById('consultName');
            const phoneInput = document.getElementById('consultPhone');
            const dateInput = document.getElementById('consultDate');
            const weaveInput = document.getElementById('consultWeave');
            const nameError = document.getElementById('consultNameError');
            const phoneError = document.getElementById('consultPhoneError');
            const dateError = document.getElementById('consultDateError');

            const name = nameInput ? nameInput.value.trim().slice(0, 100) : '';
            const phone = phoneInput ? phoneInput.value.trim() : '';
            const phoneDigits = phone.replace(/\D/g, '');
            const date = dateInput ? dateInput.value.trim().slice(0, 40) : '';

            let isValid = true;
            if (!name || name.length > 100) {
                if (nameError) nameError.style.display = 'block';
                if (nameInput) nameInput.classList.add('input-invalid');
                isValid = false;
            } else {
                if (nameError) nameError.style.display = 'none';
                if (nameInput) nameInput.classList.remove('input-invalid');
            }

            // Must be exactly 10 digits and contain no +91 or non-digits
            if (phone.length !== 10 || phoneDigits.length !== 10) {
                if (phoneError) {
                    phoneError.textContent = "Please enter a valid 10-digit mobile number (without +91)";
                    phoneError.style.display = 'block';
                }
                if (phoneInput) phoneInput.classList.add('input-invalid');
                isValid = false;
            } else {
                if (phoneError) phoneError.style.display = 'none';
                if (phoneInput) phoneInput.classList.remove('input-invalid');
            }

            // Preferred Consultation Date (Compulsory)
            if (!date) {
                if (dateError) dateError.style.display = 'block';
                if (dateInput) dateInput.classList.add('input-invalid');
                isValid = false;
            } else {
                if (dateError) dateError.style.display = 'none';
                if (dateInput) dateInput.classList.remove('input-invalid');
            }

            if (!isValid) return;

            const weave = weaveInput ? weaveInput.value.trim().slice(0, 120) : '';
            const weaveSuffix = weave ? ` for "${weave}"` : '';

            const aptId = `APT-${Math.floor(1000 + Math.random() * 9000)}`;
            await ensureAuthSession();
            const appointment = {
                id: aptId,
                userId: auth.currentUser ? auth.currentUser.uid : null,
                clientName: name,
                clientPhone: phone,
                preferredDate: date,
                preferredWeave: weave,
                status: 'CONFIRMED',
                bookedAt: new Date().toISOString()
            };

            state.appointments.unshift(appointment);
            localStorage.setItem('artpoure_appointments', JSON.stringify(state.appointments));

            try {
                await setDoc(doc(db, "appointments", aptId), appointment);
            } catch (err) {
                console.warn("Firestore appointment sync fallback:", err);
            }

            closeConsultationModal();
            renderAppointmentsList();
            alert(`Consultation Confirmed for ${date}${weaveSuffix}! View under Order & Consultation History.`);
        });
    }

    // Delivery Location & Saved Address Listeners
    if (elements.locationPill) {
        elements.locationPill.addEventListener('click', () => {
            openAddressModal();
        });
    }

    if (elements.closeAddressModalBtn) {
        elements.closeAddressModalBtn.addEventListener('click', () => {
            closeAddressModal();
        });
    }

    if (elements.addressModalOverlay) {
        elements.addressModalOverlay.addEventListener('click', (e) => {
            if (e.target === elements.addressModalOverlay) {
                closeAddressModal();
            }
        });
    }

    if (elements.useCurrentLocationBtn) {
        elements.useCurrentLocationBtn.addEventListener('click', () => {
            useCurrentLocation();
        });
    }

    if (elements.toggleAddAddressBtn && elements.newAddressForm) {
        elements.toggleAddAddressBtn.addEventListener('click', () => {
            const isHidden = elements.newAddressForm.style.display === 'none';
            elements.newAddressForm.style.display = isHidden ? 'flex' : 'none';
            elements.toggleAddAddressBtn.textContent = isHidden ? '− HIDE' : '+ ADD NEW';
        });
    }

    if (elements.cancelNewAddrBtn && elements.newAddressForm) {
        elements.cancelNewAddrBtn.addEventListener('click', () => {
            elements.newAddressForm.style.display = 'none';
            if (elements.toggleAddAddressBtn) elements.toggleAddAddressBtn.textContent = '+ ADD NEW';
        });
    }

    if (elements.saveNewAddrBtn) {
        elements.saveNewAddrBtn.addEventListener('click', () => {
            saveNewCustomAddress();
        });
    }

    if (elements.selectOnMapBtn) {
        elements.selectOnMapBtn.addEventListener('click', () => {
            closeAddressModal(true);
            openMapPicker({ replace: true });
        });
        elements.selectOnMapBtn.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                closeAddressModal(true);
                openMapPicker({ replace: true });
            }
        });
    }

    if (elements.bottomSelectOnMapBtn) {
        elements.bottomSelectOnMapBtn.addEventListener('click', () => {
            closeAddressModal(true);
            openMapPicker({ replace: true });
        });
    }

    if (elements.checkoutSavedAddrBtn) {
        elements.checkoutSavedAddrBtn.addEventListener('click', () => {
            openAddressModal();
        });
    }

    if (elements.checkoutSelectOnMapBtn) {
        elements.checkoutSelectOnMapBtn.addEventListener('click', () => {
            openMapPicker();
        });
    }

    // --- PROFILE MODAL LISTENERS (1:1 with Android ProfileScreen.kt) ---
    if (elements.profileHeaderBtn) {
        elements.profileHeaderBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            openProfileModal();
        });
    }

    if (elements.closeProfileBtn) {
        elements.closeProfileBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeProfileModal();
        });
    }

    if (elements.profileModalOverlay) {
        elements.profileModalOverlay.addEventListener('click', (e) => {
            if (e.target === elements.profileModalOverlay) {
                closeProfileModal();
            }
        });
    }

    if (elements.profileAvatarWrapper && elements.profileAvatarInput) {
        elements.profileAvatarWrapper.addEventListener('click', () => {
            elements.profileAvatarInput.click();
        });

        elements.profileAvatarInput.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = (uploadEvt) => {
                    const dataUrl = uploadEvt.target.result;
                    localStorage.setItem('user_profile_avatar', dataUrl);
                    updateProfileModalDisplay();
                };
                reader.readAsDataURL(file);
            }
        });
    }

    if (elements.editProfileNameBtn) {
        elements.editProfileNameBtn.addEventListener('click', () => {
            const currentName = localStorage.getItem('user_profile_name') || (auth.currentUser && auth.currentUser.displayName) || "";
            const newName = prompt("Enter your full name:", currentName);
            if (newName && newName.trim()) {
                localStorage.setItem('user_profile_name', newName.trim());
                if (elements.checkoutReceiverName) elements.checkoutReceiverName.value = newName.trim();
                if (elements.consultName) elements.consultName.value = newName.trim();
                updateProfileModalDisplay();
            }
        });
    }

    if (elements.editProfilePhoneBtn) {
        elements.editProfilePhoneBtn.addEventListener('click', () => {
            const currentPhone = localStorage.getItem('user_profile_phone') || (auth.currentUser && auth.currentUser.phoneNumber) || "";
            const rawPhone = prompt("Enter 10-digit mobile number:", currentPhone);
            if (rawPhone !== null) {
                const cleanPhone = rawPhone.replace(/\D/g, '').slice(-10);
                if (cleanPhone.length === 10) {
                    localStorage.setItem('user_profile_phone', cleanPhone);
                    if (elements.checkoutReceiverPhone) elements.checkoutReceiverPhone.value = cleanPhone;
                    if (elements.consultPhone) elements.consultPhone.value = cleanPhone;
                    updateProfileModalDisplay();
                } else {
                    alert("Please enter a valid 10-digit mobile number.");
                }
            }
        });
    }

    if (elements.menuOrderHistory) {
        elements.menuOrderHistory.addEventListener('click', () => {
            closeProfileModal(true);
            openHistoryModal('orders', { replace: true });
        });
    }

    if (elements.menuSavedAddresses) {
        elements.menuSavedAddresses.addEventListener('click', () => {
            closeProfileModal(true);
            openAddressModal({ replace: true });
        });
    }

    if (elements.menuWishlist) {
        elements.menuWishlist.addEventListener('click', () => {
            closeProfileModal(true);
            openWishlistDrawer();
        });
    }

    if (elements.menuShareApp) {
        elements.menuShareApp.addEventListener('click', async () => {
            if (navigator.share) {
                try {
                    await navigator.share({
                        title: 'ARTPOURE — Handwoven & Hand-Painted Sarees',
                        text: 'Where fuchsia meets fabric, every brushstroke finds a home. Explore ARTPOURE:',
                        url: window.location.href
                    });
                } catch (err) {
                    // Cancelled
                }
            } else {
                try {
                    await navigator.clipboard.writeText(window.location.href);
                    alert("ARTPOURE boutique link copied to clipboard!");
                } catch (e) {
                    prompt("Copy ARTPOURE link:", window.location.href);
                }
            }
        });
    }

    if (elements.btnToggleProfileTheme) {
        elements.btnToggleProfileTheme.addEventListener('click', (e) => {
            e.stopPropagation();
            const next = state.theme === 'light' ? 'dark' : 'light';
            applyTheme(next);
            updateProfileModalDisplay();
        });
    }

    if (elements.profileNotifToggle) {
        elements.profileNotifToggle.addEventListener('change', (e) => {
            localStorage.setItem('user_notifications_enabled', e.target.checked ? 'true' : 'false');
            updateProfileModalDisplay();
        });
    }

    if (elements.profileAuthBtn) {
        elements.profileAuthBtn.addEventListener('click', async () => {
            if (auth.currentUser && !auth.currentUser.isAnonymous) {
                if (confirm("Are you sure you want to sign out?")) {
                    await signOut(auth);
                    clearAccountLocalState();
                    localStorage.removeItem('artpoure_guest_mode');
                    localStorage.removeItem('artpoure_active_uid');
                    updateProfileModalDisplay();
                    closeProfileModal();
                    openWelcomeAuthModal();
                }
            } else {
                closeProfileModal();
                openWelcomeAuthModal();
            }
        });
    }

    // ArtClusive Home Banner Buttons (1:1 with Android HomeScreen)
    document.getElementById('bannerVaultBtn')?.addEventListener('click', (e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        triggerStarburstTransition(rect, () => {
            showArtClusiveView(false);
        });
    });

    document.getElementById('bannerCommissionBtn')?.addEventListener('click', () => {
        openConsultationModal();
    });

    // Waitlist Modal Actions
    document.getElementById('closeWaitlistModalBtn')?.addEventListener('click', closeWaitlistModal);
    document.getElementById('cancelWaitlistBtn')?.addEventListener('click', closeWaitlistModal);
    document.getElementById('submitWaitlistBtn')?.addEventListener('click', submitWaitlist);
    document.getElementById('waitlistDoneBtn')?.addEventListener('click', closeWaitlistModal);
}

function clearAccountLocalState() {
    [
        'user_profile_name',
        'user_profile_phone',
        'user_profile_avatar',
        'artpoure_orders',
        'artpoure_appointments',
        'artpoure_cart',
        'artpoure_wishlist',
        'artpoure_promo_code',
        'artpoure_delivery_address',
        'artpoure_saved_address_list',
        'artpoure_affinity_tags',
        'artpoure_affinity_cats',
        'artpoure_prior_anonymous_uid'
    ].forEach((k) => localStorage.removeItem(k));

    state.orders = [];
    state.appointments = [];
    state.cart = [];
    state.wishlist = new Set();
    state.appliedPromoCode = null;
    state.savedAddresses = [];
    state.deliveryAddress = {
        id: '',
        label: 'Home',
        houseFlat: '',
        street: '',
        area: '',
        city: '',
        pinCode: '',
        fullDisplay: 'Select delivery location',
        isGps: false
    };
    if (typeof updateCurrentAddressDisplay === 'function') updateCurrentAddressDisplay();
    if (typeof renderOrdersList === 'function') renderOrdersList();
    if (typeof renderAppointmentsList === 'function') renderAppointmentsList();
    if (typeof updateBadges === 'function') updateBadges();
}

// --- GUEST TO PERMANENT ACCOUNT DATA CONTINUITY ---
async function preserveAndMergeGuestData(priorAnonymousUid, newUid) {
    if (!newUid) return;
    console.log(`Preserving guest data during account upgrade: priorAnon=${priorAnonymousUid} -> newUid=${newUid}`);
    const isGuestUpgrade = Boolean(priorAnonymousUid && priorAnonymousUid !== newUid);

    // 1. Fetch remote orders for the signed-in account from Firestore (orders collection)
    try {
        const ordersQuery = query(collection(db, "orders"), where("userId", "==", newUid));
        const ordersSnapshot = await getDocs(ordersQuery);
        const remoteOrders = [];
        ordersSnapshot.forEach(docSnap => {
            const data = docSnap.data();
            remoteOrders.push({
                orderId: data.orderId || data.id || docSnap.id,
                ...data
            });
        });

        const remoteMap = new Map();
        remoteOrders.forEach(o => remoteMap.set(o.orderId || o.id, o));
        const localOrders = isGuestUpgrade ? (state.orders || []) : [];
        const merged = [...remoteOrders, ...localOrders.filter(o => !remoteMap.has(o.orderId || o.id))];
        state.orders = merged;
        localStorage.setItem('artpoure_orders', JSON.stringify(merged));
        renderOrdersList();
    } catch (e) {
        console.warn("Could not sync remote orders during upgrade:", e);
    }

    // 2. Fetch remote appointments for the signed-in account
    try {
        const aptQuery = query(collection(db, "appointments"), where("userId", "==", newUid));
        const aptSnapshot = await getDocs(aptQuery);
        const remoteApts = [];
        aptSnapshot.forEach(docSnap => {
            remoteApts.push({ id: docSnap.id, ...docSnap.data() });
        });

        const remoteAptMap = new Map();
        remoteApts.forEach(a => remoteAptMap.set(a.id, a));
        const localApts = isGuestUpgrade ? (state.appointments || []) : [];
        const mergedApts = [...remoteApts, ...localApts.filter(a => !remoteAptMap.has(a.id))];
        state.appointments = mergedApts;
        localStorage.setItem('artpoure_appointments', JSON.stringify(mergedApts));
        renderAppointmentsList();
    } catch (e) {
        console.warn("Could not sync remote appointments during upgrade:", e);
    }

    // 3. For any local appointments placed during the guest session, attempt to link them in Firestore
    if (isGuestUpgrade && state.appointments && state.appointments.length > 0) {
        for (const apt of state.appointments) {
            try {
                await setDoc(doc(db, "appointments", apt.id), { userId: newUid }, { merge: true });
            } catch (_err) {
                // If permission denied or already owned, gracefully keep in local state
            }
        }
    }

    localStorage.removeItem('artpoure_prior_anonymous_uid');
    renderOrdersList();
    renderAppointmentsList();
    updateBadges();
}

// --- PROFILE MODAL CONTROLLERS (Exposed globally for bulletproof invocation) ---
export function openProfileModal() {
    const overlay = document.getElementById('profileModalOverlay') || elements.profileModalOverlay;
    if (!overlay) return;
    try {
        updateProfileModalDisplay();
    } catch (e) {
        console.warn("Profile display update error:", e);
    }
    overlay.classList.add('open');
    pushViewHash('profile', '#profile');
}

export function closeProfileModal(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'profile') {
        history.back();
        return;
    }
    const overlay = document.getElementById('profileModalOverlay') || elements.profileModalOverlay;
    if (overlay) overlay.classList.remove('open');
}

window.openProfileModal = openProfileModal;
window.closeProfileModal = closeProfileModal;

// --- FIRST-VISIT WELCOME AUTH MODAL CONTROLLERS ---
let welcomeAuthMode = 'signin';

function setWelcomeAuthError(message) {
    const errEl = elements.welcomeAuthError;
    if (!errEl) return;
    if (message) {
        errEl.textContent = message;
        errEl.style.display = 'block';
    } else {
        errEl.textContent = '';
        errEl.style.display = 'none';
    }
}

function setWelcomeAuthBusy(busy) {
    if (elements.welcomeEmailSubmitBtn) elements.welcomeEmailSubmitBtn.disabled = busy;
    if (elements.welcomeGoogleBtn) elements.welcomeGoogleBtn.disabled = busy;
    if (elements.continueAsGuestBtn) elements.continueAsGuestBtn.disabled = busy;
}

function formatWelcomeAuthError(err) {
    const code = err?.code || '';
    if (code === 'auth/invalid-email') return 'Please enter a valid email address.';
    if (code === 'auth/user-not-found' || code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        return 'Incorrect email or password. Please verify and try again.';
    }
    if (code === 'auth/email-already-in-use' || code === 'auth/credential-already-in-use') {
        return 'An account already exists with this email. Switch to Sign In to continue.';
    }
    if (code === 'auth/weak-password') return 'Password must be at least 6 characters.';
    if (code === 'auth/popup-closed-by-user') return 'Google sign-in window was closed before completion.';
    if (code === 'auth/popup-blocked') return 'Pop-up was blocked by your browser. Please allow pop-ups or sign in with email.';
    return err?.message || 'Unable to sign in right now. Please try again.';
}

export function openWelcomeAuthModal() {
    const overlay = document.getElementById('welcomeAuthOverlay') || elements.welcomeAuthOverlay;
    if (!overlay) return;
    setWelcomeAuthError('');
    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
}

export function closeWelcomeAuthModal() {
    const overlay = document.getElementById('welcomeAuthOverlay') || elements.welcomeAuthOverlay;
    if (!overlay) return;
    overlay.classList.remove('open');
    overlay.setAttribute('aria-hidden', 'true');
}

async function continueAsGuestMode() {
    localStorage.setItem('artpoure_guest_mode', 'true');
    closeWelcomeAuthModal();
    updateProfileModalDisplay();
    try {
        await ensureAuthSession();
        updateProfileModalDisplay();
    } catch (err) {
        console.warn("Guest session initialization warning:", err);
    }
}

function setupWelcomeAuthListeners() {
    const setMode = (mode) => {
        welcomeAuthMode = mode === 'signup' ? 'signup' : 'signin';
        if (elements.welcomeTabSignIn) {
            const active = welcomeAuthMode === 'signin';
            elements.welcomeTabSignIn.classList.toggle('active', active);
            elements.welcomeTabSignIn.setAttribute('aria-selected', String(active));
        }
        if (elements.welcomeTabSignUp) {
            const active = welcomeAuthMode === 'signup';
            elements.welcomeTabSignUp.classList.toggle('active', active);
            elements.welcomeTabSignUp.setAttribute('aria-selected', String(active));
        }
        if (elements.welcomeEmailSubmitBtn) {
            elements.welcomeEmailSubmitBtn.textContent = welcomeAuthMode === 'signup' ? 'REGISTER & CONTINUE' : 'SIGN IN';
        }
        if (elements.welcomePasswordInput) {
            elements.welcomePasswordInput.setAttribute('autocomplete', welcomeAuthMode === 'signup' ? 'new-password' : 'current-password');
        }
        setWelcomeAuthError('');
    };

    elements.welcomeTabSignIn?.addEventListener('click', () => setMode('signin'));
    elements.welcomeTabSignUp?.addEventListener('click', () => setMode('signup'));

    elements.closeWelcomeAuthBtn?.addEventListener('click', continueAsGuestMode);
    elements.continueAsGuestBtn?.addEventListener('click', continueAsGuestMode);

    elements.welcomeAuthOverlay?.addEventListener('click', (e) => {
        if (e.target === elements.welcomeAuthOverlay) {
            continueAsGuestMode();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && elements.welcomeAuthOverlay?.classList.contains('open')) {
            continueAsGuestMode();
        }
    });

    elements.welcomeGoogleBtn?.addEventListener('click', async () => {
        setWelcomeAuthError('');
        setWelcomeAuthBusy(true);
        const current = auth.currentUser;
        const isAnon = current && current.isAnonymous;
        const priorAnonUid = isAnon ? current.uid : null;
        if (priorAnonUid) {
            localStorage.setItem('artpoure_prior_anonymous_uid', priorAnonUid);
        }

        try {
            const provider = new GoogleAuthProvider();
            if (isAnon) {
                try {
                    const linkRes = await linkWithPopup(current, provider);
                    await preserveAndMergeGuestData(priorAnonUid, linkRes.user?.uid);
                    localStorage.removeItem('artpoure_guest_mode');
                    closeWelcomeAuthModal();
                    updateProfileModalDisplay();
                    return;
                } catch (linkErr) {
                    if (linkErr?.code === 'auth/popup-closed-by-user' || linkErr?.code === 'auth/popup-blocked') {
                        throw linkErr;
                    }
                    console.warn("linkWithPopup fallback to signInWithPopup:", linkErr);
                }
            }
            const signRes = await signInWithPopup(auth, provider);
            await preserveAndMergeGuestData(priorAnonUid, signRes.user?.uid);
            localStorage.removeItem('artpoure_guest_mode');
            closeWelcomeAuthModal();
            updateProfileModalDisplay();
        } catch (err) {
            setWelcomeAuthError(formatWelcomeAuthError(err));
        } finally {
            setWelcomeAuthBusy(false);
        }
    });

    elements.welcomeAuthForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        setWelcomeAuthError('');
        const email = (elements.welcomeEmailInput?.value || '').trim();
        const pass = elements.welcomePasswordInput?.value || '';

        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setWelcomeAuthError('Please enter a valid email address.');
            return;
        }
        if (pass.length < 6) {
            setWelcomeAuthError('Password must be at least 6 characters.');
            return;
        }

        setWelcomeAuthBusy(true);
        const current = auth.currentUser;
        const isAnon = current && current.isAnonymous;
        const priorAnonUid = isAnon ? current.uid : null;
        if (priorAnonUid) {
            localStorage.setItem('artpoure_prior_anonymous_uid', priorAnonUid);
        }

        try {
            let authResult = null;
            if (welcomeAuthMode === 'signup') {
                if (isAnon) {
                    try {
                        const credential = EmailAuthProvider.credential(email, pass);
                        authResult = await linkWithCredential(current, credential);
                    } catch (linkErr) {
                        if (linkErr?.code === 'auth/email-already-in-use' || linkErr?.code === 'auth/credential-already-in-use') {
                            throw linkErr;
                        }
                        authResult = await createUserWithEmailAndPassword(auth, email, pass);
                    }
                } else {
                    authResult = await createUserWithEmailAndPassword(auth, email, pass);
                }
            } else {
                authResult = await signInWithEmailAndPassword(auth, email, pass);
            }

            await preserveAndMergeGuestData(priorAnonUid, authResult?.user?.uid);
            localStorage.removeItem('artpoure_guest_mode');
            closeWelcomeAuthModal();
            updateProfileModalDisplay();
        } catch (err) {
            setWelcomeAuthError(formatWelcomeAuthError(err));
        } finally {
            setWelcomeAuthBusy(false);
        }
    });
}

window.openWelcomeAuthModal = openWelcomeAuthModal;
window.closeWelcomeAuthModal = closeWelcomeAuthModal;

// --- PROFILE DISPLAY SYNCHRONIZER (1:1 with Android ProfileScreen.kt) ---
function updateProfileModalDisplay() {
    const user = auth.currentUser;
    const isAnon = !user || user.isAnonymous;
    const storedName = localStorage.getItem('user_profile_name');
    const storedPhone = localStorage.getItem('user_profile_phone');
    const storedAvatar = localStorage.getItem('user_profile_avatar');

    // Name
    const displayName = (user && user.displayName) || storedName || (isAnon ? "Guest Account" : "Valued Client");
    if (elements.profileUserName) elements.profileUserName.textContent = displayName;

    // Email
    const displayEmail = (user && user.email) || (isAnon ? "Client Account (Guest Session)" : "Signed-in Client");
    if (elements.profileUserEmail) elements.profileUserEmail.textContent = displayEmail;

    // Status Badge
    if (elements.profileStatusBadge) {
        elements.profileStatusBadge.textContent = isAnon ? "GUEST CLIENT" : "VERIFIED MEMBER";
    }

    // Phone (never fall back to a hardcoded personal number)
    const displayPhone = (user && user.phoneNumber) || storedPhone || "";
    if (elements.profileUserPhone) {
        const clean = displayPhone.replace(/\D/g, '').slice(-10);
        elements.profileUserPhone.textContent = clean ? `+91 ${clean}` : "No phone number added";
    }
    if (elements.editProfilePhoneBtn) {
        elements.editProfilePhoneBtn.textContent = (storedPhone || (user && user.phoneNumber)) ? "EDIT" : "+ ADD";
    }

    // Avatar
    const avatarUrl = (user && user.photoURL) || storedAvatar;
    if (elements.profileAvatarImg && elements.profileAvatarFallback) {
        if (avatarUrl) {
            elements.profileAvatarImg.src = avatarUrl;
            elements.profileAvatarImg.style.display = 'block';
            elements.profileAvatarFallback.style.display = 'none';
        } else {
            elements.profileAvatarImg.style.display = 'none';
            elements.profileAvatarFallback.style.display = 'flex';
        }
    }

    // Saved Addresses count subtitle
    if (elements.profileAddressCountSub) {
        const addrCount = Array.isArray(state.savedAddresses) ? state.savedAddresses.length : 0;
        elements.profileAddressCountSub.textContent = addrCount === 0
            ? 'No saved addresses • Tap to add'
            : (addrCount === 1 ? '1 address saved • View & edit' : `${addrCount} addresses saved • View & edit`);
    }

    // Appearance theme subtitle
    if (elements.profileThemeSub) {
        elements.profileThemeSub.textContent = `${state.theme === 'dark' ? 'Dark' : 'Light'} mode active • Tap to change`;
    }

    // Notification toggle
    const notifEnabled = localStorage.getItem('user_notifications_enabled') !== 'false';
    if (elements.profileNotifToggle) {
        elements.profileNotifToggle.checked = notifEnabled;
    }
    if (elements.profileNotifSub) {
        elements.profileNotifSub.textContent = notifEnabled ? "WhatsApp alerts & dispatch updates active" : "Notifications paused • Tap toggle to activate";
    }

    // Auth Action text
    if (elements.profileAuthBtnText) {
        elements.profileAuthBtnText.textContent = isAnon ? "SIGN IN / LINK ACCOUNT" : "SIGN OUT";
    }
}

// --- CHECKOUT & VALIDATION ENGINE (1:1 with Android CheckoutScreen.kt) ---

function openCheckoutScreen(options = {}) {
    closeCartDrawer(true);
    closeWishlistDrawer(true);
    closeEditorialPage(true);
    document.body.classList.add('checkout-mode');

    if (elements.mainContent) elements.mainContent.style.display = 'none';
    if (elements.artclusivePage) {
        elements.artclusivePage.style.display = 'none';
        elements.artclusivePage.classList.add('u-hidden');
    }
    if (elements.checkoutPage) {
        elements.checkoutPage.classList.remove('u-hidden');
        elements.checkoutPage.style.display = 'block';
    }
    if (!options.fromHistory) {
        pushViewHash('checkout', '#checkout', {}, Boolean(options.replace));
    }

    const checkoutContainer = document.querySelector('.checkout-container');

    if (state.cart.length === 0) {
        if (elements.checkoutEmptyState) {
            elements.checkoutEmptyState.classList.remove('u-hidden');
            elements.checkoutEmptyState.style.display = 'block';
        }
        if (checkoutContainer) checkoutContainer.style.display = 'none';
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
    }

    if (elements.checkoutEmptyState) {
        elements.checkoutEmptyState.style.display = 'none';
        elements.checkoutEmptyState.classList.add('u-hidden');
    }
    if (checkoutContainer) checkoutContainer.style.display = 'grid';

    // Auto-fetch profile name and phone only if explicitly set by user or auth provider
    const currentUser = auth.currentUser;
    const profileName = (currentUser && currentUser.displayName) || localStorage.getItem('user_profile_name') || '';
    let profilePhone = (currentUser && currentUser.phoneNumber) || localStorage.getItem('user_profile_phone') || '';
    profilePhone = profilePhone.replace(/\D/g, '');
    if (profilePhone.length === 12 && profilePhone.startsWith('91')) {
        profilePhone = profilePhone.slice(2);
    }
    if (profilePhone.length > 10) {
        profilePhone = profilePhone.slice(-10);
    }

    if (elements.checkoutReceiverName && !elements.checkoutReceiverName.value.trim() && profileName) {
        elements.checkoutReceiverName.value = profileName;
    }
    if (elements.checkoutReceiverPhone && !elements.checkoutReceiverPhone.value.trim() && profilePhone) {
        elements.checkoutReceiverPhone.value = profilePhone;
    }

    // Load saved address from LocalStorage only when user actually saved one (no mock defaults)
    try {
        const savedAddr = safeReadJson('artpoure_delivery_address', {}, 'object');
        if (elements.checkoutHouseFlat && !elements.checkoutHouseFlat.value && savedAddr.houseFlat) {
            elements.checkoutHouseFlat.value = savedAddr.houseFlat;
        }
        if (elements.checkoutFloor && !elements.checkoutFloor.value && savedAddr.floor) {
            elements.checkoutFloor.value = savedAddr.floor;
        }
        if (elements.checkoutStreet && !elements.checkoutStreet.value && savedAddr.street) {
            elements.checkoutStreet.value = savedAddr.street;
        }
        if (elements.checkoutArea && !elements.checkoutArea.value && savedAddr.area) {
            elements.checkoutArea.value = savedAddr.area;
        }
        if (elements.checkoutCity && !elements.checkoutCity.value && savedAddr.city) {
            elements.checkoutCity.value = savedAddr.city;
        }
        if (elements.checkoutPinCode && !elements.checkoutPinCode.value && savedAddr.pinCode) {
            elements.checkoutPinCode.value = savedAddr.pinCode;
        }
    } catch (e) {
        // Ignore JSON parse error
    }

    // Clear previous validation error highlights
    clearCheckoutValidationErrors();

    renderCheckoutSummary();
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeCheckoutScreen(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'checkout') {
        history.back();
        return;
    }
    document.body.classList.remove('checkout-mode');
    if (elements.checkoutPage) {
        elements.checkoutPage.style.display = 'none';
        elements.checkoutPage.classList.add('u-hidden');
    }
    if (document.body.classList.contains('artclusive-mode')) {
        if (elements.artclusivePage) {
            elements.artclusivePage.classList.remove('u-hidden');
            elements.artclusivePage.style.display = 'block';
        }
    } else {
        if (elements.mainContent) elements.mainContent.style.display = 'block';
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function clearCheckoutValidationErrors() {
    const errorIds = [
        'errReceiverName', 'errReceiverPhone', 'errHouseFlat',
        'errStreet', 'errArea', 'errCity', 'errPinCode'
    ];
    errorIds.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    const inputs = [
        elements.checkoutReceiverName, elements.checkoutReceiverPhone,
        elements.checkoutHouseFlat, elements.checkoutStreet,
        elements.checkoutArea, elements.checkoutCity, elements.checkoutPinCode
    ];
    inputs.forEach(inp => {
        if (inp) inp.classList.remove('input-invalid');
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// Centralized Pricing & Shipping Rules (1:1 with Server & Android)
// ─────────────────────────────────────────────────────────────────────────────
const PRICING_CONFIG = {
    freeShippingThreshold: 2999,
    standardShippingFee: 149,
    codTokenAmount: 299
};

function calculateClientPricing(cartItems, promoCode = state.appliedPromoCode) {
    const subtotal = cartItems.reduce((sum, item) => sum + (item.product.priceInr * item.quantity), 0);
    const isPromoValid = (promoCode || '').trim().toUpperCase() === 'FIRST10';
    const discount = isPromoValid ? Math.round(subtotal * 0.10) : 0;
    const shipping = (subtotal >= PRICING_CONFIG.freeShippingThreshold || subtotal === 0) ? 0 : PRICING_CONFIG.standardShippingFee;
    const grandTotal = Math.max(0, subtotal - discount + shipping);
    const codAdvance = grandTotal > 0 ? Math.min(PRICING_CONFIG.codTokenAmount, grandTotal) : 0;
    const codBalance = Math.max(0, grandTotal - codAdvance);

    return {
        subtotal,
        discount,
        shipping,
        grandTotal,
        codAdvance,
        codAdvanceInr: codAdvance,
        codBalance,
        codBalanceInr: codBalance,
        isFreeShipping: shipping === 0 && subtotal > 0
    };
}

function renderCheckoutSummary() {
    const pricing = calculateClientPricing(state.cart, state.appliedPromoCode);
    const isCod = state.selectedPaymentMethod === 'COD';
    const anyOutOfStock = hasOutOfStockCartItems();

    if (elements.checkoutItemPreviews) {
        if (state.cart.length === 0) {
            elements.checkoutItemPreviews.innerHTML = `
                <div class="checkout-no-items">No items in bag.</div>
            `;
        } else {
            elements.checkoutItemPreviews.innerHTML = state.cart.map((item, idx) => {
                const liveProd = state.products.find(p => p.id === item.product.id) || item.product;
                const variants = liveProd.variants || [];
                const liveVar = variants.find(v => v.id === item.variant.id) || variants[0] || item.variant;
                const available = isVariantAvailable(liveVar);
                const maxStock = getVariantStockCount(liveVar);
                const isOutOfStock = !available || item.quantity > maxStock;

                return `
                <div class="checkout-item-preview ${isOutOfStock ? 'checkout-item-sold-out' : ''}">
                    <img src="${safeUrl(item.variant.imageUrl)}" class="${isOutOfStock ? 'card-img-dimmed' : ''}" alt="${escapeHtml(item.product.fullName)}">
                    <div class="checkout-item-meta">
                        <div class="item-title">${escapeHtml(item.product.editorialTitle)} • ${escapeHtml(item.variant.colorName)}</div>
                        ${isOutOfStock ? `<div class="checkout-stock-alert">OUT OF STOCK — Remove to place order</div>` : ''}
                        <div class="item-qty-price">Qty: ${item.quantity} × ₹${Number(item.product.priceInr || 0).toLocaleString('en-IN')} = ₹${(Number(item.product.priceInr || 0) * item.quantity).toLocaleString('en-IN')}</div>
                        <div class="checkout-item-actions">
                            <div class="cart-qty-row">
                                <button type="button" class="cart-qty-btn checkout-qty-btn" data-index="${idx}" data-delta="-1" aria-label="Decrease quantity">−</button>
                                <span class="cart-qty-val">${item.quantity}</span>
                                <button type="button" class="cart-qty-btn checkout-qty-btn" data-index="${idx}" data-delta="1" aria-label="Increase quantity" ${isOutOfStock || item.quantity >= maxStock ? 'disabled' : ''}>+</button>
                            </div>
                            <button type="button" class="cart-item-remove-btn checkout-remove-btn" data-remove-index="${idx}">REMOVE</button>
                        </div>
                    </div>
                </div>
            `;
            }).join('');

            elements.checkoutItemPreviews.querySelectorAll('.checkout-qty-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (btn.disabled) return;
                    const idx = parseInt(btn.dataset.index, 10);
                    const delta = parseInt(btn.dataset.delta, 10);
                    updateCartQuantity(idx, delta);
                    if (state.cart.length === 0) {
                        openCheckoutScreen({ fromHistory: true });
                    } else {
                        restorePlaceOrderBtn();
                    }
                });
            });
            elements.checkoutItemPreviews.querySelectorAll('.checkout-remove-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const idx = parseInt(btn.dataset.removeIndex, 10);
                    if (!Number.isNaN(idx)) removeCartItem(idx);
                });
            });
        }
    }

    if (elements.summarySubtotal) {
        elements.summarySubtotal.textContent = `₹${pricing.subtotal.toLocaleString('en-IN')}`;
    }

    if (elements.summaryDiscountRow) {
        if (pricing.discount > 0) {
            elements.summaryDiscountRow.classList.remove('u-hidden');
            elements.summaryDiscountRow.style.display = 'flex';
            if (elements.summaryPromoLabel) elements.summaryPromoLabel.textContent = state.appliedPromoCode;
            if (elements.summaryDiscount) elements.summaryDiscount.textContent = `-₹${pricing.discount.toLocaleString('en-IN')}`;
        } else {
            elements.summaryDiscountRow.style.display = 'none';
            elements.summaryDiscountRow.classList.add('u-hidden');
        }
    }

    if (elements.summaryShipping) {
        elements.summaryShipping.textContent = pricing.shipping === 0 ? 'FREE' : `₹${pricing.shipping}`;
    }

    if (elements.summaryGrandTotal) {
        elements.summaryGrandTotal.textContent = `₹${pricing.grandTotal.toLocaleString('en-IN')}`;
    }

    if (elements.summaryCodAdvanceRow) {
        if (isCod && pricing.codAdvance > 0) {
            elements.summaryCodAdvanceRow.classList.remove('u-hidden');
            elements.summaryCodAdvanceRow.style.display = 'flex';
            if (elements.summaryCodAdvance) {
                elements.summaryCodAdvance.textContent = `₹${pricing.codAdvance.toLocaleString('en-IN')}`;
            }
        } else {
            elements.summaryCodAdvanceRow.style.display = 'none';
            elements.summaryCodAdvanceRow.classList.add('u-hidden');
        }
    }

    if (elements.summaryCodRow) {
        if (isCod && pricing.grandTotal > 0) {
            elements.summaryCodRow.classList.remove('u-hidden');
            elements.summaryCodRow.style.display = 'flex';
            if (elements.summaryCodBalance) {
                elements.summaryCodBalance.textContent = `₹${pricing.codBalance.toLocaleString('en-IN')}`;
            }
        } else {
            elements.summaryCodRow.style.display = 'none';
            elements.summaryCodRow.classList.add('u-hidden');
        }
    }

    if (elements.placeOrderBtn) {
        elements.placeOrderBtn.disabled = anyOutOfStock;
        elements.placeOrderBtn.style.opacity = anyOutOfStock ? '0.5' : '1';
        elements.placeOrderBtn.style.cursor = anyOutOfStock ? 'not-allowed' : 'pointer';
        elements.placeOrderBtn.classList.toggle('btn-sold-out', anyOutOfStock);
    }

    if (elements.placeOrderBtnText) {
        if (anyOutOfStock) {
            elements.placeOrderBtnText.textContent = "REMOVE OUT OF STOCK ITEM";
        } else if (isCod && pricing.codAdvance > 0) {
            elements.placeOrderBtnText.textContent = `PAY ₹${pricing.codAdvance.toLocaleString('en-IN')} TOKEN & CONFIRM COD`;
        } else if (isCod) {
            elements.placeOrderBtnText.textContent = `CONFIRM CASH ON DELIVERY (₹${pricing.grandTotal.toLocaleString('en-IN')})`;
        } else {
            elements.placeOrderBtnText.textContent = `PAY ₹${pricing.grandTotal.toLocaleString('en-IN')} & CONFIRM ORDER`;
        }
    }
}

function applyCheckoutPromo() {
    const code = elements.checkoutPromoInput ? elements.checkoutPromoInput.value.trim().toUpperCase() : '';
    if (!elements.promoFeedback) return;

    if (code === 'FIRST10') {
        state.appliedPromoCode = 'FIRST10';
        localStorage.setItem('artpoure_promo_code', 'FIRST10');
        elements.promoFeedback.textContent = '10% FIRST ORDER PRIVILEGE APPLIED';
        elements.promoFeedback.className = 'promo-feedback success';
        elements.promoFeedback.style.display = 'block';
        renderCheckoutSummary();
    } else if (!code) {
        state.appliedPromoCode = null;
        localStorage.removeItem('artpoure_promo_code');
        elements.promoFeedback.style.display = 'none';
        renderCheckoutSummary();
    } else {
        elements.promoFeedback.textContent = 'INVALID PROMO VOUCHER CODE (Use "FIRST10")';
        elements.promoFeedback.className = 'promo-feedback error';
        elements.promoFeedback.style.display = 'block';
    }
}

const RAZORPAY_KEY_ID = "rzp_live_U24HQteyWphATZ";

function selectPaymentMethod(method) {
    if (method === 'COD') {
        state.selectedPaymentMethod = 'COD';
        if (elements.payOptionCod) elements.payOptionCod.classList.add('active');
        if (elements.payOptionUpi) elements.payOptionUpi.classList.remove('active');
    } else {
        state.selectedPaymentMethod = 'RAZORPAY';
        if (elements.payOptionUpi) elements.payOptionUpi.classList.add('active');
        if (elements.payOptionCod) elements.payOptionCod.classList.remove('active');
    }
    renderCheckoutSummary();
    restorePlaceOrderBtn();
}

function restorePlaceOrderBtn(grandTotal) {
    isCheckoutInFlight = false;
    const anyOutOfStock = hasOutOfStockCartItems();
    if (elements.placeOrderBtn) {
        elements.placeOrderBtn.disabled = anyOutOfStock;
        elements.placeOrderBtn.style.opacity = anyOutOfStock ? '0.5' : '1';
        elements.placeOrderBtn.style.cursor = anyOutOfStock ? 'not-allowed' : 'pointer';
        if (anyOutOfStock) {
            elements.placeOrderBtn.classList.add('btn-sold-out');
        } else {
            elements.placeOrderBtn.classList.remove('btn-sold-out');
        }
    }
    if (elements.placeOrderBtnText) {
        if (anyOutOfStock) {
            elements.placeOrderBtnText.textContent = "ITEM OUT OF STOCK";
            return;
        }
        const pricing = calculateClientPricing(state.cart, state.appliedPromoCode);
        const total = grandTotal !== undefined ? grandTotal : pricing.grandTotal;
        if (state.selectedPaymentMethod === 'COD') {
            if (pricing.codAdvanceInr > 0) {
                elements.placeOrderBtnText.textContent = `PAY ₹${pricing.codAdvanceInr.toLocaleString('en-IN')} TOKEN & CONFIRM COD`;
            } else {
                elements.placeOrderBtnText.textContent = `CONFIRM CASH ON DELIVERY (₹${total.toLocaleString('en-IN')})`;
            }
        } else {
            elements.placeOrderBtnText.textContent = `PAY ₹${total.toLocaleString('en-IN')} & CONFIRM ORDER`;
        }
    }
}

function setPlaceOrderBtnLoading(text) {
    if (elements.placeOrderBtn) {
        elements.placeOrderBtn.disabled = true;
        elements.placeOrderBtn.style.opacity = '0.7';
        elements.placeOrderBtn.style.cursor = 'not-allowed';
    }
    if (elements.placeOrderBtnText) {
        elements.placeOrderBtnText.textContent = text || "INITIALIZING SECURE CHECKOUT...";
    }
}

function handleOrderSuccessDisplay(orderId, paymentMethod, grandTotal, receiverName, receiverPhone, addressObj, pricing) {
    const isPartialCod = paymentMethod === 'PARTIAL_COD' || (pricing && pricing.paymentMode === 'PARTIAL_COD');
    const isCod = isPartialCod || paymentMethod.includes('COD');
    const advancePaid = (pricing && pricing.advancePaidInr !== undefined) ? pricing.advancePaidInr : (isPartialCod ? 299 : 0);
    const balanceDue = (pricing && (pricing.balanceDueOnDeliveryInr !== undefined ? pricing.balanceDueOnDeliveryInr : pricing.codBalanceInr));

    const orderPayload = {
        orderId,
        items: state.cart.map(i => ({
            productId: i.product.id,
            title: i.product.editorialTitle,
            variant: i.variant.colorName,
            quantity: i.quantity,
            priceInr: i.product.priceInr,
            totalInr: i.product.priceInr * i.quantity
        })),
        pricing: pricing || {
            grandTotal,
            promoCode: state.appliedPromoCode || null,
            codAdvanceInr: isPartialCod ? advancePaid : 0,
            codBalanceInr: isCod ? balanceDue : 0,
            balanceDueOnDeliveryInr: isCod ? balanceDue : 0
        },
        shippingAddress: {
            receiverName,
            receiverPhone,
            houseFlat: addressObj.houseFlat,
            floor: addressObj.floor,
            street: addressObj.street,
            area: addressObj.area,
            city: addressObj.city,
            pinCode: addressObj.pinCode
        },
        paymentMethod: isPartialCod ? 'PARTIAL_COD' : paymentMethod,
        paymentStatus: isPartialCod ? 'PARTIAL_PAID' : (isCod ? 'PENDING_COD' : 'PAID'),
        status: "CONFIRMED",
        advancePaidInr: isPartialCod ? advancePaid : (isCod ? 0 : grandTotal),
        balanceDueOnDeliveryInr: isCod ? (balanceDue !== undefined ? balanceDue : 0) : 0,
        createdAt: new Date().toISOString()
    };

    state.orders.unshift(orderPayload);
    localStorage.setItem('artpoure_orders', JSON.stringify(state.orders));
    renderOrdersList();

    if (elements.orderSuccessId) {
        elements.orderSuccessId.textContent = `ORDER #${orderId}`;
    }
    if (elements.orderSuccessMeta) {
        const methodLabel = isPartialCod ? 'Partial COD (Advance Token Paid)' : (isCod ? 'Cash on Delivery' : 'Prepaid Online');
        elements.orderSuccessMeta.innerHTML = `
            <div class="order-meta-receiver">
                DELIVERING TO: ${escapeHtml(receiverName)} (${escapeHtml(receiverPhone)})
            </div>
            <div class="order-meta-addr">
                ${escapeHtml(addressObj.fullDisplay)}
            </div>
            <div class="order-meta-total">
                TOTAL AMOUNT: ₹${Number(grandTotal || 0).toLocaleString('en-IN')} (${escapeHtml(methodLabel)})
            </div>
            ${isPartialCod ? `
            <div class="order-meta-advance">
                ADVANCE TOKEN PAID: ₹${Number(advancePaid || 0).toLocaleString('en-IN')} (Confirmed via Razorpay)
            </div>` : ''}
            ${isCod && balanceDue !== undefined && balanceDue > 0 ? `
            <div class="order-meta-balance">
                BALANCE DUE ON DELIVERY: ₹${Number(balanceDue || 0).toLocaleString('en-IN')} (Cash / UPI)
            </div>` : ''}
        `;
    }
    if (elements.orderSuccessModal) {
        elements.orderSuccessModal.style.display = 'flex';
    }

    state.cart = [];
    state.appliedPromoCode = null;
    localStorage.removeItem('artpoure_cart');
    localStorage.removeItem('artpoure_promo_code');
    updateBadges();
    renderCartDrawer();
    restorePlaceOrderBtn(0);
}

let isCheckoutInFlight = false;

function generateIdempotencyKey() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

async function validateAndPlaceOrder() {
    if (isCheckoutInFlight) return;
    if (state.cart.length === 0) {
        alert("Your shopping bag is empty. Please add items before placing an order.");
        return;
    }

    if (hasOutOfStockCartItems()) {
        alert("Some items in your shopping bag are out of stock. Please remove them before placing your order.");
        return;
    }

    const receiverName = elements.checkoutReceiverName ? elements.checkoutReceiverName.value.trim() : '';
    const receiverPhone = elements.checkoutReceiverPhone ? elements.checkoutReceiverPhone.value.trim() : '';
    const houseFlat = elements.checkoutHouseFlat ? elements.checkoutHouseFlat.value.trim() : '';
    const floor = elements.checkoutFloor ? elements.checkoutFloor.value.trim() : '';
    const street = elements.checkoutStreet ? elements.checkoutStreet.value.trim() : '';
    const area = elements.checkoutArea ? elements.checkoutArea.value.trim() : '';
    const city = elements.checkoutCity ? elements.checkoutCity.value.trim() : '';
    const pinCode = elements.checkoutPinCode ? elements.checkoutPinCode.value.trim() : '';

    let isValid = true;
    let firstInvalid = null;

    if (!receiverName) {
        isValid = false;
        if (elements.errReceiverName) elements.errReceiverName.style.display = 'block';
        if (elements.checkoutReceiverName) elements.checkoutReceiverName.classList.add('input-invalid');
        if (!firstInvalid) firstInvalid = elements.checkoutReceiverName;
    } else {
        if (elements.errReceiverName) elements.errReceiverName.style.display = 'none';
        if (elements.checkoutReceiverName) elements.checkoutReceiverName.classList.remove('input-invalid');
    }

    if (!receiverPhone || !/^\d{10}$/.test(receiverPhone)) {
        isValid = false;
        if (elements.errReceiverPhone) elements.errReceiverPhone.style.display = 'block';
        if (elements.checkoutReceiverPhone) elements.checkoutReceiverPhone.classList.add('input-invalid');
        if (!firstInvalid) firstInvalid = elements.checkoutReceiverPhone;
    } else {
        if (elements.errReceiverPhone) elements.errReceiverPhone.style.display = 'none';
        if (elements.checkoutReceiverPhone) elements.checkoutReceiverPhone.classList.remove('input-invalid');
    }

    if (!houseFlat) {
        isValid = false;
        if (elements.errHouseFlat) elements.errHouseFlat.style.display = 'block';
        if (elements.checkoutHouseFlat) elements.checkoutHouseFlat.classList.add('input-invalid');
        if (!firstInvalid) firstInvalid = elements.checkoutHouseFlat;
    } else {
        if (elements.errHouseFlat) elements.errHouseFlat.style.display = 'none';
        if (elements.checkoutHouseFlat) elements.checkoutHouseFlat.classList.remove('input-invalid');
    }

    if (!street) {
        isValid = false;
        if (elements.errStreet) elements.errStreet.style.display = 'block';
        if (elements.checkoutStreet) elements.checkoutStreet.classList.add('input-invalid');
        if (!firstInvalid) firstInvalid = elements.checkoutStreet;
    } else {
        if (elements.errStreet) elements.errStreet.style.display = 'none';
        if (elements.checkoutStreet) elements.checkoutStreet.classList.remove('input-invalid');
    }

    if (!area) {
        isValid = false;
        if (elements.errArea) elements.errArea.style.display = 'block';
        if (elements.checkoutArea) elements.checkoutArea.classList.add('input-invalid');
        if (!firstInvalid) firstInvalid = elements.checkoutArea;
    } else {
        if (elements.errArea) elements.errArea.style.display = 'none';
        if (elements.checkoutArea) elements.checkoutArea.classList.remove('input-invalid');
    }

    if (!city) {
        isValid = false;
        if (elements.errCity) elements.errCity.style.display = 'block';
        if (elements.checkoutCity) elements.checkoutCity.classList.add('input-invalid');
        if (!firstInvalid) firstInvalid = elements.checkoutCity;
    } else {
        if (elements.errCity) elements.errCity.style.display = 'none';
        if (elements.checkoutCity) elements.checkoutCity.classList.remove('input-invalid');
    }

    if (!pinCode || !/^\d{6}$/.test(pinCode)) {
        isValid = false;
        if (elements.errPinCode) elements.errPinCode.style.display = 'block';
        if (elements.checkoutPinCode) elements.checkoutPinCode.classList.add('input-invalid');
        if (!firstInvalid) firstInvalid = elements.checkoutPinCode;
    } else {
        if (elements.errPinCode) elements.errPinCode.style.display = 'none';
        if (elements.checkoutPinCode) elements.checkoutPinCode.classList.remove('input-invalid');
    }

    if (!isValid) {
        if (firstInvalid) {
            firstInvalid.scrollIntoView({ behavior: 'smooth', block: 'center' });
            firstInvalid.focus();
        }
        return;
    }

    localStorage.setItem('user_profile_name', receiverName);
    localStorage.setItem('user_profile_phone', receiverPhone);
    const updatedAddrObj = {
        id: 'addr_checkout',
        label: 'Order Address',
        houseFlat, floor, street, area, city, pinCode,
        fullDisplay: `${houseFlat}${floor ? ', ' + floor : ''}, ${street}, ${area}, ${city} - ${pinCode}`,
        isGps: false
    };
    state.deliveryAddress = updatedAddrObj;
    localStorage.setItem('artpoure_delivery_address', JSON.stringify(updatedAddrObj));
    updateCurrentAddressDisplay();

    const clientPricing = calculateClientPricing(state.cart, state.appliedPromoCode);
    const subtotal = clientPricing.subtotal;
    const discount = clientPricing.discount;
    const shipping = clientPricing.shipping;
    const grandTotal = clientPricing.grandTotal;

    // If Cash on Delivery is selected
    if (state.selectedPaymentMethod === 'COD') {
        if (clientPricing.codAdvanceInr > 0) {
            // PARTIAL COD: Collect upfront token via Razorpay
            if (typeof window.Razorpay !== 'function') {
                alert("Razorpay Standard Checkout SDK is loading or blocked by an adblocker. Please disable your adblocker and refresh.");
                return;
            }

            setPlaceOrderBtnLoading(`INITIALIZING ADVANCE TOKEN (₹${clientPricing.codAdvanceInr})...`);
            isCheckoutInFlight = true;
            try {
                await ensureAuthSession();
                const createOrderCallable = httpsCallable(functions, "createRazorpayOrder");
                const orderRes = await createOrderCallable({
                    items: state.cart.map(i => ({
                        productId: i.product.id,
                        quantity: i.quantity,
                        variant: i.variant ? i.variant.colorName : "Standard",
                        variantId: i.variant ? i.variant.id : null
                    })),
                    shippingAddress: {
                        receiverName,
                        receiverPhone,
                        houseFlat,
                        floor,
                        street,
                        area,
                        city,
                        pinCode
                    },
                    promoCode: state.appliedPromoCode || null,
                    paymentMode: "PARTIAL_COD",
                    idempotencyKey: generateIdempotencyKey()
                });

                const { razorpayOrderId, amount, currency, firestoreOrderId, pricing, codAdvanceInr, codBalanceInr } = orderRes.data || {};
                const verifiedTotal = (pricing && (pricing.grandTotalInr || pricing.grandTotal)) ? (pricing.grandTotalInr || pricing.grandTotal) : grandTotal;
                const tokenPaid = codAdvanceInr !== undefined ? codAdvanceInr : clientPricing.codAdvanceInr;
                const balanceDue = codBalanceInr !== undefined ? codBalanceInr : clientPricing.codBalanceInr;

                const options = {
                    key: RAZORPAY_KEY_ID,
                    amount: amount,
                    currency: currency || "INR",
                    name: "Artpoure",
                    image: "https://artpoure.in/images/rzp-logo.png",
                    description: `Partial COD Advance Token #${firestoreOrderId}`,
                    order_id: razorpayOrderId,
                    theme: {
                        color: "#5C4033"
                    },
                    prefill: {
                        name: receiverName,
                        contact: receiverPhone,
                        email: (auth.currentUser && auth.currentUser.email) || "patron@artpoure.in"
                    },
                    retry: {
                        enabled: true,
                        max_count: 2
                    },
                    handler: async function (response) {
                        setPlaceOrderBtnLoading("VERIFYING ADVANCE TOKEN...");
                        try {
                            const verifyCallable = httpsCallable(functions, "verifyRazorpayPayment");
                            const verifyRes = await verifyCallable({
                                razorpayOrderId: response.razorpay_order_id,
                                razorpayPaymentId: response.razorpay_payment_id,
                                razorpaySignature: response.razorpay_signature,
                                firestoreOrderId: firestoreOrderId
                            });

                            if (verifyRes.data && verifyRes.data.success) {
                                handleOrderSuccessDisplay(
                                    firestoreOrderId,
                                    "PARTIAL_COD",
                                    verifiedTotal,
                                    receiverName,
                                    receiverPhone,
                                    updatedAddrObj,
                                    {
                                        ...pricing,
                                        advancePaidInr: tokenPaid,
                                        balanceDueOnDeliveryInr: balanceDue,
                                        codBalanceInr: balanceDue
                                    }
                                );
                            } else {
                                alert("Advance token signature verification failed. Please contact support.");
                                restorePlaceOrderBtn(verifiedTotal);
                            }
                        } catch (verifyErr) {
                            console.error("Signature verification error:", verifyErr);
                            alert("Advance payment received but verification timed out. Ref ID: " + response.razorpay_payment_id);
                            restorePlaceOrderBtn(verifiedTotal);
                        }
                    },
                    modal: {
                        ondismiss: function () {
                            console.log("Customer closed Razorpay modal for Partial COD.");
                            try {
                                const releaseCallable = httpsCallable(functions, "releaseOrderReservation");
                                releaseCallable({
                                    firestoreOrderId: firestoreOrderId,
                                    razorpayOrderId: razorpayOrderId,
                                    reason: "modal_dismissed"
                                }).catch(e => console.warn("Reservation release notice:", e.message));
                            } catch (e) {
                                console.warn("Could not trigger releaseOrderReservation:", e);
                            }
                            restorePlaceOrderBtn(verifiedTotal);
                            alert("Payment was cancelled. Your bag is saved—you can retry checkout anytime.");
                        }
                    }
                };

                const rzp = new window.Razorpay(options);
                rzp.on("payment.failed", function (failResponse) {
                    console.error("Razorpay token payment error:", failResponse?.error);
                    const rawDesc = failResponse?.error?.description;
                    const cleanDesc = (typeof rawDesc === 'string' &&
                        rawDesc.trim() !== '' &&
                        rawDesc.trim().toLowerCase() !== 'undefined' &&
                        rawDesc.trim().toLowerCase() !== 'null'
                    ) ? rawDesc.trim() : "Payment was cancelled. Your bag is saved—you can retry checkout anytime.";
                    try {
                        const releaseCallable = httpsCallable(functions, "releaseOrderReservation");
                        releaseCallable({
                            firestoreOrderId: firestoreOrderId,
                            razorpayOrderId: razorpayOrderId,
                            reason: cleanDesc
                        }).catch(e => console.warn("Reservation release notice:", e.message));
                    } catch (e) {
                        console.warn("Could not trigger releaseOrderReservation:", e);
                    }
                    alert("Advance Payment Status: " + cleanDesc);
                    restorePlaceOrderBtn(verifiedTotal);
                });
                rzp.open();
            } catch (createErr) {
                console.error("Order creation error:", createErr);
                const rawMsg = createErr.message || "Failed to initiate advance token checkout. Please try again.";
                alert(rawMsg);
                restorePlaceOrderBtn(grandTotal);
            }
            return;
        }

        // Full COD without advance token fallback
        setPlaceOrderBtnLoading("CONFIRMING CASH ON DELIVERY...");
        isCheckoutInFlight = true;
        try {
            await ensureAuthSession();
            const createCodCallable = httpsCallable(functions, "createCodOrder");
            const codRes = await createCodCallable({
                items: state.cart.map(i => ({
                    productId: i.product.id,
                    quantity: i.quantity,
                    variant: i.variant.colorName,
                    variantId: i.variant ? i.variant.id : null
                })),
                shippingAddress: {
                    receiverName,
                    receiverPhone,
                    houseFlat,
                    floor,
                    street,
                    area,
                    city,
                    pinCode
                },
                promoCode: state.appliedPromoCode || null,
                idempotencyKey: generateIdempotencyKey()
            });

            const { firestoreOrderId, pricing } = codRes.data || {};
            const finalTotal = (pricing && (pricing.grandTotal || pricing.grandTotalInr)) ? (pricing.grandTotal || pricing.grandTotalInr) : grandTotal;
            handleOrderSuccessDisplay(firestoreOrderId, "COD", finalTotal, receiverName, receiverPhone, updatedAddrObj, pricing);
        } catch (err) {
            console.error("COD order creation error:", err);
            alert(err.message || "Failed to place Cash on Delivery order. Please try again.");
            restorePlaceOrderBtn(grandTotal);
        } finally {
            isCheckoutInFlight = false;
        }
        return;
    }

    // ── RAZORPAY LIVE CHECKOUT FLOW ──
    if (typeof window.Razorpay !== 'function') {
        alert("Razorpay Standard Checkout SDK is loading or blocked by an adblocker. Please disable your adblocker and refresh.");
        return;
    }

    setPlaceOrderBtnLoading("INITIALIZING LIVE GATEWAY...");
    isCheckoutInFlight = true;

    try {
        await ensureAuthSession();
        const createOrderCallable = httpsCallable(functions, "createRazorpayOrder");
        const orderRes = await createOrderCallable({
            items: state.cart.map(i => ({
                productId: i.product.id,
                quantity: i.quantity,
                variant: i.variant ? i.variant.colorName : "Standard",
                variantId: i.variant ? i.variant.id : null
            })),
            shippingAddress: {
                receiverName,
                receiverPhone,
                houseFlat,
                floor,
                street,
                area,
                city,
                pinCode
            },
            promoCode: state.appliedPromoCode || null,
            idempotencyKey: generateIdempotencyKey(),
            paymentMode: "FULL_ONLINE"
        });

        const { razorpayOrderId, amount, currency, firestoreOrderId, pricing } = orderRes.data || {};
        const verifiedTotal = (pricing && (pricing.grandTotalInr || pricing.grandTotal)) ? (pricing.grandTotalInr || pricing.grandTotal) : grandTotal;

        const options = {
            key: RAZORPAY_KEY_ID,
            amount: amount,
            currency: currency || "INR",
            name: "Artpoure",
            image: "https://artpoure.in/images/rzp-logo.png",
            description: `Haute Ethnic Commission #${firestoreOrderId}`,
            order_id: razorpayOrderId,
            theme: {
                color: "#5C4033"
            },
            prefill: {
                name: receiverName,
                contact: receiverPhone,
                email: (auth.currentUser && auth.currentUser.email) || "patron@artpoure.in"
            },
            retry: {
                enabled: true,
                max_count: 2
            },
            handler: async function (response) {
                setPlaceOrderBtnLoading("VERIFYING PAYMENT INTEGRITY...");
                try {
                    const verifyCallable = httpsCallable(functions, "verifyRazorpayPayment");
                    const verifyRes = await verifyCallable({
                        razorpayOrderId: response.razorpay_order_id,
                        razorpayPaymentId: response.razorpay_payment_id,
                        razorpaySignature: response.razorpay_signature,
                        firestoreOrderId: firestoreOrderId
                    });

                    if (verifyRes.data && verifyRes.data.success) {
                        handleOrderSuccessDisplay(
                            firestoreOrderId,
                            `Razorpay Live (${response.razorpay_payment_id})`,
                            verifiedTotal,
                            receiverName,
                            receiverPhone,
                            updatedAddrObj,
                            pricing
                        );
                    } else {
                        alert("Payment signature verification failed. Please contact support.");
                        restorePlaceOrderBtn(verifiedTotal);
                    }
                } catch (verifyErr) {
                    console.error("Signature verification error:", verifyErr);
                    alert("Payment received but signature verification timed out. Ref ID: " + response.razorpay_payment_id);
                    restorePlaceOrderBtn(verifiedTotal);
                }
            },
            modal: {
                ondismiss: function () {
                    console.log("Customer closed Razorpay modal.");
                    try {
                        const releaseCallable = httpsCallable(functions, "releaseOrderReservation");
                        releaseCallable({
                            firestoreOrderId: firestoreOrderId,
                            razorpayOrderId: razorpayOrderId,
                            reason: "modal_dismissed"
                        }).catch(e => console.warn("Reservation release notice:", e.message));
                    } catch (e) {
                        console.warn("Could not trigger releaseOrderReservation:", e);
                    }
                    restorePlaceOrderBtn(verifiedTotal);
                    alert("Payment was cancelled. Your bag is saved—you can retry checkout anytime.");
                }
            }
        };

        const rzp = new window.Razorpay(options);
        rzp.on("payment.failed", function (failResponse) {
            console.error("Razorpay payment error:", failResponse?.error);
            const rawDesc = failResponse?.error?.description;
            const cleanDesc = (typeof rawDesc === 'string' &&
                rawDesc.trim() !== '' &&
                rawDesc.trim().toLowerCase() !== 'undefined' &&
                rawDesc.trim().toLowerCase() !== 'null'
            ) ? rawDesc.trim() : "Payment was cancelled. Your bag is saved—you can retry checkout anytime.";
            try {
                const releaseCallable = httpsCallable(functions, "releaseOrderReservation");
                releaseCallable({
                    firestoreOrderId: firestoreOrderId,
                    razorpayOrderId: razorpayOrderId,
                    reason: cleanDesc
                }).catch(e => console.warn("Reservation release notice:", e.message));
            } catch (e) {
                console.warn("Could not trigger releaseOrderReservation:", e);
            }
            alert("Payment Status: " + cleanDesc);
            restorePlaceOrderBtn(verifiedTotal);
        });
        rzp.open();

    } catch (createErr) {
        console.error("Order creation error:", createErr);
        const rawMsg = createErr.message || "Failed to initiate live checkout. Please try again.";
        alert(rawMsg);
        restorePlaceOrderBtn(grandTotal);
    }
}

// --- RENDER ARTCLUSIVE VAULT PIECES ---
function renderVaultPieces() {
    if (!elements.vaultGrid) return;
    const bespokePieces = state.products.filter(p =>
        p.category === 'CUSTOM' ||
        p.category === 'HAND_PRINTED' ||
        p.category === 'HAND_PAINTED' ||
        (p.fullName && (p.fullName.toLowerCase().includes('hand-paint') || p.fullName.toLowerCase().includes('hand-print'))) ||
        (p.editorialTitle && p.editorialTitle.toLowerCase().includes('hand')) ||
        (p.description && (p.description.toLowerCase().includes('hand-painted') || p.description.toLowerCase().includes('hand-printed')))
    );
    const heritageVault = state.products.filter(p => ["saree-01", "saree-02", "jewel-02", "clothes-01"].includes(p.id));
    const combined = [...bespokePieces, ...heritageVault];
    const vaultItems = combined.filter((item, index, self) =>
        index === self.findIndex(t => t.id === item.id)
    );
    elements.vaultGrid.innerHTML = vaultItems.map(item => {
        const variant = (item.variants && item.variants[0]) || {};
        const price = Number(item.priceInr || 0).toLocaleString('en-IN');
        const isSoldOut = !isVariantAvailable(variant);
        const safeCanvas = safeHex(variant.canvasHex, '#2A2825');
        const safeImg = safeUrl(variant.imageUrl || item.imageUrl || '');
        const safeFullName = escapeHtml(item.fullName || '');
        const safeEditorial = escapeHtml(item.editorialTitle || '');
        const safeId = escapeHtml(item.id);
        return `
            <div class="vault-card ${isSoldOut ? 'vault-card-sold-out' : ''}">
                <div class="vault-card-img-wrap" data-bg="${safeCanvas}">
                    <span class="vault-tag">1-OF-1 EDITION</span>
                    ${isSoldOut ? `<span class="vault-sold-tag">OUT OF STOCK</span>` : ''}
                    <img src="${safeImg}" class="vault-card-img ${isSoldOut ? 'card-img-dimmed' : ''}" alt="${safeFullName}">
                </div>
                <div class="vault-card-info">
                    <div>
                        <h3 class="vault-card-title">${safeEditorial}</h3>
                        <p class="vault-card-sub">${safeFullName}</p>
                    </div>
                    <div class="vault-card-bottom">
                        <span class="vault-card-price">₹${price}</span>
                        <div class="vault-action-group">
                            ${!isSoldOut && getVariantStockCount(variant) >= 1 && getVariantStockCount(variant) <= 3 ? `<div class="vault-scarcity-pill">Only ${getVariantStockCount(variant)} in stock</div>` : ''}
                            <button class="vault-reserve-btn ${isSoldOut ? 'btn-sold-out' : ''}" data-reserve-id="${safeId}" ${isSoldOut ? 'disabled aria-disabled="true"' : ''}>
                                ${isSoldOut ? 'OUT OF STOCK' : 'RESERVE'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');
    applyDataBackgrounds(elements.vaultGrid);

    elements.vaultGrid.querySelectorAll('.vault-reserve-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (btn.disabled) return;
            const id = btn.dataset.reserveId;
            addToCart(id);
        });
    });

    elements.vaultGrid.querySelectorAll('.vault-card').forEach((card, idx) => {
        card.style.cursor = 'pointer';
        card.addEventListener('click', (e) => {
            if (e.target.closest('.vault-reserve-btn')) return;
            const item = vaultItems[idx];
            if (item) openArtClusiveSareeModal(item);
        });
    });
}

// --- ARTCLUSIVE BESPOKE SAREE DETAIL MODAL ---
let currentArtclusiveProduct = null;
// --- FULL EDITORIAL PRODUCT DETAIL PAGE (Matching Jetpack Compose ProductDetailScreen) ---
let currentEditorialProduct = null;
let currentEditorialVariantIdx = 0;

// --- REAL-TIME LIVE VIEWER PRESENCE (products/{productId}/viewers/{uid}) ---
let currentViewerHeartbeat = null;
let currentViewerUnsubscribe = null;
let currentViewerDocRef = null;

async function startViewerPresence(productId) {
    stopViewerPresence();
    if (!productId) return;
    try {
        await ensureAuthSession();
        const user = auth.currentUser;
        if (!user) return;
        const uid = user.uid;
        const viewerDoc = doc(db, 'products', productId, 'viewers', uid);
        currentViewerDocRef = viewerDoc;

        // Write presence on open
        await setDoc(viewerDoc, { uid: uid, lastActive: serverTimestamp() }, { merge: true });

        // Heartbeat every 45 seconds while viewing
        currentViewerHeartbeat = setInterval(async () => {
            try {
                if (currentViewerDocRef) {
                    await setDoc(currentViewerDocRef, { uid: uid, lastActive: serverTimestamp() }, { merge: true });
                }
            } catch (err) {
                console.warn('Presence heartbeat error:', err);
            }
        }, 45000);

        // Snapshot listener for active viewers in last 2 minutes
        const viewersCol = collection(db, 'products', productId, 'viewers');
        currentViewerUnsubscribe = onSnapshot(viewersCol, (snapshot) => {
            const now = Date.now();
            const twoMinAgo = now - 120000;
            let activeCount = 0;
            snapshot.forEach(docSnap => {
                const data = docSnap.data();
                if (!data.lastActive) {
                    activeCount++; // Pending local write or null timestamp counts as active
                } else {
                    const millis = data.lastActive.toMillis ? data.lastActive.toMillis() : (data.lastActive.seconds ? data.lastActive.seconds * 1000 : null);
                    if (!millis || millis >= twoMinAgo) {
                        activeCount++;
                    }
                }
            });
            updateViewerPillUI(activeCount);
        }, (err) => {
            console.warn('Viewers snapshot listener error:', err);
        });
    } catch (err) {
        console.warn('Failed to start viewer presence:', err);
    }
}

function updateViewerPillUI(count) {
    const pill = document.getElementById('editorialLiveViewersPill');
    const text = document.getElementById('editorialLiveViewersText');
    if (!pill || !text) return;
    if (count >= 2) {
        text.textContent = `${count} clients viewing this piece now`;
        pill.style.display = 'inline-flex';
    } else {
        pill.style.display = 'none';
    }
}

function stopViewerPresence() {
    try {
        if (currentViewerHeartbeat) {
            clearInterval(currentViewerHeartbeat);
            currentViewerHeartbeat = null;
        }
        if (currentViewerUnsubscribe) {
            currentViewerUnsubscribe();
            currentViewerUnsubscribe = null;
        }
        if (currentViewerDocRef) {
            const ref = currentViewerDocRef;
            currentViewerDocRef = null;
            if (typeof deleteDoc === 'function') {
                Promise.resolve(deleteDoc(ref)).catch(() => {});
            }
        }
        const pill = document.getElementById('editorialLiveViewersPill');
        if (pill) pill.style.display = 'none';
    } catch (e) {
        console.warn('Viewer presence cleanup skipped:', e);
    }
}

window.addEventListener('beforeunload', () => {
    stopViewerPresence();
});

function openEditorialPage(product, options = {}) {
    if (!product) return;
    currentEditorialProduct = product;
    currentEditorialVariantIdx = 0;
    const overlay = document.getElementById('editorialDetailPage');
    if (!overlay) return;

    updateEditorialPageContent();
    startViewerPresence(product.id);
    overlay.classList.remove('u-hidden');
    overlay.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    if (!options.fromHistory) {
        pushViewHash('product', `#product/${encodeURIComponent(product.id)}`, { productId: product.id }, Boolean(options.replace));
    }
}

function closeEditorialPage(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'product') {
        history.back();
        return;
    }
    stopViewerPresence();
    const overlay = document.getElementById('editorialDetailPage');
    if (overlay) {
        overlay.style.display = 'none';
        overlay.classList.add('u-hidden');
    }
    currentEditorialProduct = null;
    document.body.style.overflow = '';
}

function updateEditorialPageContent() {
    if (!currentEditorialProduct) return;
    const product = currentEditorialProduct;
    const variants = product.variants || [];
    const variant = variants[currentEditorialVariantIdx] || variants[0] || {};

    const navTitle = document.getElementById('editorialNavTitle');
    const heroBox = document.getElementById('editorialHeroBox');
    const heroImg = document.getElementById('editorialHeroImg');
    const heroBadge = document.getElementById('editorialHeroBadge');
    const spec = document.getElementById('editorialTopLeftSpec');
    const title = document.getElementById('editorialTitle');
    const sub = document.getElementById('editorialSub');
    const price = document.getElementById('editorialPrice');
    const trustBadge = document.getElementById('editorialTrustBadge');
    const desc = document.getElementById('editorialDesc');
    const care = document.getElementById('editorialCare');
    const swatches = document.getElementById('editorialSwatches');
    const dots = document.getElementById('editorialGalleryDots');
    const wishlistBtn = document.getElementById('editorialWishlistBtn');
    const cartBadge = document.getElementById('editorialCartBadge');

    if (navTitle) navTitle.textContent = product.fullName || product.editorialTitle || 'ARTPOURE EDITORIAL';
    if (heroBox) heroBox.style.backgroundColor = variant.canvasHex || '#2A1810';
    if (heroImg) {
        heroImg.src = variant.imageUrl || product.imageUrl || '';
        heroImg.alt = product.fullName || product.editorialTitle || '';
    }
    if (heroBadge) {
        heroBadge.textContent = product.category === 'CUSTOM' ? '1-OF-1 EDITION' : 'HANDCRAFTED EDITION';
    }
    if (spec) {
        spec.textContent = product.topLeftSpec || '100% PURE SILK';
        spec.style.display = product.topLeftSpec ? 'block' : 'none';
    }
    if (title) title.textContent = product.editorialTitle || '';
    if (sub) sub.textContent = product.fullName || '';
    if (price) price.textContent = `₹${Number(product.priceInr || 0).toLocaleString('en-IN')}`;

    // Scarcity Indicator
    const scarcityEl = document.getElementById('editorialScarcityIndicator');
    if (scarcityEl) {
        const stock = getVariantStockCount(variant);
        const isAvailable = isVariantAvailable(variant);
        if (!isAvailable || stock === 0) {
            scarcityEl.textContent = 'OUT OF STOCK';
            scarcityEl.className = 'editorial-scarcity-indicator out-of-stock';
            scarcityEl.style.display = 'inline-flex';
        } else if (stock === 1) {
            scarcityEl.textContent = product.category === 'CUSTOM' ? '1-of-1 Exclusive Piece' : 'Only 1 piece left';
            scarcityEl.className = 'editorial-scarcity-indicator low-stock';
            scarcityEl.style.display = 'inline-flex';
        } else if (stock >= 2 && stock <= 5) {
            scarcityEl.textContent = `Only ${stock} pieces left in stock`;
            scarcityEl.className = 'editorial-scarcity-indicator low-stock';
            scarcityEl.style.display = 'inline-flex';
        } else {
            scarcityEl.textContent = `${stock} pieces available`;
            scarcityEl.className = 'editorial-scarcity-indicator in-stock';
            scarcityEl.style.display = 'inline-flex';
        }
    }

    if (trustBadge) {
        trustBadge.textContent = product.trustBadgeText || 'Artisan Handcrafted';
    }
    if (desc) desc.textContent = product.description || product.details || 'Handcrafted masterweave with certified pure silk and authentic silver zari.';
    if (care) care.textContent = product.careInstructions || 'Dry Clean Only. Preserve in pure cotton or muslin wrap. Avoid direct sunlight.';

    if (wishlistBtn) {
        wishlistBtn.classList.toggle('wishlisted', state.wishlist.has(product.id));
    }
    if (cartBadge) {
        const totalCart = state.cart.reduce((sum, item) => sum + item.quantity, 0);
        cartBadge.textContent = totalCart;
        cartBadge.style.display = totalCart > 0 ? 'flex' : 'none';
    }

    // Consultation Action Button: Strictly visible ONLY on ArtClusive & Bespoke sarees
    const consultBtn = document.getElementById('editorialConsultBtn');
    if (consultBtn) {
        const isArtClusive = product.category === 'CUSTOM' ||
            product.category === 'HAND_PRINTED' ||
            product.category === 'HAND_PAINTED' ||
            (product.fullName && (product.fullName.toLowerCase().includes('hand-paint') || product.fullName.toLowerCase().includes('hand-print') || product.fullName.toLowerCase().includes('hand paint') || product.fullName.toLowerCase().includes('hand print') || product.fullName.toLowerCase().includes('bespoke'))) ||
            (product.editorialTitle && product.editorialTitle.toLowerCase().includes('bespoke')) ||
            (product.description && (product.description.toLowerCase().includes('hand-painted') || product.description.toLowerCase().includes('hand-printed') || product.description.toLowerCase().includes('hand painted') || product.description.toLowerCase().includes('hand printed') || product.description.toLowerCase().includes('bespoke atelier'))) ||
            (product.topLeftSpec && (product.topLeftSpec.toLowerCase().includes('haute') || product.topLeftSpec.toLowerCase().includes('bespoke')));
        consultBtn.style.display = isArtClusive ? 'flex' : 'none';
    }

    // Multi-angle variant gallery (supports both allImages and images arrays)
    const rawImages = (variant.allImages && variant.allImages.length > 0)
        ? variant.allImages
        : ((variant.images && variant.images.length > 0) ? variant.images : [variant.imageUrl || product.imageUrl]);
    const images = rawImages.filter(Boolean);
    window.__currentEditorialImages = images;
    window.__currentEditorialImageIdx = 0;

    const prevBtn = document.getElementById('editorialPrevBtn');
    const nextBtn = document.getElementById('editorialNextBtn');
    const counterEl = document.getElementById('editorialImgCounter');
    const hasMultiple = images.length > 1;

    const setEditorialImageIndex = (nextIdx) => {
        if (!images.length) return;
        const wrapped = ((nextIdx % images.length) + images.length) % images.length;
        window.__currentEditorialImageIdx = wrapped;
        if (heroImg) heroImg.src = images[wrapped] || '';
        if (dots) {
            dots.querySelectorAll('.editorial-dot').forEach((d, di) => d.classList.toggle('active', di === wrapped));
        }
        if (counterEl) {
            counterEl.textContent = `${String(wrapped + 1).padStart(2, '0')} / ${String(images.length).padStart(2, '0')}`;
        }
    };
    window.__setEditorialImageIndex = setEditorialImageIndex;

    if (prevBtn) {
        prevBtn.classList.toggle('u-hidden', !hasMultiple);
        prevBtn.onclick = (e) => {
            e.stopPropagation();
            setEditorialImageIndex((window.__currentEditorialImageIdx || 0) - 1);
        };
    }
    if (nextBtn) {
        nextBtn.classList.toggle('u-hidden', !hasMultiple);
        nextBtn.onclick = (e) => {
            e.stopPropagation();
            setEditorialImageIndex((window.__currentEditorialImageIdx || 0) + 1);
        };
    }
    if (counterEl) {
        counterEl.classList.toggle('u-hidden', !hasMultiple);
        counterEl.textContent = `01 / ${String(images.length).padStart(2, '0')}`;
    }

    if (heroImg) {
        window.__suppressEditorialImgClick = false;
        heroImg.onclick = () => {
            if (window.__suppressEditorialImgClick) {
                window.__suppressEditorialImgClick = false;
                return;
            }
            openImageLightbox(images, window.__currentEditorialImageIdx || 0, product.fullName || product.editorialTitle || 'Artpoure');
        };
        if (heroBox && !heroBox.dataset.gallerySwipeBound) {
            heroBox.dataset.gallerySwipeBound = 'true';
            let startX = 0;
            let startY = 0;
            let tracking = false;
            let wheelLocked = false;
            heroBox.addEventListener('touchstart', (e) => {
                if (!e.touches || e.touches.length !== 1) return;
                startX = e.touches[0].clientX;
                startY = e.touches[0].clientY;
                tracking = true;
            }, { passive: true });
            heroBox.addEventListener('touchend', (e) => {
                if (!tracking || !e.changedTouches || e.changedTouches.length !== 1) return;
                tracking = false;
                const dx = e.changedTouches[0].clientX - startX;
                const dy = e.changedTouches[0].clientY - startY;
                const imgs = window.__currentEditorialImages || [];
                if (imgs.length > 1 && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
                    window.__suppressEditorialImgClick = true;
                    const fn = window.__setEditorialImageIndex;
                    if (fn) fn((window.__currentEditorialImageIdx || 0) + (dx < 0 ? 1 : -1));
                }
            }, { passive: true });
            heroBox.addEventListener('wheel', (e) => {
                const imgs = window.__currentEditorialImages || [];
                if (imgs.length <= 1 || wheelLocked) return;
                if (Math.abs(e.deltaX) > 18 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
                    e.preventDefault();
                    wheelLocked = true;
                    const fn = window.__setEditorialImageIndex;
                    if (fn) fn((window.__currentEditorialImageIdx || 0) + (e.deltaX > 0 ? 1 : -1));
                    setTimeout(() => { wheelLocked = false; }, 260);
                }
            }, { passive: false });
        }
    }

    if (dots) {
        if (hasMultiple) {
            dots.innerHTML = images.map((_, i) => `<span class="editorial-dot ${i === 0 ? 'active' : ''}" data-idx="${i}" role="button" tabindex="0" aria-label="Image ${i + 1}"></span>`).join('');
            dots.style.display = 'flex';
            dots.querySelectorAll('.editorial-dot').forEach(dotEl => {
                const go = (e) => {
                    e.stopPropagation();
                    const idx = parseInt(dotEl.dataset.idx, 10) || 0;
                    setEditorialImageIndex(idx);
                };
                dotEl.addEventListener('click', go);
                dotEl.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        go(e);
                    }
                });
            });
        } else {
            dots.innerHTML = '';
            dots.style.display = 'none';
        }
    }

    // Color Swatches
    if (swatches) {
        if (variants.length > 1) {
            swatches.innerHTML = variants.map((v, idx) => `
                <div class="editorial-swatch-dot ${idx === currentEditorialVariantIdx ? 'active' : ''}" data-idx="${idx}" title="${escapeHtml(v.colorName || '')}">
                    <div class="editorial-swatch-inner" data-bg="${safeHex(v.swatchHex, '#1A1A1A')}"></div>
                </div>
            `).join('');
            applyDataBackgrounds(swatches);

            swatches.querySelectorAll('.editorial-swatch-dot').forEach(dot => {
                dot.addEventListener('click', (e) => {
                    e.stopPropagation();
                    currentEditorialVariantIdx = parseInt(dot.dataset.idx, 10);
                    updateEditorialPageContent();
                });
            });
            swatches.style.display = 'flex';
        } else {
            swatches.innerHTML = '';
            swatches.style.display = 'none';
        }
    }

    // 1-of-1 Stock / Claimed State: When selected variant has isAvailable === false, disable Add to Bag & Buy Now
    const isSoldOut = !isVariantAvailable(variant);
    if (heroBox) {
        if (isSoldOut) {
            heroBox.classList.add('media-dimmed');
            let soldBadge = document.getElementById('editorialHeroSoldBadge');
            if (!soldBadge) {
                soldBadge = document.createElement('div');
                soldBadge.id = 'editorialHeroSoldBadge';
                soldBadge.className = 'editorial-hero-sold-badge';
                soldBadge.textContent = 'OUT OF STOCK';
                heroBox.appendChild(soldBadge);
            }
            soldBadge.style.display = 'block';
        } else {
            heroBox.classList.remove('media-dimmed');
            const soldBadge = document.getElementById('editorialHeroSoldBadge');
            if (soldBadge) soldBadge.style.display = 'none';
        }
    }

    const addBagBtn = document.getElementById('editorialAddBagBtn');
    const buyNowBtn = document.getElementById('editorialBuyNowBtn');
    if (addBagBtn) {
        addBagBtn.disabled = isSoldOut;
        const span = addBagBtn.querySelector('span');
        if (span) {
            span.textContent = isSoldOut ? 'OUT OF STOCK' : 'ADD TO BAG';
        }
        const svg = addBagBtn.querySelector('svg');
        if (svg) svg.style.display = isSoldOut ? 'none' : 'inline-block';
        if (isSoldOut) {
            addBagBtn.classList.add('btn-sold-out');
        } else {
            addBagBtn.classList.remove('btn-sold-out');
        }
    }
    if (buyNowBtn) {
        buyNowBtn.disabled = isSoldOut;
        buyNowBtn.style.display = isSoldOut ? 'none' : 'flex';
        if (isSoldOut) {
            buyNowBtn.classList.add('btn-sold-out');
        } else {
            buyNowBtn.classList.remove('btn-sold-out');
        }
    }
}

// Setup Editorial Page Action Deck Events
function setupEditorialPageEvents() {
    const closeBtn = document.getElementById('closeEditorialBtn');
    if (closeBtn) closeBtn.addEventListener('click', () => closeEditorialPage());

    const cartBtn = document.getElementById('editorialCartBtn');
    if (cartBtn) {
        cartBtn.addEventListener('click', () => {
            closeEditorialPage(true);
            openCartDrawer();
        });
    }

    const wishlistBtn = document.getElementById('editorialWishlistBtn');
    if (wishlistBtn) {
        wishlistBtn.addEventListener('click', () => {
            if (!currentEditorialProduct) return;
            const id = currentEditorialProduct.id;
            if (state.wishlist.has(id)) {
                state.wishlist.delete(id);
                wishlistBtn.classList.remove('wishlisted');
            } else {
                state.wishlist.add(id);
                wishlistBtn.classList.add('wishlisted');
            }
            localStorage.setItem('artpoure_wishlist', JSON.stringify([...state.wishlist]));
            updateBadges();
            renderCatalog();
        });
    }

    // 1. Consultation Action Button
    const consultBtn = document.getElementById('editorialConsultBtn');
    if (consultBtn) {
        consultBtn.addEventListener('click', () => {
            const prodName = currentEditorialProduct ? currentEditorialProduct.fullName : '';
            closeEditorialPage(true);
            const weaveInput = document.getElementById('consultWeave');
            if (weaveInput && prodName) weaveInput.value = prodName;
            openConsultationModal({ replace: true });
        });
    }

    // 2. Add to Bag Button
    const addBagBtn = document.getElementById('editorialAddBagBtn');
    if (addBagBtn) {
        addBagBtn.addEventListener('click', () => {
            if (currentEditorialProduct) {
                const variants = currentEditorialProduct.variants || [];
                const variant = variants[currentEditorialVariantIdx] || variants[0] || {};
                if (!isVariantAvailable(variant)) return;
                addToCart(currentEditorialProduct.id);
                updateBadges();
            }
        });
    }

    // 3. Buy Now Button (Directly opens checkout)
    const buyNowBtn = document.getElementById('editorialBuyNowBtn');
    if (buyNowBtn) {
        buyNowBtn.addEventListener('click', () => {
            if (currentEditorialProduct) {
                const variants = currentEditorialProduct.variants || [];
                const variant = variants[currentEditorialVariantIdx] || variants[0] || {};
                if (!isVariantAvailable(variant)) return;
                addToCart(currentEditorialProduct.id);
                closeEditorialPage(true);
                openCheckoutScreen({ replace: true });
            }
        });
    }
}

// Backward compatibility helper
function openArtClusiveSareeModal(product) {
    openEditorialPage(product);
}

function closeArtClusiveSareeModal() {
    closeEditorialPage();
}

function setupArtClusiveModalEvents() {
    setupEditorialPageEvents();
}

function navigateToArtClusiveProduct(product, rect) {
    triggerStarburstTransition(rect, () => {
        showArtClusiveView(false);
        setTimeout(() => {
            openEditorialPage(product);
        }, 120);
    });
}

// --- STARBURST SUPERNOVA TRANSITION ENGINE (2000ms Firecracker Engine) ---
let isStarburstActive = false;

function triggerStarburstTransition(buttonRect, onPeak) {
    if (isStarburstActive) return;
    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canvas = elements.starburstCanvas;
    if (!canvas || prefersReducedMotion) {
        if (onPeak) onPeak();
        return;
    }

    isStarburstActive = true;
    canvas.classList.add('active');
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Safety cleanup in case background tab throttles requestAnimationFrame
    let peakFired = false;
    const safePeak = () => {
        if (peakFired) return;
        peakFired = true;
        if (onPeak) onPeak();
    };
    const cleanupTimer = setTimeout(() => {
        safePeak();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        canvas.classList.remove('active');
        isStarburstActive = false;
    }, 2600);

    const startX = buttonRect.left + buttonRect.width / 2;
    const startY = buttonRect.top + buttonRect.height / 2;
    const epicenterX = width / 2;
    const epicenterY = height * 0.42;

    const goldPalette = [
        '#FFFDF2', // Diamond Sparkle White-Gold
        '#FFF1A8', // Radiant Light Gold
        '#F7D974', // Imperial Gold
        '#D4AF37', // Pure Metallic 24k Gold
        '#E5C07B', // Royal Rajputana Gold
        '#B38F28'  // Deep Antique Amber Gold
    ];

    // 64 Staggered Launch Stars in a wide, spaced-out fan across 85% of screen width
    const launchStars = [];
    for (let i = 0; i < 64; i++) {
        const baseSpread = -0.42 + (i / 63) * 0.84;
        const fanSpread = Math.min(0.44, Math.max(-0.44, baseSpread + (Math.random() - 0.5) * 0.04));
        const outwardSign = fanSpread >= 0 ? 1 : -1;

        launchStars.push({
            ignitionDelay: Math.random() * 0.16,
            fanSpreadFraction: fanSpread,
            targetAltitudeFraction: 0.22 + Math.random() * 0.28,
            size: 10 + Math.random() * 18,
            rotationSpeed: (Math.random() - 0.5) * 9.42,
            baseRotation: Math.random() * Math.PI * 2,
            color: goldPalette[i % goldPalette.length],
            arcCurveX: outwardSign * (25 + Math.random() * 65)
        });
    }

    // 88 Radial Supernova Fireworks Sparks stratified across 3 depth tiers
    const burstSparks = [];
    for (let i = 0; i < 88; i++) {
        const angle = (i / 88) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
        let speedTier;
        if (i % 3 === 0) {
            speedTier = 220 + Math.random() * 180;
        } else if (i % 3 === 1) {
            speedTier = 420 + Math.random() * 220;
        } else {
            speedTier = 660 + Math.random() * 300;
        }

        burstSparks.push({
            angle: angle,
            speed: speedTier,
            gravity: 240 + Math.random() * 200,
            size: 6 + Math.random() * 13,
            rotationSpeed: (Math.random() - 0.5) * 12.56,
            baseRotation: Math.random() * Math.PI * 2,
            color: goldPalette[i % goldPalette.length],
            twinkleFrequency: 3 + Math.random() * 4
        });
    }

    const duration = 2000; // Expanded to 2000ms for slow-motion cinematic majesty
    const startTime = performance.now();

    function render(now) {
        const elapsed = now - startTime;
        const progress = Math.min(elapsed / duration, 1);
        ctx.clearRect(0, 0, width, height);

        // Theatrical Backdrop Dimming (Progressive Obsidian Night-Sky Curtain)
        let backdropDimAlpha = 0;
        if (progress < 0.28) {
            backdropDimAlpha = (progress / 0.28) * 0.82;
        } else if (progress < 0.52) {
            backdropDimAlpha = 0.82;
        } else {
            backdropDimAlpha = Math.max(0, (1 - (progress - 0.52) / 0.36) * 0.82);
        }
        if (backdropDimAlpha > 0.005) {
            ctx.fillStyle = `rgba(7, 6, 5, ${backdropDimAlpha})`;
            ctx.fillRect(0, 0, width, height);
        }

        // Detonation peak trigger at t = 0.425 (~850ms) to unveil ArtClusive page under veil
        if (progress >= 0.425) {
            safePeak();
        }

        // Phase 1: Spaced-Out Firecracker Fountain Ascent (progress 0.0 -> 0.52)
        if (progress < 0.52) {
            launchStars.forEach(star => {
                if (progress >= star.ignitionDelay) {
                    const rawT = Math.min(1, Math.max(0, (progress - star.ignitionDelay) / (0.44 - star.ignitionDelay)));
                    // Decelerating upward ascent (Ease-Out Quadratic)
                    const starT = 1 - (1 - rawT) * (1 - rawT);

                    let starAlpha = 1;
                    if (rawT < 0.15) {
                        starAlpha = rawT / 0.15;
                    } else if (rawT > 0.75) {
                        starAlpha = Math.max(0, 1 - (rawT - 0.75) / 0.25);
                    }

                    const targetX = width * (0.5 + star.fanSpreadFraction);
                    const targetY = height * star.targetAltitudeFraction;

                    const currentX = startX + (targetX - startX) * starT + Math.sin(starT * Math.PI) * star.arcCurveX;
                    const currentY = startY + (targetY - startY) * starT;

                    // Draw 2 glowing trail spark dots behind rocket star
                    if (rawT >= 0.1 && rawT <= 0.85 && starAlpha > 0.2) {
                        const trail1T = Math.max(0, starT - 0.05);
                        const trail2T = Math.max(0, starT - 0.10);

                        const trail1X = startX + (targetX - startX) * trail1T;
                        const trail1Y = startY + (targetY - startY) * trail1T;
                        ctx.fillStyle = star.color;
                        ctx.globalAlpha = starAlpha * 0.45;
                        ctx.beginPath();
                        ctx.arc(trail1X, trail1Y, star.size * 0.28, 0, Math.PI * 2);
                        ctx.fill();

                        const trail2X = startX + (targetX - startX) * trail2T;
                        const trail2Y = startY + (targetY - startY) * trail2T;
                        ctx.globalAlpha = starAlpha * 0.22;
                        ctx.beginPath();
                        ctx.arc(trail2X, trail2Y, star.size * 0.16, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.globalAlpha = 1.0;
                    }

                    const curSize = star.size * (0.85 + 0.45 * Math.sin(rawT * Math.PI));
                    const curRot = star.baseRotation + star.rotationSpeed * rawT;
                    draw4PointStar(ctx, currentX, currentY, curSize, curRot, star.color, starAlpha);
                }
            });
        }

        // Phase 2: Supernova Radial Starlight Veil & Shockwave (progress 0.38 -> 1.0)
        if (progress >= 0.38) {
            const burstProgress = Math.min(1, Math.max(0, (progress - 0.38) / 0.62));
            const maxRadius = Math.hypot(width, height) * 1.1;
            const curRadius = maxRadius * Math.sqrt(burstProgress);

            let veilAlpha = 0;
            if (burstProgress < 0.25) {
                veilAlpha = Math.min(burstProgress / 0.25, 0.94);
            } else {
                veilAlpha = Math.max(0, (1 - (burstProgress - 0.25) / 0.75) * 0.94);
            }

            if (veilAlpha > 0.01) {
                const grad = ctx.createRadialGradient(epicenterX, epicenterY, 0, epicenterX, epicenterY, curRadius);
                grad.addColorStop(0, `rgba(255, 253, 245, ${veilAlpha * 0.96})`);
                grad.addColorStop(0.25, `rgba(247, 217, 116, ${veilAlpha * 0.78})`);
                grad.addColorStop(0.55, `rgba(212, 175, 55, ${veilAlpha * 0.48})`);
                grad.addColorStop(0.85, `rgba(20, 19, 18, ${veilAlpha * 0.22})`);
                grad.addColorStop(1, 'rgba(0, 0, 0, 0)');

                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.arc(epicenterX, epicenterY, curRadius, 0, Math.PI * 2);
                ctx.fill();
            }

            // Phase 3: 88 Radial Fireworks Sparks with Gravity & Twinkle (progress 0.42 -> 0.98)
            if (progress >= 0.42) {
                const sparkFraction = Math.min(1, Math.max(0, (progress - 0.42) / 0.56));
                const baseSparkAlpha = Math.max(0, 1 - sparkFraction);

                if (baseSparkAlpha > 0.01) {
                    burstSparks.forEach(spark => {
                        const distance = spark.speed * sparkFraction;
                        const dropGravity = spark.gravity * sparkFraction * sparkFraction;
                        const px = epicenterX + Math.cos(spark.angle) * distance;
                        const py = epicenterY + Math.sin(spark.angle) * distance + dropGravity;

                        const shimmer = 0.7 + 0.3 * Math.sin(sparkFraction * spark.twinkleFrequency * Math.PI);
                        const sparkAlpha = Math.min(1, Math.max(0, baseSparkAlpha * shimmer));
                        const pSize = spark.size * (1 - sparkFraction * 0.35);
                        const pRot = spark.baseRotation + spark.rotationSpeed * sparkFraction;

                        draw4PointStar(ctx, px, py, pSize, pRot, spark.color, sparkAlpha);
                    });
                }
            }
        }

        if (progress < 1) {
            requestAnimationFrame(render);
        } else {
            clearTimeout(cleanupTimer);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            canvas.classList.remove('active');
            isStarburstActive = false;
        }
    }

    requestAnimationFrame(render);
}

function draw4PointStar(ctx, cx, cy, radius, rotation, color, alpha) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;

    const innerRadius = radius * 0.24;
    ctx.beginPath();
    ctx.moveTo(0, -radius);
    ctx.quadraticCurveTo(0, -innerRadius, innerRadius, 0);
    ctx.lineTo(radius, 0);
    ctx.quadraticCurveTo(innerRadius, 0, 0, innerRadius);
    ctx.lineTo(0, radius);
    ctx.quadraticCurveTo(0, innerRadius, -innerRadius, 0);
    ctx.lineTo(-radius, 0);
    ctx.quadraticCurveTo(-innerRadius, 0, 0, -innerRadius);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
}

// --- ORDER & CONSULTATION HISTORY CONTROLLER ---

function openHistoryModal(activeTab = 'appointments', options = {}) {
    if (!elements.historyOverlay) return;
    elements.historyOverlay.classList.add('open');
    switchHistoryTab(activeTab);
    renderAppointmentsList();
    renderOrdersList();
    if (!options.fromHistory) {
        pushViewHash('history', '#orders', { activeTab }, Boolean(options.replace));
    }
}

function closeHistoryModal(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'history') {
        history.back();
        return;
    }
    if (elements.historyOverlay) {
        elements.historyOverlay.classList.remove('open');
    }
}

function switchHistoryTab(tab) {
    if (tab === 'appointments') {
        if (elements.tabAppointmentsBtn) elements.tabAppointmentsBtn.classList.add('active');
        if (elements.tabOrdersBtn) elements.tabOrdersBtn.classList.remove('active');
        if (elements.tabAppointmentsContent) {
            elements.tabAppointmentsContent.classList.remove('u-hidden');
            elements.tabAppointmentsContent.style.display = 'block';
        }
        if (elements.tabOrdersContent) {
            elements.tabOrdersContent.style.display = 'none';
            elements.tabOrdersContent.classList.add('u-hidden');
        }
    } else {
        if (elements.tabAppointmentsBtn) elements.tabAppointmentsBtn.classList.remove('active');
        if (elements.tabOrdersBtn) elements.tabOrdersBtn.classList.add('active');
        if (elements.tabAppointmentsContent) {
            elements.tabAppointmentsContent.style.display = 'none';
            elements.tabAppointmentsContent.classList.add('u-hidden');
        }
        if (elements.tabOrdersContent) {
            elements.tabOrdersContent.classList.remove('u-hidden');
            elements.tabOrdersContent.style.display = 'block';
        }
    }
}

function renderAppointmentsList() {
    const list = document.getElementById('appointmentsList');
    if (!list) return;

    if (!state.appointments || state.appointments.length === 0) {
        list.innerHTML = `
            <div class="history-empty">
                <div class="history-empty-icon">📅</div>
                <h4>No Styling Calls Booked</h4>
                <p>Book a 1-on-1 video call with our artists to view your scheduled sessions here.</p>
            </div>
        `;
        return;
    }

    list.innerHTML = state.appointments.map(apt => {
        const isCancelled = apt.status === 'CANCELLED';
        const formattedDate = apt.preferredDate || 'Date Not Specified';
        const safeAptId = escapeHtml(apt.id);
        return `
            <div class="history-card">
                <div class="history-card-top">
                    <span class="history-id">${safeAptId}</span>
                    <span class="status-badge ${isCancelled ? 'cancelled' : 'confirmed'}">
                        ${escapeHtml(apt.status)}
                    </span>
                </div>
                <div class="history-card-date">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                    <span>Consultation Date: <strong>${escapeHtml(formattedDate)}</strong></span>
                </div>
                <div class="history-card-detail">
                    <div><strong>Client:</strong> ${escapeHtml(apt.clientName)} (${escapeHtml(apt.clientPhone)})</div>
                    ${apt.preferredWeave ? `<div><strong>Preferred Weave:</strong> ${escapeHtml(apt.preferredWeave)}</div>` : ''}
                </div>
                <div class="history-card-actions">
                    <button class="cancel-apt-btn" ${isCancelled ? 'disabled' : ''} data-apt-id="${safeAptId}">
                        ${isCancelled ? 'CANCELLED' : 'CANCEL APPOINTMENT'}
                    </button>
                </div>
            </div>
        `;
    }).join('');

    list.querySelectorAll('.cancel-apt-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!btn.disabled && btn.dataset.aptId) {
                window.cancelConsultation(btn.dataset.aptId);
            }
        });
    });
}

window.cancelConsultation = async function(aptId) {
    if (!confirm(`Are you sure you want to cancel appointment ${aptId}?`)) return;
    const apt = state.appointments.find(a => a.id === aptId);
    if (apt) {
        apt.status = 'CANCELLED';
        localStorage.setItem('artpoure_appointments', JSON.stringify(state.appointments));
        try {
            await setDoc(doc(db, "appointments", aptId), { status: 'CANCELLED' }, { merge: true });
        } catch (e) {
            console.warn("Firestore cancel appointment fallback:", e);
        }
        renderAppointmentsList();
    }
};

function renderOrdersList() {
    const list = document.getElementById('ordersList');
    if (!list) return;

    if (!state.orders || state.orders.length === 0) {
        list.innerHTML = `
            <div class="history-empty">
                <div class="history-empty-icon">🛍️</div>
                <h4>No Orders Placed Yet</h4>
                <p>Explore our curated collection and place your first order.</p>
            </div>
        `;
        return;
    }

    list.innerHTML = state.orders.map(order => {
        const formattedDate = order.createdAt ? new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Recent';
        const itemsSummary = (order.items || []).map(i => `${Number(i.quantity || 1)}x ${i.title || ''} (${i.variant || 'Standard'})`).join(', ');
        const total = order.pricing ? (order.pricing.grandTotal || order.pricing.grandTotalInr) : (order.grandTotal || 0);
        const isPartialCod = order.paymentMethod === 'PARTIAL_COD' || order.paymentStatus === 'PARTIAL_PAID';
        const isCod = isPartialCod || (order.paymentMethod && order.paymentMethod.includes('COD'));
        const balanceDue = order.balanceDueOnDeliveryInr !== undefined ? order.balanceDueOnDeliveryInr : (order.pricing && (order.pricing.balanceDueOnDeliveryInr !== undefined ? order.pricing.balanceDueOnDeliveryInr : order.pricing.codBalanceInr));
        const advancePaid = order.advancePaidInr !== undefined ? order.advancePaidInr : (order.pricing && order.pricing.codAdvanceInr);

        const methodBadge = isPartialCod ? `PARTIAL ADVANCE PAID (₹${advancePaid || 299})` : (order.paymentMethod || 'UPI');

        return `
            <div class="history-card">
                <div class="history-card-top">
                    <span class="history-id">${escapeHtml(order.orderId)}</span>
                    <span class="status-badge ${isPartialCod ? 'confirmed' : 'confirmed'}">${escapeHtml(order.status || 'CONFIRMED')}</span>
                </div>
                <div class="history-card-date">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                    <span>${escapeHtml(formattedDate)} • <strong>₹${Number(total).toLocaleString('en-IN')}</strong> • <span class="order-method-badge ${isPartialCod ? 'partial' : ''}">${escapeHtml(methodBadge)}</span></span>
                </div>
                <div class="history-card-detail">
                    <div><strong>Items:</strong> ${escapeHtml(itemsSummary)}</div>
                    ${isCod && balanceDue ? `<div class="order-history-balance">Balance Due on Delivery: ₹${Number(balanceDue).toLocaleString('en-IN')}</div>` : ''}
                    ${order.shippingAddress ? `<div><strong>Shipped to:</strong> ${escapeHtml(order.shippingAddress.receiverName)}, ${escapeHtml(order.shippingAddress.city)} - ${escapeHtml(order.shippingAddress.pinCode)}</div>` : ''}
                </div>
            </div>
        `;
    }).join('');
}

// --- DELIVERY LOCATION & SAVED ADDRESSES ENGINE (1:1 with Android SavedAddressesSheet.kt) ---

function updateCurrentAddressDisplay() {
    if (!elements.currentAddress) return;
    const addr = state.deliveryAddress;
    if (!addr) {
        elements.currentAddress.textContent = "289, Horamavu, Bengaluru";
        return;
    }
    const shortText = addr.fullDisplay || `${addr.area || addr.street || ''}, ${addr.city || 'Bengaluru'}`;
    elements.currentAddress.textContent = shortText;
    elements.currentAddress.title = shortText;
}

function openAddressModal(options = {}) {
    if (!elements.addressModalOverlay) return;
    renderSavedAddressesList();
    updateGpsIndicator();
    if (elements.newAddressForm) elements.newAddressForm.style.display = 'none';
    if (elements.toggleAddAddressBtn) elements.toggleAddAddressBtn.textContent = '+ ADD NEW';
    elements.addressModalOverlay.classList.add('open');
    if (!options.fromHistory) {
        pushViewHash('addresses', '#addresses', {}, Boolean(options.replace));
    }
}

function closeAddressModal(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'addresses') {
        history.back();
        return;
    }
    if (!elements.addressModalOverlay) return;
    elements.addressModalOverlay.classList.remove('open');
}

function updateGpsIndicator() {
    const isGps = state.deliveryAddress && state.deliveryAddress.isGps;
    if (elements.gpsActiveBadge) elements.gpsActiveBadge.style.display = isGps ? 'inline-block' : 'none';
    if (elements.gpsIconBubble) {
        if (isGps) elements.gpsIconBubble.classList.add('active');
        else elements.gpsIconBubble.classList.remove('active');
    }
    if (elements.gpsStatusText) {
        elements.gpsStatusText.textContent = isGps
            ? `Active: ${state.deliveryAddress.fullDisplay}`
            : 'Detect live geolocation using device GPS';
    }
}

function selectDeliveryAddress(addr) {
    state.deliveryAddress = addr;
    localStorage.setItem('artpoure_delivery_address', JSON.stringify(addr));
    updateCurrentAddressDisplay();
    updateGpsIndicator();

    // Sync cleanly to checkout inputs even if fields already had prior values
    if (elements.checkoutHouseFlat) elements.checkoutHouseFlat.value = addr.houseFlat || '';
    if (elements.checkoutFloor) elements.checkoutFloor.value = addr.floor || '';
    if (elements.checkoutStreet) elements.checkoutStreet.value = addr.street || '';
    if (elements.checkoutArea) elements.checkoutArea.value = addr.area || '';
    if (elements.checkoutCity) elements.checkoutCity.value = addr.city || '';
    if (elements.checkoutPinCode) elements.checkoutPinCode.value = addr.pinCode || '';
    clearCheckoutValidationErrors();

    renderSavedAddressesList();
    setTimeout(() => {
        closeAddressModal();
    }, 250);
}

function renderSavedAddressesList() {
    if (!elements.savedAddressesList) return;
    const currentId = state.deliveryAddress ? (state.deliveryAddress.id || state.deliveryAddress.fullDisplay) : null;

    elements.savedAddressesList.innerHTML = state.savedAddresses.map(addr => {
        const isSelected = (!state.deliveryAddress?.isGps) && (addr.id === currentId || addr.fullDisplay === state.deliveryAddress?.fullDisplay);
        return `
            <div class="saved-address-card ${isSelected ? 'selected' : ''}" data-addr-id="${escapeHtml(addr.id)}">
                <div class="saved-addr-left">
                    <div class="saved-addr-top">
                        <span class="saved-addr-label">${escapeHtml((addr.label || 'ADDRESS').toUpperCase())}</span>
                        ${isSelected ? '<span class="saved-addr-tag-active">ACTIVE POINT</span>' : ''}
                    </div>
                    <div class="saved-addr-text">${escapeHtml(addr.fullDisplay)}</div>
                    <div class="saved-addr-sub">${escapeHtml(addr.city)} • Pincode: ${escapeHtml(addr.pinCode)}</div>
                </div>
                <div class="saved-addr-radio"></div>
            </div>
        `;
    }).join('');

    elements.savedAddressesList.querySelectorAll('.saved-address-card').forEach(card => {
        card.addEventListener('click', () => {
            const addrId = card.getAttribute('data-addr-id');
            const found = state.savedAddresses.find(a => a.id === addrId);
            if (found) {
                selectDeliveryAddress({ ...found, isGps: false });
            }
        });
    });
}

function saveNewCustomAddress() {
    const label = ((elements.newAddrLabel?.value.trim()) || 'Studio').slice(0, 30);
    const house = (elements.newAddrHouse?.value.trim() || '').slice(0, 80);
    const street = (elements.newAddrStreet?.value.trim() || '').slice(0, 120);
    const area = (elements.newAddrArea?.value.trim() || '').slice(0, 80);
    const city = ((elements.newAddrCity?.value.trim()) || 'Bengaluru').slice(0, 60);
    const pin = (elements.newAddrPin?.value.trim() || '').replace(/\D/g, '');

    if (!house || !street || !area || !/^\d{6}$/.test(pin)) {
        alert("Please complete House/Flat, Street, Area and a valid 6-digit Pincode.");
        return;
    }

    const newId = `addr_custom_${Date.now()}`;
    const fullDisplay = `${house}, ${street}, ${area}, ${city} - ${pin}`;
    const newAddr = {
        id: newId,
        label,
        houseFlat: house,
        street,
        area,
        city,
        pinCode: pin,
        fullDisplay,
        isGps: false
    };

    state.savedAddresses.push(newAddr);
    localStorage.setItem('artpoure_saved_address_list', JSON.stringify(state.savedAddresses));
    selectDeliveryAddress(newAddr);
}

function useCurrentLocation() {
    if (!navigator.geolocation) {
        alert("Geolocation is not supported by your browser. Please choose from saved addresses or Select on Map.");
        return;
    }

    if (elements.gpsStatusText) elements.gpsStatusText.textContent = "Acquiring live GPS satellite coordinates...";
    if (elements.gpsIconBubble) elements.gpsIconBubble.classList.add('active');

    navigator.geolocation.getCurrentPosition(
        async (position) => {
            const lat = position.coords.latitude;
            const lng = position.coords.longitude;
            try {
                const parsed = await reverseGeocodeNominatim(lat, lng);
                const liveAddr = {
                    id: 'addr_gps_live',
                    label: 'Live GPS',
                    houseFlat: parsed.houseFlat,
                    street: parsed.street,
                    area: parsed.area,
                    city: parsed.city,
                    pinCode: parsed.pinCode,
                    fullDisplay: `${parsed.area || parsed.street}, ${parsed.city}${parsed.pinCode ? ' - ' + parsed.pinCode : ''}`,
                    isGps: true,
                    latitude: lat,
                    longitude: lng
                };
                selectDeliveryAddress(liveAddr);
                return;
            } catch (err) {
                console.warn("Reverse geocode network fallback:", err);
            }

            // Fallback coordinate representation
            const fallbackGpsAddr = {
                id: 'addr_gps_live',
                label: 'Current Location',
                houseFlat: 'Live Coordinate',
                street: `Lat: ${lat.toFixed(4)}, Lng: ${lng.toFixed(4)}`,
                area: 'Bengaluru Urban',
                city: 'Bengaluru',
                pinCode: '560001',
                fullDisplay: `Bengaluru (${lat.toFixed(2)}°N, ${lng.toFixed(2)}°E)`,
                isGps: true,
                latitude: lat,
                longitude: lng
            };
            selectDeliveryAddress(fallbackGpsAddr);
        },
        (error) => {
            console.warn("Geolocation error:", error);
            if (elements.gpsStatusText) {
                elements.gpsStatusText.textContent = "Location permission denied. Try Select on Map or pick a saved address.";
            }
            if (elements.gpsIconBubble) elements.gpsIconBubble.classList.remove('active');
            setTimeout(() => {
                if (elements.gpsStatusText) elements.gpsStatusText.textContent = "Detect live geolocation using device GPS";
            }, 3500);
        },
        { timeout: 10000, enableHighAccuracy: true }
    );
}

// --- INTERACTIVE "SELECT ON MAP" ENGINE (1:1 with Android AddressMapPicker.kt) ---
const mapPickerState = {
    map: null,
    userCoords: null,
    currentCoords: { lat: 12.9352, lng: 77.6245 },
    resolved: null,
    searchDebounce: null,
    geocodeSeq: 0,
    isMoving: false
};

function haversineKm(lat1, lon1, lat2, lon2) {
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function reverseGeocodeNominatim(lat, lng) {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const addr = data.address || {};

    const houseFlat = addr.house_number || addr.building || addr.amenity || addr.shop || '';
    const street = addr.road || addr.pedestrian || addr.residential || addr.suburb || '';
    const area = addr.suburb || addr.neighbourhood || addr.quarter || addr.city_district || addr.town || addr.village || '';
    const city = addr.city || addr.town || addr.state_district || addr.county || addr.state || 'Bengaluru';
    const rawPin = String(addr.postcode || '').replace(/\D/g, '');
    const pinCode = rawPin.length === 6 ? rawPin : '';

    const primaryTitle = [street, area].filter(Boolean).slice(0, 2).join(', ') || area || city || 'Pinned Location';
    const fullAddress = data.display_name || [houseFlat, street, area, city, pinCode].filter(Boolean).join(', ');
    const shortDisplay = [area || street || primaryTitle, city].filter(Boolean).join(', ') + (pinCode ? ` - ${pinCode}` : '');

    return {
        primaryTitle,
        fullAddress,
        shortDisplay,
        houseFlat,
        street: street || area || primaryTitle,
        area: area || street || city,
        city,
        pinCode,
        latitude: lat,
        longitude: lng
    };
}

function updateMapDistanceBanner(lat, lng) {
    if (!elements.mapDistanceAlert) return;
    if (!mapPickerState.userCoords) {
        elements.mapDistanceAlert.style.display = 'none';
        return;
    }
    const km = haversineKm(mapPickerState.userCoords.lat, mapPickerState.userCoords.lng, lat, lng);
    if (km > 2) {
        elements.mapDistanceAlert.textContent = `This is ${km.toFixed(1)} km away from your current location`;
        elements.mapDistanceAlert.style.display = 'block';
    } else {
        elements.mapDistanceAlert.style.display = 'none';
    }
}

async function handleMapSettle(lat, lng) {
    mapPickerState.currentCoords = { lat, lng };
    updateMapDistanceBanner(lat, lng);
    const seq = ++mapPickerState.geocodeSeq;

    if (elements.mapResolvedTitle) elements.mapResolvedTitle.textContent = 'Locating area...';
    if (elements.mapResolvedSubtitle) elements.mapResolvedSubtitle.textContent = `Fetching address for ${lat.toFixed(4)}, ${lng.toFixed(4)}`;

    try {
        const parsed = await reverseGeocodeNominatim(lat, lng);
        if (seq !== mapPickerState.geocodeSeq) return;
        mapPickerState.resolved = parsed;
        if (elements.mapResolvedTitle) elements.mapResolvedTitle.textContent = parsed.primaryTitle;
        if (elements.mapResolvedSubtitle) elements.mapResolvedSubtitle.textContent = parsed.fullAddress;
    } catch (err) {
        if (seq !== mapPickerState.geocodeSeq) return;
        console.warn("Map reverse geocode fallback:", err);
        mapPickerState.resolved = {
            primaryTitle: 'Pinned Location',
            fullAddress: `Near ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
            shortDisplay: `${lat.toFixed(3)}°N, ${lng.toFixed(3)}°E`,
            houseFlat: '',
            street: `Coordinate ${lat.toFixed(4)}, ${lng.toFixed(4)}`,
            area: '',
            city: state.deliveryAddress?.city || 'Bengaluru',
            pinCode: state.deliveryAddress?.pinCode || '',
            latitude: lat,
            longitude: lng
        };
        if (elements.mapResolvedTitle) elements.mapResolvedTitle.textContent = 'Pinned Location';
        if (elements.mapResolvedSubtitle) elements.mapResolvedSubtitle.textContent = mapPickerState.resolved.fullAddress;
    }
}

function initLeafletMapIfNeeded(lat, lng) {
    if (!elements.leafletMapContainer) return;
    if (!window.L) {
        if (elements.mapResolvedTitle) elements.mapResolvedTitle.textContent = 'Map SDK Unavailable';
        if (elements.mapResolvedSubtitle) elements.mapResolvedSubtitle.textContent = 'Use the search bar above to find and confirm your area.';
        return;
    }

    if (!mapPickerState.map) {
        mapPickerState.map = window.L.map(elements.leafletMapContainer, {
            center: [lat, lng],
            zoom: 16,
            zoomControl: false,
            attributionControl: true
        });

        window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; OpenStreetMap'
        }).addTo(mapPickerState.map);

        mapPickerState.map.on('movestart', () => {
            mapPickerState.isMoving = true;
            elements.editorialMapPin?.classList.add('pin-moving');
            if (elements.mapResolvedTitle) elements.mapResolvedTitle.textContent = 'Repositioning...';
            if (elements.mapResolvedSubtitle) elements.mapResolvedSubtitle.textContent = 'Release to confirm exact delivery address';
        });

        mapPickerState.map.on('moveend', () => {
            mapPickerState.isMoving = false;
            elements.editorialMapPin?.classList.remove('pin-moving');
            const center = mapPickerState.map.getCenter();
            handleMapSettle(center.lat, center.lng);
        });
    } else {
        mapPickerState.map.setView([lat, lng], 16, { animate: false });
    }

    setTimeout(() => {
        mapPickerState.map?.invalidateSize();
    }, 120);
}

export function openMapPicker(options = {}) {
    if (!elements.mapPickerOverlay) return;
    const savedLat = Number(state.deliveryAddress?.latitude);
    const savedLng = Number(state.deliveryAddress?.longitude);
    const startLat = Number.isFinite(savedLat) && savedLat !== 0 ? savedLat : 12.9352;
    const startLng = Number.isFinite(savedLng) && savedLng !== 0 ? savedLng : 77.6245;

    elements.mapPickerOverlay.classList.add('open');
    elements.mapPickerOverlay.setAttribute('aria-hidden', 'false');
    if (elements.mapSuggestionsList) elements.mapSuggestionsList.style.display = 'none';
    if (!options.fromHistory) {
        pushViewHash('map', '#map', {}, Boolean(options.replace));
    }

    initLeafletMapIfNeeded(startLat, startLng);
    handleMapSettle(startLat, startLng);

    if (navigator.geolocation && !mapPickerState.userCoords) {
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                mapPickerState.userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                updateMapDistanceBanner(mapPickerState.currentCoords.lat, mapPickerState.currentCoords.lng);
            },
            () => {},
            { timeout: 6000, maximumAge: 60000 }
        );
    }
}

export function closeMapPicker(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'map') {
        history.back();
        return;
    }
    if (!elements.mapPickerOverlay) return;
    elements.mapPickerOverlay.classList.remove('open');
    elements.mapPickerOverlay.setAttribute('aria-hidden', 'true');
    if (elements.mapSuggestionsList) elements.mapSuggestionsList.style.display = 'none';
}

window.openMapPicker = openMapPicker;
window.closeMapPicker = closeMapPicker;

async function searchMapSuggestions(queryText) {
    const encoded = encodeURIComponent(queryText);

    // 1. Photon geocoder (fast, CORS-friendly autocomplete on OpenStreetMap data)
    try {
        const photonRes = await fetch(`https://photon.komoot.io/api/?q=${encoded}&limit=5`);
        if (photonRes.ok) {
            const data = await photonRes.json();
            const features = Array.isArray(data?.features) ? data.features : [];
            const mapped = features
                .map(f => {
                    const p = f.properties || {};
                    const coords = f.geometry?.coordinates || [];
                    const lng = Number(coords[0]);
                    const lat = Number(coords[1]);
                    const title = p.name || p.street || p.locality || p.city || queryText;
                    const subtitle = [p.street, p.district || p.locality, p.city, p.state, p.postcode, p.country]
                        .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
                        .join(', ');
                    return { title, subtitle: subtitle || title, lat, lng };
                })
                .filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lng));
            if (mapped.length > 0) return mapped;
        }
    } catch (err) {
        console.warn("Photon search fallback to Nominatim:", err);
    }

    // 2. OpenStreetMap Nominatim Fallback
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encoded}&addressdetails=1&limit=5`);
    if (!res.ok) return [];
    const items = await res.json();
    if (!Array.isArray(items)) return [];
    return items
        .map(item => ({
            title: item.name || (item.display_name || '').split(',')[0] || queryText,
            subtitle: item.display_name || '',
            lat: parseFloat(item.lat),
            lng: parseFloat(item.lon)
        }))
        .filter(item => Number.isFinite(item.lat) && Number.isFinite(item.lng));
}

function renderMapSuggestions(items) {
    const listEl = elements.mapSuggestionsList;
    if (!listEl) return;
    if (!items || items.length === 0) {
        listEl.style.display = 'none';
        listEl.innerHTML = '';
        return;
    }

    listEl.innerHTML = items.map((item, idx) => `
        <div class="map-suggestion-item" data-idx="${idx}">
            <svg class="map-suggestion-pin" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>
            <div>
                <div class="map-suggestion-title">${escapeHtml(item.title)}</div>
                <div class="map-suggestion-sub">${escapeHtml(item.subtitle)}</div>
            </div>
        </div>
    `).join('');
    listEl.style.display = 'block';

    listEl.querySelectorAll('.map-suggestion-item').forEach(row => {
        row.addEventListener('click', () => {
            const idx = Number(row.getAttribute('data-idx'));
            const chosen = items[idx];
            if (!chosen) return;
            if (elements.mapSearchInput) elements.mapSearchInput.value = chosen.title;
            listEl.style.display = 'none';
            if (mapPickerState.map) {
                mapPickerState.map.flyTo([chosen.lat, chosen.lng], 16.5, { duration: 0.65 });
            } else {
                handleMapSettle(chosen.lat, chosen.lng);
            }
        });
    });
}

function setupMapPickerListeners() {
    elements.closeMapPickerBtn?.addEventListener('click', closeMapPicker);

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && elements.mapPickerOverlay?.classList.contains('open')) {
            closeMapPicker();
        }
    });

    elements.mapSearchInput?.addEventListener('input', (e) => {
        const val = (e.target.value || '').trim();
        if (elements.mapSearchClearBtn) {
            elements.mapSearchClearBtn.style.display = val ? 'inline-block' : 'none';
        }
        clearTimeout(mapPickerState.searchDebounce);
        if (val.length < 2) {
            renderMapSuggestions([]);
            if (elements.mapSearchSpinner) elements.mapSearchSpinner.style.display = 'none';
            return;
        }
        mapPickerState.searchDebounce = setTimeout(async () => {
            if (elements.mapSearchSpinner) elements.mapSearchSpinner.style.display = 'inline-block';
            try {
                const items = await searchMapSuggestions(val);
                renderMapSuggestions(items);
            } catch (err) {
                console.warn("Map suggestion search error:", err);
                renderMapSuggestions([]);
            } finally {
                if (elements.mapSearchSpinner) elements.mapSearchSpinner.style.display = 'none';
            }
        }, 320);
    });

    elements.mapSearchInput?.addEventListener('keydown', async (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const val = (elements.mapSearchInput.value || '').trim();
            if (!val) return;
            try {
                const items = await searchMapSuggestions(val);
                if (items.length > 0) {
                    renderMapSuggestions([]);
                    if (mapPickerState.map) {
                        mapPickerState.map.flyTo([items[0].lat, items[0].lng], 16.5, { duration: 0.65 });
                    } else {
                        handleMapSettle(items[0].lat, items[0].lng);
                    }
                }
            } catch (err) {
                console.warn("Map direct search error:", err);
            }
        }
    });

    elements.mapSearchClearBtn?.addEventListener('click', () => {
        if (elements.mapSearchInput) elements.mapSearchInput.value = '';
        elements.mapSearchClearBtn.style.display = 'none';
        renderMapSuggestions([]);
    });

    elements.mapCurrentLocBtn?.addEventListener('click', () => {
        if (!navigator.geolocation) {
            alert("Geolocation is not supported by your browser.");
            return;
        }
        const btn = elements.mapCurrentLocBtn;
        const labelSpan = btn.querySelector('span');
        if (labelSpan) labelSpan.textContent = 'Locating...';
        navigator.geolocation.getCurrentPosition(
            (pos) => {
                const { latitude: lat, longitude: lng } = pos.coords;
                mapPickerState.userCoords = { lat, lng };
                if (mapPickerState.map) {
                    mapPickerState.map.flyTo([lat, lng], 16.5, { duration: 0.7 });
                } else {
                    handleMapSettle(lat, lng);
                }
                if (labelSpan) labelSpan.textContent = 'Current location';
            },
            () => {
                if (labelSpan) labelSpan.textContent = 'Current location';
                alert("Location permission denied or unavailable. Drag the map or search your area.");
            },
            { timeout: 9000, enableHighAccuracy: true }
        );
    });

    elements.confirmMapLocationBtn?.addEventListener('click', async () => {
        const btn = elements.confirmMapLocationBtn;
        btn.disabled = true;
        btn.textContent = 'CONFIRMING...';
        try {
            const { lat, lng } = mapPickerState.currentCoords;
            let resolved = mapPickerState.resolved;
            if (!resolved || Math.abs(resolved.latitude - lat) > 0.0005 || Math.abs(resolved.longitude - lng) > 0.0005) {
                resolved = await reverseGeocodeNominatim(lat, lng).catch(() => resolved);
            }

            const pinnedAddr = {
                id: 'addr_map_pinned',
                label: 'Pinned Location',
                houseFlat: resolved?.houseFlat || '',
                floor: '',
                street: resolved?.street || `Lat: ${lat.toFixed(4)}, Lng: ${lng.toFixed(4)}`,
                area: resolved?.area || resolved?.primaryTitle || 'Pinned Area',
                city: resolved?.city || 'Bengaluru',
                pinCode: resolved?.pinCode || '',
                fullDisplay: resolved?.shortDisplay || resolved?.fullAddress || `Pinned (${lat.toFixed(3)}, ${lng.toFixed(3)})`,
                isGps: false,
                isMapPinned: true,
                latitude: lat,
                longitude: lng
            };

            selectDeliveryAddress(pinnedAddr);
            closeMapPicker();
        } finally {
            btn.disabled = false;
            btn.textContent = 'CONFIRM & PROCEED';
        }
    });
}

/**
 * Helper to generate verified Razorpay bespoke payment link for custom commissions outside cart
 */
export function generateBespokePaymentLink(amount) {
    const validAmount = Math.max(1, Math.round(Number(amount) || 5000));
    return `https://razorpay.me/@shibmalyaananya/${validAmount}`;
}
window.generateBespokePaymentLink = generateBespokePaymentLink;

// Global delegated click handler for profile modal triggers
document.addEventListener('click', (e) => {
    if (e.target.closest('#profileHeaderBtn')) {
        e.preventDefault();
        e.stopPropagation();
        openProfileModal();
    } else if (e.target.closest('#closeProfileBtn') || e.target.id === 'profileModalOverlay') {
        closeProfileModal();
    }
});

// --- FULLSCREEN SWIPEABLE & ZOOMABLE PRODUCT IMAGE LIGHTBOX ---
let lightboxState = {
    images: [],
    index: 0,
    title: '',
    bound: false,
    startX: 0,
    deltaX: 0,
    dragging: false,
    scale: 1,
    tx: 0,
    ty: 0,
    pinchStartDist: 0,
    pinchStartScale: 1,
    panStartX: 0,
    panStartY: 0,
    baseTx: 0,
    baseTy: 0,
    lastTapMs: 0,
    isPinching: false
};

function getActiveLightboxImg() {
    const slides = document.querySelectorAll('#lightboxTrack .lightbox-slide img');
    return slides[lightboxState.index] || null;
}

function applyLightboxZoom(smooth = false) {
    const img = getActiveLightboxImg();
    if (!img) return;
    img.style.transition = smooth ? 'transform 0.22s ease' : 'none';
    img.style.transform = `translate(${lightboxState.tx}px, ${lightboxState.ty}px) scale(${lightboxState.scale})`;
}

function clampLightboxPan() {
    const viewport = document.getElementById('lightboxViewport');
    if (!viewport || lightboxState.scale <= 1.05) {
        lightboxState.tx = 0;
        lightboxState.ty = 0;
        return;
    }
    const maxX = (viewport.clientWidth * (lightboxState.scale - 1)) / 2;
    const maxY = (viewport.clientHeight * (lightboxState.scale - 1)) / 2;
    lightboxState.tx = Math.max(-maxX, Math.min(maxX, lightboxState.tx));
    lightboxState.ty = Math.max(-maxY, Math.min(maxY, lightboxState.ty));
}

function resetLightboxZoom(smooth = false) {
    document.querySelectorAll('#lightboxTrack .lightbox-slide img').forEach(img => {
        img.style.transition = smooth ? 'transform 0.2s ease' : 'none';
        img.style.transform = 'translate(0px, 0px) scale(1)';
    });
    lightboxState.scale = 1;
    lightboxState.tx = 0;
    lightboxState.ty = 0;
}

function touchDistance(t1, t2) {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
}

function renderLightboxSlide() {
    const track = document.getElementById('lightboxTrack');
    const counter = document.getElementById('lightboxCounter');
    const dots = document.getElementById('lightboxDots');
    const prevBtn = document.getElementById('lightboxPrevBtn');
    const nextBtn = document.getElementById('lightboxNextBtn');
    const total = lightboxState.images.length;
    if (track) {
        track.style.transform = `translateX(-${lightboxState.index * 100}%)`;
    }
    if (counter) {
        const cur = String(lightboxState.index + 1).padStart(2, '0');
        const tot = String(total).padStart(2, '0');
        counter.textContent = `${cur} / ${tot}`;
        counter.style.display = total > 1 ? 'inline-block' : 'none';
    }
    if (prevBtn) prevBtn.style.display = total > 1 ? 'inline-flex' : 'none';
    if (nextBtn) nextBtn.style.display = total > 1 ? 'inline-flex' : 'none';
    if (dots) {
        dots.querySelectorAll('.lightbox-dot').forEach((d, idx) => d.classList.toggle('active', idx === lightboxState.index));
        dots.style.display = total > 1 ? 'flex' : 'none';
    }
}

function goLightbox(nextIdx) {
    const total = lightboxState.images.length;
    if (total === 0) return;
    resetLightboxZoom(false);
    lightboxState.index = Math.max(0, Math.min(total - 1, nextIdx));
    renderLightboxSlide();
}

function closeImageLightbox(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'lightbox') {
        history.back();
        return;
    }
    const overlay = document.getElementById('imageLightbox');
    if (!overlay) return;
    resetLightboxZoom(false);
    overlay.classList.add('u-hidden');
    // Sync back to editorial detail hero image, dot & counter
    const idx = lightboxState.index;
    if (typeof window.__setEditorialImageIndex === 'function') {
        window.__setEditorialImageIndex(idx);
    } else {
        const heroImg = document.getElementById('editorialHeroImg');
        const detailDots = document.getElementById('editorialGalleryDots');
        window.__currentEditorialImageIdx = idx;
        if (heroImg && lightboxState.images[idx]) {
            heroImg.src = lightboxState.images[idx];
        }
        if (detailDots) {
            detailDots.querySelectorAll('.editorial-dot').forEach((d, di) => d.classList.toggle('active', di === idx));
        }
    }
}

function openImageLightbox(images, startIndex = 0, title = '') {
    const overlay = document.getElementById('imageLightbox');
    const track = document.getElementById('lightboxTrack');
    const dots = document.getElementById('lightboxDots');
    const viewport = document.getElementById('lightboxViewport');
    if (!overlay || !track) return;

    const clean = (images || []).map(u => safeUrl(u)).filter(Boolean);
    if (clean.length === 0) return;

    lightboxState.images = clean;
    lightboxState.index = Math.max(0, Math.min(clean.length - 1, startIndex));
    lightboxState.title = title || 'Product image';
    lightboxState.scale = 1;
    lightboxState.tx = 0;
    lightboxState.ty = 0;

    track.innerHTML = clean.map((src, i) => `
        <div class="lightbox-slide">
            <img src="${src}" alt="${escapeHtml(lightboxState.title)} - ${i + 1}">
        </div>
    `).join('');

    if (dots) {
        dots.innerHTML = clean.map((_, i) => `<button type="button" class="lightbox-dot ${i === lightboxState.index ? 'active' : ''}" data-idx="${i}" aria-label="View image ${i + 1}"></button>`).join('');
        dots.querySelectorAll('.lightbox-dot').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                goLightbox(parseInt(btn.dataset.idx, 10) || 0);
            });
        });
    }

    if (!lightboxState.bound) {
        lightboxState.bound = true;
        document.getElementById('lightboxCloseBtn')?.addEventListener('click', closeImageLightbox);
        document.getElementById('lightboxPrevBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            goLightbox(lightboxState.index - 1);
        });
        document.getElementById('lightboxNextBtn')?.addEventListener('click', (e) => {
            e.stopPropagation();
            goLightbox(lightboxState.index + 1);
        });
        overlay.addEventListener('click', (e) => {
            if (lightboxState.scale <= 1.05 && (e.target === overlay || e.target.classList.contains('lightbox-slide'))) {
                closeImageLightbox();
            }
        });
        if (viewport) {
            viewport.addEventListener('dblclick', (e) => {
                e.stopPropagation();
                if (lightboxState.scale > 1.05) {
                    resetLightboxZoom(true);
                } else {
                    lightboxState.scale = 2.5;
                    lightboxState.tx = 0;
                    lightboxState.ty = 0;
                    applyLightboxZoom(true);
                }
            });
            viewport.addEventListener('wheel', (e) => {
                if (overlay.classList.contains('u-hidden')) return;
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.25 : -0.25;
                lightboxState.scale = Math.max(1, Math.min(4, lightboxState.scale + delta));
                clampLightboxPan();
                applyLightboxZoom(false);
            }, { passive: false });
            viewport.addEventListener('touchstart', (e) => {
                if (!e.touches) return;
                if (e.touches.length === 2) {
                    lightboxState.isPinching = true;
                    lightboxState.dragging = false;
                    lightboxState.pinchStartDist = touchDistance(e.touches[0], e.touches[1]);
                    lightboxState.pinchStartScale = lightboxState.scale;
                } else if (e.touches.length === 1) {
                    const now = Date.now();
                    if (now - lightboxState.lastTapMs < 280) {
                        if (lightboxState.scale > 1.05) resetLightboxZoom(true);
                        else {
                            lightboxState.scale = 2.5;
                            lightboxState.tx = 0;
                            lightboxState.ty = 0;
                            applyLightboxZoom(true);
                        }
                        lightboxState.lastTapMs = 0;
                        return;
                    }
                    lightboxState.lastTapMs = now;
                    lightboxState.isPinching = false;
                    lightboxState.startX = e.touches[0].clientX;
                    lightboxState.panStartX = e.touches[0].clientX;
                    lightboxState.panStartY = e.touches[0].clientY;
                    lightboxState.baseTx = lightboxState.tx;
                    lightboxState.baseTy = lightboxState.ty;
                    lightboxState.deltaX = 0;
                    lightboxState.dragging = true;
                }
            }, { passive: true });
            viewport.addEventListener('touchmove', (e) => {
                if (!e.touches) return;
                if (e.touches.length === 2 && lightboxState.isPinching && lightboxState.pinchStartDist > 0) {
                    e.preventDefault();
                    const dist = touchDistance(e.touches[0], e.touches[1]);
                    lightboxState.scale = Math.max(1, Math.min(4, lightboxState.pinchStartScale * (dist / lightboxState.pinchStartDist)));
                    clampLightboxPan();
                    applyLightboxZoom(false);
                } else if (e.touches.length === 1 && lightboxState.dragging) {
                    if (lightboxState.scale > 1.05) {
                        e.preventDefault();
                        lightboxState.tx = lightboxState.baseTx + (e.touches[0].clientX - lightboxState.panStartX);
                        lightboxState.ty = lightboxState.baseTy + (e.touches[0].clientY - lightboxState.panStartY);
                        clampLightboxPan();
                        applyLightboxZoom(false);
                    } else {
                        lightboxState.deltaX = e.touches[0].clientX - lightboxState.startX;
                    }
                }
            }, { passive: false });
            viewport.addEventListener('touchend', (e) => {
                if (lightboxState.isPinching && (!e.touches || e.touches.length < 2)) {
                    lightboxState.isPinching = false;
                    if (lightboxState.scale <= 1.05) resetLightboxZoom(true);
                    return;
                }
                if (!lightboxState.dragging) return;
                lightboxState.dragging = false;
                if (lightboxState.scale <= 1.05) {
                    if (lightboxState.deltaX < -45) goLightbox(lightboxState.index + 1);
                    else if (lightboxState.deltaX > 45) goLightbox(lightboxState.index - 1);
                }
                lightboxState.deltaX = 0;
            });
        }
        document.addEventListener('keydown', (e) => {
            const ov = document.getElementById('imageLightbox');
            if (!ov || ov.classList.contains('u-hidden')) return;
            if (e.key === 'Escape') closeImageLightbox();
            else if (e.key === 'ArrowRight') goLightbox(lightboxState.index + 1);
            else if (e.key === 'ArrowLeft') goLightbox(lightboxState.index - 1);
        });
    }

    overlay.classList.remove('u-hidden');
    pushViewHash('lightbox', '#photo');
    renderLightboxSlide();
}

// --- UNIFIED BROWSER HISTORY, BACK BUTTON & ESCAPE NAVIGATION ---
function pushViewHash(view, hash, extra = {}, replace = false) {
    try {
        const nextState = { artpoureView: view, ...extra };
        const same = history.state && history.state.artpoureView === view && location.hash === hash;
        if (same && !replace) return;
        if (replace) {
            history.replaceState(nextState, '', hash);
        } else {
            history.pushState(nextState, '', hash);
        }
    } catch (e) {
        // Ignore History API errors on restricted origins
    }
}

function showCollectionView(fromHistory = false) {
    if (elements.collectionTab) elements.collectionTab.classList.add('active');
    if (elements.artclusiveTab) elements.artclusiveTab.classList.remove('active');
    if (elements.mainContent) elements.mainContent.style.display = 'block';
    if (elements.artclusivePage) {
        elements.artclusivePage.style.display = 'none';
        elements.artclusivePage.classList.add('u-hidden');
    }
    if (elements.checkoutPage) {
        elements.checkoutPage.style.display = 'none';
        elements.checkoutPage.classList.add('u-hidden');
    }
    document.body.classList.remove('artclusive-mode');
    document.body.classList.remove('checkout-mode');
    if (elements.brandTitle) elements.brandTitle.textContent = 'ARTPOURE';
    if (elements.floatingBrandTitle) elements.floatingBrandTitle.textContent = 'ARTPOURE';
    if (elements.brandTagline) elements.brandTagline.textContent = 'HAND-PAINTED SAREES & HANDLOOMS';
    setHeaderCollapsed(false);
    updateAmbientVideo();
    if (!fromHistory && location.hash) {
        history.pushState({ artpoureView: 'home' }, '', location.pathname + location.search);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showArtClusiveView(fromHistory = false) {
    if (elements.artclusiveTab) elements.artclusiveTab.classList.add('active');
    if (elements.collectionTab) elements.collectionTab.classList.remove('active');
    if (elements.mainContent) elements.mainContent.style.display = 'none';
    if (elements.artclusivePage) {
        elements.artclusivePage.classList.remove('u-hidden');
        elements.artclusivePage.style.display = 'block';
    }
    if (elements.checkoutPage) {
        elements.checkoutPage.style.display = 'none';
        elements.checkoutPage.classList.add('u-hidden');
    }
    document.body.classList.add('artclusive-mode');
    document.body.classList.remove('checkout-mode');
    if (elements.brandTitle) elements.brandTitle.textContent = 'ARTCLUSIVE';
    if (elements.floatingBrandTitle) elements.floatingBrandTitle.textContent = 'ARTCLUSIVE';
    if (elements.brandTagline) elements.brandTagline.textContent = 'ONE-OF-A-KIND HANDLOOM EDITIONS';
    setHeaderCollapsed(false);
    updateAmbientVideo();
    renderVaultPieces();
    if (!fromHistory) {
        pushViewHash('artclusive', '#artclusive');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openConsultationModal(options = {}) {
    if (!elements.consultationOverlay) return;
    elements.consultationOverlay.style.display = '';
    elements.consultationOverlay.classList.add('open');
    if (!options.fromHistory) {
        pushViewHash('consult', '#studio-call', {}, Boolean(options.replace));
    }
}

function closeConsultationModal(fromHistory = false) {
    if (!fromHistory && history.state?.artpoureView === 'consult') {
        history.back();
        return;
    }
    if (!elements.consultationOverlay) return;
    elements.consultationOverlay.classList.remove('open');
    elements.consultationOverlay.style.display = '';
}

function syncUiFromHistoryState() {
    const view = history.state?.artpoureView || '';
    const hash = location.hash || '';

    // Close lightbox if no longer in lightbox view
    const lb = document.getElementById('imageLightbox');
    if (lb && !lb.classList.contains('u-hidden') && view !== 'lightbox' && hash !== '#photo') {
        closeImageLightbox(true);
    }
    if (elements.mapPickerOverlay?.classList.contains('open') && view !== 'map' && hash !== '#map') {
        closeMapPicker(true);
    }
    const waitlist = document.getElementById('waitlistModalOverlay');
    if (waitlist && waitlist.style.display === 'flex' && view !== 'waitlist' && hash !== '#waitlist') {
        closeWaitlistModal(true);
    }
    if (elements.consultationOverlay?.classList.contains('open') && view !== 'consult' && hash !== '#studio-call') {
        closeConsultationModal(true);
    }
    if (elements.addressModalOverlay?.classList.contains('open') && view !== 'addresses' && hash !== '#addresses') {
        closeAddressModal(true);
    }
    if (elements.historyOverlay?.classList.contains('open') && view !== 'history' && hash !== '#orders') {
        closeHistoryModal(true);
    }
    if (elements.profileModalOverlay?.classList.contains('open') && view !== 'profile' && hash !== '#profile') {
        closeProfileModal(true);
    }
    if (elements.wishlistDrawerOverlay?.classList.contains('open') && view !== 'wishlist' && hash !== '#wishlist') {
        closeWishlistDrawer(true);
    }
    if (elements.cartDrawerOverlay?.classList.contains('open') && view !== 'cart' && hash !== '#bag') {
        closeCartDrawer(true);
    }
    if (elements.checkoutPage && elements.checkoutPage.style.display !== 'none' && !elements.checkoutPage.classList.contains('u-hidden') && view !== 'checkout' && hash !== '#checkout') {
        closeCheckoutScreen(true);
    }

    // Handle Product Detail view (supports Back & Forward!)
    const pdp = document.getElementById('editorialDetailPage');
    const isProductHash = hash.startsWith('#product/');
    if (view === 'product' || isProductHash) {
        const pid = history.state?.productId || decodeURIComponent(hash.slice('#product/'.length));
        const prod = state.products.find(p => p.id === pid);
        if (prod && (!currentEditorialProduct || currentEditorialProduct.id !== prod.id || pdp?.classList.contains('u-hidden'))) {
            openEditorialPage(prod, { fromHistory: true });
        }
    } else if (view !== 'lightbox' && hash !== '#photo') {
        if (pdp && !pdp.classList.contains('u-hidden')) {
            closeEditorialPage(true);
        }
    }

    // Handle ArtClusive vs Home (always restore Collection when leaving ArtClusive/product/checkout)
    const staysInArtclusive = view === 'artclusive' || hash === '#artclusive' ||
        view === 'product' || hash.startsWith('#product/') ||
        view === 'lightbox' || hash === '#photo' ||
        view === 'checkout' || hash === '#checkout';
    if (view === 'artclusive' || hash === '#artclusive') {
        showArtClusiveView(true);
    } else if (!staysInArtclusive && document.body.classList.contains('artclusive-mode')) {
        showCollectionView(true);
    }
}

let historyNavigationInitialized = false;
function setupHistoryNavigation() {
    if (historyNavigationInitialized) return;
    historyNavigationInitialized = true;

    window.addEventListener('popstate', syncUiFromHistoryState);

    // Universal Escape + PDP inline gallery Left/Right keyboard handler
    document.addEventListener('keydown', (e) => {
        const lb = document.getElementById('imageLightbox');
        const pdp = document.getElementById('editorialDetailPage');
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            if (lb && !lb.classList.contains('u-hidden')) return; // Handled by lightbox listener
            if (pdp && !pdp.classList.contains('u-hidden') && (window.__currentEditorialImages || []).length > 1) {
                const fn = window.__setEditorialImageIndex;
                if (fn) fn((window.__currentEditorialImageIdx || 0) + (e.key === 'ArrowRight' ? 1 : -1));
            }
            return;
        }
        if (e.key !== 'Escape') return;
        if (lb && !lb.classList.contains('u-hidden')) return; // Handled by lightbox listener
        if (elements.mapPickerOverlay?.classList.contains('open')) return; // Handled by map listener
        const waitlist = document.getElementById('waitlistModalOverlay');
        if (waitlist && waitlist.style.display === 'flex') { closeWaitlistModal(); return; }
        if (elements.consultationOverlay?.classList.contains('open')) { closeConsultationModal(); return; }
        if (elements.addressModalOverlay?.classList.contains('open')) { closeAddressModal(); return; }
        if (elements.historyOverlay?.classList.contains('open')) { closeHistoryModal(); return; }
        if (elements.profileModalOverlay?.classList.contains('open')) { closeProfileModal(); return; }
        if (elements.wishlistDrawerOverlay?.classList.contains('open')) { closeWishlistDrawer(); return; }
        if (elements.cartDrawerOverlay?.classList.contains('open')) { closeCartDrawer(); return; }
        if (pdp && !pdp.classList.contains('u-hidden')) { closeEditorialPage(); return; }
        if (elements.checkoutPage && elements.checkoutPage.style.display !== 'none' && !elements.checkoutPage.classList.contains('u-hidden')) {
            closeCheckoutScreen();
        }
    });

    // Honor deep-link hash on initial load (e.g., #product/<id> or #artclusive)
    if (location.hash) {
        syncUiFromHistoryState();
    }
}

// Boot application reliably across all document loading states
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
