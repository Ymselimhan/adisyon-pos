import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useSettings } from '../contexts/SettingsContext';
import { useSocket } from '../contexts/SocketContext';
import { useTheme } from '../contexts/ThemeContext';
import DashboardHeader from '../components/DashboardHeader';
import LanguageSelector from '../components/LanguageSelector';
import QRCodeModal from '../components/QRCodeModal';
import ConfirmationModal from '../components/ConfirmationModal';
import WeighingModal from '../components/WeighingModal';
import ExtraItemModal from '../components/ExtraItemModal';
import { authFetch } from '../utils/authFetch';
import { triggerSuccessFeedback } from '../utils/successFeedback';
import { usePushNotifications } from '../utils/usePushNotifications';

export default function WaiterDashboard() {
    const navigate = useNavigate();

    const [tables, setTables] = useState([]);
    const [selectedTable, setSelectedTable] = useState(null);
    const [categories, setCategories] = useState([]);
    const [products, setProducts] = useState([]);
    const [activeOrder, setActiveOrder] = useState(null);
    const [selectedOrderItemIndex, setSelectedOrderItemIndex] = useState(null);
    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => { },
        onCancel: () => { },
        singleButton: false
    });

    // View Step: 0 (Category), 1 (Table List), 2 (Order)
    const [viewStep, setViewStep] = useState(1);
    const [selectedCategory, setSelectedCategory] = useState('Salon'); // 'hall', 'takeaway', 'gelal'
    const [selectedProductCategory, setSelectedProductCategory] = useState(null);
    const [productSearch, setProductSearch] = useState('');
    const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 768);
    const [activeMobileTab, setActiveMobileTab] = useState('menu');
    const [isQRModalOpen, setIsQRModalOpen] = useState(false);
    const [showWeighingModal, setShowWeighingModal] = useState(false);
    const [showExtraModal, setShowExtraModal] = useState(false);
    const [weighingProduct, setWeighingProduct] = useState(null);
    
    // Masa Taşıma, Birleştirme ve Bölme State
    const [showMoveModal, setShowMoveModal] = useState(false);
    const [showMergeModal, setShowMergeModal] = useState(false);
    const [showSplitModal, setShowSplitModal] = useState(false);
    const [tableActionCategory, setTableActionCategory] = useState('salon');
    const [splitSelection, setSplitSelection] = useState({});
    const [splitTargetId, setSplitTargetId] = useState(null);

    // History modal states
    const [showHistoryModal, setShowHistoryModal] = useState(false);
    const [historyOrders, setHistoryOrders] = useState([]);
    const [historyPage, setHistoryPage] = useState(1);
    const [historyTotalPages, setHistoryTotalPages] = useState(1);

    // Popüler Ürünler Haritası: { productId: totalSold }
    const [popularityMap, setPopularityMap] = useState({});

    // Table Preview States
    const [expandedTableId, setExpandedTableId] = useState(null);
    const [previewData, setPreviewData] = useState({});
    const hoverTimeoutRef = useRef(null);
    const leaveTimeoutRef = useRef(null);
    const touchStartRef = useRef(null);

    const { t } = useLanguage();
    const { shopName, allowTakeaway, allowGelAl, enableStockTracking, showSaveButton, showStatusButtons, tableZones, loading: settingsLoading, showLoginQR, enableExperimental } = useSettings();
    const { socket, isConnected } = useSocket();
    const { theme, toggleTheme } = useTheme();
    const isDark = theme === 'dark';
    const { supported: pushSupported, subscribe: pushSubscribe } = usePushNotifications();

    // Garson çağrı bildirimi (in-app toast)
    const [waiterCallAlert, setWaiterCallAlert] = useState(null);

    // Push aboneliği: sayfa yüklenince otomatik isteyin
    useEffect(() => {
        if (pushSupported) {
            // 2 sn gecikmeyle sor (sayfa tam yüklensin)
            const t = setTimeout(() => pushSubscribe(), 2000);
            return () => clearTimeout(t);
        }
    }, [pushSupported, pushSubscribe]);

    // Socket: garson çağırıldı olayını dinle
    useEffect(() => {
        if (!socket) return;
        const handleWaiterCall = (data) => {
            setWaiterCallAlert(data);
            // Native bildirim (izin verilmiş ama SW push gelmeden de gösterilebilir)
            if (Notification.permission === 'granted') {
                new Notification('🔔 Garson Çağrıldı!', {
                    body: `${data.tableName} masasından garson çağrısı geldi.`,
                    tag: `waiter-call-${data.tableId}`,
                    requireInteraction: true
                });
            }
            // 20 saniye sonra in-app toast'u kapat
            setTimeout(() => setWaiterCallAlert(null), 20000);
        };
        socket.on('waiterCall', handleWaiterCall);
        return () => socket.off('waiterCall', handleWaiterCall);
    }, [socket]);

    // --- HARDWARE BACK BUTTON LOGIC ---
    const [hardwareBackTrigger, setHardwareBackTrigger] = useState(0);
    const ignoreHashChangeRef = useRef(false);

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
                rollbackUnsavedCartAndExit(1, selectedCategory);
                // In waiter dashboard, fetchTables is not explicitly called but it refreshes via socket anyway
            }
        }
    }, [hardwareBackTrigger]);
    // ----------------------------------

    const showErrorModal = (message) => {
        setConfirmModal({
            isOpen: true,
            title: t('error'),
            message,
            onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
            onCancel: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
            singleButton: true
        });
    };

    const fetchApiJson = async (url, options = {}) => {
        const response = await authFetch(url, options);

        // N13: Yetkisiz erişim veya geçersiz token durumunda login'e yönlendir
        if (response.status === 401 || response.status === 403) {
            console.warn(t('authErrorMsg'));
            localStorage.removeItem('token');
            localStorage.removeItem('currentUser');
            window.location.href = `/login?reason=forbidden&from=${encodeURIComponent(window.location.pathname)}`;
            return;
        }

        const rawText = await response.text();

        let data = null;
        if (rawText) {
            try {
                data = JSON.parse(rawText);
            } catch {
                if (rawText.trim().startsWith('<')) {
                    throw new Error(t('serverHtmlError'));
                }
                throw new Error(t('invalidResponse'));
            }
        }

        if (!response.ok || data?.error) {
            throw new Error(data?.error || t('requestFailed'));
        }

        return data;
    };

    const getUser = () => {
        const userStr = localStorage.getItem('currentUser');
        if (userStr) return JSON.parse(userStr);
        return null;
    };

    // --- TABLE PREVIEW LOGIC ---
    const fetchTablePreview = async (tableId) => {
        // Sadece başarılı veri varsa cache'e güven; null/undefined ise yeniden çek
        if (previewData[tableId] && previewData[tableId].id) return;
        try {
            const res = await authFetch(`/api/tables/${tableId}/active-order`);
            if (res.ok) {
                const data = await res.json();
                // API direkt order objesini döndürüyor (data.order değil data)
                setPreviewData(prev => ({ ...prev, [tableId]: data }));
            }
        } catch (error) {
            console.error("Preview fetch error", error);
        }
    };

    const handleTableMouseEnter = (table) => {
        // Bekleyen kapanma zamanlayıcısını iptal et
        if (leaveTimeoutRef.current) {
            clearTimeout(leaveTimeoutRef.current);
            leaveTimeoutRef.current = null;
        }
        if (table.status !== 'occupied') return;
        hoverTimeoutRef.current = setTimeout(() => {
            setExpandedTableId(table.id);
            fetchTablePreview(table.id);
        }, 400);
    };

    const handleTableMouseLeave = () => {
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
        
        if (Math.abs(diff) > 50) {
            if (expandedTableId === table.id) {
                setExpandedTableId(null); 
            } else {
                setExpandedTableId(table.id);
                fetchTablePreview(table.id);
            }
        }
        touchStartRef.current = null;
    };
    // ----------------------------

    function fetchTables() {
        fetchApiJson('/api/tables')
            .then(data => {
                const sortedData = Array.isArray(data) 
                    ? [...data].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
                    : data;
                setTables(prev => JSON.stringify(prev) === JSON.stringify(sortedData) ? prev : sortedData);
            })
            .catch(err => console.warn('Masa listesi arka plan güncelleme uyarısı:', err.message));
    }
    function fetchCategories() {
        fetchApiJson('/api/categories')
            .then(data => {
                const cats = data.filter(c => c.name !== 'Sistem');
                setCategories(cats);
                if (cats.length > 0 && !selectedProductCategory) setSelectedProductCategory(cats[0]);
            })
            .catch(err => console.warn('Kategori arka plan güncelleme uyarısı:', err.message));
    }
    function fetchProducts() {
        fetchApiJson('/api/products')
            .then(data => setProducts(data.filter(p => p.name !== 'Kısmi Tahsilat')))
            .catch(err => console.warn('Ürünler arka plan güncelleme uyarısı:', err.message));
        // Popülerlik verisini eş zamanlı güncelle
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
    }

    function fetchHistory(page = 1) {
        authFetch(`/api/orders/history?page=${page}&limit=20`)
            .then(res => res.json())
            .then(data => {
                setHistoryOrders(data.orders || []);
                setHistoryPage(data.currentPage || 1);
                setHistoryTotalPages(data.totalPages || 1);
            });
    }

    const openHistoryModal = () => {
        fetchHistory(1);
        setShowHistoryModal(true);
    };

    // Kategoriler ve ürünler sadece bir kez yüklenir — masa/adım değişiminden etkilenmez
    useEffect(() => {
        fetchCategories();
        fetchProducts();
    }, []);

    // Settings yüklendikten sonra başlangıç görünümünü belirle (sadece bir kez)
    const settingsInitDoneRef = useRef(false);
    const waiterActiveCategoryCount = (tableZones && tableZones.length > 0 ? tableZones.length : 1) + (allowTakeaway ? 1 : 0) + (allowGelAl ? 1 : 0);
    useEffect(() => {
        if (settingsLoading) return;
        if (settingsInitDoneRef.current) return;
        settingsInitDoneRef.current = true;

        if (!selectedTable) {
            const firstZone = (tableZones && tableZones.length > 0) ? tableZones[0] : 'Salon';
            setSelectedCategory(firstZone);
            setViewStep(1);
        }
    }, [settingsLoading, tableZones]);

    // Masalar ve aktif sipariş: adım/seçim değişimine göre polling ve socket
    useEffect(() => {
        let refreshTimer = null;
        const refreshData = () => {
            if (viewStep === 1) fetchTables();
            if (selectedTable) {
                fetchApiJson(`/api/tables/${selectedTable.id}/active-order`)
                    .then(data => {
                        setActiveOrder(prev => {
                            const now = Date.now();
                            const isTyping = (now - (lastNoteKeystrokeRef.current || 0) < 3000) || (now - (lastAddressKeystrokeRef.current || 0) < 3000);
                            let updatedData = data;
                            if (isTyping && prev && data && !data.error) {
                                updatedData = { ...data, note: prev.note, customerAddress: prev.customerAddress };
                            }
                            return JSON.stringify(prev) === JSON.stringify(updatedData) ? prev : updatedData;
                        });
                    })
                    .catch(err => console.error(err));
            }
        };

        const scheduleRefresh = () => {
            if (refreshTimer) clearTimeout(refreshTimer);
            refreshTimer = setTimeout(() => {
                refreshTimer = null;
                refreshData();
            }, 250);
        };

        if (viewStep === 1) fetchTables();

        // Socket bağlı değilse güvenlik ağı olarak polling kullan.
        const interval = !isConnected ? setInterval(refreshData, 60000) : null;

        // Real-time (Socket.io)
        if (socket) {
            socket.on('tablesUpdate', scheduleRefresh);
        }

        return () => {
            if (refreshTimer) clearTimeout(refreshTimer);
            if (interval) clearInterval(interval);
            if (socket) {
                socket.off('tablesUpdate', scheduleRefresh);
            }
        };
    }, [selectedTable, viewStep, socket, isConnected]);

    useEffect(() => {
        const handleResize = () => {
            setIsMobile(window.innerWidth <= 768);
        };

        handleResize();
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // Tablet uykudan uyandığında verileri otomatik tazele
    useEffect(() => {
        const handleTabletWakeUp = () => {
            if (document.visibilityState === 'visible') {
                fetchTables();
                if (selectedTableRef.current) {
                    fetchApiJson(`/api/tables/${selectedTableRef.current.id}/active-order`)
                        .then(data => {
                            if (data && !data.error) setActiveOrder(data);
                        })
                        .catch(() => {});
                }
            }
        };

        document.addEventListener('visibilitychange', handleTabletWakeUp);
        window.addEventListener('focus', handleTabletWakeUp);
        window.addEventListener('online', handleTabletWakeUp);

        return () => {
            document.removeEventListener('visibilitychange', handleTabletWakeUp);
            window.removeEventListener('focus', handleTabletWakeUp);
            window.removeEventListener('online', handleTabletWakeUp);
        };
    }, []);

    // Klavye ile Miktar Artırımı — refs
    const activeOrderRef = useRef(activeOrder);
    const selectedOrderItemIndexRef = useRef(selectedOrderItemIndex);
    const [keyBuffer, setKeyBuffer] = useState('');
    const [showVirtualKeypad, setShowVirtualKeypad] = useState(false);
    // Fiziksel klavye/fare algılama: (pointer: fine) = fare/trackpad = laptop/masaüstü
    // (pointer: coarse) = sadece dokunmatik = mobil/tablet
    const [hasPhysicalKeyboard, setHasPhysicalKeyboard] = useState(
        () => window.matchMedia('(pointer: fine)').matches
    );
    const keyBufferRef = useRef('');
    useEffect(() => { activeOrderRef.current = activeOrder; }, [activeOrder]);
    useEffect(() => { selectedOrderItemIndexRef.current = selectedOrderItemIndex; }, [selectedOrderItemIndex]);
    useEffect(() => { keyBufferRef.current = keyBuffer; }, [keyBuffer]);
    // selectedTable için ref (async zincirde null kontrolü için)
    const selectedTableRef = useRef(selectedTable);
    useEffect(() => { selectedTableRef.current = selectedTable; }, [selectedTable]);

    // Session Cart for Session Summary
    const [sessionCart, setSessionCart] = useState({});
    const sessionCartRef = useRef({});
    const [hasChanges, setHasChanges] = useState(false);

    useEffect(() => {
        sessionCartRef.current = sessionCart;
    }, [sessionCart]);

    useEffect(() => {
        sessionCartRef.current = {};
        setSessionCart({});
        setHasChanges(false);
    }, [selectedTable?.id]);

    const handleSaveOrder = async () => {
        if (noteTimerRef?.current && activeOrder?.id) {
            clearTimeout(noteTimerRef.current);
            noteTimerRef.current = null;
            fetchApiJson(`/api/orders/${activeOrder.id}/note`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note: activeOrder.note || '' })
            }).catch(() => {});
        }
        if (addressTimerRef?.current && activeOrder?.id) {
            clearTimeout(addressTimerRef.current);
            addressTimerRef.current = null;
            fetchApiJson(`/api/orders/${activeOrder.id}/address`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerAddress: activeOrder.customerAddress || '' })
            }).catch(() => {});
        }
        const tblName = selectedTable?.name || 'Mutfak';
        if (activeOrder && hasChanges) {
            try {
                await authFetch(`/api/orders/${activeOrder.id}/notify`, { method: 'POST' });
            } catch (err) {
                console.error(err);
            }
        }
        triggerSuccessFeedback({
            title: 'Sipariş Gönderildi!',
            subtitle: `🍽️ ${tblName}`,
            sound: 'order'
        });
        setSelectedTable(null);
        setActiveOrder(null);
        setSelectedProductCategory(categories && categories.length > 0 ? categories[0] : null);
        setSessionCart({});
        setHasChanges(false);
        setViewStep(1);
    };

    const rollbackUnsavedCartAndExit = async (targetViewStep = null, targetTableCategory = null) => {
        if (noteTimerRef?.current && activeOrder?.id) {
            clearTimeout(noteTimerRef.current);
            noteTimerRef.current = null;
            fetchApiJson(`/api/orders/${activeOrder.id}/note`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note: activeOrder.note || '' })
            }).catch(() => {});
        }
        if (addressTimerRef?.current && activeOrder?.id) {
            clearTimeout(addressTimerRef.current);
            addressTimerRef.current = null;
            fetchApiJson(`/api/orders/${activeOrder.id}/address`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerAddress: activeOrder.customerAddress || '' })
            }).catch(() => {});
        }
        if (showSaveButton && Object.keys(sessionCartRef.current).length > 0 && activeOrder) {
            for (const [productId, qty] of Object.entries(sessionCartRef.current)) {
                try {
                    await authFetch(`/api/orders/${activeOrder.id}/items/decrease`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ productId: parseInt(productId), decreaseQty: qty })
                    });
                } catch (e) {
                    console.error("Rollback error:", e);
                }
            }
        } else if (!showSaveButton && activeOrder && hasChanges) {
            try {
                await authFetch(`/api/orders/${activeOrder.id}/notify`, { method: 'POST' });
            } catch (err) {
                console.error(err);
            }
        }
        
        setSelectedTable(null);
        setActiveOrder(null);
        setSelectedProductCategory(null);
        setSessionCart({});
        setHasChanges(false);
        if (targetViewStep !== null) {
            setViewStep(targetViewStep);
        }
        if (targetTableCategory !== null) {
            setSelectedCategory(targetTableCategory);
        }
        setHashSafely('');
    };

    // Pointer değişikliklerini dinle (harici klavye bağlanması vb.)
    useEffect(() => {
        const mq = window.matchMedia('(pointer: fine)');
        const handler = (e) => setHasPhysicalKeyboard(e.matches);
        mq.addEventListener('change', handler);
        return () => mq.removeEventListener('change', handler);
    }, []);

    useEffect(() => {
        let qtyTimeoutId = null;

        const handleKeyDown = (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

            const selIdx = selectedOrderItemIndexRef.current;
            const order = activeOrderRef.current;
            if (selIdx === null || !order || !order.OrderItems || !order.OrderItems[selIdx]) return;

            const item = order.OrderItems[selIdx];
            if (item.Product && item.Product.name === 'Kısmi Tahsilat') return;

            if (e.key === 'Escape') {
                e.preventDefault();
                clearTimeout(qtyTimeoutId);
                setSelectedOrderItemIndex(null);
                setKeyBuffer('');
            } else if (e.key === 'Backspace') {
                e.preventDefault();
                clearTimeout(qtyTimeoutId);
                setKeyBuffer(prev => prev.slice(0, -1));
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
                if (!keyBufferRef.current) setSelectedOrderItemIndex(null);
            } else if (e.key === '+' || e.key === 'ArrowUp') {
                e.preventDefault();
                addToOrder(item.Product);
            } else if (e.key === '-' || e.key === 'ArrowDown') {
                e.preventDefault();
                decreaseItem(item, false);
            } else if (/^[0-9]$/.test(e.key)) {
                e.preventDefault();
                clearTimeout(qtyTimeoutId);
                setKeyBuffer(prev => {
                    const next = prev + e.key;
                    return next.length <= 4 ? next : prev;
                });
                // 300ms içinde yeni rakam gelmezse otomatik tetikle
                qtyTimeoutId = setTimeout(() => {
                    const buf = keyBufferRef.current;
                    const currentItem = activeOrderRef.current?.OrderItems?.[selectedOrderItemIndexRef.current];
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
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
            clearTimeout(qtyTimeoutId);
        };
    }, []); // mount/unmount only

    const tableReqIdRef = useRef(0);

    const handleTableSelect = async (table) => {
        const reqId = ++tableReqIdRef.current;
        if (selectedTable && selectedTable.id !== table.id) {
            await rollbackUnsavedCartAndExit();
            if (reqId !== tableReqIdRef.current) return;
        }
        setSelectedTable(table);
        setViewStep(2);
        setActiveMobileTab('menu');
        setSelectedProductCategory(categories && categories.length > 0 ? categories[0] : null);
        setHashSafely('masa');
        // Sadece POST — mevcut siparişi döndürür, yoksa oluşturur.
        // Önceki GET + POST çifti yarış koşulu yaratıyordu.
        const user = getUser();
        fetchApiJson(`/api/tables/${table.id}/orders`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: user ? user.id : null })
        })
            .then(data => {
                if (reqId === tableReqIdRef.current) setActiveOrder(data);
            })
            .catch(err => {
                if (reqId === tableReqIdRef.current) showErrorModal(err.message);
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
                    sessionCartRef.current = {};
                    setSessionCart({});
                    rollbackUnsavedCartAndExit(1);
                } else {
                    showErrorModal('Hata: ' + (data.error || 'Masa taşınamadı'));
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
                    sessionCartRef.current = {};
                    setSessionCart({});
                    rollbackUnsavedCartAndExit(1);
                } else {
                    showErrorModal('Hata: ' + (data.error || 'Masa birleştirilemedi'));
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
            showErrorModal('Lütfen taşınacak ürünleri seçin.');
            return;
        }

        if (!createNew && !splitTargetId) {
            showErrorModal('Lütfen hedef masayı seçin veya "Yeni Masaya Ayır" seçeneğini kullanın.');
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
                    showErrorModal('Hata: ' + data.error);
                } else {
                    setShowSplitModal(false);
                    setSplitSelection({});
                    setSplitTargetId(null);
                    sessionCartRef.current = {};
                    setSessionCart({});
                    rollbackUnsavedCartAndExit(1);
                    showErrorModal(createNew ? 'Yeni masa oluşturuldu ve ürünler taşındı.' : 'Masa başarıyla bölündü/taşındı.', true);
                }
            })
            .catch(err => showErrorModal('İşlem hatası: ' + err.message));
    };

    const handleWeighingConfirm = (weight) => {
        if (weighingProduct && weight > 0) {
            addToOrder(weighingProduct, weight);
            setWeighingProduct(null);
        }
    };

    const addToOrder = async (product, weight = null) => {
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

        fetchApiJson(`/api/tables/${currentTable.id}/fast-add`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId: product.id, quantity: quantity, userId: user ? user.id : null })
        })
            .then(data => {
                if (data && data.error) throw new Error(data.error);
                if (data.order) {
                    setActiveOrder(prev => {
                        const now = Date.now();
                        const keepNote = prev && (now - lastNoteKeystrokeRef.current < 3000);
                        const keepAddr = prev && (now - lastAddressKeystrokeRef.current < 3000);
                        return {
                            ...data.order,
                            note: keepNote ? prev.note : data.order?.note,
                            customerAddress: keepAddr ? prev.customerAddress : data.order?.customerAddress
                        };
                    });
                }
                setProducts(prev => prev.map(p => p.id === product.id ? { ...p, stock: Math.max(0, (p.stock || 0) - quantity) } : p));
                // Oturum sepetine (anlık özet) ekle
                setSessionCart(prev => ({
                    ...prev,
                    [product.id]: (prev[product.id] || 0) + quantity
                }));
                setHasChanges(true);
                // Eklenen ürünün satır indexini bul ve numpad için seç
                if (data.order?.OrderItems) {
                    const idx = data.order.OrderItems.findIndex(it => {
                        const pid = it.Product?.id ?? it.ProductId ?? it.productId;
                        return Number(pid) === Number(product.id);
                    });
                    if (idx !== -1) {
                        setSelectedOrderItemIndex(idx);
                    }
                }
            })
            .catch(err => showErrorModal(err.message));
    };

    const decreaseItem = (item, isWaste = false) => {
        if (!activeOrder) return;

        const nested = item.Product ?? item.product;
        const raw = nested?.id ?? item.ProductId ?? item.productId;
        const productId = raw == null || raw === '' ? null : Number(raw);

        if (productId == null || Number.isNaN(productId)) {
            showErrorModal(t('productIdNotFound'));
            return;
        }

        fetchApiJson(`/api/orders/${activeOrder.id}/items/decrease`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId, isWaste })
        })
            .then(() => {
                const tbl = selectedTableRef.current;
                if (tbl) fetchApiJson(`/api/tables/${tbl.id}/active-order`).then(data => setActiveOrder(data));
                setProducts(prev => prev.map(p => p.id === productId ? { ...p, stock: (p.stock || 0) + 1 } : p));
                setSessionCart(prev => {
                    const currentQty = prev[productId] || 0;
                    if (currentQty <= 1) {
                        const next = { ...prev };
                        delete next[productId];
                        return next;
                    }
                    return { ...prev, [productId]: currentQty - 1 };
                });
                setHasChanges(true);
            })
            .catch(err => showErrorModal(err.message));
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

    const syncLocalWaiterTableMeta = useCallback((patch) => {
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
        if (!activeOrder) return;
        setActiveOrder(prev => ({ ...prev, note }));
        syncLocalWaiterTableMeta({ note });
        lastNoteKeystrokeRef.current = Date.now();

        if (noteTimerRef.current) clearTimeout(noteTimerRef.current);
        noteTimerRef.current = setTimeout(() => {
            noteTimerRef.current = null;
            fetchApiJson(`/api/orders/${activeOrder.id}/note`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note })
            }).then(() => setHasChanges(true)).catch(err => showErrorModal(err.message));
        }, 350);
    }, [activeOrder?.id, syncLocalWaiterTableMeta]);

    const flushNote = useCallback(() => {
        if (noteTimerRef.current) {
            clearTimeout(noteTimerRef.current);
            noteTimerRef.current = null;
        }
        if (!activeOrder) return;
        const currentNote = activeOrder.note;
        if (currentNote !== undefined) {
            syncLocalWaiterTableMeta({ note: currentNote });
            fetchApiJson(`/api/orders/${activeOrder.id}/note`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ note: currentNote })
            }).then(() => setHasChanges(true)).catch(err => console.error(err));
        }
    }, [activeOrder?.id, activeOrder?.note, syncLocalWaiterTableMeta]);

    const updateOrderAddress = useCallback((customerAddress) => {
        if (!activeOrder) return;
        setActiveOrder(prev => ({ ...prev, customerAddress }));
        syncLocalWaiterTableMeta({ customerAddress });
        lastAddressKeystrokeRef.current = Date.now();

        if (addressTimerRef.current) clearTimeout(addressTimerRef.current);
        addressTimerRef.current = setTimeout(() => {
            addressTimerRef.current = null;
            fetchApiJson(`/api/orders/${activeOrder.id}/address`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerAddress })
            }).catch(err => showErrorModal(err.message));
        }, 350);
    }, [activeOrder?.id, syncLocalWaiterTableMeta]);

    const flushAddress = useCallback(() => {
        if (addressTimerRef.current) {
            clearTimeout(addressTimerRef.current);
            addressTimerRef.current = null;
        }
        if (!activeOrder) return;
        const currentAddr = activeOrder.customerAddress;
        if (currentAddr !== undefined) {
            syncLocalWaiterTableMeta({ customerAddress: currentAddr });
            fetchApiJson(`/api/orders/${activeOrder.id}/address`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ customerAddress: currentAddr })
            }).catch(err => console.error(err));
        }
    }, [activeOrder?.id, activeOrder?.customerAddress, syncLocalWaiterTableMeta]);

    const updateOrderStatus = (newStatus) => {
        if (!activeOrder) return;
        authFetch(`/api/orders/${activeOrder.id}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        })
            .then(res => res.json())
            .then(data => {
                if (data && !data.error) {
                    setActiveOrder({ ...activeOrder, status: newStatus });
                }
            });
    };

    const totalAmount = activeOrder?.OrderItems?.reduce((sum, item) => sum + (item.price * item.quantity), 0) || 0;
    const orderItemCount = activeOrder?.OrderItems?.reduce((sum, item) => sum + item.quantity, 0) || 0;

    // Popülerliğe göre sıralanmış ürün listesi (en çok satılan üste)
    const sortedProducts = useMemo(() => {
        return [...products].sort((a, b) => {
            const popA = popularityMap[a.id] || 0;
            const popB = popularityMap[b.id] || 0;
            if (popB !== popA) return popB - popA;
            const orderA = a.sortOrder || 0;
            const orderB = b.sortOrder || 0;
            if (orderA !== orderB) return orderA - orderB;
            return a.id - b.id;
        });
    }, [products, popularityMap]);

    const handleMobileClassicBack = async () => {
        if (viewStep === 2) {
            await rollbackUnsavedCartAndExit(selectedCategory ? 1 : 0, selectedCategory);
        }
    };

    return (
        <div className="waiter-dashboard safe-area-page" style={{ minHeight: '100vh', background: 'var(--bg-body)', color: 'var(--text-main)', fontFamily: "'Inter', sans-serif" }}>
<DashboardHeader
    title={`${shopName} - ${t('waiter')}`}
    onLogoClick={() => { if (selectedTable) rollbackUnsavedCartAndExit(1); }}
    extraActionBeforeLogout={
        getUser()?.role === 'courier' ? (
            <button
                onClick={() => navigate('/courier')}
                title="Kurye Paneline Dön"
                className="dashboard-header__logout"
                style={{
                    backgroundColor: isDark ? 'rgba(242, 202, 80, 0.16)' : 'rgba(245, 158, 11, 0.14)',
                    color: isDark ? '#f2ca50' : '#92400e',
                    border: isDark ? '1px solid rgba(242, 202, 80, 0.35)' : '1px solid rgba(217, 119, 6, 0.4)',
                    padding: '6px 10px',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    marginRight: '6px'
                }}
            >
                ← Kurye
            </button>
        ) : null
    }
>
    {viewStep > 1 && (
        <button
            onClick={handleMobileClassicBack}
            className="app-btn app-btn-secondary"
            style={{ fontWeight: 'bold', marginRight: '10px' }}
        >
            &larr; {t('back')}
        </button>
    )}
    <div
        className="cashier-header-tools"
        style={{
            display: 'flex',
            gap: '0.5rem'
        }}
    >
        {enableExperimental && (
            <button
                onClick={() =>
                    authFetch('/api/scale/simulate', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${localStorage.getItem('token')}`,
                        },
                        body: JSON.stringify({ enable: true }),
                    }).then(() => alert('Terazi Simülasyonu Başladı (Rastgele Ağırlık)!'))
                }
                className="app-btn app-btn-secondary"
                style={{
                    background: '#795548',
                    color: 'white',
                    width: isMobile ? '100%' : 'auto',
                    minHeight: isMobile ? '36px' : 'auto',
                    fontSize: isMobile ? '0.75rem' : undefined,
                    padding: isMobile ? '0.3rem 0.4rem' : undefined,
                }}
            >
                ⚖️ Simüle Et
            </button>
        )}
    </div>
