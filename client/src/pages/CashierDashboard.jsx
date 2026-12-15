import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useSettings } from '../contexts/SettingsContext';
import { useSocket } from '../contexts/SocketContext';
import { useTheme } from '../contexts/ThemeContext';
import DashboardHeader from '../components/DashboardHeader';
import CalculatorModal from '../components/CalculatorModal';
import SplitPaymentModal from '../components/SplitPaymentModal';
import ConfirmationModal from '../components/ConfirmationModal';
import DiscountModal from '../components/DiscountModal';
import WeighingModal from '../components/WeighingModal';
import ExtraItemModal from '../components/ExtraItemModal';
import CashierExpenseModal from '../components/CashierExpenseModal';
import HistoryEditModal from '../components/HistoryEditModal';
import { authFetch } from '../utils/authFetch';
import { triggerSuccessFeedback } from '../utils/successFeedback';
import { usePushNotifications } from '../utils/usePushNotifications';
import KitchenDashboard from './KitchenDashboard';

/** API’den gelen sipariş satırından ürün ID (state gecikmesinde ref ile birlikte kullanılır) */
function resolveProductIdFromOrderLine(item) {
    if (!item) return null;
    const nested = item.Product ?? item.product;
    const raw = nested?.id ?? item.ProductId ?? item.productId;
    if (raw === undefined || raw === null || raw === '') return null;
    const n = Number(raw);
    return Number.isNaN(n) ? null : n;
}

const CASHIER_CATEGORY_BACKGROUNDS = [
    'linear-gradient(135deg, #ffb36b 0%, #d9485f 100%)',
    'linear-gradient(135deg, #f7d36f 0%, #c97d1a 100%)',
    'linear-gradient(135deg, #9ad66d 0%, #2d8659 100%)',
    'linear-gradient(135deg, #8db7ff 0%, #4d5cff 100%)',
    'linear-gradient(135deg, #e59cff 0%, #7f56d9 100%)',
    'linear-gradient(135deg, #73dfe7 0%, #0f766e 100%)'
];

function getCashierCategoryBadge(name = '') {
    const words = name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2);

    if (words.length > 0) {
        const initials = words.map(word => word[0]).join('').toUpperCase();
        if (initials) return initials;
    }

    return name.slice(0, 2).toUpperCase() || 'KT';
}

