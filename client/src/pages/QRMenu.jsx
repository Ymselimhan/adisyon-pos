import React, { useState, useEffect, useCallback } from 'react';
import { useSettings } from '../contexts/SettingsContext';
import { useLanguage } from '../contexts/LanguageContext';
import LanguageSelector from '../components/LanguageSelector';
import './QRMenu.css';

// URL'den ?tableId=X veya ?table=X parametresini çek
function getTableParam() {
    const params = new URLSearchParams(window.location.search);
    return params.get('tableId') || params.get('table');
}

function getNameParam() {
    const params = new URLSearchParams(window.location.search);
    return params.get('name') || params.get('tableName');
}

function getQrToken() {
    return new URLSearchParams(window.location.search).get('token') || '';
}

function QRMenu() {
    const { t } = useLanguage();
    const [menu, setMenu] = useState([]);
    const [activeCategory, setActiveCategory] = useState(null);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');
    const { shopName, shopLogo, allowQrOrdering } = useSettings();
    const canQrOrder = Boolean(tableId) && allowQrOrdering !== false;

    // Renk tonu: 'none' | 'cold' | 'warm' — varsayılan tonsuz
    const [colorTone, setColorTone] = useState('none');

    // Masa & Sipariş
    const [tableId] = useState(() => getTableParam());
    const [nameParam] = useState(() => getNameParam());
    const [qrToken] = useState(() => getQrToken());
    const [tableName, setTableName] = useState('');

    // Sepet: { productId: { product, quantity } }
    const [cart, setCart] = useState({});
    const [cartOpen, setCartOpen] = useState(false);

    // Hesabım (adisyon) state
    const [billOpen, setBillOpen] = useState(false);
    const [bill, setBill] = useState(null);
    const [billLoading, setBillLoading] = useState(false);
    const [billError, setBillError] = useState(null);

    // Sipariş gönderme
    const [orderStatus, setOrderStatus] = useState(null);
    const [orderMsg, setOrderMsg] = useState('');

    // Garson çağırma
    const [waiterStatus, setWaiterStatus] = useState(null);

    // Ürün detay pop-up
    const [selectedProduct, setSelectedProduct] = useState(null);

    // Toast bildirimi
    const [toast, setToast] = useState(null);

    const showToast = useCallback((msg, type = 'success') => {
        setToast({ msg, type });
        setTimeout(() => setToast(null), 2800);
    }, []);

    // Hesabı çek
    const fetchBill = useCallback(async () => {
        if (!tableId) return;
        setBillLoading(true);
        setBillError(null);
        try {
            const res = await fetch(`/api/public/bill/${encodeURIComponent(tableId)}?token=${encodeURIComponent(qrToken)}`, { cache: 'no-store' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                const msg = data?.error || 'Hesap bilgisi alınamadı / QR kod geçersiz';
                setBill(null);
                setBillError(msg);
                showToast(msg, 'error');
                return;
            }
            setBill(data);
        } catch {
            setBill(null);
            setBillError('Hesap bilgisi alınamadı / QR kod geçersiz');
            showToast('Hesap bilgisi alınamadı / QR kod geçersiz', 'error');
        } finally {
            setBillLoading(false);
        }
    }, [tableId, qrToken, showToast]);

    const openBill = () => {
        setBillOpen(true);
        fetchBill();
    };

    useEffect(() => {
        fetch('/api/public/menu')
            .then(res => res.json())
            .then(data => {
                const filtered = data.filter(cat => cat.name !== 'Sistem');
                setMenu(filtered);
                if (filtered.length > 0) setActiveCategory(filtered[0].id);
                setLoading(false);
            })
            .catch(() => setLoading(false));

        if (nameParam) {
            setTableName(nameParam);
        } else if (tableId) {
            setTableName(`Masa ${tableId}`);
        }
    }, [tableId, nameParam]);

    // Aktif kategoriye göre ton seç — admin panelinde atanan tone alanını kullan
    useEffect(() => {
        if (!menu.length || !activeCategory) return;
        const cat = menu.find(c => c.id === activeCategory);
        if (!cat) return;
        setColorTone(cat.tone || 'none');
    }, [activeCategory, menu]);

    // Sepet yardımcıları
    const cartTotal = Object.values(cart).reduce((s, { product, quantity }) => s + product.price * quantity, 0);
    const cartCount = Object.values(cart).reduce((s, { quantity }) => s + quantity, 0);

    const addToCart = (product) => {
        setCart(prev => ({
            ...prev,
            [product.id]: {
                product,
                quantity: (prev[product.id]?.quantity || 0) + 1
            }
        }));
        showToast(`${product.name} sepete eklendi`);
    };

    const setQty = (productId, qty) => {
        if (qty <= 0) {
            setCart(prev => {
                const next = { ...prev };
                delete next[productId];
                return next;
            });
        } else {
            setCart(prev => ({
                ...prev,
                [productId]: { ...prev[productId], quantity: qty }
            }));
        }
    };

    const clearCart = () => setCart({});

    // Sipariş gönder
    const sendOrder = async () => {
        if (orderStatus === 'sending') return;
        if (!tableId) {
            showToast('QR kodunu masadan okuyun (table parametresi eksik)', 'error');
            return;
        }
        if (cartCount === 0) return;

        setOrderStatus('sending');
        const items = Object.values(cart).map(({ product, quantity }) => ({
            productId: product.id,
            quantity
        }));

        try {
            const res = await fetch('/api/public/order', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'no-store'
                },
                cache: 'no-store',
                body: JSON.stringify({ tableId, qrToken, items })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                setOrderStatus('success');
                setOrderMsg('Siparişiniz mutfağa iletildi! 🎉');
                clearCart();
                setCartOpen(false);
                showToast('Sipariş gönderildi!', 'success');
                fetchBill();
            } else {
                throw new Error(data.error || 'Bilinmeyen hata');
            }
        } catch (e) {
            setOrderStatus('error');
            setOrderMsg(`Sipariş gönderilemedi: ${e.message}`);
            showToast('Sipariş gönderilemedi', 'error');
        }
    };

    // Garson çağır
    const callWaiter = async () => {
        if (!tableId) {
            showToast('QR kodunu masadan okuyun', 'error');
            return;
        }
        if (waiterStatus === 'calling' || waiterStatus === 'called') return;

        setWaiterStatus('calling');
        try {
            const res = await fetch('/api/public/waiter-call', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tableId, qrToken })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                setWaiterStatus('called');
                showToast('Garson çağrıldı! 🔔', 'success');
                setTimeout(() => setWaiterStatus(null), 30000);
            } else {
                throw new Error(data.error || 'Hata');
            }
        } catch (e) {
            setWaiterStatus('error');
            showToast('Garson çağrılamadı', 'error');
            setTimeout(() => setWaiterStatus(null), 5000);
        }
    };

    if (loading) {
        return (
            <div className="lost-summer-theme" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
                <div className="ls-spinner" style={{ marginBottom: 16 }}></div>
                <p style={{ color: '#8ed5ff', fontWeight: 600 }}>{t('loadingMenu') || 'Menü Yükleniyor...'}</p>
            </div>
        );
    }

    const currentCategory = menu.find(cat => cat.id === activeCategory);

    return (
        <div className={`lost-summer-theme tone-${colorTone}`}>

            {/* ── TOAST ─────────────────────────────────────────────────────── */}
            {toast && (
                <div className={`ls-toast ${toast.type}`}>
                    {toast.type === 'success' ? '✓' : '✕'} {toast.msg}
                </div>
            )}

            {/* ── HEADER ────────────────────────────────────────────────────── */}
            <header className="ls-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    {shopLogo && (
                        <img
                            src={shopLogo}
                            alt="Logo"
                            style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover', border: '2px solid rgba(142,213,255,0.25)', flexShrink: 0 }}
                            onError={(e) => e.target.style.display = 'none'}
                        />
                    )}
                    <h1 className="ls-brand-name" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shopName}</h1>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    {tableId && (
                        <span style={{ fontSize: 11, padding: '3px 8px', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 9999, color: '#bdc8d1', fontWeight: 600, whiteSpace: 'nowrap' }}>
                            {tableName || `Masa ${tableId}`}
                        </span>
                    )}
                    <LanguageSelector />
                </div>
            </header>


            {/* ── MAIN ──────────────────────────────────────────────────────── */}
            <main style={{ paddingTop: 80, paddingBottom: 120, paddingLeft: 16, paddingRight: 16, maxWidth: 768, margin: '0 auto' }}>

                {/* CATEGORY BAR */}
                <div className="ls-category-bar">
                    {menu.map(cat => (
                        <button
                            key={cat.id}
                            className={`ls-chip ${activeCategory === cat.id ? 'ls-chip-active' : 'ls-chip-inactive'}`}
                            onClick={() => setActiveCategory(cat.id)}
                        >
                            {cat.name}
                        </button>
                    ))}
                </div>

                {/* SEARCH BAR */}
                <div className="ls-search">
                    <span className="material-symbols-outlined">search</span>
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={t('searchPlaceholder') || 'Ürün veya kategori ara...'}
                    />
                    {searchQuery && (
                        <button
                            type="button"
                            onClick={() => setSearchQuery('')}
                            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center' }}
                        >
                            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>close</span>
                        </button>
                    )}
                </div>

                {/* PRODUCT LIST */}
                <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {currentCategory?.Products?.filter(p =>
                        p.name.toLowerCase().includes(searchQuery.toLowerCase())
                    ).map(prod => {
                        const inCart = cart[prod.id]?.quantity || 0;
                        const ingredients = prod.recipe?.map(r => r.Ingredient?.name).filter(Boolean) || [];
                        return (
                            <div key={prod.id} className="ls-product-card" onClick={() => setSelectedProduct(prod)} style={{ cursor: 'pointer' }}>
                                {/* Image */}
                                {prod.imageUrl ? (
                                    <div className="ls-product-img-wrap">
                                        <img src={prod.imageUrl} alt={prod.name} />
                                    </div>
                                ) : (
                                    <div className="ls-product-placeholder">
                                        <span className="material-symbols-outlined" style={{ fontSize: 28 }}>restaurant</span>
                                    </div>
                                )}

                                {/* Body */}
                                <div className="ls-product-body">
                                    <div className="ls-product-info">
                                        <h3 className="ls-product-name">{prod.name}</h3>
                                        {prod.description && (
                                            <p className="ls-product-desc">{prod.description}</p>
                                        )}
                                        {/* İçindekiler kısa liste */}
                                        {ingredients.length > 0 && (
                                            <div className="ls-ingredients-mini">
                                                {ingredients.slice(0, 3).map((ing, i) => (
                                                    <span key={i} className="ls-ingredient-tag">{ing}</span>
                                                ))}
                                                {ingredients.length > 3 && (
                                                    <span className="ls-ingredient-more">+{ingredients.length - 3}</span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <div className="ls-product-footer">
                                        <span className="ls-price">{prod.price} TL</span>
                                        {canQrOrder && (
                                            inCart > 0 ? (
                                                <div className="ls-qty-controls" onClick={(e) => e.stopPropagation()}>
                                                    <button className="ls-qty-btn" onClick={() => setQty(prod.id, inCart - 1)}>
                                                        <span className="material-symbols-outlined" style={{ fontSize: 18 }}>remove</span>
                                                    </button>
                                                    <span className="ls-qty-count">{inCart}</span>
                                                    <button className="ls-qty-btn add" onClick={() => addToCart(prod)}>
                                                        <span className="material-symbols-outlined" style={{ fontSize: 18 }}>add</span>
                                                    </button>
                                                </div>
                                            ) : (
                                                <button className="ls-add-btn" onClick={(e) => { e.stopPropagation(); addToCart(prod); }}>
                                                    <span className="material-symbols-outlined ls-add-icon">add</span>
                                                    <span>{t('add') || 'Ekle'}</span>
                                                </button>
                                            )
                                        )}
                                    </div>
                                </div>
                            </div>
                        );
                    })}

                    {(!currentCategory?.Products || currentCategory.Products.length === 0) && (
                        <div className="ls-empty">
                            <span className="material-symbols-outlined">restaurant_menu</span>
                            <p>{t('noProductsInCategory') || 'Bu kategoride ürün bulunamadı.'}</p>
                        </div>
                    )}
                </section>

                <footer style={{ marginTop: 48, textAlign: 'center', color: '#87929a', fontSize: 12, paddingBottom: 16 }}>
                    <p>© {new Date().getFullYear()} {shopName} — {t('enjoyYourMeal') || 'Afiyet Olsun'}</p>
                </footer>
            </main>

            {/* ── BOTTOM NAVIGATION (Sabit Alt Bar) ─────────────────────────── */}
            <nav className="ls-bottom-nav">
                <button
                    className="ls-nav-btn active"
                    onClick={() => { setCartOpen(false); setBillOpen(false); }}
                >
                    <span className="material-symbols-outlined">restaurant_menu</span>
                    <span className="ls-nav-label">Menü</span>
                </button>

                <button className="ls-nav-btn" onClick={openBill}>
                    <span className="material-symbols-outlined">receipt_long</span>
                    <span className="ls-nav-label">Hesabım</span>
                </button>

                <button
                    className={`ls-nav-btn ${waiterStatus === 'called' ? 'waiter-called' : ''}`}
                    onClick={callWaiter}
                    disabled={waiterStatus === 'calling' || waiterStatus === 'called'}
                >
                    <span className="material-symbols-outlined">
                        {waiterStatus === 'calling' ? 'hourglass_empty' : waiterStatus === 'called' ? 'check_circle' : 'person_2'}
                    </span>
                    <span className="ls-nav-label">
                        {waiterStatus === 'calling' ? 'Çağrılıyor' : waiterStatus === 'called' ? 'Çağrıldı' : 'Garson'}
                    </span>
                </button>
            </nav>

            {/* ── FAB (VIEW CART) ───────────────────────────────────────────── */}
            {canQrOrder && cartCount > 0 && (
                <button
                    id="view-cart-fab"
                    className={`ls-fab ${tableId ? 'ls-fab-with-nav' : 'ls-fab-no-nav'}`}
                    onClick={() => setCartOpen(true)}
                >
                    <div style={{ position: 'relative' }}>
                        <span className="material-symbols-outlined">shopping_bag</span>
                        <span className="ls-fab-badge">{cartCount}</span>
                    </div>
                    <span className="ls-fab-label">{cartTotal.toFixed(2)} TL</span>
                </button>
            )}

            {/* ── CART MODAL ────────────────────────────────────────────────── */}
            {cartOpen && (
                <div
                    className="ls-modal-backdrop"
                    onClick={(e) => { if (e.target === e.currentTarget) setCartOpen(false); }}
                >
                    <div className="ls-modal-sheet">
                        <div className="ls-modal-header">
                            <h3 className="ls-modal-title">
                                <span className="material-symbols-outlined">shopping_cart</span>
                                Sepetim
                            </h3>
                            <button className="ls-modal-close" onClick={() => setCartOpen(false)}>
                                <span className="material-symbols-outlined" style={{ fontSize: 20 }}>close</span>
                            </button>
                        </div>

                        <div className="ls-modal-scroll">
                            {Object.values(cart).length === 0 ? (
                                <div className="ls-empty">
                                    <span className="material-symbols-outlined">shopping_cart</span>
                                    <p>Sepetiniz boş.</p>
                                </div>
                            ) : (
                                Object.values(cart).map(({ product, quantity }) => (
                                    <div key={product.id} className="ls-cart-item">
                                        <div style={{ flex: 1, paddingRight: 12 }}>
                                            <div className="ls-cart-item-name">{product.name}</div>
                                            <div className="ls-cart-item-price">{(product.price * quantity).toFixed(2)} TL</div>
                                        </div>
                                        <div className="ls-qty-controls">
                                            <button className="ls-qty-btn" onClick={() => setQty(product.id, quantity - 1)}>
                                                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>remove</span>
                                            </button>
                                            <span className="ls-qty-count">{quantity}</span>
                                            <button className="ls-qty-btn add" onClick={() => setQty(product.id, quantity + 1)}>
                                                <span className="material-symbols-outlined" style={{ fontSize: 16 }}>add</span>
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        {Object.values(cart).length > 0 && (
                            <div>
                                <div className="ls-total-row">
                                    <span className="ls-total-label">Ara Toplam</span>
                                    <span className="ls-total-amount">{cartTotal.toFixed(2)} TL</span>
                                </div>
                                <div className="ls-action-row">
                                    <button
                                        className="ls-btn-secondary"
                                        onClick={() => { clearCart(); setCartOpen(false); }}
                                    >
                                        Temizle
                                    </button>
                                    <button
                                        className="ls-btn-primary"
                                        onClick={sendOrder}
                                        disabled={orderStatus === 'sending'}
                                    >
                                        {orderStatus === 'sending' ? (
                                            <>
                                                <span className="material-symbols-outlined" style={{ fontSize: 18, animation: 'spin 0.8s linear infinite' }}>sync</span>
                                                Gönderiliyor...
                                            </>
                                        ) : (
                                            <>
                                                <span className="material-symbols-outlined" style={{ fontSize: 18 }}>send</span>
                                                Siparişi Onayla
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ── BILL MODAL ────────────────────────────────────────────────── */}
            {billOpen && (
                <div
                    className="ls-modal-backdrop"
                    onClick={(e) => { if (e.target === e.currentTarget) setBillOpen(false); }}
                >
                    <div className="ls-modal-sheet">
                        <div className="ls-modal-header">
                            <h3 className="ls-modal-title">
                                <span className="material-symbols-outlined">receipt_long</span>
                                Hesabım — {tableName}
                            </h3>
                            <button className="ls-modal-close" onClick={() => setBillOpen(false)}>
                                <span className="material-symbols-outlined" style={{ fontSize: 20 }}>close</span>
                            </button>
                        </div>

                        <div className="ls-modal-scroll">
                            {billLoading && (
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 0', color: '#bdc8d1' }}>
                                    <div className="ls-spinner" style={{ marginBottom: 16 }}></div>
                                    Yükleniyor...
                                </div>
                            )}

                            {!billLoading && billError && (
                                <div className="ls-empty">
                                    <span className="material-symbols-outlined" style={{ color: '#ffb4ab' }}>error</span>
                                    <p>{billError}</p>
                                </div>
                            )}

                            {!billLoading && bill && !bill.hasOrder && (
                                <div className="ls-empty">
                                    <span style={{ fontSize: 48, display: 'block', marginBottom: 10 }}>🍽️</span>
                                    <p>Henüz aktif siparişiniz yok.</p>
                                </div>
                            )}

                            {!billLoading && bill && bill.hasOrder && bill.items.map((item, idx) => (
                                <div key={idx} className="ls-bill-item">
                                    <div style={{ flex: 1 }}>
                                        <span style={{ fontSize: 14, fontWeight: 600, color: '#e0e3e5' }}>
                                            {item.name}
                                            <span className="ls-bill-item-qty">x{item.quantity}</span>
                                        </span>
                                    </div>
                                    <div style={{ fontSize: 14, fontWeight: 700, color: '#e0e3e5' }}>
                                        {item.lineTotal.toFixed(2)} TL
                                    </div>
                                </div>
                            ))}
                        </div>

                        {!billLoading && bill && bill.hasOrder && (
                            <div>
                                <div className="ls-total-row">
                                    <span className="ls-total-label">Ödenecek Tutar</span>
                                    <span className="ls-total-amount danger">{bill.total.toFixed(2)} TL</span>
                                </div>
                                <button className="ls-btn-full" onClick={() => fetchBill()}>
                                    <span className="material-symbols-outlined" style={{ fontSize: 18 }}>sync</span>
                                    Listeyi Yenile
                                </button>
                                <p style={{ textAlign: 'center', fontSize: 12, color: '#87929a' }}>
                                    Ödeme yapmak için lütfen garsona bilgi verin.
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ── PRODUCT DETAIL POPUP ────────────────────────────────────── */}
            {selectedProduct && (() => {
                const prod = selectedProduct;
                const ingredients = prod.recipe?.map(r => ({
                    name: r.Ingredient?.name,
                    quantity: r.quantity,
                    unit: r.unit
                })).filter(i => i.name) || [];
                const inCart = cart[prod.id]?.quantity || 0;
                return (
                    <div
                        className="ls-modal-backdrop"
                        onClick={(e) => { if (e.target === e.currentTarget) setSelectedProduct(null); }}
                    >
                        <div className="ls-modal-sheet ls-detail-sheet">
                            {/* Üst kısım: Resim */}
                            {prod.imageUrl ? (
                                <div className="ls-detail-hero">
                                    <img src={prod.imageUrl} alt={prod.name} />
                                    <div className="ls-detail-hero-overlay" />
                                </div>
                            ) : (
                                <div className="ls-detail-hero-placeholder">
                                    <span className="material-symbols-outlined" style={{ fontSize: 56 }}>restaurant</span>
                                </div>
                            )}

                            {/* Kapat butonu */}
                            <button className="ls-detail-close" onClick={() => setSelectedProduct(null)}>
                                <span className="material-symbols-outlined" style={{ fontSize: 20 }}>close</span>
                            </button>

                            {/* İçerik */}
                            <div className="ls-detail-content">
                                <h2 className="ls-detail-name">{prod.name}</h2>
                                <span className="ls-detail-price">{prod.price} TL</span>

                                {prod.description && (
                                    <p className="ls-detail-desc">{prod.description}</p>
                                )}

                                {/* Müşteriye Gösterilecek İçindekiler (Öncelikli) */}
                                {prod.ingredientsText ? (
                                    <div className="ls-detail-recipe">
                                        <h4 className="ls-detail-recipe-title">
                                            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>menu_book</span>
                                            İçindekiler
                                        </h4>
                                        <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', lineHeight: '1.5' }}>
                                            {prod.ingredientsText}
                                        </p>
                                    </div>
                                ) : ingredients.length > 0 ? (
                                    <div className="ls-detail-recipe">
                                        <h4 className="ls-detail-recipe-title">
                                            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>menu_book</span>
                                            İçindekiler
                                        </h4>
                                        <div className="ls-detail-recipe-list">
                                            {ingredients.map((ing, i) => (
                                                <div key={i} className="ls-detail-recipe-item">
                                                    <span className="ls-recipe-dot" />
                                                    <span className="ls-recipe-name">{ing.name}</span>
                                                    <span className="ls-recipe-amount">{ing.quantity} {ing.unit}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : null}
                                {/* Sepete Ekle */}
                                {canQrOrder && (
                                    <div className="ls-detail-actions">
                                        {inCart > 0 ? (
                                            <div className="ls-detail-qty-row">
                                                <div className="ls-qty-controls">
                                                    <button className="ls-qty-btn" onClick={() => setQty(prod.id, inCart - 1)}>
                                                        <span className="material-symbols-outlined" style={{ fontSize: 18 }}>remove</span>
                                                    </button>
                                                    <span className="ls-qty-count">{inCart}</span>
                                                    <button className="ls-qty-btn add" onClick={() => addToCart(prod)}>
                                                        <span className="material-symbols-outlined" style={{ fontSize: 18 }}>add</span>
                                                    </button>
                                                </div>
                                                <span style={{ fontSize: 13, color: '#87929a', fontWeight: 500 }}>Sepette {inCart} adet</span>
                                            </div>
                                        ) : (
                                            <button className="ls-btn-primary ls-detail-add-btn" onClick={() => addToCart(prod)}>
                                                <span className="material-symbols-outlined" style={{ fontSize: 18 }}>add_shopping_cart</span>
                                                Sepete Ekle — {prod.price} TL
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
}

export default QRMenu;