</DashboardHeader>

            {/* ── GARSON ÇAĞRI UYARISI ── */}
            {waiterCallAlert && (
                <div onClick={() => setWaiterCallAlert(null)} style={{
                    background: 'rgba(147,0,10,0.3)',
                    border: '1px solid rgba(255,180,171,0.3)',
                    borderLeft: '4px solid #ffb4ab',
                    color: '#ffb4ab',
                    padding: '14px 20px',
                    margin: '0 32px 8px 32px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    borderRadius: '10px',
                    backdropFilter: 'blur(8px)',
                    boxShadow: '0 0 20px rgba(255,180,171,0.15)',
                    fontSize: '14px',
                    fontWeight: 600,
                    animation: 'pulse-gold 1s ease-in-out 3'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>notifications_active</span>
                        <span>🔔 {waiterCallAlert.tableName} masasından garson çağrısı!</span>
                    </div>
                    <span style={{ opacity: 0.6, fontSize: '12px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>close</span>
                        Kapat
                    </span>
                </div>
            )}

            {viewStep === 2 && selectedTable && isMobile && (
                <nav className="waiter-order-nav" aria-label="Garson sipariş görünümü">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div className="waiter-order-nav__table">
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
                    <div className="waiter-order-nav__tabs">
                        <button type="button" onClick={() => setActiveMobileTab('menu')} className={`waiter-order-nav__tab ${activeMobileTab === 'menu' ? 'active' : ''}`}>
                            <span className="material-symbols-outlined" aria-hidden="true">restaurant_menu</span>
                            Ürünler
                        </button>
                        <button type="button" onClick={() => setActiveMobileTab('receipt')} className={`waiter-order-nav__tab ${activeMobileTab === 'receipt' ? 'active' : ''}`}>
                            <span className="material-symbols-outlined" aria-hidden="true">receipt_long</span>
                            Adisyon
                            {orderItemCount > 0 && <span className="waiter-order-nav__count">{orderItemCount}</span>}
                        </button>
                    </div>
                </nav>
            )}

            {/* ── STEP 0: KATEGORİ SEÇİMİ ── */}
            {viewStep === 0 && (
                <div className="waiter-order-layout" style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    minHeight: 'calc(100vh - 64px)',
                    padding: '32px',
                    gap: '32px'
                }}>
                    <div style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'center',
                        gap: '16px',
                        width: '100%',
                        maxWidth: '800px'
                    }}>
                        {(tableZones && tableZones.length > 0 ? tableZones : ['Salon']).map((zone) => (
                            <button
                                key={zone}
                                onClick={() => { setSelectedCategory(zone); setViewStep(1); setHashSafely('kategori'); }}
                                className="hover-scale"
                                style={{
                                    width: isMobile ? 'calc(50% - 8px)' : '200px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    minHeight: isMobile ? '140px' : '180px',
                                    gap: '16px',
                                    borderRadius: '16px',
                                    border: `2px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`,
                                    background: isDark ? 'rgba(32,31,31,0.8)' : '#ffffff',
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                                    cursor: 'pointer',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: isMobile ? '48px' : '64px', color: isDark ? '#f2ca50' : '#2563eb' }}>restaurant</span>
                                <span style={{ fontSize: isMobile ? '18px' : '22px', fontWeight: 'bold', color: 'var(--text-main)' }}>{zone}</span>
                            </button>
                        ))}
                        {allowTakeaway && (
                            <button
                                onClick={() => { setSelectedCategory('takeaway'); setViewStep(1); setHashSafely('kategori'); }}
                                className="hover-scale"
                                style={{
                                    width: isMobile ? 'calc(50% - 8px)' : '200px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    minHeight: isMobile ? '140px' : '180px',
                                    gap: '16px',
                                    borderRadius: '16px',
                                    border: `2px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`,
                                    background: isDark ? 'rgba(32,31,31,0.8)' : '#ffffff',
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                                    cursor: 'pointer',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: isMobile ? '48px' : '64px', color: isDark ? '#f2ca50' : '#2563eb' }}>two_wheeler</span>
                                <span style={{ fontSize: isMobile ? '18px' : '22px', fontWeight: 'bold', color: 'var(--text-main)' }}>{t('takeaway')}</span>
                            </button>
                        )}
                        {allowGelAl && (
                            <button
                                onClick={() => { setSelectedCategory('gelal'); setViewStep(1); setHashSafely('kategori'); }}
                                className="hover-scale"
                                style={{
                                    width: isMobile ? 'calc(50% - 8px)' : '200px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    minHeight: isMobile ? '140px' : '180px',
                                    gap: '16px',
                                    borderRadius: '16px',
                                    border: `2px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`,
                                    background: isDark ? 'rgba(32,31,31,0.8)' : '#ffffff',
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
                                    cursor: 'pointer',
                                    transition: 'all 0.2s ease'
                                }}
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: isMobile ? '48px' : '64px', color: isDark ? '#f2ca50' : '#2563eb' }}>shopping_bag</span>
                                <span style={{ fontSize: isMobile ? '18px' : '22px', fontWeight: 'bold', color: 'var(--text-main)' }}>{t('gelAl')}</span>
                            </button>
                        )}
                    </div>
                </div>
            )}

            {viewStep === 1 && (
                // ── STEP 1: MASA LİSTESİ ──
                <div style={{ padding: isMobile ? '16px' : '32px' }}>
                    {/* KATEGORİ SEÇİMİ (TABS) */}
                    {(waiterActiveCategoryCount > 1 || !selectedCategory) && (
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
                            {(tableZones && tableZones.length > 0 ? tableZones : ['Salon']).map((zone) => (
                                <button
                                    key={zone}
                                    onClick={() => { setSelectedCategory(zone); setViewStep(1); setHashSafely('kategori'); }}
                                    className={`hover-scale`}
                                    style={{
                                        flex: isMobile ? '1 1 0' : '1',
                                        minHeight: isMobile ? '48px' : '120px',
                                        display: 'flex',
                                        flexDirection: isMobile ? 'row' : 'column',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: isMobile ? '6px' : '12px',
                                        borderRadius: isMobile ? '0' : '14px',
                                        border: isMobile ? 'none' : (selectedCategory === zone ? `2px solid ${isDark ? '#f2ca50' : '#2563eb'}` : `2px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#d1d5db'}`),
                                        borderBottom: isMobile ? (selectedCategory === zone ? `3px solid ${isDark ? '#f2ca50' : '#2563eb'}` : `3px solid transparent`) : undefined,
                                        background: selectedCategory === zone ? (isDark ? 'rgba(242,202,80,0.1)' : 'rgba(37,99,235,0.1)') : (isMobile ? 'transparent' : (isDark ? 'rgba(32,31,31,0.8)' : '#ffffff')),
                                        boxShadow: isMobile ? 'none' : (selectedCategory === zone ? `0 0 20px ${isDark ? 'rgba(242,202,80,0.2)' : 'rgba(37,99,235,0.2)'}` : '0 4px 12px rgba(0,0,0,0.05)'),
                                        transition: 'all 0.2s ease',
                                        cursor: 'pointer',
                                    }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: isMobile ? '20px' : '40px', color: selectedCategory === zone ? (isDark ? '#f2ca50' : '#2563eb') : ('var(--text-muted)') }}>restaurant</span>
                                    <span style={{ fontSize: isMobile ? '12px' : '16px', fontWeight: isMobile ? 700 : 600, color: selectedCategory === zone ? (isDark ? '#f2ca50' : '#2563eb') : ('var(--text-main)'), textTransform: isMobile ? 'uppercase' : 'none' }}>{zone}</span>
                                </button>
                            ))}
                            {allowTakeaway && (
                                <button
                                    onClick={() => { setSelectedCategory('takeaway'); setViewStep(1); setHashSafely('kategori'); }}
                                    className={`hover-scale`}
                                    style={{
                                        flex: isMobile ? '1 1 0' : '1',
                                        minHeight: isMobile ? '48px' : '120px',
                                        display: 'flex',
                                        flexDirection: isMobile ? 'row' : 'column',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: isMobile ? '6px' : '12px',
                                        borderRadius: isMobile ? '0' : '14px',
                                        border: isMobile ? 'none' : (selectedCategory === 'takeaway' ? `2px solid ${isDark ? '#4edea3' : '#10b981'}` : `2px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#d1d5db'}`),
                                        borderBottom: isMobile ? (selectedCategory === 'takeaway' ? `3px solid ${isDark ? '#4edea3' : '#10b981'}` : `3px solid transparent`) : undefined,
                                        background: selectedCategory === 'takeaway' ? (isDark ? 'rgba(78,222,163,0.1)' : 'rgba(16,185,129,0.15)') : (isMobile ? 'transparent' : (isDark ? 'rgba(32,31,31,0.8)' : '#ffffff')),
                                        boxShadow: isMobile ? 'none' : (selectedCategory === 'takeaway' ? `0 0 20px ${isDark ? 'rgba(78,222,163,0.2)' : 'rgba(16,185,129,0.3)'}` : '0 4px 12px rgba(0,0,0,0.05)'),
                                        transition: 'all 0.2s ease',
                                        cursor: 'pointer',
                                    }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: isMobile ? '20px' : '40px', color: selectedCategory === 'takeaway' ? (isDark ? '#4edea3' : '#10b981') : ('var(--text-muted)') }}>two_wheeler</span>
                                    <span style={{ fontSize: isMobile ? '12px' : '16px', fontWeight: isMobile ? 700 : 600, color: selectedCategory === 'takeaway' ? (isDark ? '#4edea3' : '#10b981') : ('var(--text-main)'), textTransform: isMobile ? 'uppercase' : 'none' }}>{t('takeaway')}</span>
                                </button>
                            )}
                            {allowGelAl && (
                                <button
                                    onClick={() => { setSelectedCategory('gelal'); setViewStep(1); setHashSafely('kategori'); }}
                                    className={`hover-scale`}
                                    style={{
                                        flex: isMobile ? '1 1 0' : '1',
                                        minHeight: isMobile ? '48px' : '120px',
                                        display: 'flex',
                                        flexDirection: isMobile ? 'row' : 'column',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: isMobile ? '6px' : '12px',
                                        borderRadius: isMobile ? '0' : '14px',
                                        border: isMobile ? 'none' : (selectedCategory === 'gelal' ? `2px solid ${isDark ? '#b388ff' : '#7c3aed'}` : `2px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#d1d5db'}`),
                                        borderBottom: isMobile ? (selectedCategory === 'gelal' ? `3px solid ${isDark ? '#b388ff' : '#7c3aed'}` : `3px solid transparent`) : undefined,
                                        background: selectedCategory === 'gelal' ? (isDark ? 'rgba(179,136,255,0.1)' : 'rgba(124,58,237,0.15)') : (isMobile ? 'transparent' : (isDark ? 'rgba(32,31,31,0.8)' : '#ffffff')),
                                        boxShadow: isMobile ? 'none' : (selectedCategory === 'gelal' ? `0 0 20px ${isDark ? 'rgba(179,136,255,0.2)' : 'rgba(124,58,237,0.3)'}` : '0 4px 12px rgba(0,0,0,0.05)'),
                                        transition: 'all 0.2s ease',
                                        cursor: 'pointer',
                                    }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: isMobile ? '20px' : '40px', color: selectedCategory === 'gelal' ? (isDark ? '#b388ff' : '#7c3aed') : ('var(--text-muted)') }}>local_mall</span>
                                    <span style={{ fontSize: isMobile ? '12px' : '16px', fontWeight: isMobile ? 700 : 600, color: selectedCategory === 'gelal' ? (isDark ? '#b388ff' : '#7c3aed') : ('var(--text-main)'), textTransform: isMobile ? 'uppercase' : 'none' }}>{t('gelAl')}</span>
                                </button>
                            )}
                        </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', paddingBottom: '8px', borderBottom: `1px solid ${isDark ? '#f2ca50' : '#2563eb'}` }}>
                        <h3 style={{ fontSize: '18px', fontWeight: 'bold', color: 'var(--text-main)', margin: 0 }}>
                            {selectedCategory === 'takeaway' ? `🛵 ${t('takeaway')}` : selectedCategory === 'gelal' ? `🛍️ ${t('gelAl')}` : `🍽️ ${selectedCategory}`}
                        </h3>
                        {selectedCategory !== 'takeaway' && selectedCategory !== 'gelal' && (
                            <span style={{ fontSize: '14px', color: 'var(--text-muted)' }}>
                                Doluluk: %{Math.round((tables.filter(t => !t.name.toLowerCase().startsWith('paket') && !t.name.toLowerCase().startsWith('gel') && (t.zone || 'Salon') === selectedCategory && t.status === 'occupied').length / Math.max(1, tables.filter(t => !t.name.toLowerCase().startsWith('paket') && !t.name.toLowerCase().startsWith('gel') && (t.zone || 'Salon') === selectedCategory).length)) * 100) || 0}
                            </span>
                        )}
                    </div>

                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: isMobile ? (selectedCategory === 'takeaway' || selectedCategory === 'gelal' ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)') : 'repeat(auto-fill, minmax(200px, 1fr))',
                            gap: isMobile ? '8px' : '16px'
                        }}>
                        {tables.filter(t => {
                            if (selectedCategory === 'takeaway') return t.name.toLowerCase().startsWith('paket');
                            if (selectedCategory === 'gelal') return t.name.toLowerCase().startsWith('gel-al') || t.name.toLowerCase().startsWith('gel al');
                            const tableZone = t.zone || 'Salon';
                            return tableZone === selectedCategory && !t.name.toLowerCase().startsWith('paket') && !t.name.toLowerCase().startsWith('gel-al') && !t.name.toLowerCase().startsWith('gel al');
                        }).map(table => {
                            const isReady = table.Orders && table.Orders.some(o => o.status === 'ready');
                            const isServed = table.Orders && table.Orders.some(o => o.status === 'served' || o.status === 'completed');
                            const isOccupied = table.status === 'occupied';
                            const cardClass = isReady ? 'saray-table-reserved' : (isServed ? 'saray-table-completed' : (isOccupied ? 'saray-table-occupied' : 'saray-table-empty'));

                            return (
                                <div
                                    key={table.id}
                                    onClick={() => handleTableSelect(table)}
                                    onMouseEnter={() => handleTableMouseEnter(table)}
                                    onMouseLeave={handleTableMouseLeave}
                                    onTouchStart={handleTableTouchStart}
                                    onTouchEnd={(e) => handleTableTouchEnd(e, table)}
                                    className={`saray-table-card ${cardClass}`}
                                    style={{
                                        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: expandedTableId === table.id ? 'flex-start' : 'center',
                                        padding: isMobile ? '10px 6px' : '24px 16px', minHeight: isMobile ? '80px' : '140px', position: 'relative'
                                    }}>
                                    <div style={{ fontSize: isMobile ? '13px' : '20px', fontWeight: 700, color: isReady ? (isDark ? '#f2ca50' : '#b45309') : (isOccupied ? (isDark ? '#ffb4ab' : '#881337') : 'var(--text-main)'), marginBottom: isMobile ? '4px' : '8px', display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', justifyContent: 'center', textAlign: 'center' }}>
                                        {table.Orders && table.Orders.length > 0 && table.Orders[0].customerAddress
                                            ? table.Orders[0].customerAddress
                                            : table.name}
                                        {table.Orders && table.Orders[0] && table.Orders[0].isSeenByWaiter === false && (
                                            <span style={{
                                                background: '#ffb4ab', color: '#690005', fontSize: '10px', padding: '2px 6px',
                                                borderRadius: '6px', fontWeight: 800, animation: 'pulse-gold 2s infinite'
                                            }}>YENİ</span>
                                        )}
                                    </div>
                                    <div style={{ fontSize: isMobile ? '10px' : '13px', color: 'var(--text-muted)', fontWeight: 500 }}>
                                        {isReady ? (t('readyStatus') || 'Hazır') : (isServed ? 'Servis Edildi' : (isOccupied ? (t('occupiedStatus') || 'Dolu') : (t('emptyStatus') || 'Boş')))}
                                    </div>
                                    {isOccupied && table.Orders && table.Orders[0] && (parseFloat(table.Orders[0].totalAmount) - (parseFloat(table.Orders[0].discount) || 0)) > 0 && (
                                        <div style={{
                                            fontSize: isMobile ? '11px' : '14px', fontWeight: 700, marginTop: isMobile ? '3px' : '8px',
                                            background: isDark ? 'rgba(32,31,31,0.6)' : 'rgba(180,83,9,0.1)',
                                            padding: isMobile ? '2px 6px' : '4px 10px', borderRadius: '8px',
                                            border: isDark ? '1px solid rgba(77,70,53,0.3)' : '1px solid rgba(180,83,9,0.25)',
                                            color: isDark ? '#f2ca50' : '#b45309'
                                        }}>
                                            {(parseFloat(table.Orders[0].totalAmount) - (parseFloat(table.Orders[0].discount) || 0)).toFixed(2)} TL
                                        </div>
                                    )}
                                    {isOccupied && (table.Orders?.[0]?.createdAt || table.Orders?.[0]?.updatedAt) && (
                                        <div style={{ marginTop: '6px', fontSize: isMobile ? '9px' : '11px', color: isDark ? 'rgba(255,255,255,0.75)' : '#64748b', fontWeight: 500 }}>
                                            İlk: {formatOrderTime(table.Orders[0].createdAt)} • Son: {formatOrderTime(table.Orders[0].updatedAt || table.Orders[0].createdAt)}
                                        </div>
                                    )}
                                    {/* EXPANDING PREVIEW */}
                                    {expandedTableId === table.id && previewData[table.id] && (
                                        <div style={{
                                            marginTop: '16px', padding: '12px',
                                            background: isDark ? 'rgba(32,31,31,0.9)' : 'rgba(255,255,255,0.94)',
                                            border: isDark ? '1px solid rgba(77,70,53,0.3)' : '1px solid rgba(225,29,72,0.2)',
                                            borderRadius: '8px', fontSize: '13px', textAlign: 'left',
                                            maxHeight: '150px', overflowY: 'auto', width: '100%', color: 'var(--text-main)'
                                        }}>
                                            <div style={{ fontWeight: 600, marginBottom: '8px', textAlign: 'center', fontSize: '12px', color: isDark ? '#f2ca50' : '#b45309', borderBottom: isDark ? '1px solid rgba(77,70,53,0.3)' : '1px solid #e5e7eb', paddingBottom: '4px' }}>Sipariş İçeriği</div>
                                            {previewData[table.id].OrderItems?.map((item, idx) => (
                                                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: isDark ? '1px solid rgba(255,255,255,0.05)' : '1px solid #f1f5f9', paddingBottom: '6px', marginBottom: '6px' }}>
                                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%', color: isDark ? 'var(--text-muted)' : '#1e293b' }}>{item.Product?.name}</span>
                                                    <span style={{ fontWeight: 700, color: isDark ? '#f2ca50' : '#b45309' }}>x{item.quantity}</span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {viewStep === 2 && selectedTable && (
                // ── STEP 2: SİPARİŞ EKRANI ──
                <div className="waiter-order-layout" style={{
                    display: 'flex',
                    flexDirection: isMobile ? 'column' : 'row',
                    gap: isMobile ? '16px' : '24px',
                    padding: isMobile ? '16px' : '24px',
                    height: isMobile ? 'auto' : 'calc(100vh - 64px)'
                }}>
                    {/* MENÜ PANELI */}
                    <div className="glass-panel waiter-menu-panel" style={{
                        flex: 1,
                        flexDirection: 'column',
                        borderRadius: '16px',
                        padding: isMobile ? '16px' : '24px',
                        overflow: 'hidden',
                        order: isMobile ? 2 : 1,
                        display: isMobile && activeMobileTab !== 'menu' ? 'none' : 'flex'
                    }}>
                        <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: isMobile ? 'stretch' : 'center',
                            flexDirection: isMobile ? 'column' : 'row',
                            gap: '16px',
                            marginBottom: '20px'
                        }}>
                            <h2 style={{ margin: 0, fontSize: isMobile ? '20px' : '24px', fontWeight: 700, color: selectedTable.name.toUpperCase().startsWith('PAKET') ? (isDark ? '#4edea3' : '#10b981') : (selectedTable.name.toUpperCase().includes('GEL') ? (isDark ? '#b388ff' : '#7c3aed') : (isDark ? '#f2ca50' : '#3b82f6')), display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span className="material-symbols-outlined">
                                    {selectedTable.name.toUpperCase().startsWith('PAKET') ? 'two_wheeler' : (selectedTable.name.toUpperCase().includes('GEL') ? 'shopping_bag' : 'table_restaurant')}
                                </span>
                                {selectedTable.name}
                                {selectedTable.name.toUpperCase().startsWith('PAKET') && <span style={{ background: isDark ? '#4edea3' : '#10b981', color: '#fff', fontSize: isMobile ? '12px' : '14px', padding: '4px 8px', borderRadius: '4px', marginLeft: '10px' }}>📦 PAKET SİPARİŞİ</span>}
                                {selectedTable.name.toUpperCase().includes('GEL') && <span style={{ background: isDark ? '#b388ff' : '#7c3aed', color: '#fff', fontSize: isMobile ? '12px' : '14px', padding: '4px 8px', borderRadius: '4px', marginLeft: '10px' }}>🛍️ GEL-AL SİPARİŞİ</span>}
                            </h2>
                            <div style={{ position: 'relative', width: isMobile ? '100%' : '300px' }}>
                                <input
                                    type="text"
                                    placeholder={t('searchProduct')}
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
                                {products.filter(p => p.name.toLowerCase().includes(productSearch.toLowerCase())).sort((a, b) => {
                                        const popA = popularityMap[a.id] || 0;
                                        const popB = popularityMap[b.id] || 0;
                                        if (popB !== popA) return popB - popA;
                                        return a.name.localeCompare(b.name, 'tr');
                                    }).map(prod => (
                                    <div key={prod.id} onClick={() => { addToOrder(prod); setProductSearch(''); }} className="product-image-card">
                                        <div className="product-image-card__img-wrapper">
                                            {prod.imageUrl ? <img src={prod.imageUrl} alt={prod.name} className="product-image-card__img" loading="lazy" /> : <span style={{ color: '#000', fontSize: '24px', fontWeight: 'bold' }}>{prod.name.charAt(0)}</span>}
                                        </div>
                                        <div className="product-image-card__title">{prod.name}</div>
                                        <div className="product-image-card__price">{prod.price} TL</div>
                                        {enableStockTracking && <div style={{ fontSize: '11px', color: prod.stock <= (prod.low_stock_threshold || 5) ? '#ffb4ab' : 'var(--text-muted)', marginTop: '2px' }}>Stok: {prod.stock || 0}</div>}
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <>
                                {/* KATEGORİ TAB BAR */}
                                <div className="waiter-product-category-tabs" style={{
                                    display: 'flex',
                                    gap: isMobile ? '7px' : '12px',
                                    overflowX: 'auto',
                                    paddingBottom: isMobile ? '12px' : '16px',
                                    marginBottom: '16px',
                                    borderBottom: '1px solid rgba(77,70,53,0.3)',
                                    flexShrink: 0,
                                    scrollbarWidth: 'none'
                                }}>
                                    <button
                                        onClick={() => setSelectedProductCategory(null)}
                                        className={!selectedProductCategory ? 'saray-btn-primary' : 'saray-btn-secondary'}
                                        style={{ whiteSpace: 'nowrap', flexShrink: 0, borderRadius: '9999px', padding: isMobile ? '8px 12px' : '8px 20px', fontSize: isMobile ? '12px' : '14px', lineHeight: 1.1, fontWeight: 700 }}
                                    >
                                        {t('allCategories')}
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
                                    {sortedProducts
                                        .filter(p => !selectedProductCategory || p.CategoryId === selectedProductCategory.id)
                                        .map(prod => (
                                        <div key={prod.id} onClick={() => { addToOrder(prod); }} className="product-image-card">
                                            <div className="product-image-card__img-wrapper">
                                                {prod.imageUrl ? <img src={prod.imageUrl} alt={prod.name} className="product-image-card__img" loading="lazy" /> : <span style={{ color: '#000', fontSize: '24px', fontWeight: 'bold' }}>{prod.name.charAt(0)}</span>}
                                            </div>
                                            <div className="product-image-card__title">{prod.name}</div>
                                            <div className="product-image-card__price">{prod.price} TL</div>
                                            {enableStockTracking && <div style={{ fontSize: '11px', color: prod.stock <= (prod.low_stock_threshold || 5) ? '#ffb4ab' : 'var(--text-muted)', marginTop: '2px' }}>Stok: {prod.stock || 0}</div>}
                                        </div>
                                    ))}
                                </div>
                            </>
                        )}
                    </div>

                    {/* ADİSYON DETAYI (SAĞ PANEL) */}
                    <div className="glass-panel waiter-receipt-panel" style={{
                        width: isMobile ? '100%' : '380px',
                        flexDirection: 'column',
                        borderRadius: '16px',
                        border: '1px solid rgba(242,202,80,0.3)',
                        borderTop: '4px solid #f2ca50',
                        padding: '20px',
                        overflow: 'hidden',
                        order: isMobile ? 1 : 2,
                        minHeight: isMobile ? '50vh' : 'auto',
                        display: isMobile && activeMobileTab !== 'receipt' ? 'none' : 'flex'
                    }}>
                        <div style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            borderBottom: '1px solid rgba(77,70,53,0.3)',
                            paddingBottom: '16px',
                            marginBottom: '16px'
                        }}>
                            <h3 style={{ margin: 0, color: '#f2ca50', fontSize: '20px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span className="material-symbols-outlined">receipt_long</span>
                                {t('receipt') || 'Adisyon'}
                            </h3>
                            <div style={{
                                background: 'rgba(32,31,31,0.6)',
                                padding: '4px 10px',
                                borderRadius: '8px',
                                color: 'var(--text-muted)',
                                fontSize: '13px',
                                fontWeight: 600,
                                border: '1px solid rgba(77,70,53,0.3)'
                            }}>
                                {orderItemCount} Ürün
                            </div>
                        </div>

                        {/* MASA İŞLEMLERİ BUTONLARI (GARSON) */}
                        <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
                            <button onClick={() => setShowMoveModal(true)} className="saray-btn-secondary" style={{ flex: 1, padding: '8px 4px', fontSize: '11px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>move_up</span>
                                {t('moveTable') || 'Taşı'}
                            </button>
                            <button onClick={() => setShowMergeModal(true)} className="saray-btn-secondary" style={{ flex: 1, padding: '8px 4px', fontSize: '11px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>join_inner</span>
                                {t('mergeTable') || 'Birleştir'}
                            </button>
                            <button onClick={() => setShowSplitModal(true)} className="saray-btn-secondary" style={{ flex: 1, padding: '8px 4px', fontSize: '11px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>call_split</span>
                                {t('splitTable') || 'Böl'}
                            </button>
                        </div>

                        <div style={{
                            marginBottom: '16px',
                            border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#d1d5db'}`,
                            borderRadius: '12px',
                            overflow: 'hidden',
                            background: isDark ? 'rgba(0,0,0,0.2)' : '#ffffff',
                            flex: 1,
                            display: 'flex',
                            flexDirection: 'column'
                        }}>
                            <div style={{ overflowY: 'auto', maxHeight: isMobile ? '300px' : 'none', flex: 1 }}>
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
                                        {activeOrder?.OrderItems && activeOrder.OrderItems.length > 0 ? (
                                            activeOrder.OrderItems.map((item, index) => (
                                                <tr
                                                    key={index}
                                                    onClick={() => {
                                                        if (item.Product && item.Product.name === 'Kısmi Tahsilat') return;
                                                        if (selectedOrderItemIndex === index) {
                                                            setShowVirtualKeypad(true);
                                                        } else {
                                                            setSelectedOrderItemIndex(index);
                                                            if (!hasPhysicalKeyboard) setShowVirtualKeypad(true);
                                                        }
                                                    }}
                                                    style={{
                                                        borderBottom: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0'}`,
                                                        background: selectedOrderItemIndex === index ? 'rgba(242,202,80,0.12)' : 'transparent',
                                                        transition: 'background 0.2s ease',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    <td style={{ padding: '10px 8px 10px 12px', verticalAlign: 'middle' }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                                            {!(item.Product && item.Product.name === 'Kısmi Tahsilat') && (
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); decreaseItem(item, false); }}
                                                                    style={{
                                                                        width: '26px', height: '26px', borderRadius: '6px', flexShrink: 0,
                                                                        background: isDark ? 'rgba(255,180,171,0.1)' : '#ef4444', border: `1px solid ${isDark ? '#ffb4ab' : '#ef4444'}`,
                                                                        color: isDark ? '#ffb4ab' : '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
                                                                    }}
                                                                ><span className="material-symbols-outlined" style={{ fontSize: '16px' }}>remove</span></button>
                                                            )}
                                                            {!(item.Product && item.Product.name === 'Kısmi Tahsilat') && enableStockTracking && (
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); decreaseItem(item, true); }}
                                                                    style={{
                                                                        width: '26px', height: '26px', borderRadius: '6px', flexShrink: 0,
                                                                        background: isDark ? 'rgba(255,180,171,0.2)' : '#dc2626', border: `1px solid ${isDark ? '#ffb4ab' : '#ef4444'}`,
                                                                        color: isDark ? '#ffb4ab' : '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
                                                                    }}
                                                                ><span className="material-symbols-outlined" style={{ fontSize: '16px' }}>delete_outline</span></button>
                                                            )}
                                                            <span style={{ fontWeight: 600, fontSize: '13px', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                                {item.Product ? item.Product.name : t('product')}
                                                            </span>
                                                            {selectedOrderItemIndex === index && !(item.Product && item.Product.name === 'Kısmi Tahsilat') && (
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
                                                                    style={{
                                                                        width: '22px', height: '22px', borderRadius: '6px',
                                                                        background: isDark ? 'rgba(78,222,163,0.1)' : '#10b981', border: `1px solid ${isDark ? '#4edea3' : '#10b981'}`,
                                                                        color: isDark ? '#4edea3' : '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer'
                                                                    }}
                                                                ><span className="material-symbols-outlined" style={{ fontSize: '14px' }}>add</span></button>
                                                            )}
                                                        </div>
                                                    </td>
                                                    <td style={{ padding: '10px 12px 10px 4px', textAlign: 'right', verticalAlign: 'middle', fontWeight: 700, color: isDark ? '#f2ca50' : '#d97706', fontSize: '14px', whiteSpace: 'nowrap' }}>
                                                        {item.price * item.quantity} TL
                                                    </td>
                                                </tr>
                                            ))
                                        ) : (
                                            <tr>
                                                <td colSpan={3} style={{ padding: '24px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px', fontWeight: 500 }}>
                                                    Sepetinizde Ürün Bulunmuyor
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                                {/* SANAL NUMPAD (Tüm cihazlarda) */}
                                {selectedOrderItemIndex !== null && activeOrder?.OrderItems?.[selectedOrderItemIndex] && (
                                    <div
                                        onClick={(e) => { if (e.target === e.currentTarget) { setShowVirtualKeypad(false); } }}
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
                                            {/* Başlık */}
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                                                <div style={{ fontWeight: 700, fontSize: '18px', color: 'var(--text-main)' }}>
                                                    {activeOrder.OrderItems[selectedOrderItemIndex]?.Product?.name}
                                                </div>
                                                <button
                                                    onClick={() => { setShowVirtualKeypad(false); setSelectedOrderItemIndex(null); setKeyBuffer(''); }}
                                                    style={{ background: 'rgba(147,0,10,0.3)', border: '1px solid rgba(255,180,171,0.3)', color: '#ffb4ab', borderRadius: '8px', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                                                    <span className="material-symbols-outlined">close</span>
                                                </button>
                                            </div>
                                            {/* Buffer göstergesi */}
                                            <div style={{
                                                background: 'rgba(32,31,31,0.8)', borderRadius: '12px', padding: '12px 16px',
                                                textAlign: 'center', fontWeight: 700, fontSize: '24px',
                                                color: keyBuffer ? (isDark ? '#f2ca50' : '#d97706') : ('var(--text-muted)'),
                                                border: '1px solid rgba(77,70,53,0.3)', marginBottom: '16px',
                                                minHeight: '60px', display: 'flex', alignItems: 'center', justifyContent: 'center'
                                            }}>
                                                {keyBuffer ? t('addXMore').replace('{qty}', keyBuffer) : t('numpadInstruction')}
                                            </div>
                                            {/* + / - satırı */}
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); decreaseItem(activeOrder.OrderItems[selectedOrderItemIndex], false); }}
                                                    style={{
                                                        height: '56px', borderRadius: '12px', fontSize: '24px', fontWeight: 700,
                                                        border: '1px solid rgba(255,180,171,0.3)', background: 'rgba(147,0,10,0.2)', color: '#ffb4ab', cursor: 'pointer'
                                                    }}>−</button>
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); addToOrder(activeOrder.OrderItems[selectedOrderItemIndex].Product); }}
                                                    style={{
                                                        height: '56px', borderRadius: '12px', fontSize: '24px', fontWeight: 700,
                                                        border: '1px solid rgba(78,222,163,0.3)', background: 'rgba(78,222,163,0.1)', color: '#4edea3', cursor: 'pointer'
                                                    }}>+</button>
                                            </div>
                                            {/* Numpad ızgara */}
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                                                {['1','2','3','4','5','6','7','8','9'].map(num => (
                                                    <button key={num}
                                                        onClick={(e) => { e.stopPropagation(); setKeyBuffer(prev => { const n = prev + num; return n.length <= 4 ? n : prev; }); }}
                                                        style={{
                                                            height: '56px', borderRadius: '12px', fontSize: '20px', fontWeight: 600,
                                                            border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(42,42,42,0.6)',
                                                            color: 'var(--text-main)', cursor: 'pointer'
                                                        }}>{num}</button>
                                                ))}
                                                {/* ← (backspace) */}
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); setKeyBuffer(prev => prev.slice(0, -1)); }}
                                                    style={{
                                                        height: '56px', borderRadius: '12px', fontSize: '20px', fontWeight: 600,
                                                        border: '1px solid rgba(247,160,15,0.3)', background: 'rgba(247,160,15,0.1)',
                                                        color: '#ffc37b', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
                                                    }}><span className="material-symbols-outlined">backspace</span></button>
                                                {/* 0 */}
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); setKeyBuffer(prev => { const n = prev + '0'; return n.length <= 4 ? n : prev; }); }}
                                                    style={{
                                                        height: '56px', borderRadius: '12px', fontSize: '20px', fontWeight: 600,
                                                        border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(42,42,42,0.6)',
                                                        color: 'var(--text-main)', cursor: 'pointer'
                                                    }}>0</button>
                                                {/* ✓ Onayla */}
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        const buf = keyBuffer;
                                                        if (buf.length > 0) {
                                                            const times = Math.max(1, parseInt(buf) || 1);
                                                            const capturedProduct = activeOrder.OrderItems[selectedOrderItemIndex].Product;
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
                                                        if (!keyBuffer) setSelectedOrderItemIndex(null);
                                                    }}
                                                    style={{
                                                        height: '56px', borderRadius: '12px', fontSize: '24px', fontWeight: 700,
                                                        border: '1px solid rgba(78,222,163,0.3)', background: 'rgba(78,222,163,0.2)',
                                                        color: '#4edea3', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
                                                    }}><span className="material-symbols-outlined">check</span></button>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* SESSION SUMMARY */}
                                {Object.keys(sessionCart).length > 0 && (
                                    <div style={{ background: 'rgba(247,160,15,0.1)', padding: '12px', borderRadius: '10px', border: '1px dashed rgba(247,160,15,0.3)', marginBottom: '16px' }}>
                                        <div style={{ fontWeight: 600, color: '#ffc37b', fontSize: '13px', marginBottom: '8px' }}>📌 {t('addedInSession') || 'Bu oturumda eklendi'}:</div>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                            {Object.entries(sessionCart).map(([productId, qty]) => {
                                                const prodName = products.find(p => p.id === parseInt(productId))?.name || t('product');
                                                return (
                                                    <span key={productId} style={{ background: isDark ? 'rgba(32,31,31,0.8)' : '#f3f4f6', padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 600, color: 'var(--text-main)', border: `1px solid ${isDark ? 'rgba(255,195,123,0.2)' : '#d1d5db'}` }}>
                                                        {qty}x {prodName}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {selectedTable && (selectedTable.name.toUpperCase().startsWith('PAKET') || selectedTable.name.toUpperCase().includes('GEL')) && (
                                    <div style={{ marginBottom: '16px' }}>
                                        <textarea
                                            value={activeOrder?.customerAddress || ''}
                                            onChange={(e) => updateOrderAddress(e.target.value)}
                                            onBlur={flushAddress}
                                            disabled={!activeOrder}
                                            placeholder="Teslimat Adresi / Teslim Alacak Kişi"
                                            className="saray-input"
                                            style={{ resize: 'none', height: '60px', width: '100%', fontSize: '13px', padding: '10px', border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`, borderRadius: '8px', background: isDark ? 'rgba(0,0,0,0.2)' : '#ffffff', color: 'var(--text-main)' }}
                                        />
                                    </div>
                                )}

                                <div style={{ marginBottom: '16px' }}>
                                    <textarea
                                        value={activeOrder?.note || ''}
                                        onChange={(e) => updateOrderNote(e.target.value)}
                                        onBlur={flushNote}
                                        disabled={!activeOrder}
                                        placeholder={t('orderNotePlaceholder') || 'Sipariş notu...'}
                                        className="saray-input"
                                        style={{
                                            resize: 'vertical', minHeight: '60px', width: '100%',
                                            fontSize: '13px', padding: '10px',
                                            border: `2px solid ${isDark ? 'rgba(255,255,255,0.15)' : '#9ca3af'}`,
                                            borderRadius: '8px',
                                            background: isDark ? 'rgba(0,0,0,0.2)' : '#ffffff',
                                            color: 'var(--text-main)'
                                        }}
                                    />
                                </div>

                                {(activeOrder?.createdAt || activeOrder?.updatedAt || activeOrder?.lastUpdatedBy) && (
                                    <div style={{
                                        marginBottom: '16px', padding: '8px 12px', borderRadius: '8px',
                                        background: isDark ? 'rgba(255,255,255,0.04)' : '#f3f4f6',
                                        border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e5e7eb'}`,
                                        fontSize: '12px', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '4px'
                                    }}>
                                        {(activeOrder?.createdAt || activeOrder?.updatedAt) && (
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 600 }}>
                                                <span>🕒 İlk İşlem: <strong style={{ color: 'var(--text-main)' }}>{formatOrderTime(activeOrder.createdAt)}</strong></span>
                                                <span>🔄 Son İşlem: <strong style={{ color: 'var(--text-main)' }}>{formatOrderTime(activeOrder.updatedAt || activeOrder.createdAt)}</strong></span>
                                            </div>
                                        )}
                                        {activeOrder?.lastUpdatedBy && (
                                            <div style={{ textAlign: 'center', fontStyle: 'italic' }}>
                                                İşlem Yapan: <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{activeOrder.lastUpdatedBy}</span>
                                            </div>
                                        )}
                                    </div>
                                )}

                                {/* TOTAL */}
                                <div style={{ padding: '12px 14px', borderRadius: '10px', border: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`, background: isDark ? 'rgba(255,255,255,0.02)' : '#f8fafc', marginBottom: '16px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '6px' }}>
                                        <span>Uygulanan İskonto:</span><span>{activeOrder?.discount > 0 ? `-${activeOrder.discount} TL` : '0 TL'}</span>
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: `1px dashed ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`, paddingTop: '8px' }}>
                                        <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-main)' }}>Genel Toplam:</span>
                                        <span style={{ fontSize: '22px', fontWeight: 800, color: isDark ? '#f2ca50' : '#d97706' }}>{totalAmount} TL</span>
                                    </div>
                                </div>

                                {/* ACTION BUTTONS */}
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                    {showSaveButton && (
                                        <button onClick={handleSaveOrder} className="saray-btn-primary" style={{ width: '100%', padding: '12px', fontSize: '15px' }}>
                                            {t('saveBtn') || 'Kaydet'}
                                        </button>
                                    )}
                                    {showStatusButtons !== false && (
                                        <>
                                            <button onClick={() => updateOrderStatus('ready')} className="saray-btn-secondary" style={{ width: '100%', padding: '10px', fontSize: '14px', background: 'rgba(242,202,80,0.15)', color: '#f2ca50', borderColor: 'rgba(242,202,80,0.3)' }}>
                                                {t('productsReadyBtn') || 'Ürünler Hazır'}
                                            </button>
                                            <button onClick={() => updateOrderStatus('served')} className="saray-btn-secondary" style={{ width: '100%', padding: '10px', fontSize: '14px', background: 'rgba(78,222,163,0.15)', color: '#4edea3', borderColor: 'rgba(78,222,163,0.3)' }}>
                                                {t('productsDeliveredBtn') || 'Ürünler Teslim Edildi'}
                                            </button>
                                        </>
                                    )}
                                </div>
                    </div>
                </div>
            )}

            <ConfirmationModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                onConfirm={confirmModal.onConfirm}
                onCancel={confirmModal.onCancel}
                singleButton={confirmModal.singleButton}
            />

            <QRCodeModal 
                isOpen={isQRModalOpen} 
                onClose={() => setIsQRModalOpen(false)} 
            />
            {showHistoryModal && (
                <div onClick={() => setShowHistoryModal(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }}>
                    <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px', width: '800px', maxWidth: '90%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)' }}>
                        <div className="flex-between mb-lg">
                            <h2 style={{ margin: 0 }}>📜 Bugünkü İşlemler</h2>
                            <button onClick={() => setShowHistoryModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}>×</button>
                        </div>
                        <div style={{ overflowY: 'auto', flex: 1, maxHeight: '60vh' }}>
                            <table className="app-table">
                                <thead>
                                    <tr>
                                        <th>Saat</th>
                                        <th>Masa</th>
                                        <th>Tutar</th>
                                        <th>Tahsil Eden</th>
                                        <th>İşlem</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {historyOrders.map(order => (
                                        <tr key={order.id}>
                                            <td>{new Date(order.updatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</td>
                                            <td>{order.Table ? order.Table.name : '-'}</td>
                                            <td className="bold">
                                                {order.status === 'cancelled' ? (
                                                    <span style={{ color: 'var(--danger-color)' }}>{order.totalAmount} TL (İptal Edildi)</span>
                                                ) : (
                                                    <span>{order.totalAmount} TL</span>
                                                )}
                                            </td>
                                            <td>{order.paymentMethod}</td>
                                            <td>{order.status}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* MASA TAŞIMA MODAL */}
            {showMoveModal && (
                <div onClick={() => setShowMoveModal(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }}>
                    <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px', width: '600px', maxWidth: '90%', maxHeight: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)' }}>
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
                                        <div style={{ fontSize: '11px', color: occupied ? (isDark ? 'rgba(255,255,255,0.85)' : '#881337') : 'var(--text-muted)', fontWeight: 600 }}>
                                            {occupied ? 'DOLU' : 'BOŞ'}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* MASA BİRLEŞTİRME MODAL */}
            {showMergeModal && (
                <div onClick={() => setShowMergeModal(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }}>
                    <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px', width: '600px', maxWidth: '90%', maxHeight: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)' }}>
                        <div className="flex-between mb-lg">
                            <h2 style={{ margin: 0 }}>Hangi Masayla Birleşecek?</h2>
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
                                const activeZone = (tableActionCategory === 'salon' && tableZones && tableZones.length > 0 && !tableZones.map(tz => tz.toLowerCase()).includes('salon'))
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
                            Dikkat: Mevcut masa ({selectedTable?.name}) hedef masaya aktarılacak ve mevcut masa boşaltılacaktır.
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(3, 1fr)' : 'repeat(auto-fill, minmax(140px, 1fr))', gap: isMobile ? '8px' : '15px', overflowY: 'auto', flex: 1, paddingBottom: '20px' }}>
                            {tables
                                .filter(t => t.id !== selectedTable?.id && (t.status === 'occupied' || t.Orders?.some(order => ['pending', 'ready'].includes(order.status))))
                                .filter(t => {
                                    if (tableActionCategory === 'all') return true;
                                    const n = t.name.toUpperCase();
                                    if (tableActionCategory === 'paket') return n.includes('PAKET');
                                    if (tableActionCategory === 'gelal') return n.includes('GEL');
                                    if (n.includes('PAKET') || n.includes('GEL')) return false;
                                    const z = t.zone || 'Salon';
                                    const activeZone = (tableActionCategory === 'salon' && tableZones && tableZones.length > 0 && !tableZones.map(tz => tz.toLowerCase()).includes('salon'))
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
                                        <div style={{ fontSize: '11px', color: isDark ? 'rgba(255,255,255,0.85)' : '#881337', fontWeight: 600 }}>
                                            DOLU
                                        </div>
                                    </div>
                                ))}
                        </div>
                        {tables.filter(t => t.id !== selectedTable?.id && (t.status === 'occupied' || t.Orders?.some(order => ['pending', 'ready'].includes(order.status)))).length === 0 && (
                            <p className="text-muted text-center p-lg">Birleştirilecek açık masa yok.</p>
                        )}
                    </div>
                </div>
            )}

            {/* MASA BÖLME MODAL */}
            {showSplitModal && (
                <div onClick={() => setShowSplitModal(false)} style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }}>
                    <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '12px', width: '800px', maxWidth: '90%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', boxShadow: '0 4px 6px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)' }}>
                        <div className="flex-between mb-lg">
                            <h2 style={{ margin: 0 }}>Masayı Böl</h2>
                            <button onClick={() => setShowSplitModal(false)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}>&times;</button>
                        </div>

                        {/* Masa İşlemleri Sekmeleri */}
                        <div style={{ display: 'flex', gap: '15px', marginBottom: '1.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '15px' }}>
                            <button onClick={() => { setShowMoveModal(true); setShowMergeModal(false); setShowSplitModal(false); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--bg-surface)', color: 'var(--text-color)', cursor: 'pointer', fontWeight: 'bold' }}>Taşıma</button>
                            <button onClick={() => { setShowMoveModal(false); setShowMergeModal(true); setShowSplitModal(false); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--bg-surface)', color: 'var(--text-color)', cursor: 'pointer', fontWeight: 'bold' }}>Birleştirme</button>
                            <button onClick={() => { setShowMoveModal(false); setShowMergeModal(false); setShowSplitModal(true); }} style={{ padding: '10px 20px', borderRadius: '8px', border: 'none', background: 'var(--primary-color)', color: 'white', cursor: 'pointer', fontWeight: 'bold' }}>Bölme</button>
                        </div>

                        <div style={{ display: 'flex', gap: '1rem', flex: 1, overflow: 'hidden', flexDirection: isMobile ? 'column' : 'row' }}>
                            <div style={{ flex: 1, overflowY: 'auto' }}>
                                <h3 className="mb-md">1. Taşınacaklar</h3>
                                {activeOrder?.OrderItems?.map(item => (
                                    <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px', marginBottom: '8px', border: splitSelection[item.Product?.id] > 0 ? '1px solid var(--success-color)' : '1px solid var(--border-color)', borderRadius: '8px' }}>
                                        <div>{item.Product?.name} ({item.quantity})</div>
                                        <div style={{ display: 'flex', gap: '10px' }}>
                                            <button onClick={() => updateSplitSelection(item.Product?.id, -1, item.quantity)} style={{ padding: '5px 10px' }}>-</button>
                                            <span style={{ fontWeight: 'bold' }}>{splitSelection[item.Product?.id] || 0}</span>
                                            <button onClick={() => updateSplitSelection(item.Product?.id, 1, item.quantity)} style={{ padding: '5px 10px' }}>+</button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div style={{ flex: 1, overflowY: 'auto' }}>
                                <h3 className="mb-md">2. Hedef Masa</h3>
                                <button onClick={() => handleSplitConfirm(true)} className="app-btn-primary" style={{ padding: '1rem', marginBottom: '1rem', width: '100%', background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '8px' }}>Yeni Masaya Ayır</button>
                                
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
                                        .filter(t => t.id !== selectedTable?.id && t.status === 'empty')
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
                            </div>
                        </div>
                        <div style={{ marginTop: '1rem', textAlign: 'right' }}>
                            <button onClick={() => handleSplitConfirm()} className="app-btn app-btn-primary" style={{ padding: '1rem 2rem' }}>✅ Onayla</button>
                        </div>
                    </div>
                </div>
            )}

            {showWeighingModal && (
                <WeighingModal
                    isOpen={showWeighingModal}
                    onClose={() => setShowWeighingModal(false)}
                    onConfirm={handleWeighingConfirm}
                    product={weighingProduct}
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
                        if (typeof fetchTables === 'function') await fetchTables();
                        if (selectedTable && typeof handleTableClick === 'function') await handleTableClick(selectedTable);
                    }}
                />
            )}
        </div>
    );
}
