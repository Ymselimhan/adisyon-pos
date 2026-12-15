import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSocket } from '../contexts/SocketContext';
import SplitPaymentModal from '../components/SplitPaymentModal';
import { authFetch } from '../utils/authFetch';
import { triggerSuccessFeedback } from '../utils/successFeedback';

export default function CourierDashboard() {
    const navigate = useNavigate();
    
    // Auth bilgisi localStorage'dan alınır
    const [user, setUser] = useState(null);
    useEffect(() => {
        const u = localStorage.getItem('currentUser');
        if (u) setUser(JSON.parse(u));
    }, []);

    const logout = () => {
        localStorage.removeItem('currentUser');
        localStorage.removeItem('token');
        window.location.replace('/');
    };
    const { socket } = useSocket();
    
    const [poolOrders, setPoolOrders] = useState([]);
    const [myOrders, setMyOrders] = useState([]);
    const [finances, setFinances] = useState(null);
    const [activeTab, setActiveTab] = useState('pool'); // 'pool', 'myOrders', 'finances'
    
    // Ses uyarısı için
    const audioRef = useRef(null);

    // Parçalı Ödeme State
    const [showSplitModal, setShowSplitModal] = useState(false);
    const [selectedOrderForSplit, setSelectedOrderForSplit] = useState(null);

    // Harcama Modalı (Sanal Numpad) State
    const [showExpenseModal, setShowExpenseModal] = useState(false);
    const [expenseAmount, setExpenseAmount] = useState('');
    const [expenseDesc, setExpenseDesc] = useState('Benzin');
    const [expenseSubmitting, setExpenseSubmitting] = useState(false);

    // Kurye Veresiye Müşteri Seçim Modalı
    const [veresiyeOrder, setVeresiyeOrder] = useState(null);
    const [veresiyeCustomers, setVeresiyeCustomers] = useState([]);
    const [veresiyeSearch, setVeresiyeSearch] = useState('');

    // Çift tıklama koruması
    const [busyOrderId, setBusyOrderId] = useState(null);

    const fetchOrders = () => {
        authFetch('/api/courier/orders')
        .then(res => res.json())
        .then(data => {
            if (data.pool && data.myOrders) {
                // Geciken sipariş bildirimi
                const delayed = data.pool.find(o => new Date() - new Date(o.createdAt) > 30 * 60 * 1000);
                if (delayed && audioRef.current) {
                    audioRef.current.play().catch(e => console.error("Ses çalınamadı", e));
                }
                setPoolOrders(data.pool);
                setMyOrders(data.myOrders);
            }
        });
    };

    const fetchFinances = () => {
        authFetch('/api/courier/finances')
        .then(res => res.json())
        .then(data => {
            if (!data.error) setFinances(data);
        });
    };

    useEffect(() => {
        fetchOrders();
        fetchFinances();
        
        if (socket) {
            const handleTablesUpdate = () => {
                fetchOrders();
                fetchFinances();
            };
            socket.on('tablesUpdate', handleTablesUpdate);
            return () => socket.off('tablesUpdate', handleTablesUpdate);
        }
    }, [socket]);

    const takeOrder = (id) => {
        if (busyOrderId === id) return;
        setBusyOrderId(id);
        authFetch(`/api/courier/orders/${id}/take`, {
            method: 'POST'
        })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                fetchOrders();
                setActiveTab('myOrders');
            } else {
                alert(data.error);
            }
        })
        .finally(() => setBusyOrderId(null));
    };

    const deliverOrder = (id, method, customerId = null) => {
        if (busyOrderId === id) return;
        setBusyOrderId(id);
        const ord = myOrders.find(o => o.id === id);
        const netAmt = ord ? Math.max(0, (parseFloat(ord.totalAmount) || 0) - (parseFloat(ord.discount) || 0)) : 0;
        authFetch(`/api/courier/orders/${id}/deliver`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ paymentMethod: method, ...(customerId ? { customerId } : {}) })
        })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                triggerSuccessFeedback({
                    title: 'Sipariş Teslim Edildi!',
                    subtitle: method === 'cash' ? '💵 Nakit Tahsilat' : (method === 'veresiye' ? '📒 Veresiye Defterine İşlendi' : '💳 POS Tahsilat'),
                    amount: ord ? `${Number(netAmt.toFixed(2))} TL` : '',
                    sound: method === 'veresiye' ? 'order' : 'cash'
                });
                fetchOrders();
                fetchFinances();
            } else {
                alert(data.error);
            }
        })
        .finally(() => setBusyOrderId(null));
    };

    const handleCourierVeresiye = (order) => {
        if (order.CustomerId) {
            deliverOrder(order.id, 'veresiye', order.CustomerId);
            return;
        }
        setVeresiyeSearch('');
        setVeresiyeOrder(order);
        authFetch('/api/customers?limit=500')
            .then(res => res.json())
            .then(data => setVeresiyeCustomers(Array.isArray(data) ? data : (data?.customers || [])))
            .catch(() => setVeresiyeCustomers([]));
    };

    const handleSplitPaymentConfirm = (paymentData) => {
        setShowSplitModal(false);
        authFetch(`/api/orders/${selectedOrderForSplit.id}/pay`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(paymentData.paymentMethod === 'split' ? { ...paymentData } : { paymentMethod: paymentData })
        })
        .then(res => res.json())
        .then(data => {
            if (data.error) {
                alert(data.error);
            } else {
                triggerSuccessFeedback({
                    title: 'Parçalı Tahsilat Alındı!',
                    subtitle: '🛵 Paket Sipariş'
                });
                fetchOrders();
                fetchFinances();
            }
        });
    };

    const addExpense = () => {
        setExpenseAmount('');
        setExpenseDesc('Benzin');
        setShowExpenseModal(true);
    };

    const submitExpense = (e) => {
        if (e) e.preventDefault();
        const numAmount = parseFloat(expenseAmount);
        if (!numAmount || isNaN(numAmount) || numAmount <= 0) {
            alert('Lütfen geçerli bir harcama tutarı giriniz.');
            return;
        }
        if (!expenseDesc.trim()) {
            alert('Lütfen harcama açıklaması seçin veya yazın.');
            return;
        }
        setExpenseSubmitting(true);
        authFetch('/api/courier/expenses', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ amount: numAmount, description: expenseDesc.trim() })
        })
        .then(res => res.json())
        .then(data => {
            if (data.error) {
                alert(data.error);
            } else {
                setShowExpenseModal(false);
                triggerSuccessFeedback({
                    title: 'Harcama Eklendi!',
                    subtitle: `⛽ ${expenseDesc.trim()}`,
                    amount: `${numAmount} TL`,
                    sound: 'order'
                });
                setExpenseAmount('');
                fetchFinances();
            }
        })
        .finally(() => setExpenseSubmitting(false));
    };

    const renderOrderCard = (order, isPool) => {
        const isLate = new Date() - new Date(order.createdAt) > 30 * 60 * 1000;
        const discountAmt = parseFloat(order.discount) || 0;
        const netAmount = Math.max(0, (parseFloat(order.totalAmount) || 0) - discountAmt);
        const isBusy = busyOrderId === order.id;
        
        return (
            <div key={order.id} style={{
                background: 'var(--bg-surface)', padding: '15px', borderRadius: '12px',
                marginBottom: '15px', border: isLate ? '2px solid var(--danger-color)' : '1px solid var(--border-color)',
                boxShadow: '0 4px 6px rgba(0,0,0,0.1)'
            }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                    <div style={{ fontWeight: 'bold', fontSize: '1.2rem', color: isLate ? 'var(--danger-color)' : 'var(--text-primary)' }}>
                        {isLate && <span className="material-symbols-outlined" style={{ verticalAlign: 'middle', marginRight: '5px' }}>warning</span>}
                        Sipariş #{order.id}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 'bold', color: 'var(--accent-color)', fontSize: '1.2rem' }}>
                            {Number(netAmount.toFixed(2))} TL
                        </div>
                        {discountAmt > 0 && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--success-color)' }}>
                                İndirim: -{Number(discountAmt.toFixed(2))} TL
                            </div>
                        )}
                    </div>
                </div>

                <div style={{ color: 'var(--text-muted)', marginBottom: '10px' }}>
                    📅 {new Date(order.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                    <span style={{ marginLeft: '10px', padding: '3px 8px', borderRadius: '4px', background: order.status === 'ready' ? 'var(--success-color)' : 'var(--warning-color)', color: 'white', fontSize: '0.8rem' }}>
                        {order.status === 'ready' ? 'Hazır' : (order.status === 'pending' ? 'Hazırlanıyor' : (order.status === 'on_the_way' ? 'Yolda' : 'Teslim Edildi'))}
                    </span>
                </div>

                <div style={{ padding: '10px', background: 'var(--bg-primary)', borderRadius: '8px', marginBottom: '10px' }}>
                    <div style={{ fontWeight: 'bold', marginBottom: '5px' }}>👤 Müşteri:</div>
                    <div style={{ marginBottom: '5px' }}>{order.Customer ? order.Customer.name : (order.customerAddress || 'İsimsiz')}</div>
                    
                    {order.Customer && order.Customer.phone && (
                        <a href={`tel:${order.Customer.phone}`} style={{
                            display: 'inline-block', padding: '8px 12px', background: 'var(--success-color)',
                            color: 'white', borderRadius: '6px', textDecoration: 'none', marginBottom: '10px', marginRight: '10px'
                        }}>
                            📞 Ara ({order.Customer.phone})
                        </a>
                    )}

                    {(order.customerAddress || (order.Customer && order.Customer.address)) && (
                        <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.customerAddress || order.Customer.address)}`} target="_blank" rel="noreferrer" style={{
                            display: 'inline-block', padding: '8px 12px', background: 'var(--info-color)',
                            color: 'white', borderRadius: '6px', textDecoration: 'none', marginBottom: '10px'
                        }}>
                            🗺️ Haritada Aç
                        </a>
                    )}
                    
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: '5px' }}>
                        📍 {order.customerAddress || (order.Customer && order.Customer.address) || 'Adres Yok'}
                    </div>
                </div>

                {/* Sipariş İçeriği */}
                {order.OrderItems && order.OrderItems.length > 0 && (
                    <div style={{ padding: '10px', background: 'var(--bg-primary)', borderRadius: '8px', marginBottom: '10px' }}>
                        <div style={{ fontWeight: 'bold', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                            🍽️ Sipariş İçeriği:
                        </div>
                        {order.OrderItems.map((item, idx) => (
                            <div key={idx} style={{ 
                                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                padding: '4px 0', borderBottom: idx < order.OrderItems.length - 1 ? '1px solid var(--border-color)' : 'none',
                                fontSize: '0.9rem'
                            }}>
                                <span>
                                    {item.quantity}x {item.Product ? item.Product.name : (item.productName || 'Ürün')}
                                    {item.notes && <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginLeft: '5px' }}>({item.notes})</span>}
                                </span>
                                <span style={{ fontWeight: '600', color: 'var(--accent-color)' }}>
                                    {(item.price * item.quantity).toFixed(2)} TL
                                </span>
                            </div>
                        ))}
                    </div>
                )}

                {isPool ? (
                    <button disabled={isBusy} onClick={() => takeOrder(order.id)} style={{
                        width: '100%', padding: '12px', background: 'var(--accent-color)', color: 'black',
                        border: 'none', borderRadius: '8px', fontWeight: 'bold', fontSize: '1.1rem',
                        cursor: isBusy ? 'not-allowed' : 'pointer', opacity: isBusy ? 0.6 : 1
                    }}>
                        {isBusy ? '⏳ İşleniyor...' : '🛵 Teslimata Çık'}
                    </button>
                ) : (
                    order.status === 'on_the_way' && (
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                            <button disabled={isBusy} onClick={() => deliverOrder(order.id, 'cash')} style={{
                                padding: '12px', background: 'var(--success-color)', color: 'white',
                                border: 'none', borderRadius: '8px', fontWeight: 'bold',
                                cursor: isBusy ? 'not-allowed' : 'pointer', opacity: isBusy ? 0.6 : 1
                            }}>
                                💵 Nakit Tahsil
                            </button>
                            <button disabled={isBusy} onClick={() => deliverOrder(order.id, 'pos')} style={{
                                padding: '12px', background: 'var(--info-color)', color: 'white',
                                border: 'none', borderRadius: '8px', fontWeight: 'bold',
                                cursor: isBusy ? 'not-allowed' : 'pointer', opacity: isBusy ? 0.6 : 1
                            }}>
                                💳 Kredi Kartı
                            </button>
                            <button disabled={isBusy} onClick={() => { setSelectedOrderForSplit(order); setShowSplitModal(true); }} style={{
                                padding: '12px', background: 'var(--warning-color)', color: 'white',
                                border: 'none', borderRadius: '8px', fontWeight: 'bold',
                                cursor: isBusy ? 'not-allowed' : 'pointer', opacity: isBusy ? 0.6 : 1
                            }}>
                                ✂️ Parçalı Ödeme
                            </button>
                            <button disabled={isBusy} onClick={() => handleCourierVeresiye(order)} style={{
                                padding: '12px', background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: 'white',
                                border: 'none', borderRadius: '8px', fontWeight: 'bold',
                                cursor: isBusy ? 'not-allowed' : 'pointer', opacity: isBusy ? 0.6 : 1
                            }}>
                                📒 {order.Customer ? `Veresiye (${order.Customer.name})` : 'Veresiye'}
                            </button>
                        </div>
                    )
                )}
            </div>
        );
    };

    return (
        <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)', paddingBottom: '70px' }}>
            {/* Bildirim Sesi */}
            <audio ref={audioRef} src="/notification.mp3" preload="auto"></audio>

            {/* Üst Bar */}
            <div style={{ background: 'var(--bg-card)', padding: '15px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, zIndex: 100, boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}>
                <h2 style={{ margin: 0, fontSize: '1.3rem' }}>Kurye: {user?.username}</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                        onClick={() => navigate('/waiter')}
                        style={{
                            background: 'rgba(242, 202, 80, 0.16)',
                            border: '1px solid rgba(242, 202, 80, 0.35)',
                            color: '#f2ca50',
                            padding: '6px 12px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontWeight: 600
                        }}
                    >
                        🍽️ Garson
                    </button>
                    <button onClick={logout} style={{ background: 'transparent', border: '1px solid var(--danger-color)', color: 'var(--danger-color)', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer' }}>Çıkış</button>
                </div>
            </div>

            {/* Sekmeler */}
            <div style={{ display: 'flex', padding: '10px', gap: '10px', background: 'var(--bg-surface)' }}>
                <button onClick={() => setActiveTab('pool')} style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: activeTab === 'pool' ? 'var(--accent-color)' : 'var(--bg-card)', color: activeTab === 'pool' ? 'black' : 'var(--text-muted)', fontWeight: 'bold' }}>
                    Sipariş Havuzu
                </button>
                <button onClick={() => setActiveTab('myOrders')} style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: activeTab === 'myOrders' ? 'var(--accent-color)' : 'var(--bg-card)', color: activeTab === 'myOrders' ? 'black' : 'var(--text-muted)', fontWeight: 'bold' }}>
                    Üzerimdekiler
                </button>
                <button onClick={() => setActiveTab('finances')} style={{ flex: 1, padding: '10px', borderRadius: '8px', border: 'none', background: activeTab === 'finances' ? 'var(--accent-color)' : 'var(--bg-card)', color: activeTab === 'finances' ? 'black' : 'var(--text-muted)', fontWeight: 'bold' }}>
                    Kasam
                </button>
            </div>

            {/* İçerik */}
            <div style={{ padding: '15px' }}>
                {activeTab === 'pool' && (
                    <div>
                        {poolOrders.length === 0 ? (
                            <p style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '20px' }}>Bekleyen paket servis siparişi yok.</p>
                        ) : (
                            poolOrders.map(o => renderOrderCard(o, true))
                        )}
                    </div>
                )}

                {activeTab === 'myOrders' && (
                    <div>
                        {myOrders.length === 0 ? (
                            <p style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '20px' }}>Üzerinizde aktif teslimat bulunmuyor.</p>
                        ) : (
                            myOrders.map(o => renderOrderCard(o, false))
                        )}
                    </div>
                )}

                {activeTab === 'finances' && finances && (
                    <div style={{ background: 'var(--bg-card)', padding: '20px', borderRadius: '12px', boxShadow: '0 4px 10px rgba(0,0,0,0.1)' }}>
                        <h3 style={{ marginTop: 0, borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>Günlük Kasa Özeti</h3>
                        
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '20px' }}>
                            <div style={{ background: 'var(--bg-surface)', padding: '15px', borderRadius: '8px', textAlign: 'center' }}>
                                <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Kasadan Alınan (Bozukluk)</div>
                                <div style={{ fontSize: '1.4rem', fontWeight: 'bold', color: 'var(--info-color)' }}>{finances.totalCashIn} TL</div>
                            </div>
                            <div style={{ background: 'var(--bg-surface)', padding: '15px', borderRadius: '8px', textAlign: 'center' }}>
                                <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Toplanan Nakit</div>
                                <div style={{ fontSize: '1.4rem', fontWeight: 'bold', color: 'var(--success-color)' }}>{finances.totalCollected} TL</div>
                            </div>
                            <div style={{ background: 'var(--bg-surface)', padding: '15px', borderRadius: '8px', textAlign: 'center' }}>
                                <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Toplanan POS</div>
                                <div style={{ fontSize: '1.4rem', fontWeight: 'bold', color: 'var(--primary-color, #3b82f6)' }}>{finances.totalCollectedPos || 0} TL</div>
                            </div>
                            <div style={{ background: 'var(--bg-surface)', padding: '15px', borderRadius: '8px', textAlign: 'center' }}>
                                <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Harcamalar</div>
                                <div style={{ fontSize: '1.4rem', fontWeight: 'bold', color: 'var(--danger-color)' }}>{finances.totalExpense} TL</div>
                            </div>
                            <div style={{ gridColumn: '1 / -1', background: 'var(--bg-surface)', padding: '15px', borderRadius: '8px', textAlign: 'center', border: '2px solid var(--accent-color)' }}>
                                <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>GÜN SONU KASAYA VERİLECEK NAKİT (Net)</div>
                                <div style={{ fontSize: '1.4rem', fontWeight: 'bold', color: 'var(--accent-color)' }}>{finances.currentBalance} TL</div>
                            </div>
                        </div>

                        <button onClick={addExpense} style={{
                            width: '100%', padding: '15px', background: 'transparent', border: '1px dashed var(--danger-color)',
                            color: 'var(--danger-color)', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer'
                        }}>
                            + Harcama Gir (Örn: Benzin)
                        </button>
                        
                        <div style={{ marginTop: '20px' }}>
                            <h4 style={{ marginBottom: '10px' }}>Harcama Geçmişi</h4>
                            {finances.transactions.filter(t => t.type === 'expense').length === 0 ? (
                                <div style={{ color: 'var(--text-muted)' }}>Harcama kaydı yok.</div>
                            ) : (
                                finances.transactions.filter(t => t.type === 'expense').map(t => (
                                    <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px', borderBottom: '1px solid var(--border-color)' }}>
                                        <span>{t.description}</span>
                                        <span style={{ color: 'var(--danger-color)', fontWeight: 'bold' }}>-{t.amount} TL</span>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                )}
            </div>

            {showSplitModal && selectedOrderForSplit && (
                <SplitPaymentModal
                    isOpen={showSplitModal}
                    onClose={() => setShowSplitModal(false)}
                    totalAmount={Math.max(0, (parseFloat(selectedOrderForSplit.totalAmount) || 0) - (parseFloat(selectedOrderForSplit.discount) || 0))}
                    orderItems={selectedOrderForSplit.OrderItems || []}
                    orderId={selectedOrderForSplit.id}
                    onPaymentSuccess={() => {
                        setShowSplitModal(false);
                        fetchOrders();
                        fetchFinances();
                    }}
                    onConfirm={handleSplitPaymentConfirm}
                />
            )}

            {/* HARCAMA GİRİŞ MODALI (SANAL NUMPAD) */}
            {showExpenseModal && (
                <div
                    onClick={() => setShowExpenseModal(false)}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 3000,
                        background: 'rgba(0,0,0,0.8)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        padding: '12px'
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: 'var(--bg-card)',
                            borderRadius: '16px',
                            padding: '20px',
                            width: '100%',
                            maxWidth: '420px',
                            maxHeight: '92vh',
                            overflowY: 'auto',
                            border: '1px solid var(--border-color)',
                            boxShadow: '0 12px 32px rgba(0,0,0,0.5)'
                        }}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                            <h3 style={{ margin: 0, fontSize: '1.2rem' }}>💸 Harcama Gir</h3>
                            <button
                                type="button"
                                onClick={() => setShowExpenseModal(false)}
                                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer' }}
                            >&times;</button>
                        </div>

                        {/* Tutar Göstergesi (Normal Klavye Açılmaz) */}
                        <div style={{ marginBottom: '10px' }}>
                            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '4px' }}>Harcama Tutarı (TL)</label>
                            <div style={{ position: 'relative' }}>
                                <input
                                    type="text"
                                    inputMode="none"
                                    readOnly
                                    value={expenseAmount}
                                    placeholder="0"
                                    style={{
                                        width: '100%', padding: '12px 44px 12px 16px', fontSize: '1.8rem', fontWeight: 'bold',
                                        textAlign: 'center', borderRadius: '10px', border: '2px solid var(--accent-color)',
                                        background: 'var(--bg-primary)', color: 'var(--accent-color)'
                                    }}
                                />
                                {expenseAmount && (
                                    <button
                                        type="button"
                                        onClick={() => setExpenseAmount('')}
                                        style={{
                                            position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)',
                                            background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: 'none',
                                            borderRadius: '6px', padding: '4px 8px', fontWeight: 'bold', cursor: 'pointer'
                                        }}
                                    >C</button>
                                )}
                            </div>
                        </div>

                        {/* Hızlı Tutar Ekleme */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginBottom: '10px' }}>
                            {[50, 100, 200, 500].map(val => (
                                <button
                                    key={val}
                                    type="button"
                                    onClick={() => setExpenseAmount(String((parseFloat(expenseAmount) || 0) + val))}
                                    style={{
                                        padding: '8px 4px', borderRadius: '8px', border: '1px solid var(--border-color)',
                                        background: 'var(--bg-surface)', color: 'var(--accent-color)', fontWeight: 'bold', cursor: 'pointer'
                                    }}
                                >
                                    +{val} TL
                                </button>
                            ))}
                        </div>

                        {/* Sanal Numpad */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '14px' }}>
                            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map(k => (
                                <button
                                    key={k}
                                    type="button"
                                    onClick={() => {
                                        if (k === '⌫') {
                                            setExpenseAmount(prev => String(prev || '').slice(0, -1));
                                        } else if (k === '.') {
                                            setExpenseAmount(prev => {
                                                const cur = String(prev || '');
                                                return cur.includes('.') ? cur : (cur ? cur + '.' : '0.');
                                            });
                                        } else {
                                            setExpenseAmount(prev => {
                                                const cur = String(prev || '');
                                                return cur === '0' ? k : cur + k;
                                            });
                                        }
                                    }}
                                    style={{
                                        height: '50px', borderRadius: '10px', fontSize: '1.35rem', fontWeight: 'bold',
                                        border: '1px solid var(--border-color)', background: 'var(--bg-surface)',
                                        color: 'var(--text-primary)', cursor: 'pointer'
                                    }}
                                >
                                    {k}
                                </button>
                            ))}
                        </div>

                        {/* Hızlı Açıklama Seçenekleri */}
                        <div style={{ marginBottom: '12px' }}>
                            <label style={{ display: 'block', fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '6px' }}>Harcama Kategorisi / Açıklama</label>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                                {['Benzin', 'Yemek', 'Motor Bakım', 'Otopark', 'Poşet / Malzeme'].map(cat => (
                                    <button
                                        key={cat}
                                        type="button"
                                        onClick={() => setExpenseDesc(cat)}
                                        style={{
                                            padding: '6px 12px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 'bold', cursor: 'pointer',
                                            border: expenseDesc === cat ? '2px solid var(--accent-color)' : '1px solid var(--border-color)',
                                            background: expenseDesc === cat ? 'var(--accent-color)' : 'var(--bg-surface)',
                                            color: expenseDesc === cat ? '#000' : 'var(--text-primary)'
                                        }}
                                    >
                                        {cat}
                                    </button>
                                ))}
                            </div>
                            <input
                                type="text"
                                value={expenseDesc}
                                onChange={(e) => setExpenseDesc(e.target.value)}
                                placeholder="Açıklama (Örn: Benzin)"
                                style={{
                                    width: '100%', padding: '10px 12px', borderRadius: '8px',
                                    border: '1px solid var(--border-color)', background: 'var(--bg-primary)',
                                    color: 'var(--text-primary)', fontSize: '0.95rem'
                                }}
                            />
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                            <button
                                type="button"
                                onClick={() => setShowExpenseModal(false)}
                                style={{
                                    padding: '12px', borderRadius: '8px', border: '1px solid var(--border-color)',
                                    background: 'var(--bg-surface)', color: 'var(--text-primary)', fontWeight: 'bold', cursor: 'pointer'
                                }}
                            >
                                İptal
                            </button>
                            <button
                                type="button"
                                disabled={expenseSubmitting}
                                onClick={submitExpense}
                                style={{
                                    padding: '12px', borderRadius: '8px', border: 'none',
                                    background: 'var(--danger-color)', color: '#fff', fontWeight: 'bold', cursor: 'pointer'
                                }}
                            >
                                {expenseSubmitting ? 'Kaydediliyor...' : '💾 Harcamayı Kaydet'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Kurye Veresiye Müşteri Seçim Modalı */}
            {veresiyeOrder && (
                <div
                    onClick={() => setVeresiyeOrder(null)}
                    style={{
                        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.78)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2500, padding: '16px'
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: 'var(--bg-card)', borderRadius: '14px', padding: '18px',
                            width: '100%', maxWidth: '420px', border: '1px solid var(--border-color)'
                        }}
                    >
                        <h3 style={{ margin: '0 0 12px 0' }}>📒 Veresiye Müşterisi Seç</h3>
                        <input
                            type="text"
                            value={veresiyeSearch}
                            onChange={(e) => setVeresiyeSearch(e.target.value)}
                            placeholder="İsim veya telefon ara..."
                            style={{
                                width: '100%', padding: '10px', borderRadius: '8px', marginBottom: '10px',
                                border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'var(--text-primary)'
                            }}
                        />
                        <div style={{ maxHeight: '260px', overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: '8px', marginBottom: '12px' }}>
                            {veresiyeCustomers
                                .filter(c => !veresiyeSearch.trim() || `${c.name || ''} ${c.phone || ''}`.toLocaleLowerCase('tr-TR').includes(veresiyeSearch.trim().toLocaleLowerCase('tr-TR')))
                                .map(c => (
                                    <div
                                        key={c.id}
                                        onClick={() => {
                                            const ordId = veresiyeOrder.id;
                                            setVeresiyeOrder(null);
                                            deliverOrder(ordId, 'veresiye', c.id);
                                        }}
                                        style={{
                                            padding: '10px 12px', cursor: 'pointer', borderBottom: '1px solid var(--border-color)',
                                            display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                                        }}
                                    >
                                        <span>{c.name} {c.phone ? `(${c.phone})` : ''}</span>
                                        <span style={{ fontWeight: 'bold', color: 'var(--accent-color)' }}>{Number(c.balance || 0).toFixed(2)} TL</span>
                                    </div>
                                ))}
                        </div>
                        <button
                            type="button"
                            onClick={() => setVeresiyeOrder(null)}
                            style={{
                                width: '100%', padding: '10px', borderRadius: '8px',
                                border: '1px solid var(--border-color)', background: 'transparent',
                                color: 'var(--text-primary)', fontWeight: 'bold', cursor: 'pointer'
                            }}
                        >
                            İptal
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
