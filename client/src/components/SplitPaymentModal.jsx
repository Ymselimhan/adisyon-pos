import React, { useState, useEffect } from 'react';
import { useSettings } from '../contexts/SettingsContext';
import { useLanguage } from '../contexts/LanguageContext';
import { authFetch } from '../utils/authFetch';

const SplitPaymentModal = ({ isOpen, onClose, totalAmount, onConfirm, orderItems = [], orderId, onPaymentSuccess }) => {
    const { splitButtonLabel, mergePaymentButtons } = useSettings();
    const { t } = useLanguage();
    const [activeTab, setActiveTab] = useState('amount'); // 'amount' | 'items'

    // Tutarla Bölme State
    const [inputAmount, setInputAmount] = useState('');
    const [error, setError] = useState('');

    // Ürünle Bölme State
    const [splitSelection, setSplitSelection] = useState({}); // { productId: quantity }

    // Müşteri Seçimi State
    const [showCustomerSelector, setShowCustomerSelector] = useState(false);
    const [pendingMethod, setPendingMethod] = useState(null); // 'items' | 'amount'
    const [customers, setCustomers] = useState([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [newCustomerName, setNewCustomerName] = useState('');
    const [newCustomerPhone, setNewCustomerPhone] = useState('');
    const [isSavingCustomer, setIsSavingCustomer] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setInputAmount('');
            setError('');
            setSplitSelection({});
            setActiveTab('items'); 
            fetchCustomers();
        }
    }, [isOpen]);

    const fetchCustomers = () => {
        authFetch('/api/customers')
            .then(res => res.json())
            .then(data => setCustomers(data))
            .catch(err => console.error('Müşteri listesi alınamadı:', err));
    };

    const handleAddCustomer = () => {
        if (!newCustomerName.trim()) {
            alert('Lütfen müşteri ismi girin.');
            return;
        }
        setIsSavingCustomer(true);
        authFetch('/api/customers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: newCustomerName, phone: newCustomerPhone })
        })
            .then(res => res.json())
            .then(data => {
                if (data.error) {
                    alert('Hata: ' + data.error);
                } else {
                    setCustomers(prev => [...prev, data]);
                    handleCustomerSelect(data.id);
                    setNewCustomerName('');
                    setNewCustomerPhone('');
                }
            })
            .finally(() => setIsSavingCustomer(false));
    };

    const handleCustomerSelect = (customerId) => {
        setShowCustomerSelector(false);
        if (pendingMethod === 'items') {
            finalizeItemPayment('credit', customerId);
        } else if (pendingMethod === 'amount') {
            finalizeAmountPayment('veresiye', customerId);
        }
    };

    if (!isOpen) return null;

    // Tutarla Bölme Logic (Trigger)
    const handleAmountConfirm = (method) => {
        const val = parseFloat(inputAmount) || 0;

        if (val > totalAmount + 0.01) {
            setError(`Girilen tutar (${val.toFixed(2)}) toplam hesap tutarından (${totalAmount}) fazla olamaz.`);
            return;
        }
        if (val <= 0) {
            setError('Lütfen sıfırdan büyük bir tutar giriniz.');
            return;
        }

        if (method === 'veresiye') {
            setPendingMethod('amount');
            setShowCustomerSelector(true);
        } else {
            finalizeAmountPayment(method, null);
        }
    };

    const finalizeAmountPayment = (method, customerId) => {
        const val = parseFloat(inputAmount) || 0;

        const payments = [
            { method: method, amount: val, customerId: customerId }
        ];

        onConfirm({
            paymentMethod: 'split',
            payments: payments,
            customerId: customerId // Order bazında da kalsın
        });
    };

    // Ürünle Bölme Logic
    const updateSelection = (productId, changeOrValue, maxQty, isAbsolute = false) => {
        setSplitSelection(prev => {
            if (isAbsolute) {
                if (changeOrValue === '') return { ...prev, [productId]: '' };
                const val = parseInt(changeOrValue, 10) || 0;
                const newQty = Math.max(0, Math.min(maxQty, val));
                return { ...prev, [productId]: newQty };
            }
            const currentVal = prev[productId];
            const current = (currentVal === '' || currentVal === undefined) ? 0 : parseInt(currentVal, 10);
            const newQty = Math.max(0, Math.min(maxQty, current + changeOrValue));
            return { ...prev, [productId]: newQty };
        });
    };

    const getSelectedTotal = () => {
        let total = 0;
        orderItems.forEach(item => {
            const val = splitSelection[item.Product.id];
            const qty = (val === '' || val === undefined) ? 0 : parseInt(val, 10);
            total += qty * item.price;
        });
        return total;
    };

    const handleItemPayment = (method) => {
        if (method === 'credit') {
            setPendingMethod('items');
            setShowCustomerSelector(true);
            return;
        }
        finalizeItemPayment(method);
    };

    const finalizeItemPayment = (method, customerId = null) => { 
        const itemsToPay = [];
        Object.keys(splitSelection).forEach(prodId => {
            const val = splitSelection[prodId];
            const qty = (val === '' || val === undefined) ? 0 : parseInt(val, 10);
            if (qty > 0) {
                itemsToPay.push({ productId: parseInt(prodId), quantity: qty });
            }
        });

        if (itemsToPay.length === 0) {
            setError('Lütfen ödenecek ürünleri seçin.');
            return;
        }

        authFetch('/api/orders/pay-items', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                sourceOrderId: orderId,
                items: itemsToPay,
                paymentMethod: method === 'pos' ? 'credit_card' : (method === 'credit' ? 'credit' : (method === 'ikram' ? 'ikram' : 'cash')),
                customerId: customerId
            })
        })
            .then(res => res.json())
            .then(data => {
                if (data.error) {
                    setError('Hata: ' + data.error);
                } else {
                    if (onPaymentSuccess) onPaymentSuccess();
                }
            })
            .catch(err => setError('Bağlantı hatası: ' + err.message));
    };

    if (!isOpen) return null;

    return (
        <div 
            className="modal-overlay"
            onClick={onClose}
            style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(5px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000
        }}>
            <div 
                className="modal-content"
                onClick={(e) => e.stopPropagation()}
                style={{ background: 'var(--bg-card)', padding: '0', borderRadius: '16px', width: '600px', maxWidth: '95%', height: '645px', maxHeight: '92vh', overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 60px rgba(0,0,0,0.5)', border: '1px solid var(--border-color)', borderTop: '3px solid var(--accent-color)' }}>
                {/* Header & Tabs */}
                <div style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-color)' }}>
                    <div className="flex-between p-lg" style={{ paddingBottom: '0.5rem' }}>
                        <h2 style={{ margin: 0 }}>{splitButtonLabel === 'masadan_dus' ? 'Masadan Düş' : 'Parçalı Ödeme'}</h2>
                        <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-muted)' }}>&times;</button>
                    </div>
                    <div style={{ display: 'flex' }}>
                        <button
                            className={`app-tab ${activeTab === 'items' ? 'active' : ''}`}
                            onClick={() => setActiveTab('items')}
                            style={{ flex: 1, padding: '1rem', background: activeTab === 'items' ? 'rgba(242,202,80,0.08)' : 'none', border: 'none', borderBottom: activeTab === 'items' ? '3px solid var(--accent-color)' : '3px solid transparent', fontWeight: 'bold', cursor: 'pointer', color: activeTab === 'items' ? 'var(--accent-color)' : 'var(--text-muted)', transition: 'all 0.25s ease' }}
                        >
                            🍰 Ürün Seçerek (Alman Usulü)
                        </button>
                        <button
                            className={`app-tab ${activeTab === 'amount' ? 'active' : ''}`}
                            onClick={() => setActiveTab('amount')}
                            style={{ flex: 1, padding: '1rem', background: activeTab === 'amount' ? 'rgba(242,202,80,0.08)' : 'none', border: 'none', borderBottom: activeTab === 'amount' ? '3px solid var(--accent-color)' : '3px solid transparent', fontWeight: 'bold', cursor: 'pointer', color: activeTab === 'amount' ? 'var(--accent-color)' : 'var(--text-muted)', transition: 'all 0.25s ease' }}
                        >
                            💰 Tutar Girerek
                        </button>
                    </div>
                </div>

                <div key={activeTab} className="anim-slide-side split-modal-body" style={{ padding: '1rem 1.4rem', overflowY: activeTab === 'items' ? 'auto' : 'hidden', flex: 1, display: 'flex', flexDirection: 'column', scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
                    <style>{`.split-modal-body::-webkit-scrollbar { display: none; }`}</style>

                    {activeTab === 'amount' && (
                        <div>
                            <div style={{ marginBottom: '0.65rem', textAlign: 'center', fontSize: '1.15rem' }}>
                                <div>Toplam Hesap: <span style={{ fontWeight: 'bold', color: 'var(--accent-color)' }}>{totalAmount.toFixed(2)} TL</span></div>
                            </div>

                            <div style={{ marginBottom: '0.65rem' }}>
                                <label style={{ display: 'block', color: 'var(--text-muted)', marginBottom: '4px', fontSize: '0.9rem' }}>Ödenecek Tutar</label>
                                <input
                                    type="text"
                                    inputMode="none"
                                    readOnly
                                    value={inputAmount}
                                    placeholder="0.00"
                                    style={{ width: '100%', padding: '10px', fontSize: '1.4rem', borderRadius: '8px', border: '2px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)', textAlign: 'center', fontWeight: 'bold' }}
                                />
                            </div>

                            {/* Hızlı Oran Butonları */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginBottom: '10px' }}>
                                <button type="button" onClick={() => setInputAmount((totalAmount / 2).toFixed(2))} className="app-btn-secondary" style={{ padding: '8px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>1/2</button>
                                <button type="button" onClick={() => setInputAmount((totalAmount / 3).toFixed(2))} className="app-btn-secondary" style={{ padding: '8px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>1/3</button>
                                <button type="button" onClick={() => setInputAmount(totalAmount.toFixed(2))} className="app-btn-secondary" style={{ padding: '8px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>Tamamı</button>
                                <button type="button" onClick={() => setInputAmount('')} className="app-btn-secondary" style={{ padding: '8px', borderRadius: '8px', fontWeight: 'bold', color: 'var(--danger-color)', cursor: 'pointer' }}>Temizle</button>
                            </div>

                            {/* Sanal Numpad */}
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '1rem' }}>
                                {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map(k => (
                                    <button
                                        key={k}
                                        type="button"
                                        onClick={() => {
                                            setError('');
                                            if (k === '⌫') {
                                                setInputAmount(prev => String(prev || '').slice(0, -1));
                                            } else if (k === '.') {
                                                setInputAmount(prev => {
                                                    const cur = String(prev || '');
                                                    return cur.includes('.') ? cur : (cur ? cur + '.' : '0.');
                                                });
                                            } else {
                                                setInputAmount(prev => {
                                                    const cur = String(prev || '');
                                                    return cur === '0' ? k : cur + k;
                                                });
                                            }
                                        }}
                                        style={{ height: '42px', borderRadius: '8px', fontSize: '1.15rem', fontWeight: 'bold', border: '1px solid var(--border-color)', background: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: 'pointer' }}
                                    >
                                        {k}
                                    </button>
                                ))}
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: '10px' }}>
                                <button onClick={() => handleAmountConfirm('cash')} className="app-btn-secondary" style={{ padding: '11px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', borderRadius: '8px' }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: '22px', color: 'var(--success-color)' }}>payments</span>
                                    <span style={{ fontWeight: 'bold', fontSize: '0.86rem' }}>Nakit</span>
                                </button>
                                <button onClick={() => handleAmountConfirm('pos')} className="app-btn-secondary" style={{ padding: '11px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', borderRadius: '8px' }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: '22px', color: 'var(--accent-color)' }}>credit_card</span>
                                    <span style={{ fontWeight: 'bold', fontSize: '0.86rem' }}>Kart (POS)</span>
                                </button>
                                <button onClick={() => handleAmountConfirm('veresiye')} className="app-btn-secondary" style={{ padding: '11px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', borderRadius: '8px' }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: '22px', color: 'var(--danger-color)' }}>menu_book</span>
                                    <span style={{ fontWeight: 'bold', fontSize: '0.86rem' }}>Veresiye</span>
                                </button>
                                <button onClick={() => handleAmountConfirm('ikram')} className="app-btn-secondary" style={{ padding: '11px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '5px', borderRadius: '8px' }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: '22px', color: '#a855f7' }}>featured_seasonal_and_gifts</span>
                                    <span style={{ fontWeight: 'bold', fontSize: '0.86rem' }}>İkram</span>
                                </button>
                            </div>
                        </div>
                    )}

                    {activeTab === 'items' && (
                        <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                            {orderItems.some(item => item.Product && item.Product.name === 'Kısmi Tahsilat') ? (
                                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>
                                    <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>⚠️</div>
                                    <h3 style={{ marginBottom: '1rem' }}>Ürün Bazlı Bölme Yapılamaz</h3>
                                    <p>
                                        Bu masada daha önce <strong>"Tutar Girerek"</strong> kısmi ödeme (Kısmi Tahsilat) alınmıştır. 
                                        Kalan bakiyeyi hesaplamak için lütfen <strong>💰 Tutar Girerek</strong> sekmesini kullanın veya masanın kalan tüm hesabını doğrudan tahsil edin.
                                    </p>
                                </div>
                            ) : (
                                <>
                                    <div style={{ marginBottom: '1rem', overflowY: 'auto', flex: 1, maxHeight: '400px' }}>

                                {orderItems.map(item => (
                                    <div key={item.id} style={{
                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                        padding: '10px', marginBottom: '8px',
                                        background: splitSelection[item.Product.id] > 0 ? 'rgba(76, 175, 80, 0.1)' : 'var(--bg-surface)',
                                        border: splitSelection[item.Product.id] > 0 ? '1px solid var(--success-color)' : '1px solid var(--border-color)',
                                        borderRadius: '8px'
                                    }}>
                                        <div>
                                            <div className="bold">{item.Product.name}</div>
                                            <div className="text-muted text-sm">{item.price} TL x {item.quantity}</div>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <button
                                                onClick={() => updateSelection(item.Product.id, -1, item.quantity)}
                                                className="app-btn"
                                                style={{ padding: '5px 10px', background: '#ccc', color: '#333' }}
                                            >
                                                -
                                            </button>
                                            <input
                                                type="number"
                                                min="0"
                                                max={item.quantity}
                                                className="bold"
                                                style={{ 
                                                    fontSize: '1.2rem', 
                                                    width: '50px', 
                                                    textAlign: 'center',
                                                    background: 'var(--bg-primary)',
                                                    color: 'var(--text-primary)',
                                                    border: '1px solid var(--border-color)',
                                                    borderRadius: '4px',
                                                    padding: '4px',
                                                    MozAppearance: 'textfield'
                                                }}
                                                value={splitSelection[item.Product.id] === undefined ? 0 : splitSelection[item.Product.id]}
                                                onChange={(e) => updateSelection(item.Product.id, e.target.value, item.quantity, true)}
                                                onFocus={(e) => e.target.select()}
                                                onBlur={(e) => {
                                                    if (e.target.value === '') {
                                                        updateSelection(item.Product.id, 0, item.quantity, true);
                                                    }
                                                }}
                                            />
                                            <button
                                                onClick={() => updateSelection(item.Product.id, 1, item.quantity)}
                                                className="app-btn"
                                                style={{ padding: '5px 10px', background: 'var(--success-color)', color: 'white' }}
                                            >
                                                +
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                                    <span style={{ fontSize: '1.1rem' }}>Seçilen Tutar:</span>
                                    <span style={{ fontSize: '1.4rem', fontWeight: 'bold', color: 'var(--accent-color)' }}>{getSelectedTotal()} TL</span>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: mergePaymentButtons ? '2fr 1fr 1fr' : 'repeat(auto-fit, minmax(110px, 1fr))', gap: '8px' }}>
                                    {mergePaymentButtons ? (
                                        <button
                                            onClick={() => handleItemPayment('pos')}
                                            style={{ padding: '14px 5px', background: 'var(--success-color)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.88rem' }}
                                        >
                                            ✅ {t('mixedPayment') || 'ÖDENDİ'}
                                        </button>
                                    ) : (
                                        <>
                                            <button
                                                onClick={() => handleItemPayment('cash')}
                                                style={{ padding: '14px 5px', background: 'var(--success-color)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.88rem' }}
                                            >
                                                💵 Nakit
                                            </button>
                                            <button
                                                onClick={() => handleItemPayment('pos')}
                                                style={{ padding: '14px 5px', background: 'var(--info-color)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.88rem' }}
                                            >
                                                💳 Kart
                                            </button>
                                        </>
                                    )}
                                    <button
                                        onClick={() => handleItemPayment('credit')}
                                        style={{ padding: '14px 5px', background: '#e67e22', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.88rem' }}
                                    >
                                        📝 Veresiye
                                    </button>
                                    <button
                                        onClick={() => handleItemPayment('ikram')}
                                        style={{ padding: '14px 5px', background: '#9333ea', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '0.88rem' }}
                                    >
                                        🎁 İkram
                                    </button>
                                </div>
                            </div>
                            </>
                            )}
                        </div>
                    )}

                    {error && <p style={{ color: 'red', marginTop: '1rem', textAlign: 'center' }}>{error}</p>}
                </div>

                {/* Müşteri Seçim Pop-up (Modal) */}
                {showCustomerSelector && (
                    <div 
                        onClick={() => setShowCustomerSelector(false)}
                        style={{
                            position: 'fixed', inset: 0,
                            background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000
                        }}
                    >
                        <div 
                            onClick={(e) => e.stopPropagation()}
                            style={{
                                background: 'var(--bg-card)', width: '90%', maxWidth: '500px', maxHeight: '80vh',
                                borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column'
                            }}
                        >
                            <div style={{ padding: '1rem', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <h3 style={{ margin: 0 }}>Veresiye Müşteri Seç</h3>
                                <button onClick={() => setShowCustomerSelector(false)} style={{ background: 'none', border: 'none', fontSize: '1.2rem', cursor: 'pointer', color: 'var(--text-muted)' }}>&times;</button>
                            </div>
                            
                            <div style={{ padding: '1rem', overflowY: 'auto' }}>
                                <div style={{ marginBottom: '1rem' }}>
                                    <input
                                        autoFocus
                                        type="text"
                                        placeholder="Müşteri Ara..."
                                        value={searchTerm}
                                        onChange={e => setSearchTerm(e.target.value)}
                                        style={{ width: '100%', padding: '12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                                    />
                                </div>

                                <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', background: 'var(--bg-surface)', padding: '1rem', marginBottom: '1.5rem' }}>
                                    <div style={{ fontWeight: 'bold', marginBottom: '10px', fontSize: '0.9rem' }}>Yeni Müşteri Ekle</div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '10px' }}>
                                        <input
                                            type="text"
                                            placeholder="İsim"
                                            value={newCustomerName}
                                            onChange={e => setNewCustomerName(e.target.value)}
                                            style={{ width: '100%', padding: '8px', borderRadius: '4px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                                        />
                                        <input
                                            type="text"
                                            placeholder="Telefon"
                                            value={newCustomerPhone}
                                            onChange={e => setNewCustomerPhone(e.target.value)}
                                            style={{ width: '100%', padding: '8px', borderRadius: '4px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                                        />
                                    </div>
                                    <button
                                        onClick={handleAddCustomer}
                                        disabled={isSavingCustomer}
                                        style={{ width: '100%', padding: '10px', background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
                                    >
                                        {isSavingCustomer ? 'Kaydediliyor...' : '+ Kaydet ve Borçlandır'}
                                    </button>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '10px' }}>
                                    {customers
                                        .filter(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()))
                                        .map(customer => (
                                            <button
                                                key={customer.id}
                                                onClick={() => handleCustomerSelect(customer.id)}
                                                style={{
                                                    padding: '12px',
                                                    background: 'var(--bg-surface)',
                                                    border: '1px solid var(--border-color)',
                                                    borderRadius: '8px',
                                                    cursor: 'pointer',
                                                    textAlign: 'left',
                                                    color: 'var(--text-primary)',
                                                    transition: 'all 0.2s'
                                                }}
                                                onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent-color)'}
                                                onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border-color)'}
                                            >
                                                <div style={{ fontWeight: 'bold', fontSize: '0.9rem' }}>{customer.name}</div>
                                                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{customer.phone || 'No Tel'}</div>
                                            </button>
                                        ))}
                                </div>
                            </div>
                            <div style={{ padding: '1rem', textAlign: 'right', borderTop: '1px solid var(--border-color)' }}>
                                <button onClick={() => setShowCustomerSelector(false)} className="app-btn" style={{ padding: '8px 20px' }}>Kapat</button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default React.memo(SplitPaymentModal);