export default function CashierDashboard() {
    const navigate = useNavigate();
    const [tables, setTables] = useState([]);
    const [categories, setCategories] = useState([]);
    const [products, setProducts] = useState([]);
    const [selectedTable, setSelectedTable] = useState(null);
    const [orderDetail, setOrderDetail] = useState(null);
    const [scannedBarcode, setScannedBarcode] = useState('');
    const [productSearch, setProductSearch] = useState('');

    // Print & Pay States
    const [showPrintModal, setShowPrintModal] = useState(false);
    const [printPaymentMethod, setPrintPaymentMethod] = useState(null);

    // Table Preview States
    const [expandedTableId, setExpandedTableId] = useState(null);
    const [previewData, setPreviewData] = useState({});
    const hoverTimeoutRef = useRef(null);
    const leaveTimeoutRef = useRef(null);
    const touchStartRef = useRef(null);

    // Right-click context menu state
    const [contextMenu, setContextMenu] = useState(null); // { x, y, table, items }
    const contextMenuRef = useRef(null);

    const { t } = useLanguage();
    const settings = useSettings();
    const { socket, isConnected } = useSocket();
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const { shopName, allowTakeaway, allowGelAl, enableStockTracking, receiptPosition, mergePaymentButtons, splitButtonLabel, showSaveButton, enableCashierKitchenPanel, showStatusButtons, tableZones, loading: settingsLoading } = settings;
    const isReceiptLeft = (receiptPosition || 'left') === 'left';
    const { supported: pushSupported, subscribe: pushSubscribe } = usePushNotifications();

    // Garson çağrı uyarısı (in-app)
    const [waiterCallAlert, setWaiterCallAlert] = useState(null);

    // Push aboneliği otomatik başlat
    useEffect(() => {
        if (pushSupported) {
            const timer = setTimeout(() => pushSubscribe(), 2000);
            return () => clearTimeout(timer);
        }
    }, [pushSupported, pushSubscribe]);

    // Socket: garson çağırıldı olayını dinle
    useEffect(() => {
        if (!socket) return;
        const handleWaiterCall = (data) => {
            setWaiterCallAlert(data);
            if (Notification.permission === 'granted') {
                new Notification('🔔 Garson Çağrıldı!', {
                    body: `${data.tableName} masasından garson çağrısı geldi.`,
                    tag: `waiter-call-${data.tableId}`,
                    requireInteraction: true
                });
            }
            setTimeout(() => setWaiterCallAlert(null), 20000);
        };
        socket.on('waiterCall', handleWaiterCall);
        return () => socket.off('waiterCall', handleWaiterCall);
    }, [socket]);

    // --- HARDWARE BACK BUTTON LOGIC ---
    const [hardwareBackTrigger, setHardwareBackTrigger] = useState(0);
    const ignoreHashChangeRef = useRef(false);
    const cashierViewRestoredRef = useRef(false);
    const CASHIER_ACTIVE_VIEW_KEY = 'adisyon.cashier.active-view';

    const persistCashierView = (tableId, tab = 'menu') => {
        sessionStorage.setItem(CASHIER_ACTIVE_VIEW_KEY, JSON.stringify({ tableId, tab }));
    };

    const clearPersistedCashierView = () => {
        sessionStorage.removeItem(CASHIER_ACTIVE_VIEW_KEY);
    };

    const setHashSafely = (hashStr) => {
        ignoreHashChangeRef.current = true;
        if (!hashStr) {
            window.history.replaceState('', document.title, window.location.pathname + window.location.search);
        } else {
            window.location.hash = hashStr;
        }
        setTimeout(() => { ignoreHashChangeRef.current = false; }, 100);
    };

    useEffect(() => {
        const handleHashChange = () => {
            if (ignoreHashChangeRef.current) return;
            const hash = window.location.hash;
            if (hash === '#kategori' || !hash) {
                setHardwareBackTrigger(Date.now());
            }
        };
        window.addEventListener('hashchange', handleHashChange);
        return () => window.removeEventListener('hashchange', handleHashChange);
    }, []);

    useEffect(() => {
        if (hardwareBackTrigger > 0) {
            if (viewStep === 2) {
                rollbackUnsavedCartAndExit(tableCategory ? 1 : 0, tableCategory);
                fetchTables();
            } else if (viewStep === 1) {
                setViewStep(0);
                setTableCategory(null);
            }
        }
    }, [hardwareBackTrigger]);
    // ----------------------------------

    // Görüldü atılmamış sipariş var mı kontrolü
    const hasUnseenOrders = tables.some(table => 
        table.Orders && table.Orders.length > 0 && table.Orders[0].isSeenByCashier === false
    );

    const playWarningBeep = () => {
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            const ctx = new AudioContext();

            // İlk ses (Ding - G5)
            const osc1 = ctx.createOscillator();
            const gain1 = ctx.createGain();
            osc1.connect(gain1);
            gain1.connect(ctx.destination);
            
            osc1.type = 'sine';
            osc1.frequency.setValueAtTime(784, ctx.currentTime);
            gain1.gain.setValueAtTime(0.5, ctx.currentTime);
            gain1.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
            osc1.start(ctx.currentTime);
            osc1.stop(ctx.currentTime + 0.5);

            // İkinci ses (Dong - E5)
            const osc2 = ctx.createOscillator();
            const gain2 = ctx.createGain();
            osc2.connect(gain2);
            gain2.connect(ctx.destination);
            
            osc2.type = 'sine';
            osc2.frequency.setValueAtTime(659, ctx.currentTime + 0.3);
            gain2.gain.setValueAtTime(0.5, ctx.currentTime + 0.3);
            gain2.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 1.0);
            osc2.start(ctx.currentTime + 0.3);
            osc2.stop(ctx.currentTime + 1.0);
            
        } catch (e) {
            console.error("Audio play error", e);
        }
    };

    useEffect(() => {
        let interval;
        // Sadece ana panele dönüldüğünde (hiçbir masa seçili değilken) çal
        if (hasUnseenOrders && !selectedTable) {
            playWarningBeep(); // İlk uyarı hemen
            interval = setInterval(() => {
                playWarningBeep();
            }, 3000); // 3 saniyede bir öt
        }
        return () => {
            if (interval) clearInterval(interval);
        };
    }, [hasUnseenOrders, selectedTable]);

    // Fiyat Formatlayıcı — yuvarlama SADECE sunucuda yapılır (applyRounding)
    // Bu fonksiyon yalnızca sayıyı ekrana uygun formatta gösterir.
    const formatPrice = (amount) => {
        if (amount == null) return '0.00';
        const val = parseFloat(amount);
        if (isNaN(val)) return '0.00';
        return val.toFixed(2);
    };

    // --- TABLE PREVIEW LOGIC ---
    const fetchTablePreview = async (tableId) => {
        // Sadece başarılı veri varsa cache'e güven; null/undefined ise yeniden çek
        if (previewData[tableId] && previewData[tableId].id) return;
        try {
            const res = await authFetch(`/api/tables/${tableId}/active-order`);
            if (res.ok) {
                const data = await res.json();
                // API direkt order objesini döndürüyor (data.order degil data)
                setPreviewData(prev => ({ ...prev, [tableId]: data }));
            }
        } catch (error) {
            console.error("Preview fetch error", error);
        }
    };

    const handleTableContextMenu = async (e, table) => {
        e.preventDefault();
        e.stopPropagation();
        // Fetch preview if not cached
        let items = previewData[table.id]?.OrderItems || null;
        if (!items && table.status === 'occupied') {
            try {
                const res = await authFetch(`/api/tables/${table.id}/active-order`);
                if (res.ok) {
                    const data = await res.json();
                    setPreviewData(prev => ({ ...prev, [table.id]: data }));
                    items = data?.OrderItems || [];
                }
            } catch {}
        }
        setContextMenu({
            x: e.clientX,
            y: e.clientY,
            table,
            items: items || []
        });
    };

    const handleTableMouseEnter = (table) => {
        // Bekleyen kapanma zamanlayıcısını iptal et
        if (leaveTimeoutRef.current) {
            clearTimeout(leaveTimeoutRef.current);
            leaveTimeoutRef.current = null;
        }
        if (table.status !== 'occupied') return;
        // 400ms bekle (çok hızlı geçişlerde gereksiz yere açılmasın)
        hoverTimeoutRef.current = setTimeout(() => {
            setExpandedTableId(table.id);
            fetchTablePreview(table.id);
        }, 400);
    };

    const handleTableMouseLeave = () => {
        // Önce açma zamanlayıcısını iptal et
        if (hoverTimeoutRef.current) {
            clearTimeout(hoverTimeoutRef.current);
            hoverTimeoutRef.current = null;
        }
        // 200ms gecikmeyle kapat: kart içi mouse hareketlerinde önizleme kapanmaz
        leaveTimeoutRef.current = setTimeout(() => {
            setExpandedTableId(null);
            leaveTimeoutRef.current = null;
        }, 200);
    };

    const handleTableTouchStart = (e) => {
        touchStartRef.current = e.touches[0].clientX;
    };

    const handleTableTouchEnd = (e, table) => {
        if (!touchStartRef.current || table.status !== 'occupied') return;
        const touchEndX = e.changedTouches[0].clientX;
        const diff = touchEndX - touchStartRef.current;
        
        // Eğer 50px'den fazla sağa veya sola kaydırıldıysa
        if (Math.abs(diff) > 50) {
            if (expandedTableId === table.id) {
                setExpandedTableId(null); // Zaten açıksa kapat
            } else {
                setExpandedTableId(table.id);
                fetchTablePreview(table.id);
            }
        }
        touchStartRef.current = null;
    };
    // ----------------------------


    // Saatlik Masa Ücreti Hesaplaması — useMemo ile sarılı (her render'da yeniden hesaplanmaz)
    const { fee: hourlyFee, hours: hourlyHours } = useMemo(() => {
        const enableFee = settings?.enableTableFee === true;
        const rate = parseFloat(settings?.tableHourlyRate) || 0;

        if (!enableFee || !orderDetail || !orderDetail.createdAt || rate <= 0) return { fee: 0, hours: 0 };
        if (['paid', 'cancelled', 'completed'].includes(orderDetail.status)) return { fee: 0, hours: 0 };

        const now = new Date();
        const created = new Date(orderDetail.createdAt);
        const diffMs = now - created;
        const diffMinutes = Math.floor(diffMs / (1000 * 60));

        const hoursRounded = Math.ceil(diffMinutes / 60);
        const calculatedHours = hoursRounded > 0 ? hoursRounded : 1;

        return { fee: calculatedHours * rate, hours: calculatedHours };
    }, [
        orderDetail?.id, orderDetail?.createdAt, orderDetail?.status,
        settings?.enableTableFee, settings?.tableHourlyRate
    ]);

    // --- REZERVASYON SİSTEMİ ---
    const [showReservationModal, setShowReservationModal] = useState(false);
    const [reservationTable, setReservationTable] = useState(null);
    const [resForm, setResForm] = useState({ name: '', time: '', phone: '', note: '' });

    const openReservationModal = (table) => {
        setReservationTable(table);
        if (table.reservationName) {
            setResForm({
                name: table.reservationName,
                time: table.reservationTime || '',
                phone: table.reservationPhone || '',
                note: table.reservationNote || ''
            });
        } else {
            // Varsayılan saat: Şu an + 1 saat
            const now = new Date();
            now.setHours(now.getHours() + 1);
            const timeStr = now.toTimeString().slice(0, 5);
            setResForm({ name: '', time: timeStr, phone: '', note: '' });
        }
        setShowReservationModal(true);
    };

    const handleReservationSave = () => {
        if (!resForm.name || !resForm.time) {
            alert(t('enterNameAndTime', 'Lütfen isim ve saat giriniz.'));
            return;
        }

        authFetch(`/api/tables/${reservationTable.id}/reserve`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(resForm)
        })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    setShowReservationModal(false);
                    // Masaları güncelle
                    fetchTables();
                } else {
                    alert('Hata: ' + data.error);
                }
            });
    };

    const handleReservationCancel = () => {
        if (!window.confirm('Rezervasyon iptal edilecek. Emin misiniz?')) return;

        authFetch(`/api/tables/${reservationTable.id}/cancel-reservation`, {
            method: 'POST'
        })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    setShowReservationModal(false);
                    fetchTables();
                }
            });
    };

    // Veresiye Modalı için State
    const [showCreditModal, setShowCreditModal] = useState(false);
    const [creditModalMode, setCreditModalMode] = useState('payment'); // 'payment' | 'address'
    const [creditCustomerSearch, setCreditCustomerSearch] = useState('');
    const [customers, setCustomers] = useState([]);
    const [selectedCustomer, setSelectedCustomer] = useState(null);
    const [newCustomerName, setNewCustomerName] = useState('');
    const [newCustomerPhone, setNewCustomerPhone] = useState('');
    const [newCustomerBalance, setNewCustomerBalance] = useState('');

    // Masa Taşıma & Birleştirme State
    const [showMoveModal, setShowMoveModal] = useState(false);
    const [showMergeModal, setShowMergeModal] = useState(false);
    const [showSplitModal, setShowSplitModal] = useState(false);
    const [tableActionCategory, setTableActionCategory] = useState('salon');
    const [splitSelection, setSplitSelection] = useState({}); // { productId: quantity }
    const [splitTargetId, setSplitTargetId] = useState(null);
    const [targetTableId, setTargetTableId] = useState('');

    // Kurye Yönetimi
    const [showCourierModal, setShowCourierModal] = useState(false);
    const [courierList, setCourierList] = useState([]);
    const [courierDetailsModal, setCourierDetailsModal] = useState({ isOpen: false, title: '', data: [], type: '' });

    // Geçmiş Fişler
    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [historyOrders, setHistoryOrders] = useState([]);
    const [historyPage, setHistoryPage] = useState(1);
    const [historyTotalPages, setHistoryTotalPages] = useState(1);
    const [historyDailyTurnover, setHistoryDailyTurnover] = useState(0);
    const [historyDailyCash, setHistoryDailyCash] = useState(0);
    const [historyDailyPos, setHistoryDailyPos] = useState(0);

    // Calculator State
    const [showCalculator, setShowCalculator] = useState(false);

    // Split Payment State
    const [showSplitPaymentModal, setShowSplitPaymentModal] = useState(false);

    // Edit Payment Modal State
    const [editPaymentModal, setEditPaymentModal] = useState({ isOpen: false, order: null });

    // Kategori Seçimi State (Masa / Paket)
    // Adım bazlı navigasyon: 0=kategori, 1=masalar, 2=sipariş
    const [viewStep, setViewStep] = useState(0);
    const [isOrderLoading, setIsOrderLoading] = useState(false);
    const [tableCategory, setTableCategory] = useState(null); // null, 'hall', 'takeaway', 'gelal'
    const [selectedProductCategory, setSelectedProductCategory] = useState(null);
    const [discount, setDiscount] = useState(0);
    const [showDiscountModal, setShowDiscountModal] = useState(false);

    // Scaling State
    const [showWeighingModal, setShowWeighingModal] = useState(false);
    const [showExtraModal, setShowExtraModal] = useState(false);
    const [showExpenseModal, setShowExpenseModal] = useState(false);
    const [weighingProduct, setWeighingProduct] = useState(null);

    // Mobile Tab State
    const [activeMobileTab, setActiveMobileTab] = useState('tables'); // 'tables', 'menu', 'receipt'
    const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
    const [isCompactHeader, setIsCompactHeader] = useState(window.innerWidth < 1220);

    // Sidebar Toggle State (artık kullanılmıyor ama uyumluluk için tutuldu)
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);

    // Add Customer Modal State
    // Add Customer Modal State
    const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
    
    // Kurye Bozukluk Modal
    const [cashInCourierId, setCashInCourierId] = useState(null);
    const [cashInAmount, setCashInAmount] = useState("");
    const [cashInDescription, setCashInDescription] = useState("Günlük Bozukluk");

    // Mobile Kitchen Panel Modal State
    const [showMobileKitchenModal, setShowMobileKitchenModal] = useState(false);

    // Session Cart for Session Summary
    const [sessionCart, setSessionCart] = useState({});

    // Popüler Ürünler Haritası: { productId: totalSold }
    const [popularityMap, setPopularityMap] = useState({});

    // Reset session cart when table changes
    useEffect(() => {
        setSessionCart({});
    }, [selectedTable?.id]);

    // Save Order Logic
    const handleSaveOrder = () => {
        if (noteTimerRef?.current && orderDetail?.id) {
            clearTimeout(noteTimerRef.current);
            noteTimerRef.current = null;
            authFetch(`/api/orders/${orderDetail.id}/note`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note: orderDetail.note || '' })
            });
        }
        if (addressTimerRef?.current && orderDetail?.id) {
            clearTimeout(addressTimerRef.current);
            addressTimerRef.current = null;
            authFetch(`/api/orders/${orderDetail.id}/address`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerAddress: orderDetail.customerAddress || '' })
            });
        }
        triggerSuccessFeedback({
            title: 'Sipariş Kaydedildi!',
            subtitle: selectedTable?.name ? `🍽️ ${selectedTable.name}` : 'Mutfağa İletildi',
            sound: 'order'
        });
        clearPersistedCashierView();
        setSelectedTable(null);
        setOrderDetail(null);
        setDiscount(0);
        setSelectedProductCategory(null);
        setSessionCart({});
        fetchTables(); // Masa listesini sunucudan güncelleyerek UI'daki tutarsızlığı gider
        setHashSafely('');
        if (isMobile) {
            setViewStep(0);
            setActiveMobileTab('tables');
        } else {
            setViewStep(2); // Go back to category/table view
        }
    };

    const rollbackUnsavedCartAndExit = async (targetViewStep = null, targetTableCategory = null) => {
        if (noteTimerRef?.current && orderDetail?.id) {
            clearTimeout(noteTimerRef.current);
            noteTimerRef.current = null;
            authFetch(`/api/orders/${orderDetail.id}/note`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note: orderDetail.note || '' })
            });
        }
        if (addressTimerRef?.current && orderDetail?.id) {
            clearTimeout(addressTimerRef.current);
            addressTimerRef.current = null;
            authFetch(`/api/orders/${orderDetail.id}/address`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerAddress: orderDetail.customerAddress || '' })
            });
        }
        if (showSaveButton && Object.keys(sessionCart).length > 0 && orderDetail) {
            for (const [productId, qty] of Object.entries(sessionCart)) {
                try {
                    await authFetch(`/api/orders/${orderDetail.id}/items/decrease`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ productId: parseInt(productId), decreaseQty: qty })
                    });
                } catch (e) {
                    console.error("Rollback error:", e);
                }
            }
        }
        
        clearPersistedCashierView();
        setSelectedTable(null);
        setOrderDetail(null);
        setDiscount(0);
        setSelectedProductCategory(null);
        setSessionCart({});
        
        if (targetViewStep !== null) {
            setViewStep(targetViewStep);
        }
        if (targetTableCategory !== null) {
            setTableCategory(targetTableCategory);
        } else if (targetViewStep === 0) {
            setTableCategory(null);
        }
        setHashSafely('');
    };

    // Anlık hesaplanan değerler (hourlyFee ve hourlyHours useMemo'dan geliyor — satır ~50)
    const orderTotalAmount = (orderDetail ? parseFloat(orderDetail.totalAmount) || 0 : 0) + hourlyFee;
    const currentDiscount = parseFloat(discount) || 0;
    const finalPayableAmount = Math.max(0, orderTotalAmount - currentDiscount);
    const printableDiscount = ['paid', 'cancelled', 'completed'].includes(orderDetail?.status)
        ? (parseFloat(orderDetail?.discount) || 0)
        : currentDiscount;
    const printableSubtotal = orderDetail ? parseFloat(orderDetail.totalAmount) || 0 : 0;
    const printableTotal = Math.max(0, printableSubtotal + hourlyFee - printableDiscount);

    // Kategori sayısı (Salon daimi varsayılır)
    const activeCategoryCount = (tableZones && tableZones.length > 0 ? tableZones.length : 1) + (allowTakeaway ? 1 : 0) + (allowGelAl ? 1 : 0);
    const isClassicMobileOrderLayout = false;
    const regularOrderItems = useMemo(
        () => (orderDetail?.OrderItems 
            ? orderDetail.OrderItems
                .filter(item => item.Product?.name !== 'Kısmi Tahsilat')
                .sort((a, b) => a.id - b.id)
            : []),
        [orderDetail?.OrderItems]
    );
    const partialPaidTotal = useMemo(
        () => Math.abs((orderDetail?.OrderItems || [])
            .filter(item => item.Product?.name === 'Kısmi Tahsilat')
            .reduce((acc, item) => acc + ((item.price || 0) * (item.quantity || 0)), 0)),
        [orderDetail?.OrderItems]
    );
    const realSubtotal = useMemo(
        () => regularOrderItems.reduce((acc, item) => acc + ((item.price || 0) * (item.quantity || 0)), 0),
        [regularOrderItems]
    );
    const filteredMenuProducts = useMemo(() => {
        const normalizedSearch = productSearch.trim().toLowerCase();
        const filtered = products.filter(product => {
            const matchesSearch = !normalizedSearch || product.name.toLowerCase().includes(normalizedSearch);
            const matchesCategory = !selectedProductCategory || product.CategoryId === selectedProductCategory.id;
            return matchesSearch && matchesCategory;
        });
        // Popülerliğe göre sırala (fazla satılan üste), eşit olunca sortOrder
        return [...filtered].sort((a, b) => {
            const popA = popularityMap[a.id] || 0;
            const popB = popularityMap[b.id] || 0;
            if (popB !== popA) return popB - popA;
            const orderA = a.sortOrder || 0;
            const orderB = b.sortOrder || 0;
            if (orderA !== orderB) return orderA - orderB;
            return a.id - b.id;
        });
    }, [products, productSearch, selectedProductCategory, popularityMap]);

    // Settings yüklendikten sonra başlangıç görünümünü belirle (sadece bir kez)
    const settingsInitDoneRef = useRef(false);
    useEffect(() => {
        if (settingsLoading) return; // Settings henüz yüklenmediyse bekle
        if (settingsInitDoneRef.current) return; // Zaten çalıştı
        settingsInitDoneRef.current = true;

        if (!selectedTable) {
            const firstZone = (tableZones && tableZones.length > 0) ? tableZones[0] : 'Salon';
            setTableCategory(firstZone);
            setViewStep(1);
        }
    }, [settingsLoading, activeCategoryCount]);

    // Sayfa yenilendiğinde kasiyeri aynı açık masa ve sekmeye geri döndür.
    useEffect(() => {
        if (cashierViewRestoredRef.current || tables.length === 0) return;
        cashierViewRestoredRef.current = true;

        try {
            const savedView = JSON.parse(sessionStorage.getItem(CASHIER_ACTIVE_VIEW_KEY) || 'null');
            const savedTable = savedView?.tableId && tables.find(table => table.id === savedView.tableId);
            if (savedTable) handleTableClick(savedTable, savedView.tab === 'receipt' ? 'receipt' : 'menu');
        } catch (error) {
            console.warn('Kasiyer görünümü geri yüklenemedi:', error);
            clearPersistedCashierView();
        }
    // Masa listesi ilk yüklendiğinde yalnızca bir kez çalışır.
    }, [tables]);

    // Masa seçimi sıfırlandığında sipariş görünümünden çık
    useEffect(() => {
        if (!selectedTable && viewStep === 2) {
            setViewStep(1);
        }
    }, [selectedTable]);

    useEffect(() => {
        const handleResize = () => {
            setIsMobile(window.innerWidth < 768);
            setIsCompactHeader(window.innerWidth < 1220);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Confirmation Modal State
    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: null
    });

    const [reasonModal, setReasonModal] = useState({
        isOpen: false,
        type: null, // 'iade' or 'cancelled'
        inputValue: '',
        title: '',
        message: ''
    });

    const showErrorModal = (message) => {
        setConfirmModal({
            isOpen: true,
            title: t('error'),
            message,
            onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
            singleButton: true
        });
    };



    const mobileActionColumns = 'repeat(2, minmax(0, 1fr))';

    const getUser = () => {
        const userStr = localStorage.getItem('currentUser');
        if (userStr) return JSON.parse(userStr);
        return null;
    };

    useEffect(() => {
        fetchTables();
        fetchCategories();
        fetchProducts();
        authFetch('/api/cashier/couriers')
            .then(res => res.json())
            .then(data => { if (Array.isArray(data)) setCourierList(data); })
            .catch(() => {});
    }, []);

    const handleDispatchCourier = async (orderId, courierId, e, unassign = false) => {
        if (e) {
            e.stopPropagation();
            e.preventDefault();
        }
        try {
            const res = await authFetch(`/api/cashier/orders/${orderId}/assign-courier`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(unassign ? { unassign: true } : { courierId: courierId || null })
            });
            if (res.ok) {
                fetchTables();
            } else {
                const data = await res.json().catch(() => ({}));
                alert(data.error || 'Kurye çıkarılamadı');
            }
        } catch (err) {
            console.error(err);
        }
    };

    const markAsSeen = (orderId, e) => {
        if (e) {
            e.stopPropagation();
            e.preventDefault();
        }
        fetch(`/api/orders/${orderId}/mark-seen`, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ role: 'cashier' })
        }).catch(err => console.error(err));
    };

    useEffect(() => {
        const refreshData = () => {
            fetchTables();
            setPreviewData({}); // Socket veya zamanlayıcıdan gelen güncellemelerde önizleme önbelleğini temizle (Sayfa yenilemeden 2. güncelleme gelmiyor bug fix)
            // Ödeme / iptal yapıldıysa active-order sorgusu boşuna atılmasın
            const closedStatuses = ['paid', 'cancelled', 'completed'];
            if (selectedTable && !closedStatuses.includes(orderDetail?.status)) {
                authFetch(`/api/tables/${selectedTable.id}/active-order`)
                    .then(res => res.json())
                    .then((data) => {
                        setOrderDetail(prev => {
                            const now = Date.now();
                            const isTyping = (now - lastNoteKeystrokeRef.current < 3000) || (now - lastAddressKeystrokeRef.current < 3000);
                            let updatedData = data;
                            if (isTyping && prev && data && !data.error) {
                                updatedData = { ...data, note: prev.note, customerAddress: prev.customerAddress };
                            }
                            return JSON.stringify(prev) === JSON.stringify(updatedData) ? prev : updatedData;
                        });
                    });
            }
        };

        // Socket bağlı değilse güvenlik ağı olarak polling kullan.
        const interval = !isConnected ? setInterval(refreshData, 60000) : null;

        // Real-time (Socket.io)
        if (socket) {
            socket.on('tablesUpdate', refreshData);
        }

        return () => {
            if (interval) clearInterval(interval);
            if (socket) {
                socket.off('tablesUpdate', refreshData);
            }
        };
    }, [selectedTable, socket, isConnected, orderDetail?.status]);

    // --- Klavye ile Miktar Artırımı: Seçili satır ---
    const [selectedProductId, setSelectedProductId] = useState(null);
    const [keyBuffer, setKeyBuffer] = useState(''); // Çok haneli sayı tamponu
    const [showVirtualKeypad, setShowVirtualKeypad] = useState(false);
    // Fiziksel klavye/fare algılama: (pointer: fine) = fare/trackpad = laptop/masaüstü
    // (pointer: coarse) = sadece dokunmatik = mobil/tablet
    const [hasPhysicalKeyboard, setHasPhysicalKeyboard] = useState(
        () => window.matchMedia('(pointer: fine)').matches
    );
    const selectedProductIdRef = useRef(null);
    const keyBufferRef = useRef('');
    useEffect(() => { selectedProductIdRef.current = selectedProductId; }, [selectedProductId]);
    useEffect(() => { keyBufferRef.current = keyBuffer; }, [keyBuffer]);

    // Pointer değişikliklerini dinle (harici klavye bağlanması vb.)
    useEffect(() => {
        const mq = window.matchMedia('(pointer: fine)');
        const handler = (e) => setHasPhysicalKeyboard(e.matches);
        mq.addEventListener('change', handler);
        return () => mq.removeEventListener('change', handler);
    }, []);

    // --- Barcode Scanner Listener ---
    // Ref'ler: listener yeniden kaydedilmeden güncel değerlere erişmek için
    const productsRef = useRef(products);
    const selectedTableRef = useRef(selectedTable);
    const orderDetailRef = useRef(orderDetail);
    useEffect(() => { productsRef.current = products; }, [products]);
    useEffect(() => { selectedTableRef.current = selectedTable; }, [selectedTable]);
    useEffect(() => { orderDetailRef.current = orderDetail; }, [orderDetail]);

    useEffect(() => {
        let barcodeBuffer = '';
        let timeoutId = null;
        let qtyTimeoutId = null; // Miktar tamponu için ayrı timeout

        const handleGlobalKeyDown = (e) => {
            // Input veya textarea içinde yazılıyorsa yoksay
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

            const selProductId = selectedProductIdRef.current;
            const order = orderDetailRef.current;

            // --- Klavye ile Miktar Artırımı (satır seçiliyken) ---
            if (selProductId !== null && order && order.OrderItems) {
                const item = order.OrderItems.find(it => resolveProductIdFromOrderLine(it) === selProductId);
                if (item && !(item.Product && item.Product.name === 'Kısmi Tahsilat')) {
                    if (e.key === 'Escape') {
                        e.preventDefault();
                        clearTimeout(qtyTimeoutId);
                        setSelectedProductId(null);
                        setKeyBuffer('');
                        return;
                    } else if (e.key === 'Backspace') {
                        e.preventDefault();
                        clearTimeout(qtyTimeoutId);
                        setKeyBuffer(prev => prev.slice(0, -1));
                        return;
                    } else if (e.key === 'Enter') {
                        e.preventDefault();
                        clearTimeout(qtyTimeoutId);
                        const buf = keyBufferRef.current;
                        if (buf.length > 0) {
                            const times = Math.max(1, parseInt(buf) || 1);
                            const capturedProduct = item.Product;
                            const addNext = (remaining) => {
                                if (remaining <= 0) return;
                                if (!selectedTableRef.current) return; // masa sıfırlandıysa dur
                                addToOrder(capturedProduct);
                                if (remaining > 1) setTimeout(() => addNext(remaining - 1), 60);
                            };
                            addNext(times);
                            setKeyBuffer('');
                        }
                        if (!keyBufferRef.current) setSelectedProductId(null);
                        return;
                    } else if (e.key === '+' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        addToOrder(item.Product);
                        return;
                    } else if (e.key === '-' || e.key === 'ArrowDown') {
                        e.preventDefault();
                        decreaseItem(item, false);
                        return;
                    } else if (/^[0-9]$/.test(e.key)) {
                        e.preventDefault();
                        clearTimeout(qtyTimeoutId);
                        setKeyBuffer(prev => {
                            const next = prev + e.key;
                            return next.length <= 4 ? next : prev;
                        });
                        // 300ms içinde yeni rakam gelmezse otomatik tetikle
                        // (hem tek hane "2", hem çok hane "10" desteklenir)
                        qtyTimeoutId = setTimeout(() => {
                            const buf = keyBufferRef.current;
                            const selId = selectedProductIdRef.current;
                            const currentItem = orderDetailRef.current?.OrderItems?.find(it => resolveProductIdFromOrderLine(it) === selId);
                            if (buf.length > 0 && currentItem?.Product && selectedTableRef.current) {
                                const times = Math.max(1, parseInt(buf) || 1);
                                const capturedProduct = currentItem.Product;
                                const addNext = (remaining) => {
                                    if (remaining <= 0) return;
                                    if (!selectedTableRef.current) return; // masa sıfırlandıysa dur
                                    addToOrder(capturedProduct);
                                    if (remaining > 1) setTimeout(() => addNext(remaining - 1), 60);
                                };
                                addNext(times);
                                setKeyBuffer('');
                            }
                        }, 300);
                        return;
                    }
                }
                // Seçili satır varsa barkod buffer'ını bypass et
                return;
            }

            if (e.key === 'Enter') {
                if (barcodeBuffer.length > 0) {
                    // Barkod okundu — ref'ler üzerinden güncel değerleri oku
                    const table = selectedTableRef.current;
                    const prods = productsRef.current;

                    if (!table) {
                        console.log('Barcode scanned but no table selected:', barcodeBuffer);
                        barcodeBuffer = '';
                        return;
                    }
                    const foundProduct = prods.find(p => p.barcode === barcodeBuffer);
                    if (foundProduct) {
                        addToOrder(foundProduct);
                    } else {
                        console.log('Product not found for barcode:', barcodeBuffer);
                    }
                    barcodeBuffer = '';
                }
            } else if (e.key.length === 1) {
                barcodeBuffer += e.key;
                // 50ms içinde yeni karakter gelmezse buffer'ı sıfırla
                clearTimeout(timeoutId);
                timeoutId = setTimeout(() => { barcodeBuffer = ''; }, 50);
            }
        };

        window.addEventListener('keydown', handleGlobalKeyDown);

        return () => {
            window.removeEventListener('keydown', handleGlobalKeyDown);
            clearTimeout(timeoutId);
        };
    }, []); // Sadece mount/unmount — listener bir kez kaydedilir, asla yeniden bağlanmaz

    const handleBarcodeScanned = (barcode) => {
        if (!selectedTable) {
            console.log('Barcode scanned but no table selected:', barcode);
            return;
        }

        const foundProduct = products.find(p => p.barcode === barcode);
        if (foundProduct) {
            addToOrder(foundProduct);
        } else {
            console.log('Product not found for barcode:', barcode);
        }
    };

    const fetchTables = () => {
        authFetch('/api/tables')
            .then(res => res.json())
            .then(data => {
                if (Array.isArray(data)) {
                    // Masaları doğal sıralama (natural sort) ile isimlerine göre diz (Örn: Masa 1, Masa 2, Masa 10)
                    const sortedData = [...data].sort((a, b) => 
                        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
                    );
                    setTables(prev => JSON.stringify(prev) === JSON.stringify(sortedData) ? prev : sortedData);
                } else {
                    console.error("API Error:", data);
                }
            })
            .catch(err => console.error(err));
    };
    const fetchCategories = () => {
        authFetch('/api/categories').then(res => res.json()).then(data => setCategories(data.filter(c => c.name !== 'Sistem')));
    };
    const fetchProducts = () => {
        authFetch('/api/products').then(res => res.json()).then(data => setProducts(data.filter(p => p.name !== 'Kısmi Tahsilat')));
        // Popülerlik verisi eş zamanlı güncellenir
        authFetch('/api/products/popular')
            .then(res => res.json())
            .then(data => {
                if (Array.isArray(data)) {
                    const map = {};
                    data.forEach(({ productId, totalSold }) => { map[productId] = totalSold; });
                    setPopularityMap(map);
                }
            })
            .catch(() => {}); // Sessizce hata yut (kritik değil)
    };
    const fetchCustomers = () => {
        return authFetch('/api/customers')
            .then(res => res.json())
            .then(data => {
                const list = Array.isArray(data) ? data : (data?.customers || []);
                setCustomers(list);
                return list;
            });
    };

    const handleTableClick = async (table, preferredMobileTab = 'menu') => {
        if (selectedTable && selectedTable.id !== table.id) {
            await rollbackUnsavedCartAndExit();
        }
        setSelectedTable(table);
        setViewStep(2);
        setActiveMobileTab(preferredMobileTab);
        persistCashierView(table.id, preferredMobileTab);
        setHashSafely('masa');
        
        setIsOrderLoading(true);
        // Sadece POST — mevcut siparişi döndürür, yoksa oluşturur.
        // Önceki GET + POST çifti yarış koşulu yaratıyordu (hangisi geç gelirse kazanırdı).
        const user = getUser();
        authFetch(`/api/tables/${table.id}/orders`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ userId: user ? user.id : null })
        })
            .then(res => res.json())
            .then(data => {
                setOrderDetail(data);
                setDiscount(data?.discount || 0);
                if (data && data.id) {
                    markAsSeen(data.id);
                }
            })
            .finally(() => setIsOrderLoading(false));
    };

    const handleWeighingConfirm = (weight) => {
        if (weighingProduct && weight > 0) {
            addToOrder(weighingProduct, weight);
            setWeighingProduct(null);
        }
    };

    const addToOrder = async (product, weight = null) => {
        // Kilo ile satılan ürün kontrolü
        if (product.unit === 'kg' && weight === null) {
            setWeighingProduct(product);
            setShowWeighingModal(true);
            return;
        }

        // Masa seçili değilse (async gecikmeli çağrılarda null olabilir) sessizce çık
        const currentTable = selectedTableRef.current;
        if (!currentTable) return;

        const quantity = weight !== null ? weight : 1;
        const user = getUser();

        authFetch(`/api/tables/${currentTable.id}/fast-add`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId: product.id, quantity: quantity, userId: user ? user.id : null })
        })
            .then(res => res.json())
            .then(data => {
                if (data.error) {
                    throw new Error(data.error);
                }
                setOrderDetail(prev => {
                    const now = Date.now();
                    const keepNote = prev && (now - lastNoteKeystrokeRef.current < 3000);
                    const keepAddr = prev && (now - lastAddressKeystrokeRef.current < 3000);
                    return {
                        ...data.order,
                        note: keepNote ? prev.note : data.order?.note,
                        customerAddress: keepAddr ? prev.customerAddress : data.order?.customerAddress
                    };
                });
                setDiscount(data.order?.discount || 0);
                // Sunucuya tekrar gitmeden stoğu lokal olarak azalt
                setProducts(prev => prev.map(p =>
                    p.id === product.id
                        ? { ...p, stock: p.stock - quantity }
                        : p
                ));
                // Oturum sepetine (anlık özet) ekle
                setSessionCart(prev => ({
                    ...prev,
                    [product.id]: (prev[product.id] || 0) + quantity
                }));
                // Eklenen ürünün satır indexini bul ve numpad için seç
                if (data.order?.OrderItems) {
                    setSelectedProductId(Number(product.id));
                }
            })
            .catch(err => {
                console.error("Sipariş esnasında hata:", err);
                showErrorModal("Ürün eklenemedi: " + err.message);
            });
    };

    // --- DEBOUNCE: Not & Adres güncellemesi (350ms) ---
    const noteTimerRef = useRef(null);
    const addressTimerRef = useRef(null);
    const lastNoteKeystrokeRef = useRef(0);
    const lastAddressKeystrokeRef = useRef(0);

    const formatOrderTime = (ts) => {
        if (!ts) return '--:--';
        try {
            return new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
        } catch {
            return '--:--';
        }
    };

    const syncLocalTableOrderMeta = useCallback((patch) => {
        const tblId = selectedTableRef.current?.id;
        if (!tblId) return;
        const enrichedPatch = { ...patch, updatedAt: new Date().toISOString() };
        setTables(prev => prev.map(t => {
            if (t.id !== tblId || !t.Orders || t.Orders.length === 0) return t;
            const updatedOrders = [...t.Orders];
            updatedOrders[0] = { ...updatedOrders[0], ...enrichedPatch };
            return { ...t, Orders: updatedOrders };
        }));
        setPreviewData(prev => {
            if (!prev[tblId]) return prev;
            return { ...prev, [tblId]: { ...prev[tblId], ...enrichedPatch } };
        });
    }, []);

    const updateOrderNote = useCallback((note) => {
        if (!orderDetail) return;
        // Anlık local state güncelleme (harf yutmayı engelle)
        setOrderDetail(prev => ({ ...prev, note }));
        syncLocalTableOrderMeta({ note });
        lastNoteKeystrokeRef.current = Date.now();

        if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
        noteTimerRef.current = setTimeout(() => {
            noteTimerRef.current = null;
            authFetch(`/api/orders/${orderDetail.id}/note`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note })
            });
        }, 350);
    }, [orderDetail?.id, syncLocalTableOrderMeta]);

    const flushNote = useCallback(() => {
        if (noteTimerRef.current) {
            clearTimeout(noteTimerRef.current);
            noteTimerRef.current = null;
        }
        if (!orderDetail) return;
        const currentNote = orderDetail.note;
        if (currentNote !== undefined) {
            syncLocalTableOrderMeta({ note: currentNote });
            authFetch(`/api/orders/${orderDetail.id}/note`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note: currentNote })
            });
        }
    }, [orderDetail?.id, orderDetail?.note, syncLocalTableOrderMeta]);

    const updateOrderAddress = useCallback((customerAddress) => {
        if (!orderDetail) return;
        setOrderDetail(prev => ({ ...prev, customerAddress }));
        syncLocalTableOrderMeta({ customerAddress });
        lastAddressKeystrokeRef.current = Date.now();

        if (addressTimerRef.current) clearTimeout(addressTimerRef.current);
        addressTimerRef.current = setTimeout(() => {
            addressTimerRef.current = null;
            authFetch(`/api/orders/${orderDetail.id}/address`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerAddress })
            });
        }, 350);
    }, [orderDetail?.id, syncLocalTableOrderMeta]);

    const flushAddress = useCallback(() => {
        if (addressTimerRef.current) {
            clearTimeout(addressTimerRef.current);
            addressTimerRef.current = null;
        }
        if (!orderDetail) return;
        const currentAddr = orderDetail.customerAddress;
        if (currentAddr !== undefined) {
            syncLocalTableOrderMeta({ customerAddress: currentAddr });
            authFetch(`/api/orders/${orderDetail.id}/address`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerAddress: currentAddr })
            });
        }
    }, [orderDetail?.id, orderDetail?.customerAddress, syncLocalTableOrderMeta]);

    const updateOrderStatus = (newStatus) => {
        if (!orderDetail) return;
        authFetch(`/api/orders/${orderDetail.id}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        })
            .then(res => res.json())
            .then(data => {
                if (data && !data.error) {
                    setOrderDetail({ ...orderDetail, status: newStatus });
                }
            });
    };

    const processPayment = (method, cancellationReason) => {
        if (!orderDetail) return;
        authFetch(`/api/orders/${orderDetail.id}/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paymentMethod: method, discount: currentDiscount, cancellationReason })
        })
            .then(res => res.json())
            .then((data) => {
                if (data.error) {
                    showErrorModal(data.error);
                    return;
                }
                setConfirmModal({ ...confirmModal, isOpen: false });
                triggerSuccessFeedback({
                    title: method === 'ikram' ? 'İkram Onaylandı!' : (method === 'iade' ? 'İade İşlemi Tamamlandı!' : 'Sipariş İptal Edildi!'),
                    subtitle: selectedTable?.name || '',
                    sound: method === 'ikram' ? 'order' : 'cancel'
                });
                setSelectedTable(null);
                setOrderDetail(null);
                setDiscount(0);
                setSelectedProductCategory(null);
                fetchTables();
            });
    };

    const resetCashierOrderState = () => {
        setSelectedTable(null);
        setOrderDetail(null);
        setDiscount(0);
        setSelectedProductCategory(null);
        fetchTables();
        setHashSafely('');
    };

    const handleCashPayment = () => {
        if (!orderDetail) return;
        setConfirmModal({
            isOpen: true,
            title: t('cashPayment'),
            message: `${t('total')} ${finalPayableAmount} TL ${t('paymentConfirmCash')}`,
            onConfirm: () => {
                authFetch(`/api/orders/${orderDetail.id}/pay`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ paymentMethod: 'cash', discount: currentDiscount })
                })
                    .then(res => res.json())
                    .then((data) => {
                        if (data.error) {
                            showErrorModal(data.error);
                            return;
                        }
                        setConfirmModal({ ...confirmModal, isOpen: false });
                        triggerSuccessFeedback({
                            title: 'Ödeme Alındı!',
                            subtitle: `💵 Nakit • ${selectedTable?.name || ''}`,
                            amount: `${formatPrice(finalPayableAmount)} TL`
                        });
                        resetCashierOrderState();
                    })
                    .catch(err => showErrorModal(err.message));
            }
        });
    };

    const handlePosPayment = () => {
        if (!orderDetail) return;
        setConfirmModal({
            isOpen: true,
            title: t('posPayment'),
            message: `${t('total')} ${finalPayableAmount} TL ${t('paymentConfirmPos')}`,
            onConfirm: () => {
                authFetch(`/api/orders/${orderDetail.id}/pay`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ paymentMethod: 'pos', discount: currentDiscount })
                })
                    .then(res => res.json())
                    .then((data) => {
                        if (data.error) {
                            showErrorModal(data.error);
                            return;
                        }
                        setConfirmModal({ ...confirmModal, isOpen: false });
                        triggerSuccessFeedback({
                            title: 'Ödeme Alındı!',
                            subtitle: `💳 Kart (POS) • ${selectedTable?.name || ''}`,
                            amount: `${formatPrice(finalPayableAmount)} TL`
                        });
                        resetCashierOrderState();
                    })
                    .catch(err => showErrorModal(err.message));
            }
        });
    };

    const handleMixedPayment = () => {
        if (!orderDetail) return;
        setConfirmModal({
            isOpen: true,
            title: t('mixedPayment'),
            message: `${t('total')} ${finalPayableAmount} TL ${t('paymentConfirmMixed')}`,
            onConfirm: () => {
                authFetch(`/api/orders/${orderDetail.id}/pay`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ paymentMethod: 'nakit_pos', discount: currentDiscount })
                })
                    .then(res => res.json())
                    .then((data) => {
                        if (data.error) {
                            showErrorModal(data.error);
                            return;
                        }
                        setConfirmModal({ ...confirmModal, isOpen: false });
                        triggerSuccessFeedback({
                            title: 'Ödeme Alındı!',
                            subtitle: `💵💳 Nakit / POS • ${selectedTable?.name || ''}`,
                            amount: `${formatPrice(finalPayableAmount)} TL`
                        });
                        resetCashierOrderState();
                    })
                    .catch(err => showErrorModal(err.message));
            }
        });
    };

    const handleIkramPayment = () => {
        setConfirmModal({
            isOpen: true,
            title: t('ikram'),
            message: t('paymentConfirmIkram'),
            onConfirm: () => processPayment('ikram')
        });
    };

    const handleIadePayment = () => {
        setReasonModal({
            isOpen: true,
            type: 'iade',
            inputValue: 'Hatalı ürün',
            title: t('iade'),
            message: 'İade sebebini giriniz:'
        });
    };

    const handleCancelPayment = () => {
        setReasonModal({
            isOpen: true,
            type: 'cancelled',
            inputValue: 'Hatalı giriş',
            title: t('cancelOrder'),
            message: 'İptal sebebini giriniz:'
        });
    };

    const handleReasonConfirm = () => {
        const { type, inputValue } = reasonModal;
        if (!type) return;

        setReasonModal({ ...reasonModal, isOpen: false });

        if (type === 'iade') {
            setConfirmModal({
                isOpen: true,
                title: t('iade'),
                message: t('paymentConfirmIade'),
                onConfirm: () => processPayment('iade', inputValue)
            });
        } else if (type === 'cancelled') {
            setConfirmModal({
                isOpen: true,
                title: t('cancelOrder'),
                message: t('cancelOrderConfirm'),
                onConfirm: () => processPayment('cancelled', inputValue)
            });
        }
    };

    const openCreditModal = (mode = 'payment') => {
        const resolvedMode = typeof mode === 'string' ? mode : 'payment';
        setCreditModalMode(resolvedMode);
        setCreditCustomerSearch('');
        fetchCustomers().then((list) => {
            if (orderDetail?.CustomerId && Array.isArray(list)) {
                const matched = list.find(c => c.id === orderDetail.CustomerId);
                if (matched) setSelectedCustomer(matched);
            }
        });
        setShowCreditModal(true);
    };

    const handleSelectCustomerForAddress = () => {
        if (!selectedCustomer) {
            setConfirmModal({
                isOpen: true,
                title: t('error'),
                message: t('selectCustomerWarning'),
                onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                singleButton: true
            });
            return;
        }
        const formattedAddress = [selectedCustomer.name, selectedCustomer.phone, selectedCustomer.note]
            .filter(Boolean)
            .join(' • ');
        setOrderDetail(prev => prev ? ({ ...prev, customerAddress: formattedAddress, CustomerId: selectedCustomer.id }) : prev);
        syncLocalTableOrderMeta({ customerAddress: formattedAddress });
        if (orderDetail?.id) {
            authFetch(`/api/orders/${orderDetail.id}/address`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerAddress: formattedAddress, customerId: selectedCustomer.id })
            }).catch(console.error);
        }
        setShowCreditModal(false);
    };

    const handleAddCustomer = () => {
        if (!newCustomerName) {
            setConfirmModal({
                isOpen: true,
                title: t('error'),
                message: t('enterName'),
                onConfirm: () => setConfirmModal({ ...confirmModal, isOpen: false }),
                singleButton: true
            });
            return;
        }
        authFetch('/api/customers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: newCustomerName, phone: newCustomerPhone, initialBalance: newCustomerBalance })
        })
            .then(res => res.json())
            .then(() => {
                setNewCustomerName('');
                setNewCustomerPhone('');
                setNewCustomerBalance('');
                fetchCustomers();
            });
    };

    const handlePrint = () => {
        setShowPrintModal(true);
    };

    const handlePrintProcess = (method) => {
        setPrintPaymentMethod(method);

        // Wait for state update to reflect in receipt
        setTimeout(() => {
            window.print();

            // Auto Pay
            authFetch(`/api/orders/${orderDetail.id}/pay`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(method.paymentMethod === 'split' ? { ...method, discount: currentDiscount } : { paymentMethod: method, discount: currentDiscount })
            })
                .then(res => res.json())
                .then((data) => {
                    if (data.error) {
                        setPrintPaymentMethod(null);
                        showErrorModal(data.error);
                        return;
                    }
                    setShowPrintModal(false);
                    setPrintPaymentMethod(null);
                    triggerSuccessFeedback({
                        title: 'Ödeme & Fiş Onaylandı!',
                        subtitle: `🖨️ ${selectedTable?.name || ''}`,
                        amount: `${formatPrice(finalPayableAmount)} TL`
                    });
                    resetCashierOrderState();
                })
                .catch(err => {
                    setPrintPaymentMethod(null);
                    showErrorModal(err.message);
                });
        }, 100);
    };

    const handleSplitPaymentConfirm = (paymentData) => {
        setShowSplitPaymentModal(false);

        authFetch(`/api/orders/${orderDetail.id}/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(paymentData.paymentMethod === 'split' ? { ...paymentData, discount: currentDiscount } : { paymentMethod: paymentData, discount: currentDiscount })
        })
            .then(res => res.json())
            .then((data) => {
                if (data.error) {
                    showErrorModal(data.error);
                    return;
                }
                const paidAmt = paymentData?.payments?.[0]?.amount;
                triggerSuccessFeedback({
                    title: 'Parçalı Ödeme Alındı!',
                    subtitle: `✂️ ${selectedTable?.name || 'Kısmi Tahsilat'}`,
                    amount: paidAmt ? `${formatPrice(paidAmt)} TL` : ''
                });
                fetchTables();
                if (selectedTable) {
                    authFetch(`/api/tables/${selectedTable.id}/active-order`)
                        .then(res => res.json())
                        .then(data => setOrderDetail(data));
                }
            })
            .catch(err => {
                showErrorModal(err.message);
            });
    };

    const handleSplitPaymentClick = () => {
        setShowPrintModal(false);
        setShowSplitPaymentModal(true);
    };

    const handlePrintOnly = () => {
        setPrintPaymentMethod(null);
        setTimeout(() => {
            window.print();
        }, 100);
    };

    const handleCreditPayment = () => {
        if (!selectedCustomer) {
            setConfirmModal({
                isOpen: true,
                title: t('error'),
                message: t('selectCustomerWarning'),
                onConfirm: () => setConfirmModal({ ...confirmModal, isOpen: false }),
                noButtons: false,
                singleButton: true // Assuming ConfirmationModal supports or ignore cancel
            });
            return;
        }

        authFetch(`/api/orders/${orderDetail.id}/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paymentMethod: 'credit', customerId: selectedCustomer.id, discount: currentDiscount })
        })
            .then(res => res.json())
            .then((data) => {
                if (data?.error) {
                    showErrorModal(data.error);
                    return;
                }
                triggerSuccessFeedback({
                    title: 'Veresiye Kaydedildi!',
                    subtitle: `📒 ${selectedCustomer.name}`,
                    amount: `${formatPrice(finalPayableAmount)} TL`,
                    sound: 'order'
                });

                setShowCreditModal(false);
                setSelectedTable(null);
                setOrderDetail(null);
                setDiscount(0);
                setSelectedProductCategory(null);
                fetchTables();
            });
    };

    const handleMoveTable = (targetTableId) => {
        if (!selectedTable) return;

        authFetch('/api/tables/move', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceTableId: selectedTable.id, targetTableId })
        })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    setShowMoveModal(false);
                    setSelectedTable(null);
                    setOrderDetail(null);
                    setDiscount(0);
                    setSelectedProductCategory(null);
                    fetchTables();
                } else {
                    setConfirmModal({
                        isOpen: true,
                        title: t('error'),
                        message: 'Hata: ' + (data.error || 'Masa taşınamadı'),
                        onConfirm: () => setConfirmModal({ ...confirmModal, isOpen: false }),
                        singleButton: true
                    });
                }
            });
    };

    const handleMergeTable = (targetTableId) => {
        if (!selectedTable) return;

        authFetch('/api/tables/merge', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sourceTableId: selectedTable.id, targetTableId })
        })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    setShowMergeModal(false);
                    setSelectedTable(null);
                    setOrderDetail(null);
                    setDiscount(0);
                    setSelectedProductCategory(null);
                    fetchTables();
                } else {
                    setConfirmModal({
                        isOpen: true,
                        title: t('error'),
                        message: 'Hata: ' + (data.error || 'Masa birleştirilemedi'),
                        onConfirm: () => setConfirmModal({ ...confirmModal, isOpen: false }),
                        singleButton: true
                    });
                }
            });
    };

    const updateSplitSelection = (productId, change, maxQty) => {
        setSplitSelection(prev => {
            const current = prev[productId] || 0;
            const newQty = Math.max(0, Math.min(maxQty, current + change));
            return { ...prev, [productId]: newQty };
        });
    };

    const handleSplitConfirm = (createNew = false) => {
        const itemsToTransfer = [];
        Object.keys(splitSelection).forEach(prodId => {
            const qty = splitSelection[prodId];
            if (qty > 0) {
                itemsToTransfer.push({ productId: parseInt(prodId), quantity: qty });
            }
        });

        if (itemsToTransfer.length === 0) {
            alert('Lütfen taşınacak ürünleri seçin.');
            return;
        }

        if (!createNew && !splitTargetId) {
            alert('Lütfen hedef masayı seçin veya "Yeni Masaya Ayır" seçeneğini kullanın.');
            return;
        }

        authFetch('/api/orders/transfer-items', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sourceTableId: selectedTable.id,
                targetTableId: createNew ? null : splitTargetId,
                createNewTable: createNew,
                items: itemsToTransfer
            })
        })
            .then(res => res.json())
            .then(data => {
                if (data.error) {
                    alert('Hata: ' + data.error);
                } else {
                    setShowSplitModal(false);
                    setSplitSelection({});
                    setSplitTargetId(null);
                    setOrderDetail(null);
                    setSelectedTable(null);
                    fetchTables();
                    alert(createNew ? 'Yeni masa oluşturuldu ve ürünler taşındı.' : 'Masa başarıyla bölündü/taşındı.');
                }
            })
            .catch(err => alert('İşlem hatası: ' + err.message));
    };

    const fetchHistory = (page = 1) => {
        authFetch(`/api/orders/history?page=${page}&limit=20`)
            .then(res => res.json())
            .then(data => {
                setHistoryOrders(data.orders || []);
                setHistoryPage(data.currentPage || 1);
                setHistoryTotalPages(data.totalPages || 1);
                setHistoryDailyTurnover(data.dailyTurnover || 0);
                setHistoryDailyCash(data.dailyCash || 0);
                setHistoryDailyPos(data.dailyPos || 0);
            });
    };

    const openHistoryModal = () => {
        fetchHistory(1);
        setShowHistoryModal(true);
    };

    useEffect(() => {
        if (showCourierModal) {
            authFetch('/api/cashier/couriers')
                .then(res => res.json())
                .then(data => {
                    if (Array.isArray(data)) setCourierList(data);
                });
        }
    }, [showCourierModal]);

    const handleCourierCashIn = (courierId) => {
        setCashInCourierId(courierId);
        setCashInAmount("");
        setCashInDescription("Günlük Bozukluk");
    };

    const submitCourierCashIn = () => {
        if (!cashInAmount || isNaN(cashInAmount)) {
            alert("Lütfen geçerli bir tutar girin.");
            return;
        }

        authFetch(`/api/cashier/couriers/${cashInCourierId}/cash-in`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount: cashInAmount, description: cashInDescription })
        })
        .then(res => res.json())
        .then(data => {
            if (data.error) {
                alert(data.error);
            } else {
                setCashInCourierId(null);
                setCashInAmount("");
                if (showCourierModal) {
                    authFetch('/api/cashier/couriers')
                        .then(res => res.json())
                        .then(data => { if (Array.isArray(data)) setCourierList(data); });
                }
            }
        });
    };

    const handleCourierReset = (courierId, courierName) => {
        setConfirmModal({
            isOpen: true,
            title: 'Kuryeyi Sıfırla',
            message: `${courierName} kuryesini sıfırlamak istediğinize emin misiniz? Teslim edilen siparişlerin boşaltılabilir masaları temizlenecek.`,
            singleButton: false,
            onConfirm: () => {
                setConfirmModal(prev => ({ ...prev, isOpen: false }));
                authFetch(`/api/cashier/couriers/${courierId}/reset`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' }
                })
                .then(res => res.json())
                .then(data => {
                    if (data.error) {
                        showErrorModal(data.error);
                    } else {
                        setConfirmModal({
                            isOpen: true,
                            title: 'Başarılı',
                            message: data.message || 'Kurye sıfırlandı!',
                            singleButton: true,
                            onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false }))
                        });
                        authFetch('/api/cashier/couriers')
                            .then(res => res.json())
                            .then(list => { if (Array.isArray(list)) setCourierList(list); });
                    }
                })
                .catch(err => showErrorModal(err.message || 'İşlem başarısız'));
            }
        });
    };

    const handleCourierColorChange = async (courierId, newColor) => {
        try {
            const res = await authFetch(`/api/cashier/couriers/${courierId}/color`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ color: newColor })
            });
            const data = await res.json();
            if (data.success) {
                setCourierList(prev => prev.map(c => c.id === courierId ? { ...c, color: newColor } : c));
                fetchTables();
            }
        } catch (err) {
            console.error('Kurye rengi kaydedilemedi:', err);
        }
    };

    const handleEditPaymentSubmit = async (orderId, newMethod) => {
        try {
            const response = await fetch(`/api/orders/${orderId}/payment-method`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                },
                body: JSON.stringify({ paymentMethod: newMethod })
            });
            if (response.ok) {
                setEditPaymentModal({ isOpen: false, order: null });
                fetchHistory(historyPage);
            } else {
                const data = await response.json();
                showErrorModal(data.error || 'Güncelleme başarısız');
            }
        } catch (error) {
            showErrorModal('Sunucu hatası: ' + error.message);
        }
    };

    const reprintOrder = (order) => {
        setOrderDetail(order);

        // Ödeme detaylarını ayarla
        if (order.paymentMethod === 'split' && order.payments) {
            setPrintPaymentMethod({ paymentMethod: 'split', payments: order.payments });
        } else {
            setPrintPaymentMethod(order.paymentMethod);
        }

        // Render için kısa bekleme ve yazdır
        setTimeout(() => {
            window.print();
            // Temizlik
            setPrintPaymentMethod(null);
        }, 200);
    };

    const decreaseItem = (item, isWaste = false) => {
        if (!orderDetail) return;
        const pid = resolveProductIdFromOrderLine(item);
        if (pid == null) return;
        authFetch(`/api/orders/${orderDetail.id}/items/decrease`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId: pid, isWaste })
        })
            .then(res => res.json())
            .then((data) => {
                if (data.error) {
                    showErrorModal(data.error);
                    return;
                }
                // SessionCart'ı da 1 azalt (0'ın altına düşmesin, 0 ise key'i sil)
                setSessionCart(prev => {
                    const current = prev[pid] || 0;
                    if (current <= 1) {
                        const next = { ...prev };
                        delete next[pid];
                        return next;
                    }
                    return { ...prev, [pid]: current - 1 };
                });
                authFetch(`/api/tables/${selectedTable.id}/active-order`)
                    .then(res => res.json())
                    .then(orderData => {
                        setOrderDetail(orderData);
                        setDiscount(orderData?.discount || 0);
                        fetchProducts();
                    });
            })
            .catch(err => showErrorModal(err.message));
    };

    const removeOrderLine = (item) => {
        if (!orderDetail) return;
        const pid = resolveProductIdFromOrderLine(item);
        if (pid == null) return;
        const removedQty = item.quantity || 1;

        authFetch(`/api/orders/${orderDetail.id}/items/decrease`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId: pid, decreaseQty: removedQty })
        })
            .then(res => res.json())
            .then((data) => {
                if (data.error) {
                    showErrorModal(data.error);
                    return;
                }
                // SessionCart'tan tüm satırı sil
                setSessionCart(prev => {
                    const next = { ...prev };
                    if (next[pid] !== undefined) {
                        next[pid] = Math.max(0, (next[pid] || 0) - removedQty);
                        if (next[pid] <= 0) delete next[pid];
                    }
                    return next;
                });
                authFetch(`/api/tables/${selectedTable.id}/active-order`)
                    .then(res => res.json())
                    .then(orderData => {
                        setOrderDetail(orderData);
                        setDiscount(orderData?.discount || 0);
                        fetchProducts();
                    });
            })
            .catch(err => showErrorModal(err.message));
    };

    const handleAddDiscount = () => {
        setShowDiscountModal(true);
    };

    const handleDiscountConfirm = (numAmount) => {
        authFetch(`/api/orders/${orderDetail.id}/discount`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ discount: numAmount })
        })
            .then(res => res.json())
            .then(data => {
                if (data.success) {
                    setDiscount(data.discount);
                    setShowDiscountModal(false);
                }
            });
    };

    const handleMobileClassicBack = async () => {
        if (window.location.hash) {
            window.history.back();
        } else {
            if (viewStep === 2) {
                await rollbackUnsavedCartAndExit(tableCategory ? 1 : 0, tableCategory);
                fetchTables();
            } else if (viewStep === 1) {
                setViewStep(0);
                setTableCategory(null);
            }
        }
    };



    return (
        <div
            className="cashier-dashboard safe-area-page"
            style={{
                padding: '0',
                minHeight: '100vh',
                height: '100vh',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
                background: isClassicMobileOrderLayout ? (isDark ? 'var(--bg-body)' : '#ffffff') : (isDark ? 'var(--bg-body)' : '#ffffff')
            }}>
            <style>{`
                /* ---- Tool Buttons ---- */
                html.light-mode .tool-btn {
                    background: #ffffff !important;
                    border: 1px solid #d1d5db !important;
                    color: #111827 !important;
                    box-shadow: 0 2px 4px rgba(0,0,0,0.1) !important;
                }
                html.light-mode .tool-btn:hover {
                    background: #f3f4f6 !important;
                    border-color: var(--accent-color) !important;
                    transform: translateY(-2px) !important;
                }
                html.light-mode .tool-btn .tool-label,
                html.light-mode .tool-btn .tool-icon {
                    color: #111827 !important;
                    opacity: 1 !important;
                }
                html.light-mode .tool-btn.cancel {
                    background: #fef2f2 !important;
                    border-color: #f87171 !important;
                }
                html.light-mode .tool-btn.cancel .tool-label,
                html.light-mode .tool-btn.cancel .tool-icon {
                    color: #ef4444 !important;
                }

                /* ---- Category Tab Cards ---- */
                html.light-mode .cashier-cat-tab-inactive {
                    background: #ffffff !important;
                    border: 1px solid #e5e7eb !important;
                    color: #374151 !important;
                }
                html.light-mode .cashier-cat-tab-inactive .cat-icon,
                html.light-mode .cashier-cat-tab-inactive .cat-label {
                    color: #374151 !important;
                }
                html.light-mode .cashier-cat-tab-inactive:hover {
                    background: #f9fafb !important;
                    border-color: #d1d5db !important;
                }

                /* ---- Table Card Content ---- */
                html.light-mode .cashier-table-name { color: #111827 !important; }
                html.light-mode .cashier-table-status { color: #6b7280 !important; }
                html.light-mode .cashier-table-amount {
                    background: rgba(0,0,0,0.05) !important;
                    border: 1px solid rgba(0,0,0,0.1) !important;
                }

                /* ---- Order Panel ---- */
                html.light-mode .cashier-order-item-name { color: #111827 !important; }
                html.light-mode .cashier-order-item-qty { color: #6b7280 !important; }
                html.light-mode .cashier-numpad-key {
                    background: #f3f4f6 !important;
                    border: 1px solid #e5e7eb !important;
                    color: #111827 !important;
                }
                html.light-mode .cashier-numpad-key:hover {
                    background: #e5e7eb !important;
                }
                html.light-mode .cashier-numpad-key.backspace {
                    background: rgba(217,119,6,0.08) !important;
                    border-color: rgba(217,119,6,0.25) !important;
                    color: #d97706 !important;
                }
                html.light-mode .cashier-numpad-key.clear {
                    background: rgba(220,38,38,0.06) !important;
                    border-color: rgba(220,38,38,0.2) !important;
                    color: #dc2626 !important;
                }

                /* ---- Product List ---- */
                html.light-mode .cashier-product-name { color: #111827 !important; }
                html.light-mode .cashier-product-stock { color: #6b7280 !important; }

                /* ---- Receipt/Order Summary ---- */
                html.light-mode .cashier-summary-row { color: #374151 !important; }
                html.light-mode .cashier-summary-label { color: #6b7280 !important; }
                html.light-mode .cashier-hourly-row { color: #4338ca !important; }
                html.light-mode .cashier-discount-row { color: #dc2626 !important; }

                /* ---- Order Preview Popup on Hover ---- */
                html.light-mode .cashier-preview-popup {
                    background: #ffffff !important;
                    border: 1px solid #e5e7eb !important;
                    color: #111827 !important;
                }
                html.light-mode .cashier-preview-item { color: #374151 !important; }

                /* ---- Session cart badge ---- */
                html.light-mode .cashier-session-badge {
                    background: rgba(217,119,6,0.08) !important;
                    border: 1px dashed rgba(217,119,6,0.3) !important;
                }
                html.light-mode .cashier-session-badge-label { color: #d97706 !important; }
                html.light-mode .cashier-session-tag {
                    background: #f3f4f6 !important;
                    border: 1px solid #e5e7eb !important;
                    color: #374151 !important;
                }

                /* ---- Empty state ---- */
                html.light-mode .cashier-empty-icon { color: rgba(0,0,0,0.15) !important; }
                html.light-mode .cashier-empty-text { color: #9ca3af !important; }

                /* ---- Cancel payment button ---- */
                html.light-mode .cashier-cancel-pay-btn {
                    color: #dc2626 !important;
                    border-color: rgba(220,38,38,0.3) !important;
                    background: rgba(220,38,38,0.06) !important;
                }
            `}</style>
            <DashboardHeader 
                title={`${shopName} - ${t('cashier')}`}
                onLogoClick={() => { if (selectedTable) rollbackUnsavedCartAndExit(); else setSelectedTable(null); }}
                extraActionBeforeLogout={
                    <>
                        {getUser()?.role === 'admin' && (
                            <button
                                onClick={() => navigate('/admin')}
                                title="Yönetici Paneline Dön"
                                className="dashboard-header__logout"
                                style={{
                                    backgroundColor: isDark ? 'rgba(242, 202, 80, 0.16)' : 'rgba(245, 158, 11, 0.14)',
                                    color: isDark ? '#f2ca50' : '#92400e',
                                    border: isDark ? '1px solid rgba(242, 202, 80, 0.35)' : '1px solid rgba(217, 119, 6, 0.4)',
                                    padding: isMobile ? '0 8px' : '6px 10px',
                                    whiteSpace: 'nowrap',
                                    flexShrink: 0
                                }}
                            >
                                ← Admin
                            </button>
                        )}
                        {isMobile && (
                            <button
                                onClick={() => setShowMobileKitchenModal(true)}
                                className="dashboard-header__logout"
                                style={{ backgroundColor: '#e67e22', width: '34px', padding: 0 }}
                            >
                                👨‍🍳
                            </button>
                        )}
                    </>
                }
            >
                <div
                    className="cashier-header-tools"
                    style={{
                        display: 'flex',
                        flexWrap: 'nowrap',
                        overflowX: 'auto',
                        gap: '8px',
                        width: 'auto',
                        paddingBottom: isMobile ? '4px' : '0',
                        WebkitOverflowScrolling: 'touch',
                        scrollbarWidth: 'none', // for firefox
                        msOverflowStyle: 'none' // for IE
                    }}>
                    <style>{`
                        .cashier-header-tools::-webkit-scrollbar {
                            display: none;
                        }
                    `}</style>
                    <button
                        onClick={() => setShowCourierModal(true)}
                        className="cashier-nav-btn primary"
                        title="Kurye Yönetimi">
                        🛵 {(isMobile || isCompactHeader) ? 'Kurye' : 'Kurye Yönetimi'}
                    </button>
                    <button
                        onClick={openHistoryModal}
                        className="cashier-nav-btn"
                        title={t('pastOrders')}>
                        📜 {(isMobile || isCompactHeader) ? 'Geçmiş' : t('pastOrders')}
                    </button>
                    <button
                        onClick={() => setShowAddCustomerModal(true)}
                        className="cashier-nav-btn"
                        title={t('addCustomer')}>
                        ➕ {(isMobile || isCompactHeader) ? 'Müşteri' : t('addCustomer')}
                    </button>
                    <button
                        onClick={() => window.location.href = '/credit-book'}
                        className="cashier-nav-btn"
                        title={t('creditBook')}>
                        📒 {(isMobile || isCompactHeader) ? 'Veresiye' : t('creditBook')}
                    </button>
                    <button
                        onClick={() => setShowExpenseModal(true)}
                        className="cashier-nav-btn"
                        title="Gider Ekle">
                        💸 {(isMobile || isCompactHeader) ? 'Gider' : 'Gider Ekle'}
                    </button>

                    {settings?.enableExperimental === true && (
                        <button onClick={() => authFetch('/api/scale/simulate', {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                                'Authorization': `Bearer ${localStorage.getItem('token')}`
                            },
                            body: JSON.stringify({ enable: true })
                        }).then(() => alert('Terazi Simülasyonu Başladı (Rastgele Ağırlık)!'))} className="cashier-nav-btn" title="Terazi Simülasyonu">⚖️ Simüle Et</button>
                    )}
                </div>
            </DashboardHeader>

            {isMobile && viewStep === 2 && selectedTable && (
                <nav className="cashier-order-nav" aria-label="Masa sipariş görünümü">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div className="cashier-order-nav__table">
                            <span className="material-symbols-outlined" aria-hidden="true">table_restaurant</span>
                            <span>{selectedTable.name}</span>
                        </div>
                        <button 
                            onClick={handleMobileClassicBack} 
                            style={{ 
                                display: 'flex', alignItems: 'center', gap: '4px', 
                                background: 'transparent', border: '1px solid var(--border-color)', 
                                color: 'var(--text-main)', borderRadius: '6px', 
                                padding: '4px 8px', fontSize: '0.8rem', fontWeight: 'bold' 
                            }}
                        >
                            <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>arrow_back</span>
                            Geri
                        </button>
                    </div>
                    <div className="cashier-order-nav__tabs">
                        <button
                            type="button"
                            onClick={() => {
                                setActiveMobileTab('menu');
                                persistCashierView(selectedTable.id, 'menu');
                            }}
                            className={`cashier-order-nav__tab ${activeMobileTab === 'menu' ? 'active' : ''}`}
                        >
                            <span className="material-symbols-outlined" aria-hidden="true">restaurant_menu</span>
                            Ürünler
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setActiveMobileTab('receipt');
                                persistCashierView(selectedTable.id, 'receipt');
                            }}
                            className={`cashier-order-nav__tab ${activeMobileTab === 'receipt' ? 'active' : ''}`}
                        >
                            <span className="material-symbols-outlined" aria-hidden="true">receipt_long</span>
                            Adisyon
                            {regularOrderItems.length > 0 && (
                                <span className="cashier-order-nav__count">{regularOrderItems.length}</span>
                            )}
                        </button>
                    </div>
                </nav>
            )}

            {/* SAĞ TIKLA CONTEXT MENU */}
            {contextMenu && (
                <>
                    {/* Backdrop - tıklayınca kapat */}
                    <div
                        onClick={() => setContextMenu(null)}
                        onContextMenu={(e) => { e.preventDefault(); setContextMenu(null); }}
                        style={{
                            position: 'fixed', inset: 0, zIndex: 9998
                        }}
                    />
                    {/* Context Menu Panel */}
                    <div
                        ref={contextMenuRef}
                        style={{
                            position: 'fixed',
                            left: Math.min(contextMenu.x, window.innerWidth - 280),
                            top: Math.min(contextMenu.y, window.innerHeight - 350),
                            zIndex: 9999,
                            minWidth: '260px',
                            maxWidth: '320px',
                            background: isDark
                                ? 'rgba(22, 20, 18, 0.97)'
                                : 'rgba(255,255,255,0.98)',
                            border: `1px solid ${isDark ? 'rgba(242,202,80,0.3)' : '#e5e7eb'}`,
                            borderRadius: '14px',
                            boxShadow: isDark
                                ? '0 8px 32px rgba(0,0,0,0.6), 0 0 0 1px rgba(242,202,80,0.1)'
                                : '0 8px 32px rgba(0,0,0,0.18)',
                            overflow: 'hidden',
                            backdropFilter: 'blur(16px)',
                            animation: 'fadeInScale 0.15s ease'
                        }}
                    >
                        {/* Başlık */}
                        <div style={{
                            padding: '12px 16px',
                            borderBottom: `1px solid ${isDark ? 'rgba(242,202,80,0.15)' : '#f3f4f6'}`,
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between'
                        }}>
                            <div>
                                <div style={{ fontWeight: 700, fontSize: '14px', color: isDark ? '#f2ca50' : '#111827' }}>
                                    🍽️ {contextMenu.table.name}
                                </div>
                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                    {contextMenu.table.status === 'occupied' ? '🔴 Dolu' : '⚪ Boş'}
                                </div>
                            </div>
                            <button
                                onClick={() => setContextMenu(null)}
                                style={{
                                    background: 'none', border: 'none', cursor: 'pointer',
                                    color: isDark ? '#9ca3af' : '#6b7280', fontSize: '16px',
                                    padding: '4px', borderRadius: '6px', lineHeight: 1
                                }}
                            >✕</button>
                        </div>

                        {/* Sipariş İçeriği */}
                        {contextMenu.table.status === 'occupied' ? (
                            <>
                                <div style={{
                                    padding: '8px 16px 4px',
                                    fontSize: '11px', fontWeight: 600,
                                    color: isDark ? '#9ca3af' : '#6b7280',
                                    textTransform: 'uppercase', letterSpacing: '0.05em'
                                }}>
                                    Sipariş İçeriği
                                </div>
                                <div style={{
                                    maxHeight: '200px', overflowY: 'auto',
                                    padding: '4px 8px'
                                }}>
                                    {contextMenu.items.length === 0 ? (
                                        <div style={{ padding: '16px', textAlign: 'center', color: isDark ? '#9ca3af' : '#6b7280', fontSize: '13px' }}>
                                            ⏳ Yükleniyor...
                                        </div>
                                    ) : contextMenu.items.map((item, idx) => (
                                        <div key={idx} style={{
                                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                            padding: '8px 8px',
                                            borderRadius: '8px',
                                            background: idx % 2 === 0
                                                ? (isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)')
                                                : 'transparent',
                                            gap: '8px'
                                        }}>
                                            <span style={{
                                                fontSize: '13px',
                                                color: 'var(--text-main)',
                                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                                flex: 1
                                            }}>
                                                {item.Product?.name || '—'}
                                            </span>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                                <span style={{
                                                    background: isDark ? 'rgba(242,202,80,0.15)' : 'rgba(245,158,11,0.12)',
                                                    color: isDark ? '#f2ca50' : '#b45309',
                                                    fontWeight: 700, fontSize: '13px',
                                                    padding: '1px 7px', borderRadius: '6px'
                                                }}>
                                                    x{item.quantity}
                                                </span>
                                                {item.price && (
                                                    <span style={{ fontSize: '12px', color: isDark ? '#9ca3af' : '#6b7280' }}>
                                                        {(parseFloat(item.price) * item.quantity).toFixed(2)} TL
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                    {contextMenu.table.Orders?.[0]?.customerAddress && (
                                        <div style={{
                                            marginTop: '6px', padding: '7px 10px', borderRadius: '8px',
                                            background: isDark ? 'rgba(179,136,255,0.14)' : 'rgba(124,58,237,0.08)',
                                            border: `1px solid ${isDark ? 'rgba(179,136,255,0.4)' : 'rgba(124,58,237,0.3)'}`,
                                            color: isDark ? '#e0c6ff' : '#6d28d9',
                                            fontSize: '12px', fontWeight: 600, wordBreak: 'break-word'
                                        }}>
                                            👤 {contextMenu.table.Orders[0].customerAddress}
                                        </div>
                                    )}
                                    {contextMenu.table.Orders?.[0]?.note && (
                                        <div style={{
                                            marginTop: '6px', padding: '7px 10px', borderRadius: '8px',
                                            background: isDark ? 'rgba(247,160,15,0.12)' : 'rgba(217,119,6,0.08)',
                                            border: `1px dashed ${isDark ? 'rgba(255,195,123,0.45)' : 'rgba(217,119,6,0.4)'}`,
                                            color: isDark ? '#ffc37b' : '#d97706',
                                            fontSize: '12px', fontWeight: 600, wordBreak: 'break-word'
                                        }}>
                                            📝 {contextMenu.table.Orders[0].note}
                                        </div>
                                    )}
                                    {(contextMenu.table.Orders?.[0]?.createdAt || contextMenu.table.Orders?.[0]?.updatedAt) && (
                                        <div style={{
                                            marginTop: '6px', padding: '6px 10px', borderRadius: '8px',
                                            background: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
                                            border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)'}`,
                                            color: isDark ? '#d1d5db' : '#4b5563',
                                            fontSize: '11px', fontWeight: 600, display: 'flex', justifyContent: 'space-between', gap: '8px'
                                        }}>
                                            <span>🕒 İlk: {formatOrderTime(contextMenu.table.Orders[0].createdAt)}</span>
                                            <span>🔄 Son: {formatOrderTime(contextMenu.table.Orders[0].updatedAt || contextMenu.table.Orders[0].createdAt)}</span>
                                        </div>
                                    )}
                                </div>
                                {/* Toplam */}
                                {contextMenu.items.length > 0 && (
                                    <div style={{
                                        borderTop: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#f3f4f6'}`,
                                        padding: '10px 16px',
                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                                    }}>
                                        <span style={{ fontSize: '13px', color: 'var(--text-muted)', fontWeight: 600 }}>Toplam</span>
                                        <span style={{ fontWeight: 800, fontSize: '15px', color: isDark ? '#f2ca50' : '#b45309' }}>
                                            {contextMenu.table.Orders?.[0]?.totalAmount
                                                ? `${(parseFloat(contextMenu.table.Orders[0].totalAmount) - (parseFloat(contextMenu.table.Orders[0].discount) || 0)).toFixed(2)} TL`
                                                : `${contextMenu.items.reduce((sum, i) => sum + (parseFloat(i.price || 0) * i.quantity), 0).toFixed(2)} TL`
                                            }
                                        </span>
                                    </div>
                                )}
                            </>
                        ) : (
                            <div style={{ padding: '24px 16px', textAlign: 'center', color: isDark ? '#9ca3af' : '#6b7280', fontSize: '13px' }}>
                                Bu masa şu an boş
                            </div>
                        )}

                        {/* Alt Aksiyonlar */}
                        <div style={{
                            borderTop: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#f3f4f6'}`,
                            padding: '8px'
                        }}>
                            <button
                                onClick={() => { handleTableClick(contextMenu.table); setContextMenu(null); }}
                                style={{
                                    width: '100%', padding: '9px 12px', borderRadius: '8px',
                                    background: isDark ? 'rgba(242,202,80,0.12)' : 'rgba(245,158,11,0.1)',
                                    border: `1px solid ${isDark ? 'rgba(242,202,80,0.25)' : 'rgba(245,158,11,0.3)'}`,
                                    color: isDark ? '#f2ca50' : '#b45309',
                                    fontWeight: 600, fontSize: '13px', cursor: 'pointer',
                                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px'
                                }}
                            >
                                🚀 Masaya Git
                            </button>
                        </div>
                    </div>
                </>
            )}

            {/* YUKARIDAN GELEN FLOATING POP-UP BİLDİRİM */}
            {waiterCallAlert && (
                <div 
                    className="top-floating-popup"
                    style={{
                        position: 'fixed',
                        top: '18px',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        zIndex: 10001,
                        maxWidth: '92vw',
                        width: '440px',
                        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.98)',
                        border: `1.5px solid ${isDark ? 'rgba(242, 202, 80, 0.55)' : '#f59e0b'}`,
                        borderRadius: '16px',
                        padding: '12px 16px',
                        boxShadow: isDark 
                            ? '0 20px 48px rgba(0, 0, 0, 0.8), 0 0 24px rgba(242, 202, 80, 0.25)' 
                            : '0 20px 48px rgba(0, 0, 0, 0.18), 0 0 20px rgba(245, 158, 11, 0.2)',
                        backdropFilter: 'blur(24px)',
                        WebkitBackdropFilter: 'blur(24px)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        animation: 'fadeInDown 0.3s cubic-bezier(0.16, 1, 0.3, 1)'
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                        <div style={{
                            width: '42px',
                            height: '42px',
                            borderRadius: '12px',
                            background: isDark ? 'rgba(242, 202, 80, 0.16)' : '#fef3c7',
                            border: `1px solid ${isDark ? 'rgba(242, 202, 80, 0.4)' : '#fde68a'}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '22px',
                            flexShrink: 0,
                            animation: 'pulse-gold 2s infinite'
                        }}>
                            🔔
                        </div>
                        <div style={{ minWidth: 0 }}>
                            <div style={{
                                fontWeight: 800,
                                fontSize: '14px',
                                color: isDark ? '#f2ca50' : '#b45309',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px'
                            }}>
                                Garson Çağrısı!
                                <span style={{
                                    fontSize: '9px',
                                    fontWeight: 800,
                                    padding: '2px 6px',
                                    borderRadius: '6px',
                                    background: '#ef4444',
                                    color: '#ffffff',
                                    letterSpacing: '0.04em'
                                }}>CANLI</span>
                            </div>
                            <div style={{
                                fontSize: '13px',
                                color: isDark ? '#cbd5e1' : '#475569',
                                fontWeight: 600,
                                marginTop: '2px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                            }}>
                                <strong style={{ color: isDark ? '#ffffff' : '#0f172a' }}>{waiterCallAlert.tableName}</strong> masası garson çağırıyor.
                            </div>
                        </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                        <button
                            onClick={() => {
                                const targetTable = tables.find(t => t.id === waiterCallAlert.tableId || t.name === waiterCallAlert.tableName);
                                if (targetTable) {
                                    handleTableClick(targetTable);
                                }
                                setWaiterCallAlert(null);
                            }}
                            style={{
                                background: isDark ? '#f2ca50' : '#d97706',
                                color: isDark ? '#000000' : '#ffffff',
                                border: 'none',
                                padding: '8px 14px',
                                borderRadius: '10px',
                                fontSize: '12px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                                transition: 'transform 0.15s ease'
                            }}
                        >
                            Masayı Aç
                        </button>
                        <button
                            onClick={() => setWaiterCallAlert(null)}
                            style={{
                                background: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)',
                                color: isDark ? '#94a3b8' : '#64748b',
                                border: 'none',
                                width: '32px',
                                height: '32px',
                                borderRadius: '10px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '14px',
                                fontWeight: 'bold',
                                cursor: 'pointer'
                            }}
                            title="Kapat"
                        >
                            ✕
                        </button>
                    </div>
                </div>
            )}



            <div className={`cashier-layout ${isClassicMobileOrderLayout ? 'cashier-layout--mobile-classic' : ''}`} style={{
                flex: 1,
                display: isClassicMobileOrderLayout ? 'flex' : 'grid',
                flexDirection: isClassicMobileOrderLayout ? 'column' : undefined,
                overflowX: isClassicMobileOrderLayout ? 'hidden' : 'auto', // Dar ekranlarda menünün YOK OLMASINI engeller, kaydırma barı çıkartır
                overflowY: isClassicMobileOrderLayout ? 'auto' : 'hidden',
                gridTemplateColumns: isClassicMobileOrderLayout
                    ? undefined
                    : (isMobile
                        ? '1fr'
                        : (viewStep < 2
                            ? (enableCashierKitchenPanel ? 'minmax(200px, 240px) 1fr' : '1fr')
                            : (isReceiptLeft
                                ? 'minmax(400px, 450px) 1fr'
                                : '1fr minmax(400px, 450px)'))),
                gap: isClassicMobileOrderLayout ? '0.9rem' : '4px',
                paddingRight: isClassicMobileOrderLayout ? '0' : '4px',
                paddingBottom: isClassicMobileOrderLayout ? '1rem' : '0' // Scrollbar gelirse kenarda estetik durması için
            }}>

                {/* MASA SEÇİM EKRANI (TAM EKRAN) */}
                <div style={{
                    padding: isMobile ? '0 0.6rem 0.6rem 0.6rem' : '2rem 2rem 2rem 2rem',
                    overflowY: 'auto',
                    display: viewStep < 2 ? 'block' : 'none',
                    gridColumn: (viewStep < 2 && enableCashierKitchenPanel && !isMobile) ? '2' : undefined,
                    borderLeft: (viewStep < 2 && enableCashierKitchenPanel && !isMobile) ? '1px solid var(--border-color)' : 'none'
                }}>

                    {/* KATEGORİ SEÇİMİ - HER ZAMAN GÖRÜNÜR */}
                    {(activeCategoryCount > 1 || !tableCategory) && (
                        <div
                            className="cashier-category-tabs"
                            style={{
                                display: 'flex',
                                flexWrap: isMobile ? 'nowrap' : 'wrap',
                                gap: isMobile ? '0px' : '16px',
                                marginBottom: isMobile ? '0px' : '24px',
                                padding: isMobile ? '0' : '0 32px',
                                width: isMobile ? '100%' : undefined,
                                maxWidth: isMobile ? undefined : '1200px',
                                margin: isMobile ? undefined : '0 auto',
                                justifyContent: isMobile ? undefined : 'center',
                            }}>
                            {(tableZones && tableZones.length > 0 ? tableZones : ['Salon']).map((zone, idx) => (
                                <button
                                    key={zone}
                                    onClick={() => { setTableCategory(zone); setViewStep(1); setHashSafely('kategori'); }}
                                    className={`hover-scale`}
                                    style={{
                                        flex: isMobile ? '1 1 0' : '1',
                                        minHeight: isMobile ? '44px' : '56px',
                                        display: 'flex',
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: isMobile ? '6px' : '10px',
                                        borderRadius: isMobile ? '0' : '12px',
                                        border: isMobile ? 'none' : (tableCategory === zone ? `1px solid ${isDark ? '#f2ca50' : '#2563eb'}` : `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0'}`),
                                        borderBottom: isMobile ? (tableCategory === zone ? `3px solid ${isDark ? '#f2ca50' : '#2563eb'}` : `3px solid transparent`) : undefined,
                                        background: tableCategory === zone ? (isDark ? 'rgba(242,202,80,0.14)' : 'rgba(37,99,235,0.08)') : (isMobile ? 'transparent' : (isDark ? 'rgba(255,255,255,0.03)' : '#ffffff')),
                                        boxShadow: isMobile ? 'none' : (tableCategory === zone ? `0 2px 12px rgba(0,0,0,0.15)` : '0 1px 3px rgba(0,0,0,0.02)'),
                                        transition: 'all 0.18s ease',
                                        cursor: 'pointer',
                                    }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: isMobile ? '18px' : '24px', color: tableCategory === zone ? (isDark ? '#f2ca50' : '#2563eb') : ('var(--text-muted)') }}>restaurant</span>
                                    <span style={{ fontSize: isMobile ? '12px' : '15px', fontWeight: isMobile ? 700 : 600, color: tableCategory === zone ? (isDark ? '#f2ca50' : '#2563eb') : ('var(--text-main)'), textTransform: isMobile ? 'uppercase' : 'none' }}>{zone}</span>
                                </button>
                            ))}
                            {allowTakeaway && (
                                <button
                                    onClick={() => { setTableCategory('takeaway'); setViewStep(1); setHashSafely('kategori'); }}
                                    className={`hover-scale`}
                                    style={{
                                        flex: isMobile ? '1 1 0' : '1',
                                        minHeight: isMobile ? '44px' : '56px',
                                        display: 'flex',
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: isMobile ? '6px' : '10px',
                                        borderRadius: isMobile ? '0' : '12px',
                                        border: isMobile ? 'none' : (tableCategory === 'takeaway' ? `1px solid ${isDark ? '#4edea3' : '#10b981'}` : `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0'}`),
                                        borderBottom: isMobile ? (tableCategory === 'takeaway' ? `3px solid ${isDark ? '#4edea3' : '#10b981'}` : `3px solid transparent`) : undefined,
                                        background: tableCategory === 'takeaway' ? (isDark ? 'rgba(78,222,163,0.14)' : 'rgba(16,185,129,0.08)') : (isMobile ? 'transparent' : (isDark ? 'rgba(255,255,255,0.03)' : '#ffffff')),
                                        boxShadow: isMobile ? 'none' : (tableCategory === 'takeaway' ? `0 2px 12px rgba(0,0,0,0.15)` : '0 1px 3px rgba(0,0,0,0.02)'),
                                        transition: 'all 0.18s ease',
                                        cursor: 'pointer',
                                    }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: isMobile ? '18px' : '24px', color: tableCategory === 'takeaway' ? (isDark ? '#4edea3' : '#10b981') : ('var(--text-muted)') }}>two_wheeler</span>
                                    <span style={{ fontSize: isMobile ? '12px' : '15px', fontWeight: isMobile ? 700 : 600, color: tableCategory === 'takeaway' ? (isDark ? '#4edea3' : '#10b981') : ('var(--text-main)'), textTransform: isMobile ? 'uppercase' : 'none' }}>{t('takeaway')}</span>
                                </button>
                            )}
                            {allowGelAl && (
                                <button
                                    onClick={() => { setTableCategory('gelal'); setViewStep(1); setHashSafely('kategori'); }}
                                    className={`hover-scale`}
                                    style={{
                                        flex: isMobile ? '1 1 0' : '1',
                                        minHeight: isMobile ? '44px' : '56px',
                                        display: 'flex',
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: isMobile ? '6px' : '10px',
                                        borderRadius: isMobile ? '0' : '12px',
                                        border: isMobile ? 'none' : (tableCategory === 'gelal' ? `1px solid ${isDark ? '#b388ff' : '#7c3aed'}` : `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0'}`),
                                        borderBottom: isMobile ? (tableCategory === 'gelal' ? `3px solid ${isDark ? '#b388ff' : '#7c3aed'}` : `3px solid transparent`) : undefined,
                                        background: tableCategory === 'gelal' ? (isDark ? 'rgba(179,136,255,0.14)' : 'rgba(124,58,237,0.08)') : (isMobile ? 'transparent' : (isDark ? 'rgba(255,255,255,0.03)' : '#ffffff')),
                                        boxShadow: isMobile ? 'none' : (tableCategory === 'gelal' ? `0 2px 12px rgba(0,0,0,0.15)` : '0 1px 3px rgba(0,0,0,0.02)'),
                                        transition: 'all 0.18s ease',
                                        cursor: 'pointer',
                                    }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: isMobile ? '18px' : '24px', color: tableCategory === 'gelal' ? (isDark ? '#b388ff' : '#7c3aed') : ('var(--text-muted)') }}>local_mall</span>
                                    <span style={{ fontSize: isMobile ? '12px' : '15px', fontWeight: isMobile ? 700 : 600, color: tableCategory === 'gelal' ? (isDark ? '#b388ff' : '#7c3aed') : ('var(--text-main)'), textTransform: isMobile ? 'uppercase' : 'none' }}>{t('gelAl')}</span>
                                </button>
                            )}
                        </div>
                    )}

                    {tableCategory && (
                        // MASA LİSTESİ
                        <div className="glass-panel" style={{ 
                            padding: isMobile ? '10px' : '20px', 
                            borderRadius: '16px',
                            border: '1px solid var(--border-color)',
                            background: isDark ? 'rgba(22, 27, 34, 0.6)' : 'rgba(255, 255, 255, 0.9)',
                            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.08)'
                        }}>

                            {tableCategory !== 'takeaway' && tableCategory !== 'gelal' && (
                                <div>
                                    <h3 style={{ marginBottom: isMobile ? '0.6rem' : '1rem', borderBottom: '2px solid var(--accent-color)', paddingBottom: '0.4rem', color: 'var(--text-main)', fontSize: isMobile ? '0.95rem' : undefined }}>
                                        🍽️ {tableCategory}
                                        <span style={{ float: 'right', fontSize: isMobile ? '0.8rem' : '1rem', color: 'var(--text-muted)' }}>
                                            {t('occupancy')} %{(() => {
                                                const hallTables = tables.filter(t => !t.name.toLowerCase().startsWith('paket') && !t.name.toLowerCase().startsWith('gel-al') && !t.name.toLowerCase().startsWith('gel al') && (t.zone || 'Salon') === tableCategory);
                                                const occupied = hallTables.filter(t => t.status === 'occupied').length;
                                                return hallTables.length > 0 ? Math.round((occupied / hallTables.length) * 100) : 0;
                                            })()}
                                        </span>
                                    </h3>
                                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(3, 1fr)' : 'repeat(auto-fill, minmax(200px, 1fr))', gap: isMobile ? '8px' : '16px' }}>
                                        {tables.filter(t => !t.name.toLowerCase().startsWith('paket') && !t.name.toLowerCase().startsWith('gel-al') && !t.name.toLowerCase().startsWith('gel al') && (t.zone || 'Salon') === tableCategory).map(table => {
                                            const isReady = table.Orders && table.Orders.some(o => o.status === 'ready');
                                            const isServed = table.Orders && table.Orders.some(o => o.status === 'served' || o.status === 'completed');
                                            const isOccupied = table.status === 'occupied';
                                            const cardClass = isReady ? 'saray-table-reserved' : (isServed ? 'saray-table-completed' : (isOccupied ? 'saray-table-occupied' : 'saray-table-empty'));
                                            const isSelected = selectedTable?.id === table.id;

                                            return (
                                            <div
                                                key={table.id}
                                                onClick={() => handleTableClick(table)}
                                                onContextMenu={(e) => handleTableContextMenu(e, table)}
                                                onMouseEnter={() => handleTableMouseEnter(table)}
                                                onMouseLeave={handleTableMouseLeave}
                                                onTouchStart={handleTableTouchStart}
                                                onTouchEnd={(e) => handleTableTouchEnd(e, table)}
                                                className={`saray-table-card ${cardClass}`}
                                                style={{
                                                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: expandedTableId === table.id ? 'flex-start' : 'center',
                                                    padding: isMobile ? '10px 6px' : '24px 16px', minHeight: isMobile ? '80px' : '140px', position: 'relative',
                                                    border: isSelected ? '2px solid #f2ca50' : undefined,
                                                    boxShadow: isSelected ? '0 0 15px rgba(242,202,80,0.3)' : undefined
                                                }}>
                                                <div style={{ fontSize: isMobile ? '13px' : '18px', fontWeight: 700, color: isReady ? (isDark ? '#f2ca50' : '#b45309') : (isOccupied ? (isDark ? '#ffffff' : '#881337') : ('var(--text-main)')), marginBottom: isMobile ? '4px' : '6px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'center', textAlign: 'center' }}>
                                                    {table.name}
                                                    {table.Orders && table.Orders[0] && table.Orders[0].isSeenByCashier === false && (
                                                        <span style={{
                                                            background: '#ef4444', color: '#ffffff', fontSize: '9px', padding: '2px 6px',
                                                            borderRadius: '6px', fontWeight: 800, letterSpacing: '0.04em'
                                                        }}>YENİ</span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: isMobile ? '10px' : '12px', color: (isOccupied ? (isDark ? '#fda4af' : '#be123c') : (isReady ? (isDark ? '#fde68a' : '#b45309') : 'var(--text-muted)')), fontWeight: 600, display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: isOccupied ? '#f43f5e' : (isReady ? '#f59e0b' : (isServed ? '#10b981' : '#94a3b8')) }}></span>
                                                    {isReady ? t('readyStatus', 'Hazır') : (isServed ? 'Servis Edildi' : (isOccupied ? t('occupiedStatus', 'Dolu') : t('emptyStatus', 'Boş')))}
                                                </div>
                                                {isOccupied && table.Orders && table.Orders[0] && (parseFloat(table.Orders[0].totalAmount) - (parseFloat(table.Orders[0].discount) || 0)) > 0 && (
                                                    <div style={{ fontSize: isMobile ? '11px' : '14px', fontWeight: 700, marginTop: isMobile ? '4px' : '8px', background: isDark ? 'rgba(244,63,94,0.18)' : 'rgba(244,63,94,0.1)', padding: isMobile ? '2px 8px' : '4px 12px', borderRadius: '16px', border: `1px solid ${isDark ? 'rgba(244,63,94,0.35)' : 'rgba(244,63,94,0.25)'}`, color: isDark ? '#fda4af' : '#be123c' }}>
                                                        {(parseFloat(table.Orders[0].totalAmount) - (parseFloat(table.Orders[0].discount) || 0)).toFixed(2)} TL
                                                    </div>
                                                )}
                                                {isOccupied && (table.Orders?.[0]?.createdAt || table.Orders?.[0]?.updatedAt) && (
                                                    <div style={{ marginTop: '6px', fontSize: isMobile ? '9px' : '11px', color: isDark ? 'rgba(255,255,255,0.75)' : '#64748b', fontWeight: 500 }}>
                                                        İlk: {formatOrderTime(table.Orders[0].createdAt)} • Son: {formatOrderTime(table.Orders[0].updatedAt || table.Orders[0].createdAt)}
                                                    </div>
                                                )}
                                                {table.Orders && table.Orders[0] && table.Orders[0].isSeenByCashier === false && (
                                                    <button 
                                                        onClick={(e) => markAsSeen(table.Orders[0].id, e)}
                                                        onTouchEnd={(e) => markAsSeen(table.Orders[0].id, e)}
                                                        style={{ marginTop: '12px', background: '#3498db', border: 'none', color: '#ffffff', padding: '8px 16px', borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer', zIndex: 5, position: 'relative', boxShadow: '0 2px 4px rgba(0,0,0,0.15)' }}>
                                                        Görüldü İşaretle
                                                    </button>
                                                )}

                                                {/* 3 NOKTA MENU / REZERVASYON BUTONU */}
                                                <div
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        openReservationModal(table);
                                                    }}
                                                    className="reservation-trigger"
                                                    style={{
                                                        position: 'absolute',
                                                        top: '8px',
                                                        right: '8px',
                                                        width: '28px',
                                                        height: '28px',
                                                        borderRadius: '50%',
                                                        background: isDark ? 'rgba(32,31,31,0.6)' : 'rgba(0,0,0,0.08)',
                                                        border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.15)'}`,
                                                        color: isDark ? 'var(--text-main)' : '#374151',
                                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                        fontWeight: 'bold',
                                                        fontSize: '1rem',
                                                        lineHeight: '0',
                                                        paddingBottom: '8px',
                                                        cursor: 'pointer',
                                                        zIndex: 10
                                                    }}
                                                    title="Rezervasyon İşlemleri"
                                                >
                                                    ...
                                                </div>

                                                {/* REZERVASYON GÖSTERGESİ */}
                                                {table.reservationName && (
                                                    <div style={{
                                                        marginTop: '8px',
                                                        background: 'rgba(107,120,255,0.15)',
                                                        border: '1px solid rgba(107,120,255,0.3)',
                                                        color: '#6b78ff',
                                                        fontSize: '11px',
                                                        padding: '4px 8px',
                                                        borderRadius: '6px',
                                                        maxWidth: '100%',
                                                        overflow: 'hidden',
                                                        whiteSpace: 'nowrap',
                                                        textOverflow: 'ellipsis',
                                                        fontWeight: 600
                                                    }}>
                                                        📅 {table.reservationTime}
                                                    </div>
                                                )}

                                                {/* EXPANDING PREVIEW */}
                                                {expandedTableId === table.id && previewData[table.id] && (
                                                    <div style={{
                                                        marginTop: '16px', padding: '12px',
                                                        background: isDark ? 'rgba(32,31,31,0.9)' : '#ffffff',
                                                        border: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`,
                                                        borderRadius: '8px', fontSize: '13px', textAlign: 'left',
                                                        maxHeight: '150px', overflowY: 'auto', width: '100%',
                                                        color: 'var(--text-main)',
                                                        boxShadow: isDark ? 'none' : '0 4px 12px rgba(0,0,0,0.1)'
                                                    }}>
                                                        <div style={{ fontWeight: 600, marginBottom: '8px', textAlign: 'center', fontSize: '12px', color: isDark ? '#f2ca50' : '#b45309', borderBottom: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`, paddingBottom: '4px' }}>Sipariş İçeriği</div>
                                                        {previewData[table.id].OrderItems?.map((item, idx) => (
                                                            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.05)' : '#f3f4f6'}`, paddingBottom: '6px', marginBottom: '6px' }}>
                                                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%', color: isDark ? 'var(--text-muted)' : '#374151' }}>{item.Product?.name}</span>
                                                                <span style={{ fontWeight: 700, color: isDark ? '#f2ca50' : '#b45309' }}>x{item.quantity}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );})}
                                    </div>
                                </div>
                            )}

                            {tableCategory === 'takeaway' && (
                                <div>
                                    <h2 style={{ marginBottom: isMobile ? '0.6rem' : '1rem', borderBottom: '2px solid var(--info-color)', paddingBottom: '0.4rem', color: 'var(--text-main)', fontSize: isMobile ? '0.95rem' : undefined }}>🛵 {t('takeaway')}</h2>
                                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(auto-fill, minmax(200px, 1fr))', gap: isMobile ? '8px' : '16px' }}>
                                        {tables.filter(t => t.name.toLowerCase().startsWith('paket')).map(table => {
                                            const isReady = table.Orders && table.Orders.some(o => o.status === 'ready');
                                            const courierOrder = table.Orders && table.Orders.find(o => o.status === 'on_the_way' || Boolean(o.CourierId));
                                            const isCourierDelivering = !!courierOrder;
                                            const courierColor = courierOrder?.Courier?.color || '#22c55e';
                                            const courierTextColor = isDark ? courierColor : `color-mix(in srgb, ${courierColor} 68%, #0f172a)`;
                                            const courierName = courierOrder?.Courier?.username || 'Kurye';
                                            const isOccupied = table.status === 'occupied';
                                            const activeOrder = table.Orders && table.Orders[0];
                                            // Kurye teslimata çıktığında yeşil görünüm
                                            const cardClass = isCourierDelivering 
                                                ? 'saray-table-courier' 
                                                : (isReady ? 'saray-table-reserved' : (isOccupied ? 'saray-table-occupied' : 'saray-table-empty'));
                                            const isSelected = selectedTable?.id === table.id;
                                            
                                            return (
                                            <div
                                                key={table.id}
                                                onClick={() => handleTableClick(table)}
                                                onContextMenu={(e) => handleTableContextMenu(e, table)}
                                                onMouseEnter={() => handleTableMouseEnter(table)}
                                                onMouseLeave={handleTableMouseLeave}
                                                onTouchStart={handleTableTouchStart}
                                                onTouchEnd={(e) => handleTableTouchEnd(e, table)}
                                                className={`saray-table-card ${cardClass}`}
                                                style={{
                                                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: expandedTableId === table.id ? 'flex-start' : 'center',
                                                    padding: isMobile ? '10px 6px' : '24px 16px', minHeight: isMobile ? '80px' : '140px', position: 'relative',
                                                    border: isSelected 
                                                        ? '2px solid #38bdf8' 
                                                        : (isCourierDelivering ? `2px solid ${courierColor}` : undefined),
                                                    boxShadow: isSelected 
                                                        ? '0 0 15px rgba(56,189,248,0.35)' 
                                                        : (isCourierDelivering ? `0 4px 22px ${courierColor}44` : undefined),
                                                    '--courier-color': courierColor
                                                }}>
                                                <div style={{ fontSize: isMobile ? '12px' : '16px', fontWeight: 700, color: isCourierDelivering ? courierTextColor : (isReady ? (isDark ? '#f2ca50' : '#b45309') : (isOccupied ? (isDark ? '#ffffff' : '#881337') : ('var(--text-main)'))), marginBottom: isMobile ? '4px' : '6px', display: 'flex', alignItems: 'center', gap: '6px', textAlign: 'center', flexWrap: 'wrap', justifyContent: 'center' }}>
                                                    {table.Orders && table.Orders.length > 0 && table.Orders[0].customerAddress
                                                        ? table.Orders[0].customerAddress
                                                        : table.name}
                                                    {table.Orders && table.Orders[0] && table.Orders[0].isSeenByCashier === false && (
                                                        <span style={{
                                                            background: '#ef4444', color: '#ffffff', fontSize: '9px', padding: '2px 6px', 
                                                            borderRadius: '6px', fontWeight: 800, letterSpacing: '0.04em'
                                                        }}>YENİ</span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: isMobile ? '10px' : '12px', color: isCourierDelivering ? courierTextColor : (isOccupied ? (isDark ? '#fda4af' : '#be123c') : (isReady ? (isDark ? '#fde68a' : '#b45309') : ('var(--text-muted)'))), fontWeight: 700, display: 'flex', alignItems: 'center', gap: '5px' }}>
                                                    <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: isCourierDelivering ? courierColor : (isOccupied ? '#f43f5e' : (isReady ? '#f59e0b' : '#94a3b8')), boxShadow: isCourierDelivering ? `0 0 8px ${courierColor}` : undefined }}></span>
                                                    {isCourierDelivering ? `🛵 ${courierOrder?.Courier?.username ? `${courierName} Pakete Çıktı` : 'Kasiyer Gitti'}` : (isReady ? t('readyStatus', 'Hazır') : (isOccupied ? t('occupiedStatus', 'Dolu') : t('emptyStatus', 'Boş')))}
                                                </div>
                                                {isOccupied && !isCourierDelivering && activeOrder?.id && activeOrder.status !== 'completed' && activeOrder.paymentMethod !== 'ikram' && (
                                                    <div
                                                        onClick={(e) => e.stopPropagation()}
                                                        onTouchEnd={(e) => e.stopPropagation()}
                                                        style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center', marginTop: isMobile ? '6px' : '10px', zIndex: 5, position: 'relative' }}
                                                    >
                                                        <button
                                                            onClick={(e) => handleDispatchCourier(activeOrder.id, null, e)}
                                                            style={{ background: 'rgba(34, 197, 94, 0.18)', border: '1px solid rgba(34, 197, 94, 0.5)', color: isDark ? '#4ade80' : '#15803d', padding: isMobile ? '4px 8px' : '6px 10px', borderRadius: '8px', fontSize: isMobile ? '10px' : '12px', fontWeight: 700, cursor: 'pointer' }}
                                                        >
                                                            🛵 Kasiyer Gitti
                                                        </button>
                                                        {courierList.map(c => (
                                                            <button
                                                                key={c.id}
                                                                onClick={(e) => handleDispatchCourier(activeOrder.id, c.id, e)}
                                                                style={{ background: 'rgba(34, 197, 94, 0.18)', border: '1px solid rgba(34, 197, 94, 0.5)', color: isDark ? '#4ade80' : '#15803d', padding: isMobile ? '4px 8px' : '6px 10px', borderRadius: '8px', fontSize: isMobile ? '10px' : '12px', fontWeight: 700, cursor: 'pointer' }}
                                                            >
                                                                🛵 {c.username}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                                {isOccupied && isCourierDelivering && courierOrder?.id && (
                                                    <div
                                                        onClick={(e) => e.stopPropagation()}
                                                        onTouchEnd={(e) => e.stopPropagation()}
                                                        style={{ marginTop: isMobile ? '6px' : '8px', zIndex: 5, position: 'relative' }}
                                                    >
                                                        <button
                                                            onClick={(e) => handleDispatchCourier(courierOrder.id, null, e, true)}
                                                            style={{ background: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)', border: `1px solid ${isDark ? 'rgba(255,255,255,0.2)' : 'rgba(15,23,42,0.2)'}`, color: isDark ? '#e2e8f0' : '#1e293b', padding: isMobile ? '3px 8px' : '4px 10px', borderRadius: '8px', fontSize: isMobile ? '10px' : '11px', fontWeight: 600, cursor: 'pointer' }}
                                                        >
                                                            ↩️ Geri Al
                                                        </button>
                                                    </div>
                                                )}
                                                {isOccupied && table.Orders && table.Orders[0] && (parseFloat(table.Orders[0].totalAmount) - (parseFloat(table.Orders[0].discount) || 0)) > 0 && (
                                                    <div style={{ fontSize: isMobile ? '11px' : '14px', fontWeight: 700, marginTop: isMobile ? '4px' : '8px', background: isCourierDelivering ? `${courierColor}22` : (isDark ? 'rgba(244,63,94,0.18)' : 'rgba(244,63,94,0.1)'), padding: isMobile ? '2px 8px' : '4px 12px', borderRadius: '16px', border: `1px solid ${isCourierDelivering ? `${courierColor}55` : (isDark ? 'rgba(244,63,94,0.35)' : 'rgba(244,63,94,0.25)')}`, color: isCourierDelivering ? courierTextColor : (isDark ? '#fda4af' : '#be123c') }}>
                                                        {(parseFloat(table.Orders[0].totalAmount) - (parseFloat(table.Orders[0].discount) || 0)).toFixed(2)} TL
                                                    </div>
                                                )}
                                                {isOccupied && (table.Orders?.[0]?.createdAt || table.Orders?.[0]?.updatedAt) && (
                                                    <div style={{ marginTop: '6px', fontSize: isMobile ? '9px' : '11px', color: isDark ? 'rgba(255,255,255,0.75)' : '#64748b', fontWeight: 500 }}>
                                                        İlk: {formatOrderTime(table.Orders[0].createdAt)} • Son: {formatOrderTime(table.Orders[0].updatedAt || table.Orders[0].createdAt)}
                                                    </div>
                                                )}
                                                {table.Orders && table.Orders[0] && table.Orders[0].isSeenByCashier === false && (
                                                    <button 
                                                        onClick={(e) => markAsSeen(table.Orders[0].id, e)}
                                                        onTouchEnd={(e) => markAsSeen(table.Orders[0].id, e)}
                                                        style={{ marginTop: isMobile ? '6px' : '12px', background: '#3498db', border: 'none', color: '#ffffff', padding: isMobile ? '4px 8px' : '8px 16px', borderRadius: '8px', fontSize: isMobile ? '11px' : '13px', fontWeight: 700, cursor: 'pointer', zIndex: 5, position: 'relative', boxShadow: '0 2px 4px rgba(0,0,0,0.15)' }}>
                                                        Görüldü İşaretle
                                                    </button>
                                                )}

                                                {/* EXPANDING PREVIEW */}
                                                {expandedTableId === table.id && previewData[table.id] && (
                                                    <div style={{
                                                        marginTop: '16px', padding: '12px',
                                                        background: isDark ? 'rgba(32,31,31,0.9)' : '#ffffff',
                                                        border: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`,
                                                        borderRadius: '8px', fontSize: '13px', textAlign: 'left',
                                                        maxHeight: '150px', overflowY: 'auto', width: '100%',
                                                        color: 'var(--text-main)',
                                                        boxShadow: isDark ? 'none' : '0 4px 12px rgba(0,0,0,0.1)'
                                                    }}>
                                                        <div style={{fontWeight: 600, marginBottom: '8px', textAlign: 'center', fontSize: '12px', color: isDark ? '#4edea3' : '#10b981', borderBottom: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`, paddingBottom: '4px'}}>Sipariş İçeriği</div>
                                                        {previewData[table.id].OrderItems?.map((item, idx) => (
                                                            <div key={idx} style={{display: 'flex', justifyContent: 'space-between', borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.05)' : '#f3f4f6'}`, paddingBottom: '6px', marginBottom: '6px'}}>
                                                                <span style={{overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%', color: isDark ? 'var(--text-muted)' : '#374151'}}>{item.Product?.name}</span>
                                                                <span style={{fontWeight: 700, color: isDark ? '#4edea3' : '#10b981'}}>x{item.quantity}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );})}
                                    </div>
                                </div>
                            )}

                            {tableCategory === 'gelal' && (
                                <div>
                                    <h2 style={{ marginBottom: isMobile ? '0.6rem' : '1rem', borderBottom: '2px solid #8e44ad', paddingBottom: '0.4rem', color: 'var(--text-main)', fontSize: isMobile ? '0.95rem' : undefined }}>🛍️ {t('gelAl')}</h2>
                                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(auto-fill, minmax(200px, 1fr))', gap: isMobile ? '8px' : '16px' }}>
                                        {tables.filter(t => t.name.toLowerCase().startsWith('gel-al') || t.name.toLowerCase().startsWith('gel al')).map(table => {
                                            const isReady = table.Orders && table.Orders.some(o => o.status === 'ready');
                                            const isServed = table.Orders && table.Orders.some(o => o.status === 'served' || o.status === 'completed');
                                            const isOccupied = table.status === 'occupied';
                                            const cardClass = isReady ? 'saray-table-reserved' : (isServed ? 'saray-table-completed' : (isOccupied ? 'saray-table-occupied' : 'saray-table-empty'));
                                            const isSelected = selectedTable?.id === table.id;

                                            return (
                                            <div
                                                key={table.id}
                                                onClick={() => handleTableClick(table)}
                                                onContextMenu={(e) => handleTableContextMenu(e, table)}
                                                onMouseEnter={() => handleTableMouseEnter(table)}
                                                onMouseLeave={handleTableMouseLeave}
                                                onTouchStart={handleTableTouchStart}
                                                onTouchEnd={(e) => handleTableTouchEnd(e, table)}
                                                className={`saray-table-card ${cardClass}`}
                                                style={{
                                                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: expandedTableId === table.id ? 'flex-start' : 'center',
                                                    padding: isMobile ? '10px 6px' : '24px 16px', minHeight: isMobile ? '80px' : '140px', position: 'relative',
                                                    border: isSelected ? '2px solid #b388ff' : undefined,
                                                    boxShadow: isSelected ? '0 0 15px rgba(179,136,255,0.3)' : undefined
                                                }}>
                                                <div style={{ fontSize: isMobile ? '13px' : '20px', fontWeight: 700, color: isReady ? (isDark ? '#b388ff' : '#5b21b6') : (isOccupied ? (isDark ? '#ffffff' : '#881337') : ('var(--text-main)')), marginBottom: isMobile ? '4px' : '8px', display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', justifyContent: 'center', textAlign: 'center' }}>
                                                    {table.Orders && table.Orders.length > 0 && table.Orders[0].customerAddress
                                                        ? table.Orders[0].customerAddress
                                                        : table.name}
                                                    {table.Orders && table.Orders[0] && table.Orders[0].isSeenByCashier === false && (
                                                        <span style={{
                                                            background: '#ffffff', color: '#dc2626', fontSize: '10px', padding: '2px 6px', 
                                                            borderRadius: '6px', fontWeight: 800, animation: 'pulse-gold 2s infinite'
                                                        }}>YENİ</span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: isMobile ? '10px' : '13px', color: (isOccupied || isReady) ? (isDark ? 'rgba(255,255,255,0.85)' : '#1e293b') : ('var(--text-muted)'), fontWeight: 600 }}>
                                                    {isReady ? t('readyStatus', 'Hazır') : (isOccupied ? t('occupiedStatus', 'Dolu') : t('emptyStatus', 'Boş'))}
                                                </div>
                                                {isOccupied && table.Orders && table.Orders[0] && (parseFloat(table.Orders[0].totalAmount) - (parseFloat(table.Orders[0].discount) || 0)) > 0 && (
                                                    <div style={{ fontSize: isMobile ? '11px' : '14px', fontWeight: 700, marginTop: isMobile ? '3px' : '8px', background: isDark ? 'rgba(0,0,0,0.25)' : 'rgba(124,58,237,0.08)', padding: isMobile ? '2px 6px' : '4px 10px', borderRadius: '6px', border: `1px solid ${isDark ? 'rgba(255,255,255,0.2)' : 'rgba(124,58,237,0.25)'}`, color: isDark ? '#b388ff' : '#6d28d9' }}>
                                                        {(parseFloat(table.Orders[0].totalAmount) - (parseFloat(table.Orders[0].discount) || 0)).toFixed(2)} TL
                                                    </div>
                                                )}
                                                {isOccupied && (table.Orders?.[0]?.createdAt || table.Orders?.[0]?.updatedAt) && (
                                                    <div style={{ marginTop: '6px', fontSize: isMobile ? '9px' : '11px', color: isDark ? 'rgba(255,255,255,0.75)' : '#64748b', fontWeight: 500 }}>
                                                        İlk: {formatOrderTime(table.Orders[0].createdAt)} • Son: {formatOrderTime(table.Orders[0].updatedAt || table.Orders[0].createdAt)}
                                                    </div>
                                                )}
                                                {table.Orders && table.Orders[0] && table.Orders[0].isSeenByCashier === false && (
                                                    <button 
                                                        onClick={(e) => markAsSeen(table.Orders[0].id, e)}
                                                        style={{ marginTop: isMobile ? '6px' : '12px', background: '#3498db', border: 'none', color: '#ffffff', padding: isMobile ? '4px 8px' : '8px 16px', borderRadius: '8px', fontSize: isMobile ? '11px' : '13px', fontWeight: 700, cursor: 'pointer', zIndex: 5, position: 'relative', boxShadow: '0 2px 4px rgba(0,0,0,0.15)' }}>
                                                        Görüldü İşaretle
                                                    </button>
                                                )}
                                                {/* EXPANDING PREVIEW */}
                                                {expandedTableId === table.id && previewData[table.id] && (
                                                    <div style={{
                                                        marginTop: '16px', padding: '12px',
                                                        background: isDark ? 'rgba(32,31,31,0.9)' : '#ffffff',
                                                        border: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`,
                                                        borderRadius: '8px', fontSize: '13px', textAlign: 'left',
                                                        maxHeight: '150px', overflowY: 'auto', width: '100%',
                                                        color: 'var(--text-main)',
                                                        boxShadow: isDark ? 'none' : '0 4px 12px rgba(0,0,0,0.1)'
                                                    }}>
                                                        <div style={{fontWeight: 600, marginBottom: '8px', textAlign: 'center', fontSize: '12px', color: isDark ? '#b388ff' : '#7c3aed', borderBottom: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`, paddingBottom: '4px'}}>Sipariş İçeriği</div>
                                                        {previewData[table.id].OrderItems?.map((item, idx) => (
                                                            <div key={idx} style={{display: 'flex', justifyContent: 'space-between', borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.05)' : '#f3f4f6'}`, paddingBottom: '6px', marginBottom: '6px'}}>
                                                                <span style={{overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%', color: isDark ? 'var(--text-muted)' : '#374151'}}>{item.Product?.name}</span>
                                                                <span style={{fontWeight: 700, color: isDark ? '#b388ff' : '#7c3aed'}}>x{item.quantity}</span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );})}
                                        {tables.filter(t => t.name.toLowerCase().startsWith('gel-al') || t.name.toLowerCase().startsWith('gel al')).length === 0 && (
                                            <div style={{ gridColumn: '1 / -1', padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                                                Lütfen Admin panelinden ismi "Gel-Al" ile başlayan masalar oluşturun. (Örn: Gel-Al 1)
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {enableCashierKitchenPanel && !isMobile && (
                    <div className="cashier-col" style={{
                        background: 'var(--bg-body)',
                        borderRight: '1px solid var(--border-color)',
                        display: viewStep < 2 ? 'flex' : 'none',
                        flexDirection: 'column',
                        gridColumn: '1',
                        gridRow: '1',
                        overflowY: 'auto',
                        minHeight: 0
                    }}>
                        <KitchenDashboard isEmbedded={true} />
                    </div>
                )}

                {/* 2. SÜTUN: MENÜ */}
                <div className={`mobile-tab-content ${activeMobileTab === 'menu' ? 'active' : ''} ${isClassicMobileOrderLayout ? 'cashier-mobile-classic-card cashier-mobile-classic-card--catalog' : ''}`} style={{
                    padding: isClassicMobileOrderLayout ? '1rem' : (isMobile ? '0.85rem' : '1.5rem'),
                    background: isClassicMobileOrderLayout ? 'var(--bg-surface)' : 'var(--bg-surface)',
                    display: viewStep < 2 ? 'none' : (isMobile && activeMobileTab !== 'menu' ? 'none' : 'flex'),
                    flexDirection: 'column',
                    borderRadius: isClassicMobileOrderLayout ? '24px' : (isMobile ? '18px' : '12px'),
                    margin: isClassicMobileOrderLayout ? '0 1rem' : (isMobile ? '0.25rem 0.75rem 0' : '0.5rem'),
                    border: `2px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#d1d5db'}`,
                    boxShadow: isDark ? '0 8px 32px rgba(0,0,0,0.4)' : '0 4px 24px rgba(0,0,0,0.10)',
                    order: isClassicMobileOrderLayout ? 2 : (isMobile ? 2 : (isReceiptLeft ? 2 : 1)),
                    gridColumn: isMobile ? '1' : (isReceiptLeft ? '2' : '1'),
                    overflow: isClassicMobileOrderLayout ? 'visible' : 'hidden'
                }}>
                    {selectedTable ? (
                        isClassicMobileOrderLayout ? (
                            <div className="cashier-mobile-classic-card__body cashier-mobile-classic-card__body--catalog">
                                <div className="cashier-mobile-classic-card__header">
                                    <div>
                                        <span className="cashier-mobile-classic-card__eyebrow">Kasiyer Menüsü</span>
                                        <h2 className="cashier-mobile-classic-card__title">Kategoriler</h2>
                                    </div>
                                    {selectedProductCategory && (
                                        <button
                                            type="button"
                                            onClick={() => setSelectedProductCategory(null)}
                                            className="cashier-mobile-clear-btn">
                                            Tümü
                                        </button>
                                    )}
                                </div>

                                <div className="cashier-mobile-search-wrap">
                                    <input
                                        type="text"
                                        placeholder="Ürün ara..."
                                        value={productSearch}
                                        onChange={(e) => setProductSearch(e.target.value)}
                                        className="cashier-mobile-search-input"
                                    />
                                </div>

                                <div className="cashier-mobile-category-grid">
                                    <button
                                        type="button"
                                        onClick={() => setSelectedProductCategory(null)}
                                        className={`cashier-mobile-category-card ${!selectedProductCategory ? 'active' : ''}`}>
                                        <div
                                            className="cashier-mobile-category-card__media"
                                            style={{ background: CASHIER_CATEGORY_BACKGROUNDS[0] }}>
                                            <span className="cashier-mobile-category-card__badge">TM</span>
                                        </div>
                                        <span className="cashier-mobile-category-card__name">Tümü</span>
                                    </button>
                                    {categories.map((cat, index) => (
                                        <button
                                            key={cat.id}
                                            type="button"
                                            onClick={() => setSelectedProductCategory(cat)}
                                            className={`cashier-mobile-category-card ${selectedProductCategory?.id === cat.id ? 'active' : ''}`}>
                                            <div
                                                className="cashier-mobile-category-card__media"
                                                style={{ background: CASHIER_CATEGORY_BACKGROUNDS[(index + 1) % CASHIER_CATEGORY_BACKGROUNDS.length] }}>
                                                <span className="cashier-mobile-category-card__badge">{getCashierCategoryBadge(cat.name)}</span>
                                            </div>
                                            <span className="cashier-mobile-category-card__name">{cat.name}</span>
                                        </button>
                                    ))}
                                    <button
                                        type="button"
                                        onClick={() => setShowExtraModal(true)}
                                        className="cashier-mobile-category-card">
                                        <div
                                            className="cashier-mobile-category-card__media"
                                            style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)' }}>
                                            <span className="cashier-mobile-category-card__badge">+</span>
                                        </div>
                                        <span className="cashier-mobile-category-card__name">+ Ekstra</span>
                                    </button>
                                </div>

                                <div className="cashier-mobile-products-head">
                                    <div>
                                        <span className="cashier-mobile-products-head__eyebrow">
                                            {selectedProductCategory ? selectedProductCategory.name : 'Tüm Ürünler'}
                                        </span>
                                        <h3>{productSearch ? 'Arama Sonuçları' : 'Ürünler'}</h3>
                                    </div>
                                    <span className="cashier-mobile-products-head__count">{filteredMenuProducts.length}</span>
                                </div>

                                <div className="cashier-mobile-product-grid">
                                    {filteredMenuProducts.length > 0 ? (
                                        filteredMenuProducts.map(prod => (
                                            <button
                                                key={prod.id}
                                                type="button"
                                                onClick={() => {
                                                    addToOrder(prod);
                                                    if (productSearch) setProductSearch('');
                                                }}
                                                className="product-image-card" style={{ padding: '8px', background: 'rgba(255,255,255,0.03)', borderRadius: '16px', border: '1px solid rgba(255,255,255,0.05)' }}>
                                                <div className="product-image-card__img-wrapper" style={{ borderRadius: '12px' }}>
                                                    {prod.imageUrl ? <img src={prod.imageUrl} alt={prod.name} className="product-image-card__img" loading="lazy" /> : <span style={{ color: '#000', fontSize: '24px', fontWeight: 'bold' }}>{prod.name.charAt(0)}</span>}
                                                </div>
                                                <div className="product-image-card__title" style={{ fontSize: '13px' }}>{prod.name}</div>
                                                <div className="product-image-card__price" style={{ fontSize: '12px' }}>{formatPrice(prod.price)} TL</div>
                                                {enableStockTracking && <div style={{ fontSize: '10px', color: prod.stock <= (prod.low_stock_threshold || 5) ? '#ef4444' : 'var(--text-muted)' }}>Stok: {prod.stock || 0}</div>}
                                            </button>
                                        ))
                                    ) : (
                                        <div className="cashier-mobile-empty cashier-mobile-empty--flat">
                                            <h3>Ürün bulunamadı</h3>
                                            <p>Aramayı temizleyip farklı bir kategori deneyebilirsin.</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : (
                        <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', borderRadius: '16px', padding: isMobile ? '16px' : '24px' }}>
                            <div style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: isMobile ? 'stretch' : 'center',
                                flexDirection: isMobile ? 'column' : 'row',
                                gap: '16px',
                                marginBottom: '20px'
                            }}>
                                <h2 style={{ margin: 0, fontSize: isMobile ? '20px' : '24px', fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0, color: selectedTable.name.toUpperCase().startsWith('PAKET') ? (isDark ? '#4edea3' : '#10b981') : (selectedTable.name.toUpperCase().includes('GEL') ? (isDark ? '#b388ff' : '#7c3aed') : (isDark ? '#f2ca50' : '#3b82f6')), display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span className="material-symbols-outlined">
                                        {selectedTable.name.toUpperCase().startsWith('PAKET') ? 'two_wheeler' : (selectedTable.name.toUpperCase().includes('GEL') ? 'shopping_bag' : 'table_restaurant')}
                                    </span>
                                    {selectedTable.name}
                                    {selectedTable.name.toUpperCase().startsWith('PAKET') && <span style={{ background: isDark ? '#4edea3' : '#10b981', color: '#fff', fontSize: isMobile ? '12px' : '14px', padding: '4px 8px', borderRadius: '4px', marginLeft: '10px' }}>📦 PAKET SİPARİŞİ</span>}
                                    {selectedTable.name.toUpperCase().includes('GEL') && <span style={{ background: isDark ? '#b388ff' : '#7c3aed', color: '#fff', fontSize: isMobile ? '12px' : '14px', padding: '4px 8px', borderRadius: '4px', marginLeft: '10px' }}>🛍️ GEL-AL SİPARİŞİ</span>}
                                </h2>
                                <div style={{ position: 'relative', width: isMobile ? '100%' : 'auto', flex: isMobile ? 'none' : '1 1 180px', maxWidth: isMobile ? '100%' : '300px' }}>
                                    <input
                                        type="text"
                                        placeholder={t('searchProduct') || "Ürün ara..."}
                                        value={productSearch}
                                        onChange={(e) => setProductSearch(e.target.value)}
                                        className="saray-input"
                                        style={{ paddingLeft: '40px', width: '100%', height: '44px' }}
                                    />
                                    <span className="material-symbols-outlined" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontSize: '20px' }}>search</span>
                                </div>
                            </div>

                            {productSearch ? (
                                // ARAMA SONUÇLARI
                                <div style={{
                                    display: 'grid',
                                    gridTemplateColumns: isMobile ? 'repeat(3, minmax(0, 1fr))' : 'repeat(auto-fill, minmax(140px, 1fr))',
                                    gap: '12px',
                                    overflowY: 'auto',
                                    flex: 1,
                                    alignContent: 'start',
                                    paddingRight: '4px'
                                }}>
                                    {products.filter(p => p.name.toLowerCase().includes(productSearch.toLowerCase())).map(prod => (
                                        <div key={prod.id} onClick={() => { addToOrder(prod); setProductSearch(''); }} className="product-image-card">
                                            <div className="product-image-card__img-wrapper">
                                                {prod.imageUrl ? <img src={prod.imageUrl} alt={prod.name} className="product-image-card__img" loading="lazy" /> : <span style={{ color: '#000', fontSize: '24px', fontWeight: 'bold' }}>{prod.name.charAt(0)}</span>}
                                            </div>
                                            <div className="product-image-card__title">{prod.name}</div>
                                            <div className="product-image-card__price">{prod.price} TL</div>
                                            {enableStockTracking && <div style={{ fontSize: '11px', color: prod.stock <= (prod.low_stock_threshold || 5) ? '#ef4444' : 'var(--text-muted)', marginTop: '2px' }}>Stok: {prod.stock || 0}</div>}
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <>
                                    {/* KATEGORİ TAB BAR */}
                                    <div className="cashier-product-category-tabs" style={{
                                        display: 'flex',
                                        gap: isMobile ? '7px' : '12px',
                                        overflowX: 'auto',
                                        paddingBottom: isMobile ? '12px' : '16px',
                                        marginBottom: '16px',
                                        borderBottom: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`,
                                        flexShrink: 0,
                                        scrollbarWidth: 'none'
                                    }}>
                                        <button
                                            onClick={() => setSelectedProductCategory(null)}
                                            className={!selectedProductCategory ? 'saray-btn-primary' : 'saray-btn-secondary'}
                                            style={{ whiteSpace: 'nowrap', flexShrink: 0, borderRadius: '9999px', padding: isMobile ? '8px 12px' : '8px 20px', fontSize: isMobile ? '12px' : '14px', lineHeight: 1.1, fontWeight: 700 }}
                                        >
                                            {t('allCategories') || 'Tümü'}
                                        </button>
                                        {categories.map(cat => (
                                            <button
                                                key={cat.id}
                                                onClick={() => setSelectedProductCategory(cat)}
                                                className={selectedProductCategory?.id === cat.id ? 'saray-btn-primary' : 'saray-btn-secondary'}
                                                style={{ whiteSpace: 'nowrap', flexShrink: 0, borderRadius: '9999px', padding: isMobile ? '8px 12px' : '8px 20px', fontSize: isMobile ? '12px' : '14px', lineHeight: 1.1, fontWeight: 700 }}
                                            >
                                                {cat.name}
                                            </button>
                                        ))}
                                        <button
                                            type="button"
                                            onClick={() => setShowExtraModal(true)}
                                            className="saray-btn-primary"
                                            style={{ whiteSpace: 'nowrap', flexShrink: 0, borderRadius: '9999px', padding: isMobile ? '8px 12px' : '8px 18px', fontSize: isMobile ? '12px' : '14px', lineHeight: 1.1, fontWeight: 800 }}
                                        >
                                            + Ekstra
                                        </button>
                                    </div>

                                    {/* ÜRÜN GRİDİ */}
                                    <div style={{
                                        display: 'grid',
                                        gridTemplateColumns: isMobile ? 'repeat(3, minmax(0, 1fr))' : 'repeat(auto-fill, minmax(130px, 1fr))',
                                        gap: '12px',
                                        overflowY: 'auto',
                                        flex: 1,
                                        alignContent: 'start',
                                        paddingRight: '4px'
                                    }}>
                                        {products
                                            .filter(p => !selectedProductCategory || p.CategoryId === selectedProductCategory.id)
                                            .map(prod => (
                                            <div key={prod.id} onClick={() => { addToOrder(prod); }} className="product-image-card">
                                                <div className="product-image-card__img-wrapper">
                                                    {prod.imageUrl ? <img src={prod.imageUrl} alt={prod.name} className="product-image-card__img" loading="lazy" /> : <span style={{ color: '#000', fontSize: '24px', fontWeight: 'bold' }}>{prod.name.charAt(0)}</span>}
                                                </div>
                                                <div className="product-image-card__title">{prod.name}</div>
                                                <div className="product-image-card__price">{prod.price} TL</div>
                                                {enableStockTracking && <div style={{ fontSize: '11px', color: prod.stock <= (prod.low_stock_threshold || 5) ? '#ef4444' : 'var(--text-muted)', marginTop: '2px' }}>Stok: {prod.stock || 0}</div>}
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                        )
                    ) : (
                        <div className="cashier-mobile-empty">
                            <h3>{t('selectTable')}</h3>
                            <p>{t('selectProductInstructions', 'Önce masa seç, sonra menüye ürün ekle.')}</p>
                        </div>
                    )}
                </div>

                {/* 3. SÜTUN: ADİSYON DETAYI */}
                <div className={`mobile-tab-content ${activeMobileTab === 'receipt' ? 'active' : ''} ${isClassicMobileOrderLayout ? 'cashier-mobile-classic-card cashier-mobile-classic-card--receipt' : ''}`} style={{
                    background: isClassicMobileOrderLayout ? 'var(--bg-card)' : 'var(--bg-card)',
                    padding: isClassicMobileOrderLayout ? '1rem' : (isMobile ? '1rem' : '1.2rem'),
                    display: viewStep < 2 ? 'none' : (isMobile && activeMobileTab !== 'receipt' ? 'none' : 'flex'),
                    flexDirection: 'column',
                    border: `2px solid ${isDark ? 'rgba(255,255,255,0.12)' : '#d1d5db'}`,
                    borderRadius: isClassicMobileOrderLayout ? '24px' : '16px',
                    margin: isClassicMobileOrderLayout ? '0 1rem' : (isMobile ? '0.25rem 0.75rem 0.75rem' : '0.5rem'),
                    boxShadow: isDark ? '0 8px 32px rgba(0,0,0,0.4)' : '0 4px 24px rgba(0,0,0,0.10)',
                    position: 'relative',
                    overflowY: 'auto',
                    order: isClassicMobileOrderLayout ? 1 : (isMobile ? 1 : (isReceiptLeft ? 1 : 2)),
                    gridColumn: isMobile ? '1' : (isReceiptLeft ? '1' : '2')
                }}>
                    <div style={{
                        position: 'absolute', top: 0, left: 0, right: 0, height: '4px',
                        background: isClassicMobileOrderLayout ? 'linear-gradient(90deg, #6b78ff, #e64d6a)' : 'linear-gradient(90deg, var(--accent-color), #8e44ad)'
                    }}></div>

                    {isClassicMobileOrderLayout ? (
                        <div className="cashier-mobile-classic-receipt__header">
                            <div className="cashier-mobile-classic-receipt__title-wrap" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '0 auto' }}>
                                <span className="cashier-mobile-classic-card__eyebrow">{t('activeTable')}</span>
                                <h2 className="cashier-mobile-classic-card__title">{selectedTable?.name || t('receipt')}</h2>
                            </div>
                        </div>
                    ) : (
                        <div className="flex-between mb-md" style={{ alignItems: 'center' }}>
                            <h2 style={{ margin: 0, fontSize: '1.3rem' }}>🧾 {t('receipt')}</h2>
                            
                            <button
                                onClick={handleMobileClassicBack}
                                className="saray-btn-secondary"
                                style={{ padding: '6px 16px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff', fontWeight: 'bold', cursor: 'pointer' }}
                            >
                                &larr; {t('back')}
                            </button>

                            {selectedTable && (
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <button onClick={() => setShowMoveModal(true)} className="saray-btn-secondary" style={{ padding: '6px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff' }} title={t('moveTable') || 'Masayı Taşı'}>
                                        <span className="material-symbols-outlined" style={{ fontSize: '20px', color: 'var(--text-muted)' }}>swap_horiz</span>
                                    </button>
                                    <button onClick={() => setShowMergeModal(true)} className="saray-btn-secondary" style={{ padding: '6px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff' }} title={t('mergeTable') || 'Masayı Birleştir'}>
                                        <span className="material-symbols-outlined" style={{ fontSize: '20px', color: 'var(--text-muted)' }}>link</span>
                                    </button>
                                    <button onClick={() => setShowSplitModal(true)} className="saray-btn-secondary" style={{ padding: '6px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff' }} title={t('splitTable') || 'Masayı Böl'}>
                                        <span className="material-symbols-outlined" style={{ fontSize: '20px', color: 'var(--text-muted)' }}>content_cut</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {isOrderLoading ? (
                        <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', color: 'var(--text-muted)' }}>
                            <div className="loading-spinner" style={{ width: '40px', height: '40px', border: '4px solid rgba(0,0,0,0.1)', borderTop: '4px solid var(--accent-color)', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
                        </div>
                    ) : selectedTable ? (
                        isClassicMobileOrderLayout ? (
                            <>
                                <div className="cashier-mobile-classic-receipt-table">
                                    <div className="cashier-mobile-classic-receipt-table__head">
                                        <span>{t('columnName')}</span>
                                        <span>{t('quantity')}</span>
                                        <span>{t('columnPrice')}</span>
                                    </div>

                                    {regularOrderItems.length > 0 ? (
                                        regularOrderItems.map((item, index) => {
                                            const pid = resolveProductIdFromOrderLine(item);
                                            const isSelected = selectedProductId !== null && selectedProductId === pid;
                                            return (
                                                <div key={`${item.Product?.id || index}-${index}`} className="cashier-mobile-classic-receipt-row">
                                                    <div className="cashier-mobile-classic-receipt-row__name">
                                                        {item.Product ? item.Product.name : t('product')}
                                                    </div>
                                                    <div className="cashier-mobile-classic-qty">
                                                        <button
                                                            type="button"
                                                            onClick={() => decreaseItem(item, false)}
                                                            className="cashier-mobile-classic-qty__btn cashier-mobile-classic-qty__btn--minus">
                                                            -
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const nextId = isSelected ? null : pid;
                                                                setSelectedProductId(nextId);
                                                            }}
                                                            className={`cashier-mobile-classic-qty__value ${isSelected ? 'active' : ''}`}>
                                                            {isSelected && keyBuffer ? keyBuffer : item.quantity}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => addToOrder(item.Product)}
                                                            className="cashier-mobile-classic-qty__btn cashier-mobile-classic-qty__btn--plus">
                                                            +
                                                        </button>
                                                    </div>
                                                        <div className="cashier-mobile-classic-receipt-row__price">
                                                        {formatPrice(item.price * item.quantity)} ₺
                                                    </div>
                                                </div>
                                            );
                                        })
                                    ) : (
                                        <div className="cashier-mobile-empty cashier-mobile-empty--flat">
                                            <h3>{t('emptyCart')}</h3>
                                            <p>{t('noProductAddedYet', 'Bu masa için henüz ürün eklenmedi.')}</p>
                                        </div>
                                    )}
                                </div>

                                <div className="cashier-mobile-classic-summary">
                                    <div className="cashier-mobile-classic-summary__row">
                                        <span>{t('discountLabel')}</span>
                                        <span>{currentDiscount > 0 ? `-${formatPrice(currentDiscount)} ₺` : '0 ₺'}</span>
                                    </div>
                                    <div className="cashier-mobile-classic-summary__row">
                                        <span>{t('partialPayment')}</span>
                                        <span>{formatPrice(partialPaidTotal)} ₺</span>
                                    </div>
                                    <div className="cashier-mobile-classic-summary__row">
                                        <span>{t('subTotalLabel')}</span>
                                        <span>{formatPrice(realSubtotal)} ₺</span>
                                    </div>
                                    {hourlyFee > 0 && (
                                        <div className="cashier-mobile-classic-summary__row">
                                            <span>{t('tableUsageLabel')} ({hourlyHours} {t('hourlyHoursAbbr')})</span>
                                            <span>+{formatPrice(hourlyFee)} ₺</span>
                                        </div>
                                    )}
                                    <div className="cashier-mobile-classic-summary__row cashier-mobile-classic-summary__row--total">
                                        <span>{t('grandTotalLabel')}</span>
                                        <span>{formatPrice(finalPayableAmount)} ₺</span>
                                    </div>
                                </div>

                                <div className="cashier-mobile-classic-note">
                                    <label className="cashier-mobile-classic-note__label">{t('description', 'Açıklama')}</label>
                                    <textarea
                                        value={orderDetail?.note || ''}
                                        onChange={(e) => updateOrderNote(e.target.value)}
                                        onBlur={flushNote}
                                        placeholder={t('orderNotePlaceholder', 'Ekstra istekler veya mutfak notları...')}
                                        className="cashier-mobile-classic-note__input"
                                        style={{ color: 'var(--text-main)' }}
                                    />
                                </div>

                                {orderDetail?.lastUpdatedBy && (
                                    <div style={{ margin: '8px 0 16px 0', fontSize: '13px', color: 'var(--text-muted)', textAlign: 'center', fontStyle: 'italic' }}>
                                        Son İşlem: <span style={{ fontWeight: 600 }}>{orderDetail.lastUpdatedBy}</span>
                                    </div>
                                )}

                                <button
                                    type="button"
                                    onClick={handleSaveOrder}
                                    className="cashier-mobile-classic-save-btn">
                                    {t('save', 'Kaydet')}
                                </button>

                                <details className="cashier-mobile-classic-accordion">
                                    <summary>{t('paymentAndExtra', 'Ödeme ve Ek İşlemler')}</summary>

                                    {selectedTable && (selectedTable.name.toUpperCase().startsWith('PAKET') || selectedTable.name.toUpperCase().includes('GEL')) && (
                                        <div style={{ marginBottom: '0.75rem' }}>
                                            <button
                                                type="button"
                                                onClick={() => openCreditModal('address')}
                                                style={{
                                                    width: '100%',
                                                    marginBottom: '6px',
                                                    padding: '6px 10px',
                                                    borderRadius: '6px',
                                                    border: '1px solid rgba(242,202,80,0.45)',
                                                    background: 'rgba(242,202,80,0.12)',
                                                    color: isDark ? '#f2ca50' : '#92400e',
                                                    fontWeight: 700,
                                                    fontSize: '0.82rem',
                                                    cursor: 'pointer',
                                                    textAlign: 'left'
                                                }}
                                            >
                                                📒 Veresiye Müşterisinden Seç
                                            </button>
                                            <textarea
                                                value={orderDetail?.customerAddress || ''}
                                                onChange={(e) => updateOrderAddress(e.target.value)}
                                                onBlur={flushAddress}
                                                placeholder="Teslimat Adresi / Teslim Alacak Kişi"
                                                style={{
                                                    width: '100%',
                                                    padding: '0.8rem',
                                                    background: 'var(--bg-surface)',
                                                    color: 'var(--text-main)',
                                                    border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`,
                                                    borderRadius: '8px',
                                                    resize: 'none',
                                                    height: '56px',
                                                    fontSize: '0.9rem'
                                                }}
                                            />
                                        </div>
                                    )}

                                    {Object.keys(sessionCart).length > 0 && (
                                        <div className="cashier-mobile-classic-session">
                                            <div className="cashier-mobile-classic-session__title">{t('addedInSession')}</div>
                                            <div className="cashier-mobile-classic-session__chips">
                                                {Object.entries(sessionCart).map(([productId, qty]) => {
                                                    const prodName = products.find(p => p.id === parseInt(productId))?.name || t('product');
                                                    return (
                                                        <span key={productId} className="cashier-mobile-classic-session__chip">
                                                            {qty}x {prodName}
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    <div className="cashier-mobile-classic-utility-grid">
                                        <button type="button" onClick={() => setShowMoveModal(true)} className="app-btn app-btn-secondary">{t('moveTable')}</button>
                                        <button type="button" onClick={() => setShowMergeModal(true)} className="app-btn app-btn-secondary">{t('mergeTable')}</button>
                                        <button type="button" onClick={() => setShowSplitModal(true)} className="app-btn app-btn-secondary">{t('splitTable')}</button>
                                    </div>

                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', marginBottom: '0.85rem' }}>
                                        <button onClick={() => updateOrderStatus('ready')} style={{ width: '100%', background: '#ffc107', color: '#000', padding: '0.7rem', borderRadius: '12px', fontSize: '0.95rem', fontWeight: 'bold', border: 'none', cursor: 'pointer', textAlign: 'center' }}>
                                            {t('productsReady')}
                                        </button>
                                        <button onClick={() => updateOrderStatus('served')} style={{ width: '100%', background: '#ff9800', color: '#fff', padding: '0.7rem', borderRadius: '12px', fontSize: '0.95rem', fontWeight: 'bold', border: 'none', cursor: 'pointer', textAlign: 'center' }}>
                                            {t('productsDelivered')}
                                        </button>
                                    </div>

                                    <div style={{ background: 'var(--bg-surface)', padding: '1rem', borderRadius: '8px', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}` }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.95rem', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>
                                            <span>{t('subTotalLabel')}</span><span>{formatPrice(realSubtotal)} TL</span>
                                        </div>
                                        {hourlyFee > 0 && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.95rem', marginBottom: '0.5rem', color: 'var(--accent-color)' }}>
                                                <span>{t('tableUsageLabel')} ({hourlyHours} {t('hourlyHoursAbbr')}):</span><span>{formatPrice(hourlyFee)} TL</span>
                                            </div>
                                        )}
                                        {currentDiscount > 0 && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.95rem', marginBottom: '0.5rem', color: 'var(--text-error, #ff5252)' }}>
                                                <span>{t('discountTitle')}</span><span>-{formatPrice(currentDiscount)} TL</span>
                                            </div>
                                        )}
                                        {partialPaidTotal > 0 && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.95rem', marginBottom: '0.5rem', color: 'var(--sidebar-active-text, #bd93f9)' }}>
                                                <span>{t('partialPayment')}</span><span>-{formatPrice(partialPaidTotal)} TL</span>
                                            </div>
                                        )}
                                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.3rem', marginTop: '0.75rem', fontWeight: '900', color: 'var(--text-main)' }}>
                                            <span>{t('total')}:</span><span>{formatPrice(finalPayableAmount)} TL</span>
                                        </div>
                                    </div>

                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginTop: '1rem' }}>
                                        {mergePaymentButtons ? (
                                            <>
                                                <button onClick={handleMixedPayment} className="pay-btn cash" style={{ gridColumn: '1 / -1' }}>
                                                    {t('mixedPayment')}
                                                </button>
                                                <button onClick={openCreditModal} className="pay-btn credit">
                                                    {t('creditPayment')}
                                                </button>
                                                <button onClick={handleSplitPaymentClick} className="pay-btn split">
                                                    {splitButtonLabel === 'masadan_dus' ? t('deductFromTable', 'MASADAN DÜŞ') : t('split', 'BÖL')}
                                                </button>
                                            </>
                                        ) : (
                                            <>
                                                <button onClick={handleCashPayment} className="pay-btn cash">
                                                    {t('cashPayment')}
                                                </button>
                                                <button onClick={handlePosPayment} className="pay-btn pos">
                                                    {t('posPayment')}
                                                </button>
                                                <button onClick={openCreditModal} className="pay-btn credit">
                                                    {t('creditPayment')}
                                                </button>
                                                <button onClick={handleSplitPaymentClick} className="pay-btn split">
                                                    {splitButtonLabel === 'masadan_dus' ? t('deductFromTable') : t('split')}
                                                </button>
                                            </>
                                        )}
                                    </div>

                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.45rem', marginTop: '0.9rem' }}>
                                        <button onClick={handlePrint} className="tool-btn print" title={t('print', 'Yazdır')}>
                                            <span className="tool-label">{t('printBtnShort')}</span>
                                        </button>
                                        <button onClick={handleAddDiscount} className="tool-btn discount" title={t('discountTitle', 'İndirim')}>
                                            <span className="tool-label">{t('discountBtn')}</span>
                                        </button>
                                        <button onClick={() => setShowCalculator(true)} className="tool-btn calc" title={t('calcTitle', 'Hesap Makinesi')}>
                                            <span className="tool-label">{t('calcBtnShort')}</span>
                                        </button>
                                        <button onClick={handleIkramPayment} className="tool-btn ikram" title={t('ikramTitle', 'İkram')}>
                                            <span className="tool-label">{t('ikramBtn')}</span>
                                        </button>
                                        <button onClick={handleIadePayment} className="tool-btn return" title={t('iadeTitle', 'İade')}>
                                            <span className="tool-label">{t('iadeBtn')}</span>
                                        </button>
                                        <button onClick={handleCancelPayment} className="tool-btn cancel" title={t('cancelTitle', 'İptal')}>
                                            <span className="tool-label">{t('cancelBtn')}</span>
                                        </button>
                                    </div>
                                </details>
                            </>
                        ) : (
                        <div className="glass-panel cashier-receipt-panel" style={{ display: 'flex', flexDirection: 'column' }}>
                            <div className="receipt-items-container" style={{
                                marginBottom: '16px',
                                border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#d1d5db'}`,
                                borderRadius: '12px',
                                overflow: 'hidden',
                                background: isDark ? 'rgba(0,0,0,0.2)' : '#ffffff'
                            }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
                                    <thead>
                                        <tr style={{
                                            background: isDark ? 'rgba(255,255,255,0.05)' : '#f8fafc',
                                            borderBottom: `2px solid ${isDark ? 'rgba(242,202,80,0.3)' : '#cbd5e1'}`
                                        }}>
                                            <th style={{ textAlign: 'left', padding: '10px 12px', fontSize: '12px', fontWeight: 700, color: isDark ? '#f2ca50' : '#334155', width: '54%' }}>{t('columnName') || 'Adı'}</th>
                                            <th style={{ textAlign: 'center', padding: '10px 6px', fontSize: '12px', fontWeight: 700, color: isDark ? '#f2ca50' : '#334155', width: '20%' }}>{t('quantity') || 'Adet'}</th>
                                            <th style={{ textAlign: 'right', padding: '10px 12px', fontSize: '12px', fontWeight: 700, color: isDark ? '#f2ca50' : '#334155', width: '26%' }}>{t('columnPrice') || 'Fiyat'}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {orderDetail?.OrderItems && orderDetail.OrderItems.length > 0 ? (
                                            <>
                                                {orderDetail.OrderItems.map((item, index) => {
                                                    const pid = resolveProductIdFromOrderLine(item);
                                                    const isSelected = selectedProductId !== null && selectedProductId === pid;
                                                    return (
                                                        <tr
                                                            key={index}
                                                            className="cashier-receipt-item"
                                                            onClick={() => {
                                                                if (item.Product && item.Product.name === 'Kısmi Tahsilat') return;
                                                                if (isSelected) {
                                                                    setShowVirtualKeypad(true);
                                                                } else {
                                                                    setSelectedProductId(pid);
                                                                    if (!hasPhysicalKeyboard) setShowVirtualKeypad(true);
                                                                }
                                                            }}
                                                            style={{
                                                                borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0'}`,
                                                                cursor: 'pointer',
                                                                background: isSelected ? 'rgba(242,202,80,0.12)' : 'transparent',
                                                                transition: 'background 0.2s ease'
                                                            }}
                                                        >
                                                            <td style={{ padding: '10px 8px 10px 12px', verticalAlign: 'middle' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                                                    {!(item.Product && item.Product.name === 'Kısmi Tahsilat') && (
                                                                        <button
                                                                            onClick={(e) => { e.stopPropagation(); decreaseItem(item, false); }}
                                                                            title="Masadan düş"
                                                                            style={{
                                                                                width: '26px', height: '26px', borderRadius: '6px', flexShrink: 0,
                                                                                border: `1px solid ${isDark ? '#ffb4ab' : '#ef4444'}`, background: isDark ? 'rgba(255,180,171,0.1)' : '#ef4444',
                                                                                color: isDark ? '#ffb4ab' : '#ffffff', cursor: 'pointer',
                                                                                display: 'flex', alignItems: 'center', justifyContent: 'center'
                                                                            }}
                                                                        ><span className="material-symbols-outlined" style={{ fontSize: '16px' }}>remove</span></button>
                                                                    )}
                                                                    {!(item.Product && item.Product.name === 'Kısmi Tahsilat') && enableStockTracking && (
                                                                        <button
                                                                            onClick={(e) => { e.stopPropagation(); decreaseItem(item, true); }}
                                                                            title="Stoktan düş (Zaiyat)"
                                                                            style={{
                                                                                width: '26px', height: '26px', borderRadius: '6px', flexShrink: 0,
                                                                                border: `1px solid ${isDark ? '#ffb4ab' : '#ef4444'}`, background: isDark ? 'rgba(255,180,171,0.2)' : '#dc2626',
                                                                                color: isDark ? '#ffb4ab' : '#ffffff', cursor: 'pointer',
                                                                                display: 'flex', alignItems: 'center', justifyContent: 'center'
                                                                            }}
                                                                        ><span className="material-symbols-outlined" style={{ fontSize: '16px' }}>delete_outline</span></button>
                                                                    )}
                                                                    <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                                        {item.Product ? item.Product.name : t('product', 'Ürün')}
                                                                    </span>
                                                                    {isSelected && (
                                                                        <span
                                                                            onClick={(e) => { e.stopPropagation(); setShowVirtualKeypad(true); }}
                                                                            title="Sanal Numpad Aç"
                                                                            style={{ fontSize: '11px', color: isDark ? '#f2ca50' : '#d97706', fontWeight: 700, background: isDark ? 'rgba(242,202,80,0.15)' : 'rgba(217,119,6,0.15)', padding: '2px 6px', borderRadius: '10px', flexShrink: 0, cursor: 'pointer' }}>
                                                                            {keyBuffer ? `→ ${keyBuffer}x` : '🔢'}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </td>
                                                            <td style={{ padding: '10px 4px', textAlign: 'center', verticalAlign: 'middle' }}>
                                                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                                    <span style={{ color: 'var(--text-main)', fontSize: '13px', fontWeight: 700 }}>x{item.quantity}</span>
                                                                    {!(item.Product && item.Product.name === 'Kısmi Tahsilat') && (
                                                                        <button
                                                                            onClick={(e) => { e.stopPropagation(); addToOrder(item.Product); }}
                                                                            title="Miktarı artır"
                                                                            style={{
                                                                                width: '22px', height: '22px', borderRadius: '6px',
                                                                                border: `1px solid ${isDark ? '#4edea3' : '#10b981'}`, background: isDark ? 'rgba(78,222,163,0.1)' : '#10b981',
                                                                                color: isDark ? '#4edea3' : '#ffffff', cursor: 'pointer',
                                                                                display: 'flex', alignItems: 'center', justifyContent: 'center'
                                                                            }}
                                                                        ><span className="material-symbols-outlined" style={{ fontSize: '14px' }}>add</span></button>
                                                                    )}
                                                                </div>
                                                            </td>
                                                            <td style={{ padding: '10px 12px 10px 4px', textAlign: 'right', verticalAlign: 'middle', fontWeight: 700, color: isDark ? '#f2ca50' : '#d97706', fontSize: '14px', whiteSpace: 'nowrap' }}>
                                                                {formatPrice(item.price * item.quantity)} TL
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                                {hourlyFee > 0 && (
                                                    <tr style={{ borderBottom: '1px dashed rgba(77,70,53,0.3)' }}>
                                                        <td colSpan={2} style={{ padding: '10px 12px', fontWeight: 700, fontSize: '13px', color: '#6b78ff' }}>
                                                            ⏱️ Masa Kullanım Ücreti ({hourlyHours} sa)
                                                        </td>
                                                        <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 700, color: '#6b78ff', fontSize: '14px', whiteSpace: 'nowrap' }}>
                                                            {formatPrice(hourlyFee)} TL
                                                        </td>
                                                    </tr>
                                                )}
                                            </>
                                        ) : (
                                            <tr>
                                                <td colSpan={3} style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px', fontWeight: 500 }}>
                                                    Sepetinizde Ürün Bulunmuyor
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>

                                {/* SANAL NUMPAD (Tüm cihazlarda) */}
                                {selectedProductId !== null && orderDetail?.OrderItems?.find(it => resolveProductIdFromOrderLine(it) === selectedProductId) && (() => {
                                        const selItem = orderDetail.OrderItems.find(it => resolveProductIdFromOrderLine(it) === selectedProductId);
                                        return (
                                        <div
                                            onClick={(e) => { if (e.target === e.currentTarget) setShowVirtualKeypad(false); }}
                                            style={{
                                                position: 'fixed', inset: 0, zIndex: 9999,
                                                background: 'rgba(0,0,0,0.7)',
                                                backdropFilter: 'blur(8px)',
                                                display: showVirtualKeypad ? 'flex' : 'none',
                                                alignItems: 'flex-end',
                                                justifyContent: 'center',
                                            }}>
                                            <div className="glass-panel-elevated" style={{
                                                borderRadius: '24px 24px 0 0',
                                                padding: '24px',
                                                width: '100%',
                                                maxWidth: '420px',
                                            }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                                    <div style={{ fontWeight: 700, fontSize: '18px', color: 'var(--text-main)' }}>
                                                        {selItem?.Product?.name}
                                                    </div>
                                                    <button
                                                        onClick={() => { setShowVirtualKeypad(false); setSelectedProductId(null); setKeyBuffer(''); }}
                                                        style={{ background: 'rgba(147,0,10,0.3)', border: '1px solid rgba(255,180,171,0.3)', color: '#ffb4ab', borderRadius: '8px', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                                                        <span className="material-symbols-outlined">close</span>
                                                    </button>
                                                </div>
                                                <div style={{
                                                    background: isDark ? 'rgba(32,31,31,0.8)' : '#f9fafb', borderRadius: '12px', padding: '12px 16px',
                                                    textAlign: 'center', fontWeight: 700, fontSize: '24px',
                                                    color: keyBuffer ? '#f2ca50' : (isDark ? 'var(--text-muted)' : '#9ca3af'),
                                                    border: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`, marginBottom: '16px',
                                                    minHeight: '60px', display: 'flex', alignItems: 'center', justifyContent: 'center'
                                                }}>
                                                    {keyBuffer ? t('addXMore', { qty: keyBuffer })?.replace('{qty}', keyBuffer) || `${keyBuffer}x Ekle` : t('numpadInstruction')}
                                                </div>
                                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); decreaseItem(selItem, false); }}
                                                        style={{ height: '56px', borderRadius: '12px', fontSize: '24px', fontWeight: 700, border: `1px solid ${isDark ? 'rgba(255,180,171,0.3)' : '#ef4444'}`, background: isDark ? 'rgba(147,0,10,0.2)' : 'rgba(239,68,68,0.15)', color: isDark ? '#ffb4ab' : '#dc2626', cursor: 'pointer' }}>−</button>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); addToOrder(selItem.Product); }}
                                                        style={{ height: '56px', borderRadius: '12px', fontSize: '24px', fontWeight: 700, border: `1px solid ${isDark ? 'rgba(78,222,163,0.3)' : '#10b981'}`, background: isDark ? 'rgba(78,222,163,0.1)' : 'rgba(16,185,129,0.15)', color: isDark ? '#4edea3' : '#059669', cursor: 'pointer' }}>+</button>
                                                </div>
                                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                                                    {['1','2','3','4','5','6','7','8','9'].map(num => (
                                                        <button key={num}
                                                            onClick={(e) => { e.stopPropagation(); setKeyBuffer(prev => { const n = prev + num; return n.length <= 4 ? n : prev; }); }}
                                                            style={{ height: '56px', borderRadius: '12px', fontSize: '20px', fontWeight: 600, border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e5e7eb'}`, background: isDark ? 'rgba(42,42,42,0.6)' : '#f9fafb', color: 'var(--text-main)', cursor: 'pointer' }}>{num}</button>
                                                    ))}
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); setKeyBuffer(prev => prev.slice(0, -1)); }}
                                                        style={{ height: '56px', borderRadius: '12px', fontSize: '20px', fontWeight: 600, border: `1px solid ${isDark ? 'rgba(247,160,15,0.3)' : '#f59e0b'}`, background: isDark ? 'rgba(247,160,15,0.1)' : 'rgba(245,158,11,0.15)', color: isDark ? '#ffc37b' : '#d97706', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span className="material-symbols-outlined">backspace</span></button>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); setKeyBuffer(prev => { const n = prev + '0'; return n.length <= 4 ? n : prev; }); }}
                                                        style={{ height: '56px', borderRadius: '12px', fontSize: '20px', fontWeight: 600, border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e5e7eb'}`, background: isDark ? 'rgba(42,42,42,0.6)' : '#f9fafb', color: 'var(--text-main)', cursor: 'pointer' }}>0</button>
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            const buf = keyBuffer;
                                                            if (buf.length > 0) {
                                                                const times = Math.max(1, parseInt(buf) || 1);
                                                                const capturedProduct = selItem.Product;
                                                                const addNext = (remaining) => {
                                                                    if (remaining <= 0) return;
                                                                    if (!selectedTableRef.current) return;
                                                                    addToOrder(capturedProduct);
                                                                    if (remaining > 1) setTimeout(() => addNext(remaining - 1), 60);
                                                                };
                                                                addNext(times);
                                                                setKeyBuffer('');
                                                            }
                                                            setShowVirtualKeypad(false);
                                                            if (!keyBuffer) setSelectedProductId(null);
                                                        }}
                                                        style={{ height: '56px', borderRadius: '12px', fontSize: '24px', fontWeight: 700, border: `1px solid ${isDark ? 'rgba(78,222,163,0.3)' : '#10b981'}`, background: isDark ? 'rgba(78,222,163,0.2)' : 'rgba(16,185,129,0.25)', color: isDark ? '#4edea3' : '#059669', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><span className="material-symbols-outlined">check</span></button>
                                                </div>
                                            </div>
                                        </div>
                                        );
                                    })()}
                            </div>

                            {selectedTable && (selectedTable.name.toUpperCase().startsWith('PAKET') || selectedTable.name.toUpperCase().includes('GEL')) && (
                                <div style={{ marginBottom: '16px' }}>
                                    <button
                                        type="button"
                                        onClick={() => openCreditModal('address')}
                                        style={{
                                            width: '100%',
                                            marginBottom: '6px',
                                            padding: '6px 10px',
                                            borderRadius: '8px',
                                            border: '1px solid rgba(242,202,80,0.45)',
                                            background: 'rgba(242,202,80,0.12)',
                                            color: isDark ? '#f2ca50' : '#92400e',
                                            fontWeight: 700,
                                            fontSize: '12px',
                                            cursor: 'pointer',
                                            textAlign: 'left'
                                        }}
                                    >
                                        📒 Veresiye Müşterisinden Seç
                                    </button>
                                    <textarea
                                        value={orderDetail?.customerAddress || ''}
                                        onChange={(e) => updateOrderAddress(e.target.value)}
                                        onBlur={flushAddress}
                                        placeholder="Teslimat Adresi / Teslim Alacak Kişi"
                                        className="saray-input"
                                        style={{ resize: 'none', height: '60px', width: '100%', fontSize: '13px', padding: '10px' }}
                                    />
                                </div>
                            )}

                            {/* SESSION SUMMARY */}
                            {Object.keys(sessionCart).length > 0 && (
                                <div style={{ background: 'rgba(247,160,15,0.1)', padding: '12px', borderRadius: '10px', border: '1px dashed rgba(247,160,15,0.3)', marginBottom: '16px' }}>
                                    <div style={{ fontWeight: 600, color: '#ffc37b', fontSize: '13px', marginBottom: '8px' }}>📌 {t('addedInSession') || 'Bu oturumda eklendi'}:</div>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                        {Object.entries(sessionCart).map(([productId, qty]) => {
                                            const prodName = products.find(p => p.id === parseInt(productId))?.name || 'Ürün';
                                            return (
                                                <span key={productId} style={{ background: isDark ? 'rgba(32,31,31,0.8)' : '#f3f4f6', padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, color: isDark ? 'var(--text-main)' : '#374151', border: `1px solid ${isDark ? 'rgba(255,195,123,0.2)' : '#e5e7eb'}` }}>
                                                    {qty}x {prodName}
                                                </span>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            <div style={{ marginBottom: '16px' }}>
                                <textarea
                                    value={orderDetail?.note || ''}
                                    onChange={(e) => updateOrderNote(e.target.value)}
                                    onBlur={flushNote}
                                    placeholder={t('orderNotePlaceholder') || 'Sipariş notu...'}
                                    className="saray-input"
                                    style={{ resize: 'vertical', minHeight: '60px', width: '100%', fontSize: '13px', padding: '10px', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, borderRadius: '8px', background: isDark ? 'rgba(0,0,0,0.2)' : '#ffffff', color: 'var(--text-main)' }}
                                />
                            </div>

                            {(orderDetail?.createdAt || orderDetail?.updatedAt || orderDetail?.lastUpdatedBy) && (
                                <div style={{
                                    marginBottom: '16px', padding: '8px 12px', borderRadius: '8px',
                                    background: isDark ? 'rgba(255,255,255,0.04)' : '#f3f4f6',
                                    border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e5e7eb'}`,
                                    fontSize: '12px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '4px'
                                }}>
                                    {(orderDetail?.createdAt || orderDetail?.updatedAt) && (
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 600 }}>
                                            <span>🕒 İlk İşlem: <strong style={{ color: 'var(--text-main)' }}>{formatOrderTime(orderDetail.createdAt)}</strong></span>
                                            <span>🔄 Son İşlem: <strong style={{ color: 'var(--text-main)' }}>{formatOrderTime(orderDetail.updatedAt || orderDetail.createdAt)}</strong></span>
                                        </div>
                                    )}
                                    {orderDetail?.lastUpdatedBy && (
                                        <div style={{ textAlign: 'center', fontStyle: 'italic' }}>
                                            İşlem Yapan: <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{orderDetail.lastUpdatedBy}</span>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* SİPARİŞ DURUM YÖNETİMİ / ACTION BUTTONS */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '16px' }}>
                                {(showStatusButtons === false || showSaveButton) && (
                                    <button onClick={handleSaveOrder} className="saray-btn-primary" style={{ width: '100%', padding: '12px', fontSize: '15px', background: '#d97706', color: '#ffffff', border: 'none', fontWeight: 'bold' }}>
                                        {t('saveBtn') || 'Kaydet'}
                                    </button>
                                )}
                                {showStatusButtons !== false && (
                                    <>
                                        <button onClick={() => updateOrderStatus('ready')} className="saray-btn-secondary" style={{ width: '100%', padding: '10px', fontSize: '14px', background: '#eab308', color: '#ffffff', border: 'none', fontWeight: 'bold' }}>
                                            {t('productsReadyBtn') || 'Ürünler Hazır'}
                                        </button>
                                        <button onClick={() => updateOrderStatus('served')} className="saray-btn-secondary" style={{ width: '100%', padding: '10px', fontSize: '14px', background: '#10b981', color: '#ffffff', border: 'none', fontWeight: 'bold' }}>
                                            {t('productsDeliveredBtn') || 'Ürünler Teslim Edildi'}
                                        </button>
                                    </>
                                )}
                            </div>

                            {/* TOTAL SUMMARY */}
                            <div style={{ padding: '14px 16px', background: isDark ? 'rgba(255,255,255,0.02)' : '#ffffff', borderRadius: '12px', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#d1d5db'}`, marginBottom: '16px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '8px', color: 'var(--text-muted)' }}>
                                    <span>Ara Toplam:</span><span>{formatPrice(realSubtotal)} TL</span>
                                </div>
                                {hourlyFee > 0 && (
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '8px', color: isDark ? '#6b78ff' : '#4338ca' }}>
                                        <span>{t('tableUsageLabel')} ({hourlyHours} {t('hourlyHoursAbbr')}):</span><span>{formatPrice(hourlyFee)} TL</span>
                                    </div>
                                )}
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '8px', color: discount > 0 ? (isDark ? '#ffb4ab' : '#dc2626') : 'var(--text-muted)' }}>
                                    <span>Uygulanan İskonto:</span><span>{discount > 0 ? `-${currentDiscount} TL` : '0 TL'}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '8px', color: partialPaidTotal > 0 ? (isDark ? '#b388ff' : '#7c3aed') : 'var(--text-muted)' }}>
                                    <span>Ara Ödeme:</span><span>{partialPaidTotal > 0 ? `-${formatPrice(partialPaidTotal)} TL` : '0 TL'}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '20px', marginTop: '10px', fontWeight: 800, color: isDark ? '#f2ca50' : '#d97706', borderTop: `1px dashed ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`, paddingTop: '10px' }}>
                                    <span>Genel Toplam:</span><span>{formatPrice(finalPayableAmount)} TL</span>
                                </div>
                            </div>

                            {/* PAYMENT ACTION GRID */}
                            <div style={{ display: 'grid', gridTemplateColumns: mergePaymentButtons ? '1fr 1fr' : '1fr 1fr', gap: '12px', marginBottom: '16px' }}>
                                {mergePaymentButtons ? (
                                    <>
                                        <button onClick={handleMixedPayment} className="saray-btn-primary" style={{ gridColumn: '1 / -1', background: 'linear-gradient(135deg, #10b981, #059669)', color: 'white', padding: '12px' }}>
                                            {t('mixedPayment')}
                                        </button>
                                        <button onClick={openCreditModal} className="saray-btn-primary" style={{ background: 'linear-gradient(135deg, #3b82f6, #2563eb)', color: 'white', padding: '12px' }}>
                                            {t('creditPayment')}
                                        </button>
                                        <button onClick={handleSplitPaymentClick} className="saray-btn-primary" style={{ background: 'linear-gradient(135deg, #8b5cf6, #7c3aed)', color: 'white', padding: '12px' }}>
                                            {splitButtonLabel === 'masadan_dus' ? t('deductFromTable', 'MASADAN DÜŞ') : t('split', 'BÖL')}
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <button onClick={handleCashPayment} className="saray-btn-primary" style={{ background: 'linear-gradient(135deg, #10b981, #059669)', color: 'white', padding: '12px' }}>
                                            {t('cashPayment')}
                                        </button>
                                        <button onClick={handlePosPayment} className="saray-btn-primary" style={{ background: 'linear-gradient(135deg, #3b82f6, #2563eb)', color: 'white', padding: '12px' }}>
                                            {t('posPayment')}
                                        </button>
                                        <button onClick={openCreditModal} className="saray-btn-primary" style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: 'white', padding: '12px' }}>
                                            {t('creditPayment')}
                                        </button>
                                        <button onClick={handleSplitPaymentClick} className="saray-btn-primary" style={{ background: 'linear-gradient(135deg, #8b5cf6, #7c3aed)', color: 'white', padding: '12px' }}>
                                            {splitButtonLabel === 'masadan_dus' ? t('deductFromTable') : t('split')}
                                        </button>
                                    </>
                                )}
                            </div>

                            {/* TOOLBAR ACTIONS */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                                <button onClick={handlePrint} className="saray-btn-secondary" style={{ padding: '10px 8px', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff' }} title="Yazdır">
                                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>print</span>
                                    <span>{t('printReceiptBtnLabel')}</span>
                                </button>
                                <button onClick={handleAddDiscount} className="saray-btn-secondary" style={{ padding: '10px 8px', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff' }} title="İndirim">
                                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>percent</span>
                                    <span>{t('discountBtn')}</span>
                                </button>
                                <button onClick={() => setShowCalculator(true)} className="saray-btn-secondary" style={{ padding: '10px 8px', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff' }} title="Hesap Makinesi">
                                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>calculate</span>
                                    <span>{t('calcBtnShort')}</span>
                                </button>
                                <button onClick={handleIkramPayment} className="saray-btn-secondary" style={{ padding: '10px 8px', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff' }} title="İkram">
                                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>redeem</span>
                                    <span>{t('ikramBtn')}</span>
                                </button>
                                <button onClick={handleIadePayment} className="saray-btn-secondary" style={{ padding: '10px 8px', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff' }} title="İade">
                                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>undo</span>
                                    <span>{t('iadeBtn')}</span>
                                </button>
                                <button onClick={handleCancelPayment} className="saray-btn-secondary" style={{ padding: '10px 8px', fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'center', color: '#ffffff', borderColor: '#b91c1c', background: '#dc2626' }} title="İptal Et">
                                    <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>cancel</span>
                                    <span>{t('cancelBtn')}</span>
                                </button>
                            </div>
                        </div>
                        )
                    ) : (
                        <div className="cashier-mobile-empty">
                            <h3>{selectedTable ? selectedTable.name : t('receipt')}</h3>
                            <p>{selectedTable ? (t('emptyTableOrderHint') || 'Bu masa şu an boş. Sağdan ürün ekleyerek adisyon başlatabilirsin.') : t('selectReceiptInstruction')}</p>
                        </div>
                    )}
                </div>
            </div>



            {/* PRINT & PAY MODAL */}
            {showPrintModal && (
                <ConfirmationModal
                    isOpen={showPrintModal}
                    title={t('printAndPay')}
                    message={t('paymentMethodAndPrintInstruction')}
                    onConfirm={() => { }} // Not used custom buttons below
                    noButtons={true} // Need to update ConfirmationModal to support custom body or just hide default buttons
                >
                    {mergePaymentButtons ? (
                        <div style={{ marginTop: '1.5rem' }}>
                            <button
                                onClick={() => handlePrintProcess('nakit_pos')}
                                style={{ width: '100%', padding: '1.5rem', background: 'var(--success-color)', color: 'white', border: 'none', borderRadius: '8px', fontSize: '1.2rem', fontWeight: 'bold', cursor: 'pointer' }}>
                                {t('mixedPayment')}
                            </button>
                        </div>
                    ) : (
                        <div style={{ display: 'flex', gap: '1rem', marginTop: '1.5rem' }}>
                            <button
                                onClick={() => handlePrintProcess('cash')}
                                style={{ flex: 1, padding: '1.5rem', background: 'var(--success-color)', color: 'white', border: 'none', borderRadius: '8px', fontSize: '1.2rem', fontWeight: 'bold', cursor: 'pointer' }}>
                                NAKİT
                            </button>
                            <button
                                onClick={() => handlePrintProcess('pos')}
                                style={{ flex: 1, padding: '1.5rem', background: 'var(--info-color)', color: 'white', border: 'none', borderRadius: '8px', fontSize: '1.2rem', fontWeight: 'bold', cursor: 'pointer' }}>
                                KART
                            </button>
                        </div>
                    )}
                    <div style={{ marginTop: '1rem' }}>
                        <button
                            onClick={handleSplitPaymentClick}
                            style={{ width: '100%', padding: '1rem', background: '#9C27B0', color: 'white', border: 'none', borderRadius: '8px', fontSize: '1.1rem', fontWeight: 'bold', cursor: 'pointer' }}>
                            {splitButtonLabel === 'masadan_dus' ? 'MASADAN DÜŞ / ARA ÖDEME' : 'PARÇALI / ARA ÖDEME'}
                        </button>
                    </div>
                    <div style={{ marginTop: '1rem' }}>
                        <button
                            onClick={handlePrintOnly}
                            style={{ width: '100%', padding: '1rem', background: '#607D8B', color: 'white', border: 'none', borderRadius: '8px', fontSize: '1.1rem', fontWeight: 'bold', cursor: 'pointer' }}>
                            FİŞ YAZDIR
                        </button>
                    </div>
                    <button
                        onClick={() => setShowPrintModal(false)}
                        style={{ width: '100%', marginTop: '1rem', padding: '1rem', background: 'var(--text-muted)', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer' }}>
                        İptal
                    </button>
                </ConfirmationModal>
            )}

            {/* PRINTABLE RECEIPT AREA (Hidden on screen, visible on print) */}
            <div id="print-area" className="receipt receipt-58mm">
                {orderDetail ? (
                    <>
                        <div className="receipt-header">
                            <h3 className="receipt-title">{shopName}</h3>
                            <div className="receipt-info">{new Date().toLocaleString('tr-TR')}</div>
                            <div className="receipt-info">Masa: {selectedTable ? selectedTable.name : '-'}</div>
                            <div className="receipt-info">Fiş No: {orderDetail.dailyOrderNumber || orderDetail.id}</div>
                        </div>

                        <table className="receipt-table">
                            <thead>
                                <tr>
                                    <th>Ürün</th>
                                    <th style={{ textAlign: 'right' }}>Fiyat</th>
                                </tr>
                            </thead>
                            <tbody>
                                {orderDetail.OrderItems && orderDetail.OrderItems.filter(item => item.Product?.name !== 'Kısmi Tahsilat').map((item, index) => (
                                    <tr key={index}>
                                        <td>
                                            <div>{item.Product ? item.Product.name : 'Ürün'}</div>
                                            <div style={{ fontSize: '10px' }}>x{item.quantity}</div>
                                        </td>
                                        <td style={{ textAlign: 'right', verticalAlign: 'top' }}>
                                            {item.price * item.quantity} TL
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>

                        {(() => {
                            const regularItems = orderDetail.OrderItems ? orderDetail.OrderItems.filter(i => i.Product?.name !== 'Kısmi Tahsilat') : [];
                            const partialItems = orderDetail.OrderItems ? orderDetail.OrderItems.filter(i => i.Product?.name === 'Kısmi Tahsilat') : [];
                            const realSubtotal = regularItems.reduce((acc, item) => acc + (item.price * item.quantity), 0);
                            const partialPaidTotal = Math.abs(partialItems.reduce((acc, item) => acc + (item.price * item.quantity), 0));

                            return (
                                <>
                                    <div className="receipt-total" style={{ fontSize: '14px' }}>
                                        ARA TOPLAM: {formatPrice(realSubtotal)} TL
                                    </div>
                                    {partialPaidTotal > 0 && (
                                        <div className="receipt-total" style={{ fontSize: '14px', borderTop: 'none' }}>
                                            ÖNCEDEN ÖDENEN: -{formatPrice(partialPaidTotal)} TL
                                        </div>
                                    )}
                                </>
                            );
                        })()}
                        {hourlyFee > 0 && (
                            <div className="receipt-total" style={{ fontSize: '14px', borderTop: 'none' }}>
                                MASA KULLANIM: +{formatPrice(hourlyFee)} TL
                            </div>
                        )}
                        {printableDiscount > 0 && (
                            <div className="receipt-total" style={{ fontSize: '14px', borderTop: 'none' }}>
                                İSKONTO: -{formatPrice(printableDiscount)} TL
                            </div>
                        )}
                        <div className="receipt-total">
                            GENEL TOPLAM: {formatPrice(printableTotal)} TL
                        </div>

                        {printPaymentMethod && (
                            <div style={{ textAlign: 'center', marginTop: '10px', fontWeight: 'bold', borderTop: '1px dashed black', paddingTop: '5px' }}>
                                ÖDEME: {printPaymentMethod === 'cash' ? 'NAKİT' : (printPaymentMethod === 'pos' ? 'KREDİ KARTI' : (printPaymentMethod?.paymentMethod === 'split' ? 'PARÇALI ÖDEME' : ''))}
                            </div>
                        )}

                        {printPaymentMethod?.paymentMethod === 'split' && Array.isArray(printPaymentMethod.payments) && (
                            <div style={{ fontSize: '0.9rem', marginTop: '5px' }}>
                                {printPaymentMethod.payments.find(p => p.method === 'cash') && (
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                        <span>Nakit:</span>
                                        <span>{printPaymentMethod.payments.find(p => p.method === 'cash')?.amount || 0} TL</span>
                                    </div>
                                )}
                                {printPaymentMethod.payments.find(p => p.method === 'pos') && (
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                        <span>Kredi Kartı:</span>
                                        <span>{printPaymentMethod.payments.find(p => p.method === 'pos')?.amount || 0} TL</span>
                                    </div>
                                )}
                                {printPaymentMethod.payments.find(p => p.method === 'veresiye' || p.method === 'credit') && (
                                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                        <span>Veresiye:</span>
                                        <span>{printPaymentMethod.payments.find(p => p.method === 'veresiye' || p.method === 'credit')?.amount || 0} TL</span>
                                    </div>
                                )}
                            </div>
                        )}

                        {selectedTable && (selectedTable.name.toUpperCase().startsWith('PAKET') || selectedTable.name.toUpperCase().includes('GEL')) && (orderDetail.note || orderDetail.customerAddress) && (
                            <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px dashed black', textAlign: 'center', fontSize: '14px' }}>
                                {orderDetail.note && (
                                    <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>Not: {orderDetail.note}</div>
                                )}
                                {orderDetail.customerAddress && (
                                    <div style={{ fontWeight: 'bold' }}>Adres: {orderDetail.customerAddress}</div>
                                )}
                            </div>
                        )}

                        <div className="receipt-footer" style={{ whiteSpace: 'pre-line' }}>
                            <p>{settings.receiptFooter || t('enjoyMeal')}</p>
                        </div>
                    </>
                ) : (
                    <div className="receipt-header">
                        <h3>{shopName}</h3>
                        <p>Sipariş Detayı Bulunamadı</p>
                    </div>
                )}
            </div>

            {/* CONFIRMATION MODAL */}
            {confirmModal.isOpen && (
                <ConfirmationModal
                    isOpen={confirmModal.isOpen}
                    title={confirmModal.title}
                    message={confirmModal.message}
                    onConfirm={confirmModal.onConfirm}
                    onCancel={() => setConfirmModal({ ...confirmModal, isOpen: false })}
                    singleButton={confirmModal.singleButton}
                />
            )}

            {/* CALCULATOR MODAL */}
            {showCalculator && (
                <CalculatorModal
                    isOpen={showCalculator}
                    onClose={() => setShowCalculator(false)}
                />
            )}

            {/* SPLIT PAYMENT MODAL */}
            {showSplitPaymentModal && (
                <SplitPaymentModal
                    isOpen={showSplitPaymentModal}
                    onClose={() => setShowSplitPaymentModal(false)}
                    totalAmount={finalPayableAmount}
                    onConfirm={handleSplitPaymentConfirm}
                    orderItems={orderDetail?.OrderItems || []}
                    orderId={orderDetail?.id}
                    onPaymentSuccess={() => {
                        setShowSplitPaymentModal(false);
                        triggerSuccessFeedback({
                            title: 'Parçalı Ödeme Alındı!',
                            subtitle: `🍰 Ürün Bazlı Tahsilat • ${selectedTable?.name || ''}`
                        });
                        fetchTables();
                        if (selectedTable) {
                            authFetch(`/api/tables/${selectedTable.id}/active-order`)
                                .then(res => res.json())
                                .then(data => setOrderDetail(data));
                        }
                    }}
                />
            )}

            {/* WEIGHING MODAL */}
            {showWeighingModal && (
                <WeighingModal
                    isOpen={showWeighingModal}
                    onClose={() => setShowWeighingModal(false)}
                    onConfirm={handleWeighingConfirm}
                    product={weighingProduct}
                />
            )}

            {showExpenseModal && (
                <CashierExpenseModal
                    isOpen={showExpenseModal}
                    onClose={() => setShowExpenseModal(false)}
                    onSaved={() => triggerSuccessFeedback('order')}
                />
            )}

            {showExtraModal && (
                <ExtraItemModal
                    isOpen={showExtraModal}
                    onClose={() => setShowExtraModal(false)}
                    tableId={selectedTable?.id}
                    tableName={selectedTable?.name}
                    onAdded={async () => {
                        triggerSuccessFeedback('order');
                        await fetchTables();
                        if (selectedTable) await handleTableClick(selectedTable, activeMobileTab);
                    }}
                />
            )}

            {/* VERESİYE MODAL */}
            {
                showCreditModal && (
                    <div onClick={() => setShowCreditModal(false)} style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
                    }}>
                        <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '8px', width: '500px', maxWidth: '90%' }}>
                            <h2>{t('selectCustomer')}</h2>

                            <div style={{ display: 'flex', gap: '10px', marginBottom: '1rem', marginTop: '1rem' }}>
                                <input
                                    value={newCustomerName} onChange={e => setNewCustomerName(e.target.value)}
                                    placeholder={t('newCustomerName')}
                                    style={{ flex: 1, padding: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)' }}
                                />
                                <input
                                    value={newCustomerPhone} onChange={e => setNewCustomerPhone(e.target.value)}
                                    placeholder={t('phone')}
                                    style={{ width: '120px', padding: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)' }}
                                />
                                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                                    <input
                                        type="number"
                                        value={newCustomerBalance} onChange={e => setNewCustomerBalance(e.target.value)}
                                        placeholder="Devir (TL)"
                                        style={{ width: '100px', padding: '8px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)' }}
                                    />
                                </div>
                                <button onClick={handleAddCustomer} style={{ padding: '8px 16px', background: 'var(--accent-color)', border: 'none', cursor: 'pointer' }}>{t('add')}</button>
                            </div>

                            <input
                                value={creditCustomerSearch}
                                onChange={e => setCreditCustomerSearch(e.target.value)}
                                placeholder={t('searchCustomer')}
                                style={{ width: '100%', padding: '8px', marginBottom: '0.75rem', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px' }}
                            />

                            <div style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid var(--border-color)', marginBottom: '1rem' }}>
                                {customers
                                    .filter(c => !creditCustomerSearch.trim() || `${c.name || ''} ${c.phone || ''}`.toLocaleLowerCase('tr-TR').includes(creditCustomerSearch.trim().toLocaleLowerCase('tr-TR')))
                                    .map(c => (
                                    <div
                                        key={c.id}
                                        onClick={() => setSelectedCustomer(c)}
                                        style={{
                                            padding: '10px',
                                            background: selectedCustomer?.id === c.id ? 'var(--accent-color)' : 'transparent',
                                            color: selectedCustomer?.id === c.id ? 'black' : 'var(--text-primary)',
                                            cursor: 'pointer',
                                            borderBottom: '1px solid var(--border-color)'
                                        }}>
                                        {c.name} {c.phone && `(${c.phone})`} - {t('balance')}: {c.balance} TL
                                    </div>
                                ))}
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
                                <button onClick={() => setShowCreditModal(false)} style={{ padding: '10px 20px', background: 'transparent', border: '1px solid var(--danger-color)', color: 'var(--danger-color)', cursor: 'pointer' }}>{t('cancel')}</button>
                                <button onClick={creditModalMode === 'address' ? handleSelectCustomerForAddress : handleCreditPayment} style={{ padding: '10px 20px', background: 'var(--success-color)', border: 'none', color: 'white', cursor: 'pointer' }}>{t('confirm')}</button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* MASA TAŞIMA MODAL */}
            {
                showMoveModal && (
                    <div onClick={() => setShowMoveModal(false)} style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000
                    }}>
                        <div onClick={(e) => e.stopPropagation()} style={{
                            background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px',
                            width: '600px', maxWidth: '90%', maxHeight: '80vh', display: 'flex', flexDirection: 'column',
                            boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)'
                        }}>
                            <div className="flex-between mb-lg">
                                <h2 style={{ margin: 0 }}>Hangi Masaya Taşınacak?</h2>
                                <button onClick={() => setShowMoveModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}>&times;</button>
                            </div>

                            {/* Masa İşlemleri Sekmeleri */}
                            <div style={{ display: 'flex', gap: '15px', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '15px' }}>
                                <button onClick={() => { setShowMoveModal(true); setShowMergeModal(false); setShowSplitModal(false); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--primary-color)', color: 'white', cursor: 'pointer', fontWeight: 'bold' }}>Taşıma</button>
                                <button onClick={() => { setShowMoveModal(false); setShowMergeModal(true); setShowSplitModal(false); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--bg-surface)', color: 'var(--text-color)', cursor: 'pointer', fontWeight: 'bold' }}>Birleştirme</button>
                                <button onClick={() => { setShowMoveModal(false); setShowMergeModal(false); setShowSplitModal(true); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--bg-surface)', color: 'var(--text-color)', cursor: 'pointer', fontWeight: 'bold' }}>Bölme</button>
                            </div>

                            {/* Kategori Filtreleri */}
                            <div style={{ display: 'flex', gap: '15px', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
                                {(tableZones && tableZones.length > 0 ? tableZones : ['Salon']).map(zone => {
                                    const activeZone = (tableActionCategory === 'salon' && tableZones && tableZones.length > 0 && !tableZones.map(tz=>tz.toLowerCase()).includes('salon')) 
                                            ? tableZones[0].toLowerCase() : tableActionCategory;
                                    const isSelected = activeZone === zone.toLowerCase();
                                    return (
                                        <button key={zone} onClick={() => setTableActionCategory(zone.toLowerCase())} style={{ padding: '8px 16px', borderRadius: '20px', border: '1px solid var(--border-color)', background: isSelected ? 'var(--accent-color)' : 'transparent', color: isSelected ? 'white' : 'var(--text-color)', cursor: 'pointer', fontWeight: '500' }}>{zone}</button>
                                    );
                                })}
                                {allowTakeaway && (
                                    <button onClick={() => setTableActionCategory('paket')} style={{ padding: '8px 16px', borderRadius: '20px', border: '1px solid var(--border-color)', background: tableActionCategory === 'paket' ? 'var(--accent-color)' : 'transparent', color: tableActionCategory === 'paket' ? 'white' : 'var(--text-color)', cursor: 'pointer', fontWeight: '500' }}>Paket</button>
                                )}
                                {allowGelAl && (
                                    <button onClick={() => setTableActionCategory('gelal')} style={{ padding: '8px 16px', borderRadius: '20px', border: '1px solid var(--border-color)', background: tableActionCategory === 'gelal' ? 'var(--accent-color)' : 'transparent', color: tableActionCategory === 'gelal' ? 'white' : 'var(--text-color)', cursor: 'pointer', fontWeight: '500' }}>Gel Al</button>
                                )}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(3, 1fr)' : 'repeat(auto-fill, minmax(140px, 1fr))', gap: isMobile ? '8px' : '15px', overflowY: 'auto', flex: 1, paddingBottom: '20px' }}>
                                {tables
                                    .filter(t => t.id !== selectedTable?.id)
                                    .filter(t => {
                                        if (tableActionCategory === 'all') return true;
                                        const n = t.name.toUpperCase();
                                        if (tableActionCategory === 'paket') return n.includes('PAKET');
                                        if (tableActionCategory === 'gelal') return n.includes('GEL');
                                        if (n.includes('PAKET') || n.includes('GEL')) return false;
                                        const z = t.zone || 'Salon';
                                        const activeZone = (tableActionCategory === 'salon' && tableZones && tableZones.length > 0 && !tableZones.map(tz=>tz.toLowerCase()).includes('salon')) 
                                            ? tableZones[0].toLowerCase() : tableActionCategory;
                                        return z.toLowerCase() === activeZone;
                                    })
                                    .map(table => {
                                        const occupied = table.status === 'occupied' || table.Orders?.some(order => ['pending', 'ready'].includes(order.status));
                                        const cardClass = occupied ? 'saray-table-occupied' : 'saray-table-empty';
                                        return (
                                        <div
                                            key={table.id}
                                            onClick={() => !occupied && handleMoveTable(table.id)}
                                            className={`saray-table-card ${cardClass} hover-scale`}
                                            style={{
                                                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                                                padding: '15px 8px', minHeight: '80px',
                                                cursor: occupied ? 'not-allowed' : 'pointer',
                                                opacity: occupied ? 0.6 : 1,
                                                borderRadius: '8px'
                                            }}>
                                            <div style={{ fontSize: '15px', fontWeight: 700, color: occupied ? (isDark ? '#ffffff' : '#881337') : 'var(--text-main)', marginBottom: '4px', textAlign: 'center' }}>
                                                {table.name}
                                            </div>
                                            <div style={{ fontSize: '11px', color: occupied ? (isDark ? 'rgba(255,255,255,0.85)' : '#be123c') : 'var(--text-muted)', fontWeight: 600 }}>
                                                {occupied ? 'DOLU' : 'BOŞ'}
                                            </div>
                                        </div>
                                        );
                                    })}
                            </div>
                            {tables.filter(t => t.id !== selectedTable?.id && t.status !== 'occupied').length === 0 && (
                                <p className="text-muted text-center p-lg">Boş masa yok. Dolu masalar birleştirme için kullanılabilir.</p>
                            )}
                        </div>
                    </div>
                )
            }

            {/* MASA BİRLEŞTİRME MODAL */}
            {
                showMergeModal && (
                    <div onClick={() => setShowMergeModal(false)} style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000
                    }}>
                        <div onClick={(e) => e.stopPropagation()} style={{
                            background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px',
                            width: '600px', maxWidth: '90%', maxHeight: '80vh', display: 'flex', flexDirection: 'column',
                            boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)'
                        }}>
                            <div className="flex-between mb-lg">
                                <h2 style={{ margin: 0 }}>Hangi Masa İle Birleştirilecek?</h2>
                                <button onClick={() => setShowMergeModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}>&times;</button>
                            </div>

                            {/* Masa İşlemleri Sekmeleri */}
                            <div style={{ display: 'flex', gap: '15px', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '15px' }}>
                                <button onClick={() => { setShowMoveModal(true); setShowMergeModal(false); setShowSplitModal(false); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--bg-surface)', color: 'var(--text-color)', cursor: 'pointer', fontWeight: 'bold' }}>Taşıma</button>
                                <button onClick={() => { setShowMoveModal(false); setShowMergeModal(true); setShowSplitModal(false); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--primary-color)', color: 'white', cursor: 'pointer', fontWeight: 'bold' }}>Birleştirme</button>
                                <button onClick={() => { setShowMoveModal(false); setShowMergeModal(false); setShowSplitModal(true); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--bg-surface)', color: 'var(--text-color)', cursor: 'pointer', fontWeight: 'bold' }}>Bölme</button>
                            </div>

                            {/* Kategori Filtreleri */}
                            <div style={{ display: 'flex', gap: '15px', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
                                {(tableZones && tableZones.length > 0 ? tableZones : ['Salon']).map(zone => {
                                    const activeZone = (tableActionCategory === 'salon' && tableZones && tableZones.length > 0 && !tableZones.map(tz=>tz.toLowerCase()).includes('salon')) 
                                            ? tableZones[0].toLowerCase() : tableActionCategory;
                                    const isSelected = activeZone === zone.toLowerCase();
                                    return (
                                        <button key={zone} onClick={() => setTableActionCategory(zone.toLowerCase())} style={{ padding: '8px 16px', borderRadius: '20px', border: '1px solid var(--border-color)', background: isSelected ? 'var(--accent-color)' : 'transparent', color: isSelected ? 'white' : 'var(--text-color)', cursor: 'pointer', fontWeight: '500' }}>{zone}</button>
                                    );
                                })}
                                {allowTakeaway && (
                                    <button onClick={() => setTableActionCategory('paket')} style={{ padding: '8px 16px', borderRadius: '20px', border: '1px solid var(--border-color)', background: tableActionCategory === 'paket' ? 'var(--accent-color)' : 'transparent', color: tableActionCategory === 'paket' ? 'white' : 'var(--text-color)', cursor: 'pointer', fontWeight: '500' }}>Paket</button>
                                )}
                                {allowGelAl && (
                                    <button onClick={() => setTableActionCategory('gelal')} style={{ padding: '8px 16px', borderRadius: '20px', border: '1px solid var(--border-color)', background: tableActionCategory === 'gelal' ? 'var(--accent-color)' : 'transparent', color: tableActionCategory === 'gelal' ? 'white' : 'var(--text-color)', cursor: 'pointer', fontWeight: '500' }}>Gel Al</button>
                                )}
                            </div>

                            <div className="alert-box mb-md" style={{ padding: '1rem', border: '1px solid var(--warning-color)', borderRadius: '6px', color: 'var(--warning-color)', background: 'rgba(255,200,0,0.05)', marginBottom: '1rem', fontWeight: 'bold' }}>
                                Dikkat: Mevcut masa ({selectedTable?.name}) hedef masaya aktarılacak ve mevcut masa silinecektir.
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(3, 1fr)' : 'repeat(auto-fill, minmax(140px, 1fr))', gap: isMobile ? '8px' : '15px', overflowY: 'auto', flex: 1, paddingBottom: '20px' }}>
                                {tables
                                    .filter(t => t.id !== selectedTable?.id && t.status === 'occupied') // Sadece DOLU masalar
                                    .filter(t => {
                                        if (tableActionCategory === 'all') return true;
                                        const n = t.name.toUpperCase();
                                        if (tableActionCategory === 'paket') return n.includes('PAKET');
                                        if (tableActionCategory === 'gelal') return n.includes('GEL');
                                        if (n.includes('PAKET') || n.includes('GEL')) return false;
                                        const z = t.zone || 'Salon';
                                        const activeZone = (tableActionCategory === 'salon' && tableZones && tableZones.length > 0 && !tableZones.map(tz=>tz.toLowerCase()).includes('salon')) 
                                            ? tableZones[0].toLowerCase() : tableActionCategory;
                                        return z.toLowerCase() === activeZone;
                                    })
                                    .map(table => (
                                        <div
                                            key={table.id}
                                            onClick={() => handleMergeTable(table.id)}
                                            className="saray-table-card saray-table-occupied hover-scale"
                                            style={{
                                                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                                                padding: '15px 8px', minHeight: '80px',
                                                cursor: 'pointer', borderRadius: '8px'
                                            }}>
                                            <div style={{ fontSize: '15px', fontWeight: 700, color: isDark ? '#ffffff' : '#881337', marginBottom: '4px', textAlign: 'center' }}>
                                                {table.name}
                                            </div>
                                            <div style={{ fontSize: '11px', color: isDark ? 'rgba(255,255,255,0.85)' : '#be123c', fontWeight: 600 }}>
                                                DOLU
                                            </div>
                                        </div>
                                    ))}
                            </div>
                            {tables.filter(t => t.id !== selectedTable?.id && t.status === 'occupied').length === 0 && (
                                <p className="text-muted text-center p-lg">Birleştirilecek açık masa yok.</p>
                            )}
                        </div>
                    </div>
                )
            }

            {/* MASA BÖLME MODAL */}
            {
                showSplitModal && (
                    <div onClick={() => setShowSplitModal(false)} style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000
                    }}>
                        <div onClick={(e) => e.stopPropagation()} style={{
                            background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px',
                            width: '900px', maxWidth: '95%', maxHeight: '90vh', display: 'flex', flexDirection: 'column',
                            boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)'
                        }}>
                            <div className="flex-between mb-md">
                                <h2 style={{ margin: 0 }}>✂️ Masayı Böl / Ürün Taşı</h2>
                                <button onClick={() => setShowSplitModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}>&times;</button>
                            </div>

                            {/* Masa İşlemleri Sekmeleri */}
                            <div style={{ display: 'flex', gap: '15px', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '15px' }}>
                                <button onClick={() => { setShowMoveModal(true); setShowMergeModal(false); setShowSplitModal(false); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--bg-surface)', color: 'var(--text-color)', cursor: 'pointer', fontWeight: 'bold' }}>Taşıma</button>
                                <button onClick={() => { setShowMoveModal(false); setShowMergeModal(true); setShowSplitModal(false); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--bg-surface)', color: 'var(--text-color)', cursor: 'pointer', fontWeight: 'bold' }}>Birleştirme</button>
                                <button onClick={() => { setShowMoveModal(false); setShowMergeModal(false); setShowSplitModal(true); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--primary-color)', color: 'white', cursor: 'pointer', fontWeight: 'bold' }}>Bölme</button>
                            </div>

                            <div style={{ display: 'flex', gap: '2rem', flex: 1, overflow: 'hidden' }}>
                                {/* SOL: Ürün Seçimi */}
                                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', borderRight: '1px solid var(--border-color)', paddingRight: '1rem' }}>
                                    <h3 className="mb-md">1. Taşınacak Ürünleri Seç</h3>
                                    <div style={{ overflowY: 'auto', flex: 1 }}>
                                        {orderDetail && orderDetail.OrderItems && orderDetail.OrderItems.map(item => (
                                            <div key={item.id} style={{
                                                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                                padding: '10px', marginBottom: '8px',
                                                background: splitSelection[item.Product.id] > 0 ? 'rgba(76, 175, 80, 0.1)' : 'var(--bg-surface)',
                                                border: splitSelection[item.Product.id] > 0 ? '1px solid var(--success-color)' : '1px solid var(--border-color)',
                                                borderRadius: '8px'
                                            }}>
                                                <div>
                                                    <div className="bold">{item.Product.name}</div>
                                                    <div className="text-muted text-sm">Masada: {item.quantity} Adet</div>
                                                </div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                    <button
                                                        onClick={() => updateSplitSelection(item.Product.id, -1, item.quantity)}
                                                        className="app-btn"
                                                        style={{ padding: '5px 10px', background: '#e0e0e0', color: '#333' }}
                                                    >
                                                        -
                                                    </button>
                                                    <span className="bold" style={{ fontSize: '1.2rem', minWidth: '30px', textAlign: 'center' }}>
                                                        {splitSelection[item.Product.id] || 0}
                                                    </span>
                                                    <button
                                                        onClick={() => updateSplitSelection(item.Product.id, 1, item.quantity)}
                                                        className="app-btn"
                                                        style={{ padding: '5px 10px', background: 'var(--success-color)', color: 'white' }}
                                                    >
                                                        +
                                                    </button>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* SAĞ: Hedef Masa Seçimi */}
                                <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                                    <h3 className="mb-md">2. Hedef Masayı Seç</h3>

                                    <button
                                        onClick={() => handleSplitConfirm(true)}
                                        className="app-btn-primary"
                                        style={{
                                            padding: '1rem', marginBottom: '1rem', fontSize: '1.1rem',
                                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
                                            background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer'
                                        }}
                                    >
                                        <span style={{ fontSize: '1.4rem' }}>➕</span> Yeni Masaya Ayır
                                    </button>

                                    <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: '10px', textAlign: 'center' }}>
                                        veya listeden boş bir masa seçin:
                                    </div>

                                    {/* Kategori Filtreleri */}
                                    <div style={{ display: 'flex', gap: '10px', marginBottom: '1.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
                                        {(tableZones && tableZones.length > 0 ? tableZones : ['Salon']).map(zone => {
                                            const activeZone = (tableActionCategory === 'salon' && tableZones && tableZones.length > 0 && !tableZones.map(tz=>tz.toLowerCase()).includes('salon')) 
                                                    ? tableZones[0].toLowerCase() : tableActionCategory;
                                            const isSelected = activeZone === zone.toLowerCase();
                                            return (
                                                <button key={zone} onClick={() => setTableActionCategory(zone.toLowerCase())} style={{ padding: '6px 16px', fontSize: '1rem', borderRadius: '20px', border: '1px solid var(--border-color)', background: isSelected ? 'var(--accent-color)' : 'transparent', color: isSelected ? 'white' : 'var(--text-color)', cursor: 'pointer', fontWeight: '500' }}>{zone}</button>
                                            );
                                        })}
                                        {allowTakeaway && (
                                            <button onClick={() => setTableActionCategory('paket')} style={{ padding: '6px 16px', fontSize: '1rem', borderRadius: '20px', border: '1px solid var(--border-color)', background: tableActionCategory === 'paket' ? 'var(--accent-color)' : 'transparent', color: tableActionCategory === 'paket' ? 'white' : 'var(--text-color)', cursor: 'pointer', fontWeight: '500' }}>Paket</button>
                                        )}
                                        {allowGelAl && (
                                            <button onClick={() => setTableActionCategory('gelal')} style={{ padding: '6px 16px', fontSize: '1rem', borderRadius: '20px', border: '1px solid var(--border-color)', background: tableActionCategory === 'gelal' ? 'var(--accent-color)' : 'transparent', color: tableActionCategory === 'gelal' ? 'white' : 'var(--text-color)', cursor: 'pointer', fontWeight: '500' }}>Gel Al</button>
                                        )}
                                    </div>

                                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(3, 1fr)' : 'repeat(auto-fill, minmax(140px, 1fr))', gap: isMobile ? '8px' : '15px', overflowY: 'auto', flex: 1, paddingBottom: '20px' }}>
                                        {tables
                                            .filter(t =>
                                                t.id !== selectedTable?.id &&
                                                t.status === 'empty' &&
                                                !t.name.toUpperCase().startsWith('PAKET SERVİS')
                                            )
                                            .filter(t => {
                                                if (tableActionCategory === 'all') return true;
                                                const n = t.name.toUpperCase();
                                                if (tableActionCategory === 'paket') return n.includes('PAKET');
                                                if (tableActionCategory === 'gelal') return n.includes('GEL');
                                                if (n.includes('PAKET') || n.includes('GEL')) return false;
                                                const z = t.zone || 'Salon';
                                                const activeZone = (tableActionCategory === 'salon' && tableZones && tableZones.length > 0 && !tableZones.map(tz=>tz.toLowerCase()).includes('salon')) 
                                                    ? tableZones[0].toLowerCase() : tableActionCategory;
                                                return z.toLowerCase() === activeZone;
                                            })
                                            .map(table => (
                                                <div
                                                    key={table.id}
                                                    onClick={() => setSplitTargetId(table.id)}
                                                    className={`saray-table-card saray-table-empty hover-scale`}
                                                    style={{
                                                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                                                        padding: '15px 8px', minHeight: '80px',
                                                        border: splitTargetId === table.id ? '2px solid var(--accent-color)' : undefined,
                                                        boxShadow: splitTargetId === table.id ? '0 0 10px rgba(156, 39, 176, 0.4)' : undefined,
                                                        cursor: 'pointer', borderRadius: '8px'
                                                    }}>
                                                    <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '4px', textAlign: 'center' }}>
                                                        {table.name}
                                                    </div>
                                                    <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600 }}>
                                                        BOŞ
                                                    </div>
                                                </div>
                                            ))}
                                    </div>
                                    {tables.filter(t => t.id !== selectedTable?.id && t.status === 'empty' && !t.name.toUpperCase().startsWith('PAKET SERVİS')).length === 0 && (
                                        <div className="text-muted text-center p-lg">Uygun boş masa yok.</div>
                                    )}
                                </div>
                            </div>

                            <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem', textAlign: 'right' }}>
                                <button
                                    onClick={() => handleSplitConfirm()}
                                    className="app-btn app-btn-primary"
                                    style={{ padding: '1rem 2rem', fontSize: '1.2rem' }}
                                >
                                    ✅ Onayla ve Böl
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* KURYE YÖNETİM MODAL */}
            {showCourierModal && (
                <div onClick={() => setShowCourierModal(false)} style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000
                }}>
                    <div onClick={(e) => e.stopPropagation()} style={{
                        background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px',
                        width: '900px', maxWidth: '95%', maxHeight: '90vh', display: 'flex', flexDirection: 'column',
                        boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)', overflowY: 'auto'
                    }}>
                        <div className="flex-between mb-lg">
                            <h2 style={{ margin: 0 }}>🛵 Kurye Yönetimi</h2>
                            <button onClick={() => setShowCourierModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}>&times;</button>
                        </div>
                        
                        <p className="text-muted">Kuryelerin mali durumunu görüntüleyin, bozukluk verin veya sıfırlayın.</p>
                        
                        <div style={{ display: 'grid', gap: '15px' }}>
                            {courierList.length === 0 ? <p className="text-muted text-center p-lg">Sistemde kayıtlı kurye bulunmuyor.</p> : courierList.map(c => (
                                <div key={c.id} style={{ padding: '20px', background: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                                    {/* Kurye Başlık */}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                                        <div style={{ fontWeight: 'bold', fontSize: '1.3rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            🛵 {c.username}
                                            {c.finances && c.finances.activeOrderCount > 0 && (
                                                <span style={{ background: 'var(--warning-color)', color: 'white', fontSize: '0.75rem', padding: '2px 8px', borderRadius: '10px' }}>
                                                    {c.finances.activeOrderCount} aktif
                                                </span>
                                            )}
                                        </div>
                                        <div style={{ display: 'flex', gap: '8px' }}>
                                            <button onClick={() => handleCourierCashIn(c.id)} style={{ padding: '8px 16px', background: 'var(--success-color)', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer', fontSize: '0.9rem' }}>
                                                💵 Bozukluk Ver
                                            </button>
                                            <button onClick={() => handleCourierReset(c.id, c.username)} style={{ padding: '8px 16px', background: 'var(--danger-color)', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer', fontSize: '0.9rem' }}>
                                                🔄 Kurye'yi Sıfırla
                                            </button>
                                        </div>
                                    </div>

                                    {/* Kurye Renk Seçici */}
                                    <div style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '10px',
                                        marginBottom: '15px',
                                        padding: '8px 14px',
                                        background: 'var(--bg-primary)',
                                        borderRadius: '10px',
                                        border: '1px solid var(--border-color)',
                                        flexWrap: 'wrap'
                                    }}>
                                        <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-muted)' }}>🛵 Paket Kartı Rengi:</span>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            {['#22c55e', '#f97316', '#eab308', '#ef4444', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f43f5e'].map(color => (
                                                <button
                                                    key={color}
                                                    type="button"
                                                    onClick={() => handleCourierColorChange(c.id, color)}
                                                    style={{
                                                        width: '26px',
                                                        height: '26px',
                                                        borderRadius: '50%',
                                                        background: color,
                                                        border: (c.color || '#38bdf8') === color ? `3px solid ${isDark ? '#ffffff' : '#111827'}` : `2px solid ${isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)'}`,
                                                        boxShadow: (c.color || '#38bdf8') === color ? `0 0 10px ${color}` : 'none',
                                                        cursor: 'pointer',
                                                        transform: (c.color || '#38bdf8') === color ? 'scale(1.15)' : 'scale(1)',
                                                        transition: 'all 0.15s ease'
                                                    }}
                                                    title={color}
                                                />
                                            ))}
                                            <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', marginLeft: '4px' }} title="Özel Renk Seç">
                                                <input
                                                    type="color"
                                                    value={c.color || '#38bdf8'}
                                                    onChange={(e) => handleCourierColorChange(c.id, e.target.value)}
                                                    style={{ width: '28px', height: '28px', padding: 0, border: 'none', borderRadius: '50%', cursor: 'pointer', background: 'transparent' }}
                                                />
                                            </label>
                                            <span style={{
                                                fontSize: '0.78rem',
                                                fontWeight: 700,
                                                padding: '3px 10px',
                                                borderRadius: '12px',
                                                background: c.color || '#38bdf8',
                                                color: '#ffffff',
                                                marginLeft: '6px',
                                                boxShadow: `0 2px 8px ${c.color || '#38bdf8'}55`
                                            }}>
                                                Örnek: 🛵 {c.username}
                                            </span>
                                        </div>
                                    </div>
                                    
                                    {/* Mali Bilgiler */}
                                    {c.finances && (
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '10px' }}>
                                            <div 
                                                onClick={() => setCourierDetailsModal({ isOpen: true, title: `${c.username} - Bozukluk Detayları`, data: c.finances.transactions?.filter(t => t.type === 'cash_in') || [], type: 'cash_in' })}
                                                style={{ background: 'var(--bg-primary)', padding: '12px', borderRadius: '8px', textAlign: 'center', cursor: 'pointer' }} className="hover-scale"
                                            >
                                                <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginBottom: '4px' }}>Bozukluk</div>
                                                <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: 'var(--info-color)' }}>{c.finances.totalCashIn} TL</div>
                                            </div>
                                            <div 
                                                onClick={() => setCourierDetailsModal({ isOpen: true, title: `${c.username} - Toplanan Nakit Detayları`, data: c.finances.orders?.filter(o => o.paymentMethod === 'cash') || [], type: 'cash' })}
                                                style={{ background: 'var(--bg-primary)', padding: '12px', borderRadius: '8px', textAlign: 'center', cursor: 'pointer' }} className="hover-scale"
                                            >
                                                <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginBottom: '4px' }}>Toplanan Nakit</div>
                                                <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: 'var(--success-color)' }}>{c.finances.totalCollected} TL</div>
                                            </div>
                                            <div 
                                                onClick={() => setCourierDetailsModal({ isOpen: true, title: `${c.username} - Toplanan POS Detayları`, data: c.finances.orders?.filter(o => o.paymentMethod === 'credit_card' || o.paymentMethod === 'pos') || [], type: 'pos' })}
                                                style={{ background: 'var(--bg-primary)', padding: '12px', borderRadius: '8px', textAlign: 'center', cursor: 'pointer' }} className="hover-scale"
                                            >
                                                <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginBottom: '4px' }}>Toplanan POS</div>
                                                <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: 'var(--primary-color, #3b82f6)' }}>{c.finances.totalCollectedPos} TL</div>
                                            </div>
                                            <div 
                                                onClick={() => setCourierDetailsModal({ isOpen: true, title: `${c.username} - Harcama Detayları`, data: c.finances.transactions?.filter(t => t.type === 'expense') || [], type: 'expense' })}
                                                style={{ background: 'var(--bg-primary)', padding: '12px', borderRadius: '8px', textAlign: 'center', cursor: 'pointer' }} className="hover-scale"
                                            >
                                                <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginBottom: '4px' }}>Harcama</div>
                                                <div style={{ fontSize: '1.1rem', fontWeight: 'bold', color: 'var(--danger-color)' }}>{c.finances.totalExpense} TL</div>
                                            </div>
                                            <div style={{ background: 'var(--bg-primary)', padding: '12px', borderRadius: '8px', textAlign: 'center', border: '2px solid var(--accent-color)', gridColumn: 'span 1' }}>
                                                <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginBottom: '4px' }}>Kasaya Verilecek</div>
                                                <div style={{ fontSize: '1.2rem', fontWeight: 'bold', color: 'var(--accent-color)' }}>{c.finances.currentBalance} TL</div>
                                            </div>
                                            <div 
                                                onClick={() => setCourierDetailsModal({ isOpen: true, title: `${c.username} - Teslim Edilen Siparişler`, data: c.finances.orders || [], type: 'orders' })}
                                                style={{ background: 'var(--bg-primary)', padding: '12px', borderRadius: '8px', textAlign: 'center', cursor: 'pointer' }} className="hover-scale"
                                            >
                                                <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginBottom: '4px' }}>Teslim Edilen</div>
                                                <div style={{ fontSize: '1.1rem', fontWeight: 'bold' }}>{c.finances.deliveredOrderCount} sipariş</div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* KURYE DETAY MODAL (Harcama, Bozukluk vb.) */}
            {courierDetailsModal.isOpen && (
                <div onClick={() => setCourierDetailsModal({ ...courierDetailsModal, isOpen: false })} style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2100
                }}>
                    <div onClick={(e) => e.stopPropagation()} style={{
                        background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px',
                        width: '600px', maxWidth: '95%', maxHeight: '80vh', display: 'flex', flexDirection: 'column',
                        boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)'
                    }}>
                        <div className="flex-between mb-lg">
                            <h2 style={{ margin: 0 }}>{courierDetailsModal.title}</h2>
                            <button onClick={() => setCourierDetailsModal({ ...courierDetailsModal, isOpen: false })} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}>&times;</button>
                        </div>
                        
                        <div style={{ overflowY: 'auto', flex: 1 }}>
                            {courierDetailsModal.data.length === 0 ? (
                                <p className="text-muted text-center p-lg">Kayıt bulunamadı.</p>
                            ) : (
                                <table className="app-table">
                                    <thead>
                                        <tr>
                                            <th>Tarih</th>
                                            <th>Açıklama / Masa</th>
                                            <th>Tutar</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {courierDetailsModal.data.map((item, index) => (
                                            <tr key={item.id || index}>
                                                <td>{new Date(item.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</td>
                                                <td>
                                                    {(courierDetailsModal.type === 'expense' || courierDetailsModal.type === 'cash_in') ? item.description : (item.Table?.name || 'Paket')}
                                                </td>
                                                <td className="bold">
                                                    {(courierDetailsModal.type === 'expense' || courierDetailsModal.type === 'cash_in')
                                                        ? `${item.amount} TL`
                                                        : `${item.netAmount !== undefined ? item.netAmount : Math.max(0, (parseFloat(item.totalAmount) || 0) - (parseFloat(item.discount) || 0))} TL`}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* GEÇMİŞ FİŞLER MODAL */}
            {
                showHistoryModal && (
                    <div onClick={() => setShowHistoryModal(false)} style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000
                    }}>
                        <div onClick={(e) => e.stopPropagation()} style={{
                            background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px',
                            width: '800px', maxWidth: '90%', maxHeight: '90vh', display: 'flex', flexDirection: 'column',
                            boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)'
                        }}>
                            <div className="flex-between mb-lg">
                                <h2 style={{ margin: 0 }}>📜 Bugünkü İşlemler</h2>

                                <button onClick={() => setShowHistoryModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}>&times;</button>
                            </div>
                            <div style={{ overflowY: 'auto', flex: 1, maxHeight: '60vh' }}>
                                <table className="app-table">
                                    <thead>
                                        <tr>
                                            <th>Tarih</th>
                                            <th>Masa / Paket</th>
                                            <th>Tutar</th>
                                            <th>Ödeme Tipi</th>
                                            <th>Tahsil Eden</th>
                                            <th>İşlem</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {historyOrders.map(order => (
                                            <tr key={order.id}>
                                                <td>{new Date(order.updatedAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                                                <td>{order.Table ? (order.Table.name.toLowerCase().startsWith('paket') ? `Paket - ${order.customerAddress || 'Müşteri Adı Yok'}` : order.Table.name) : '-'}</td>
                                                <td className="bold">
                                                    {order.status === 'cancelled' ? (
                                                        <span style={{ color: 'var(--danger-color)' }}>{order.totalAmount} TL (İptal Edildi)</span>
                                                    ) : (
                                                        <span>{order.totalAmount} TL</span>
                                                    )}
                                                </td>
                                                <td>{order.paymentMethod === 'split' ? (order.payments && Array.isArray(order.payments) ? `Parçalı (${order.payments.map(p => `${p.amount} ${p.method === 'cash' || p.method === 'nakit' ? 'Nakit' : (p.method === 'pos' || p.method === 'kart' || p.method === 'credit_card' ? 'POS' : 'Veresiye')}`).join(' + ')})` : 'Parçalı') : (order.paymentMethod === 'pos' || order.paymentMethod === 'kart' || order.paymentMethod === 'credit_card' ? 'POS' : (order.paymentMethod === 'cash' || order.paymentMethod === 'nakit' ? 'Nakit' : ((order.paymentMethod === 'credit' || order.paymentMethod === 'veresiye') ? 'Veresiye' : (order.paymentMethod === 'ikram' ? 'İkram' : (order.paymentMethod === 'iade' ? 'İade' : (order.status === 'cancelled' ? 'İptal' : 'Belirtilmedi'))))))}</td>
                                                <td>{order.CourierId ? `Kurye ${order.User ? `(${order.User.username})` : ''}` : (order.User ? order.User.username : '-')}</td>
                                                <td>
                                                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', height: '100%' }}>
                                                        <button onClick={() => setEditPaymentModal({ isOpen: true, order })} className="app-btn-sm" style={{ background: 'var(--warning-color)', padding: '6px 12px', border: 'none', borderRadius: '4px', cursor: 'pointer', color: 'white', display: 'flex', alignItems: 'center', gap: '4px', height: '32px' }}>
                                                            <span style={{ lineHeight: 1 }}>✏️</span> <span style={{ lineHeight: 1 }}>Düzenle</span>
                                                        </button>
                                                        <button onClick={() => reprintOrder(order)} className="app-btn-sm" style={{ background: 'var(--info-color)', padding: '6px 12px', border: 'none', borderRadius: '4px', cursor: 'pointer', color: 'white', display: 'flex', alignItems: 'center', gap: '4px', height: '32px' }}>
                                                            <span style={{ lineHeight: 1 }}>🖨️</span> <span style={{ lineHeight: 1 }}>Yazdır</span>
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                {historyOrders.length === 0 && <p className="text-center p-lg text-muted">Bugün henüz işlem yok.</p>}
                            </div>
                            <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                {historyTotalPages > 1 ? (() => {
                                    const pages = [];
                                    let start = Math.max(1, historyPage - 2);
                                    let end = Math.min(historyTotalPages, historyPage + 2);
                                    if (historyPage <= 3) end = Math.min(historyTotalPages, 5);
                                    if (historyPage >= historyTotalPages - 2) start = Math.max(1, historyTotalPages - 4);
                                    for (let i = start; i <= end; i++) pages.push(i);

                                    return (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                            <button
                                                disabled={historyPage <= 1}
                                                onClick={() => fetchHistory(1)}
                                                className="app-btn-secondary" style={{ padding: '8px 12px', fontSize: '13px', borderRadius: '8px', opacity: historyPage <= 1 ? 0.5 : 1, cursor: historyPage <= 1 ? 'not-allowed' : 'pointer' }}>
                                                İlk
                                            </button>
                                            <button
                                                disabled={historyPage <= 1}
                                                onClick={() => fetchHistory(historyPage - 1)}
                                                className="app-btn-secondary" style={{ padding: '8px 12px', fontSize: '13px', borderRadius: '8px', opacity: historyPage <= 1 ? 0.5 : 1, cursor: historyPage <= 1 ? 'not-allowed' : 'pointer' }}>
                                                ◀ Önceki
                                            </button>
                                            
                                            {pages.map(p => (
                                                <button
                                                    key={p}
                                                    onClick={() => fetchHistory(p)}
                                                    style={{ 
                                                        width: '36px', height: '36px', borderRadius: '8px', border: p === historyPage ? 'none' : '1px solid rgba(255,255,255,0.1)', 
                                                        background: p === historyPage ? '#f2ca50' : 'transparent', 
                                                        color: p === historyPage ? '#000' : 'var(--text-main)', 
                                                        fontWeight: p === historyPage ? 800 : 500, 
                                                        cursor: 'pointer', transition: 'all 0.2s', display: 'flex', alignItems: 'center', justifyContent: 'center' 
                                                    }}
                                                >
                                                    {p}
                                                </button>
                                            ))}

                                            <button
                                                disabled={historyPage >= historyTotalPages}
                                                onClick={() => fetchHistory(historyPage + 1)}
                                                className="app-btn-secondary" style={{ padding: '8px 12px', fontSize: '13px', borderRadius: '8px', opacity: historyPage >= historyTotalPages ? 0.5 : 1, cursor: historyPage >= historyTotalPages ? 'not-allowed' : 'pointer' }}>
                                                Sonraki ▶
                                            </button>
                                            <button
                                                disabled={historyPage >= historyTotalPages}
                                                onClick={() => fetchHistory(historyTotalPages)}
                                                className="app-btn-secondary" style={{ padding: '8px 12px', fontSize: '13px', borderRadius: '8px', opacity: historyPage >= historyTotalPages ? 0.5 : 1, cursor: historyPage >= historyTotalPages ? 'not-allowed' : 'pointer' }}>
                                                Son
                                            </button>
                                        </div>
                                    );
                                })() : <div />}
                                <button
                                    onClick={() => setShowHistoryModal(false)}
                                    style={{
                                        padding: '10px 20px',
                                        background: 'var(--text-muted)',
                                        border: 'none',
                                        borderRadius: '4px',
                                        color: 'white',
                                        cursor: 'pointer',
                                        fontWeight: 'bold'
                                    }}>
                                    Kapat
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* HISTORY EDIT MODAL */}
            {editPaymentModal.isOpen && editPaymentModal.order && (
                <HistoryEditModal
                    isOpen={editPaymentModal.isOpen}
                    order={editPaymentModal.order}
                    onClose={() => setEditPaymentModal({ isOpen: false, order: null })}
                    onSuccess={() => {
                        setEditPaymentModal({ isOpen: false, order: null });
                        fetchHistory(historyPage);
                    }}
                    showErrorModal={showErrorModal}
                />
            )}

            {/* DISCOUNT MODAL */}
            {showDiscountModal && (
                <DiscountModal
                    isOpen={showDiscountModal}
                    onClose={() => setShowDiscountModal(false)}
                    onConfirm={handleDiscountConfirm}
                    initialValue={discount}
                    maxAmount={orderDetail?.totalAmount || 0}
                    setConfirmModal={setConfirmModal}
                />
            )}

            {/* REASON INPUT MODAL */}
            {
                reasonModal.isOpen && (
                    <div onClick={() => setReasonModal({ ...reasonModal, isOpen: false })} style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2100
                    }}>
                        <div onClick={(e) => e.stopPropagation()} style={{
                            background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px',
                            width: '400px', maxWidth: '90%', display: 'flex', flexDirection: 'column',
                            boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)', textAlign: 'center'
                        }}>
                            <h3 style={{ marginBottom: '1rem' }}>{reasonModal.title}</h3>
                            <p style={{ marginBottom: '1rem', color: 'var(--text-muted)' }}>{reasonModal.message}</p>

                            <input
                                autoFocus
                                value={reasonModal.inputValue}
                                onChange={(e) => setReasonModal({ ...reasonModal, inputValue: e.target.value })}
                                style={{
                                    padding: '1rem', fontSize: '1.1rem', marginBottom: '1.5rem',
                                    background: 'var(--bg-input)', color: 'var(--text-main)',
                                    border: '1px solid var(--border-color)', borderRadius: '6px'
                                }}
                            />

                            <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem' }}>
                                <button
                                    onClick={() => setReasonModal({ ...reasonModal, isOpen: false })}
                                    style={{
                                        padding: '10px 20px', background: 'transparent',
                                        border: '1px solid var(--danger-color)', color: 'var(--danger-color)',
                                        borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold'
                                    }}
                                >
                                    {t('cancel')}
                                </button>
                                <button
                                    onClick={handleReasonConfirm}
                                    style={{
                                        padding: '10px 20px', background: 'var(--accent-color)',
                                        border: 'none', color: 'black',
                                        borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold'
                                    }}
                                >
                                    {t('confirm')}
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }
            {/* NEW ADD CUSTOMER MODAL */}
            {
                showAddCustomerModal && (
                    <div onClick={() => setShowAddCustomerModal(false)} style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000
                    }}>
                        <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '8px', width: '400px', maxWidth: '90%' }}>
                            <h2 style={{ marginBottom: '1.5rem', color: 'var(--text-primary)' }}>➕ Yeni Müşteri Ekle</h2>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.5rem' }}>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>Müşteri Adı*</label>
                                    <input
                                        value={newCustomerName} onChange={e => setNewCustomerName(e.target.value)}
                                        placeholder="Ad Soyad"
                                        style={{ width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px' }}
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>Telefon</label>
                                    <input
                                        value={newCustomerPhone} onChange={e => setNewCustomerPhone(e.target.value)}
                                        placeholder="5XX XXX XX XX"
                                        style={{ width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px' }}
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>Devir Bakiyesi (TL)</label>
                                    <input
                                        type="number"
                                        value={newCustomerBalance} onChange={e => setNewCustomerBalance(e.target.value)}
                                        placeholder="0 (İsteğe bağlı)"
                                        style={{ width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px' }}
                                    />
                                </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
                                <button
                                    onClick={() => {
                                        setShowAddCustomerModal(false);
                                        setNewCustomerName('');
                                        setNewCustomerPhone('');
                                    }}
                                    style={{
                                        padding: '10px 20px', background: 'transparent',
                                        border: '1px solid var(--danger-color)', color: 'var(--danger-color)',
                                        cursor: 'pointer', borderRadius: '4px'
                                    }}>
                                    İptal
                                </button>
                                <button
                                    onClick={() => {
                                        handleAddCustomer();
                                        setShowAddCustomerModal(false);
                                    }}
                                    style={{
                                        padding: '10px 20px', background: 'var(--success-color)',
                                        border: 'none', color: 'white',
                                        cursor: 'pointer', borderRadius: '4px', fontWeight: 'bold'
                                    }}>
                                    Kaydet
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* REZERVASYON MODALI */}
            {
                showReservationModal && (
                    <div onClick={() => setShowReservationModal(false)} style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3100
                    }}>
                        <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px', width: '400px', maxWidth: '90%', border: '1px solid var(--border-color)' }}>
                            <h2 style={{ marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem', color: 'var(--text-main)' }}>
                                📆 {reservationTable?.name} Rezervasyonu
                            </h2>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold' }}>İsim <span style={{ color: 'var(--danger-color)' }}>*</span></label>
                                    <input
                                        className="app-input w-full"
                                        value={resForm.name}
                                        onChange={(e) => setResForm({ ...resForm, name: e.target.value })}
                                        placeholder="Müşteri Adı"
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold' }}>Saat <span style={{ color: 'var(--danger-color)' }}>*</span></label>
                                    <input
                                        type="time"
                                        className="app-input w-full"
                                        value={resForm.time}
                                        onChange={(e) => setResForm({ ...resForm, time: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold' }}>Telefon</label>
                                    <input
                                        className="app-input w-full"
                                        value={resForm.phone}
                                        onChange={(e) => setResForm({ ...resForm, phone: e.target.value })}
                                        placeholder="05..."
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold' }}>Not</label>
                                    <input
                                        className="app-input w-full"
                                        value={resForm.note}
                                        onChange={(e) => setResForm({ ...resForm, note: e.target.value })}
                                        placeholder="Özel istekler..."
                                    />
                                </div>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '2rem' }}>
                                {reservationTable?.reservationName && (
                                    <button
                                        onClick={handleReservationCancel}
                                        className="app-btn"
                                        style={{ background: 'transparent', border: '1px solid var(--danger-color)', color: 'var(--danger-color)', marginRight: 'auto' }}
                                    >
                                        🗑️ İptal Et
                                    </button>
                                )}

                                <button
                                    onClick={() => setShowReservationModal(false)}
                                    className="app-btn app-btn-secondary"
                                >
                                    Kapat
                                </button>
                                <button
                                    onClick={handleReservationSave}
                                    className="app-btn app-btn-primary"
                                >
                                    💾 Kaydet
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {showMobileKitchenModal && (
                <div className="modal-overlay" onClick={() => setShowMobileKitchenModal(false)} style={{ zIndex: 10000 }}>
                    <div className="modal-content" onClick={e => e.stopPropagation()} style={{ width: '95%', height: '90%', padding: '10px', display: 'flex', flexDirection: 'column' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                            <h2 style={{ margin: 0, fontSize: '1.2rem' }}>👨‍🍳 {t('cashierKitchenPanel', 'Mutfak Paneli')}</h2>
                            <button onClick={() => setShowMobileKitchenModal(false)} className="app-btn app-btn-secondary" style={{ padding: '5px 15px', fontWeight: 'bold' }}>X</button>
                        </div>
                        <div style={{ flex: 1, overflow: 'auto', background: 'var(--bg-body)', borderRadius: '10px' }}>
                            <KitchenDashboard isEmbedded={true} />
                        </div>
                    </div>
                </div>
            )}

            {cashInCourierId && (
                <div onClick={() => setCashInCourierId(null)} style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.8)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 4000
                }}>
                    <div onClick={(e) => e.stopPropagation()} className={`app-card ${!isDark && 'bg-light-surface text-light-on-surface'}`} style={{ width: '92%', maxWidth: '420px' }}>
                        <h3 className="mb-md">🛵 Kurye Bozukluk Ver</h3>
                        <div className="mb-sm">
                            <label className="block mb-xs text-sm">Bozukluk Tutarı (TL):</label>
                            <input
                                type="text"
                                inputMode="none"
                                readOnly
                                placeholder="0"
                                className="app-input w-full"
                                style={{ fontSize: '1.5rem', fontWeight: 'bold', textAlign: 'center', color: 'var(--accent-color)' }}
                                value={cashInAmount}
                            />
                        </div>
                        {/* Hızlı Tutar Butonları */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginBottom: '10px' }}>
                            {[100, 200, 500, 1000].map(val => (
                                <button
                                    key={val}
                                    type="button"
                                    onClick={() => setCashInAmount(String((parseFloat(cashInAmount) || 0) + val))}
                                    style={{ padding: '8px 4px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--accent-color)', fontWeight: 'bold', cursor: 'pointer' }}
                                >
                                    +{val}
                                </button>
                            ))}
                        </div>
                        {/* Sanal Numpad */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '12px' }}>
                            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map(k => (
                                <button
                                    key={k}
                                    type="button"
                                    onClick={() => {
                                        if (k === '⌫') {
                                            setCashInAmount(prev => String(prev || '').slice(0, -1));
                                        } else if (k === '.') {
                                            setCashInAmount(prev => {
                                                const cur = String(prev || '');
                                                return cur.includes('.') ? cur : (cur ? cur + '.' : '0.');
                                            });
                                        } else {
                                            setCashInAmount(prev => {
                                                const cur = String(prev || '');
                                                return cur === '0' ? k : cur + k;
                                            });
                                        }
                                    }}
                                    style={{ height: '46px', borderRadius: '8px', fontSize: '1.2rem', fontWeight: 'bold', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-main)', cursor: 'pointer' }}
                                >
                                    {k}
                                </button>
                            ))}
                        </div>
                        <div className="mb-md">
                            <label className="block mb-xs text-sm">Açıklama (opsiyonel):</label>
                            <input
                                type="text"
                                className="app-input w-full"
                                placeholder="Örn: Gün başı bozukluk"
                                value={cashInDescription}
                                onChange={(e) => setCashInDescription(e.target.value)}
                            />
                        </div>
                        <div className="flex-between">
                            <button onClick={() => setCashInCourierId(null)} className="app-btn app-btn-secondary">İptal</button>
                            <button onClick={submitCourierCashIn} className="app-btn app-btn-success">Tamam</button>
                        </div>
                    </div>
                </div>
            )}

        </div >
    );
}
