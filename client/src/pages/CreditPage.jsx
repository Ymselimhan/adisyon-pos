import React, { useState, useEffect } from 'react';
import DashboardHeader from '../components/DashboardHeader';
import ConfirmationModal from '../components/ConfirmationModal';
import { authFetch } from '../utils/authFetch';
import { triggerSuccessFeedback } from '../utils/successFeedback';
import { useLanguage } from '../contexts/LanguageContext';

export default function CreditPage() {
    const { t } = useLanguage();
    const [customers, setCustomers] = useState([]);
    const [selectedCustomer, setSelectedCustomer] = useState(null);
    const [amount, setAmount] = useState('');
    const [description, setDescription] = useState('');
    const [paymentMethod, setPaymentMethod] = useState('cash');
    const [transactionType, setTransactionType] = useState('payment');
    const [notification, setNotification] = useState(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    
    // Pagination States
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    
    // Customer Details Pagination States
    const [transactions, setTransactions] = useState([]);
    const [transactionsPage, setTransactionsPage] = useState(1);
    const [transactionsTotalPages, setTransactionsTotalPages] = useState(1);
    
    const [orders, setOrders] = useState([]);
    const [ordersPage, setOrdersPage] = useState(1);
    const [ordersTotalPages, setOrdersTotalPages] = useState(1);

    // Add Customer States
    const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
    const [newCustomerName, setNewCustomerName] = useState('');
    const [newCustomerPhone, setNewCustomerPhone] = useState('');

    // Edit Customer States
    const [showEditCustomerModal, setShowEditCustomerModal] = useState(false);
    const [editForm, setEditForm] = useState({ name: '', phone: '', note: '' });

    const showNotification = (message) => {
        setNotification(message);
        setTimeout(() => setNotification(null), 3000);
    };

    const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

    const fetchCustomers = (page = 1, search = searchTerm) => {
        const query = `?page=${page}&limit=50${search ? `&search=${encodeURIComponent(search)}` : ''}`;
        authFetch(`/api/customers${query}`)
            .then(res => res.json())
            .then(data => {
                if (data && data.customers) {
                    setCustomers(data.customers);
                    setTotalPages(data.totalPages);
                    setCurrentPage(data.currentPage);
                } else {
                    setCustomers(Array.isArray(data) ? data : []);
                }
            });
    };

    const fetchCustomerTransactions = (customerId, page = 1) => {
        authFetch(`/api/customers/${customerId}/transactions?page=${page}&limit=10`)
            .then(res => res.json())
            .then(data => {
                if (page === 1) {
                    setTransactions(data.transactions || []);
                } else {
                    setTransactions(prev => [...prev, ...(data.transactions || [])]);
                }
                setTransactionsPage(data.currentPage);
                setTransactionsTotalPages(data.totalPages);
            });
    };

    const fetchCustomerOrders = (customerId, page = 1) => {
        authFetch(`/api/customers/${customerId}/orders?page=${page}&limit=5`)
            .then(res => res.json())
            .then(data => {
                if (page === 1) {
                    setOrders(data.orders || []);
                } else {
                    setOrders(prev => [...prev, ...(data.orders || [])]);
                }
                setOrdersPage(data.currentPage);
                setOrdersTotalPages(data.totalPages);
            });
    };

    const handleCustomerClick = (id) => {
        authFetch(`/api/customers/${id}`)
            .then(res => res.json())
            .then(data => {
                setSelectedCustomer(data);
                fetchCustomerTransactions(id, 1);
                fetchCustomerOrders(id, 1);
            });
    };

    const handleAddCustomer = () => {
        if (!newCustomerName || !newCustomerName.trim()) {
            alert(t('enterName'));
            return;
        }
        authFetch('/api/customers', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: newCustomerName.trim(), phone: newCustomerPhone })
        })
            .then(res => res.json())
            .then(() => {
                setNewCustomerName('');
                setNewCustomerPhone('');
                setShowAddCustomerModal(false);
                fetchCustomers();
                showNotification(t('customerAdded'));
            });
    };

    const handleEditClick = (customer) => {
        setEditForm({
            name: customer.name,
            phone: customer.phone || '',
            note: customer.note || ''
        });
        setShowEditCustomerModal(true);
    };

    const handleUpdateCustomer = () => {
        if (!editForm.name) {
            alert(t('enterName'));
            return;
        }
        authFetch(`/api/customers/${selectedCustomer.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(editForm)
        })
            .then(res => res.json())
            .then(data => {
                if (data.error) {
                    alert(t('error') + ': ' + data.error);
                } else {
                    setShowEditCustomerModal(false);
                    showNotification(t('customerUpdated'));
                    handleCustomerClick(selectedCustomer.id);
                    fetchCustomers();
                }
            });
    };

    const handlePayment = (e) => {
        e.preventDefault();
        if (!selectedCustomer || isSubmitting) return;
        setIsSubmitting(true);

        let defaultDesc = '';
        if (transactionType === 'payment') {
            defaultDesc = paymentMethod === 'pos' ? t('posCollection') : t('cashCollection');
        } else {
            defaultDesc = t('manualDebtAddition');
        }

        authFetch('/api/transactions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                customerId: selectedCustomer.id,
                type: transactionType,
                amount: parseFloat(amount),
                description: description || defaultDesc,
                paymentMethod: transactionType === 'payment' ? paymentMethod : null
            })
        })
            .then(res => res.json())
            .then((data) => {
                if (data?.error) {
                    alert(t('error') + ': ' + data.error);
                    return;
                }
                triggerSuccessFeedback({
                    title: transactionType === 'payment' ? 'Tahsilat Alındı!' : 'Borç Kaydedildi!',
                    subtitle: `📒 ${selectedCustomer.name} (${transactionType === 'payment' ? (paymentMethod === 'pos' ? 'Kart' : 'Nakit') : 'Veresiye'})`,
                    amount: `${amount} TL`,
                    sound: transactionType === 'payment' ? 'cash' : 'order'
                });
                showNotification(transactionType === 'payment' ? t('paymentAddedSuccess') : t('debtAddedSuccess'));
                setAmount('');
                setDescription('');
                setPaymentMethod('cash');
                handleCustomerClick(selectedCustomer.id);
                fetchCustomers();
            })
            .catch(err => {
                alert(t('error') + ': ' + (err?.message || 'İşlem başarısız'));
            })
            .finally(() => {
                setIsSubmitting(false);
            });
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            fetchCustomers(1, searchTerm);
        }, 300);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 768);
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    return (
        <div className="safe-area-page" style={{ padding: isMobile ? '1rem' : '2rem', height: '100vh', display: 'flex', flexDirection: 'column' }}>
            {notification && (
                <div style={{
                    position: 'fixed',
                    top: '20px',
                    right: '20px',
                    background: 'var(--success-color)',
                    color: 'white',
                    padding: '15px 25px',
                    borderRadius: '8px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                    zIndex: 2000,
                    fontWeight: 'bold',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px'
                }}>
                    ✅ {notification}
                </div>
            )}
            <DashboardHeader title={`📒 ${t('creditBook')}`}>
                <button
                    onClick={() => window.location.href = '/cashier'}
                    style={{
                        padding: '10px 20px',
                        background: 'var(--bg-card)',
                        color: 'var(--text-primary)',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        border: '1px solid var(--border-color)',
                        fontWeight: 'bold',
                        marginRight: '10px'
                    }}>
                    {t('returnToCashier')}
                </button>
                <button
                    onClick={() => setShowAddCustomerModal(true)}
                    style={{
                        padding: '10px 20px',
                        background: 'var(--success-color)',
                        color: 'white',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        border: 'none',
                        fontWeight: 'bold'
                    }}>
                    ➕ {t('newCustomer')}
                </button>
            </DashboardHeader>

            <div style={{
                display: isMobile ? 'block' : 'grid',
                gridTemplateColumns: '1fr 2fr',
                gap: '2rem',
                flex: 1,
                overflow: 'hidden'
            }}>

                {/* SOL: Müşteri Listesi */}
                <div style={{
                    background: 'var(--bg-card)',
                    borderRadius: '8px',
                    overflow: 'hidden',
                    display: isMobile && selectedCustomer ? 'none' : 'flex',
                    flexDirection: 'column',
                    height: isMobile ? '100%' : 'auto'
                }}>
                    <h3 style={{ padding: '1rem', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', margin: 0 }}>{t('customers')}</h3>
                    <div style={{ padding: '0.5rem 1rem', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-card)' }}>
                        <input
                            type="text"
                            placeholder={t('searchCustomer')}
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            style={{
                                width: '100%',
                                padding: '8px',
                                borderRadius: '4px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--bg-input)',
                                color: 'var(--text-main)'
                            }}
                        />
                    </div>
                    <div style={{ overflowY: 'auto', flex: 1 }}>
                        {customers.map(c => (
                            <div
                                key={c.id}
                                onClick={() => handleCustomerClick(c.id)}
                                style={{
                                    padding: '1rem',
                                    borderBottom: '1px solid var(--border-color)',
                                    cursor: 'pointer',
                                    background: selectedCustomer?.id === c.id ? 'rgba(255,255,255,0.05)' : 'transparent',
                                    display: 'flex', justifyContent: 'space-between'
                                }}>
                                <span>{c.name}</span>
                                <span style={{ color: c.balance > 0 ? 'var(--danger-color)' : 'var(--success-color)', fontWeight: 'bold' }}>
                                    {c.balance.toFixed(2)} TL
                                </span>
                            </div>
                        ))}
                    </div>
                    {/* Pagination Controls */}
                    {totalPages > 1 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', borderTop: '1px solid var(--border-color)', background: 'var(--bg-secondary)' }}>
                            <button 
                                onClick={() => fetchCustomers(currentPage - 1)} 
                                disabled={currentPage === 1}
                                className="app-btn app-btn-secondary" style={{ padding: '5px 10px' }}
                            >
                                {t('prev')}
                            </button>
                            <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                                {t('page')} {currentPage} / {totalPages}
                            </span>
                            <button 
                                onClick={() => fetchCustomers(currentPage + 1)} 
                                disabled={currentPage === totalPages}
                                className="app-btn app-btn-secondary" style={{ padding: '5px 10px' }}
                            >
                                {t('next')}
                            </button>
                        </div>
                    )}
                </div>

                {/* SAĞ: Detay ve İşlemler */}
                <div style={{
                    background: 'var(--bg-card)',
                    borderRadius: '8px',
                    padding: '2rem',
                    overflowY: 'auto',
                    display: isMobile && !selectedCustomer ? 'none' : 'block',
                    height: isMobile ? '100%' : 'auto'
                }}>
                    {selectedCustomer ? (
                        <>
                            {isMobile && (
                                <button
                                    onClick={() => setSelectedCustomer(null)}
                                    style={{
                                        marginBottom: '1rem',
                                        background: 'transparent',
                                        border: 'none',
                                        color: 'var(--accent-color)',
                                        cursor: 'pointer',
                                        fontSize: '1rem',
                                        display: 'flex', alignItems: 'center', gap: '5px'
                                    }}>
                                    ⬅️ {t('backToList')}
                                </button>
                            )}

                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2rem', flexDirection: isMobile ? 'column' : 'row', gap: isMobile ? '1rem' : '0', alignItems: isMobile ? 'flex-start' : 'center' }}>
                                <div>
                                    <h2 style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>{selectedCustomer.name}</h2>
                                    <div style={{ color: 'var(--text-secondary)' }}>{selectedCustomer.phone}</div>
                                </div>
                                <div style={{ textAlign: isMobile ? 'left' : 'right' }}>
                                    <div style={{ fontSize: '1rem', color: 'var(--text-muted)' }}>{t('currentBalance')}</div>
                                    <div style={{ fontSize: '2.5rem', color: selectedCustomer.balance > 0 ? 'var(--danger-color)' : 'var(--success-color)' }}>
                                        {selectedCustomer.balance.toFixed(2)} TL
                                    </div>
                                    <div style={{ display: 'flex', gap: '10px', justifyContent: isMobile ? 'flex-start' : 'flex-end' }}>
                                        <button
                                            onClick={() => handleEditClick(selectedCustomer)}
                                            style={{
                                                marginTop: '10px',
                                                padding: '8px 16px',
                                                background: 'var(--accent-color)',
                                                border: 'none',
                                                color: 'black',
                                                borderRadius: '4px',
                                                cursor: 'pointer',
                                                fontSize: '0.9rem',
                                                fontWeight: 'bold'
                                            }}
                                        >
                                            {t('edit')}
                                        </button>
                                        <button
                                            onClick={() => setIsDeleteModalOpen(true)}
                                            style={{
                                                marginTop: '10px',
                                                padding: '8px 16px',
                                                background: 'transparent',
                                                border: '1px solid var(--danger-color)',
                                                color: 'var(--danger-color)',
                                                borderRadius: '4px',
                                                cursor: 'pointer',
                                                fontSize: '0.9rem'
                                            }}
                                        >
                                            🗑️ {t('deleteCustomer')}
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* İşlem Formu */}
                            <form onSubmit={handlePayment} style={{
                                background: 'var(--bg-secondary)',
                                padding: '1.5rem',
                                borderRadius: '8px',
                                marginBottom: '2rem',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '1rem'
                            }}>
                                <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center', marginBottom: '1rem' }}>
                                    <button
                                        type="button"
                                        onClick={() => setTransactionType('payment')}
                                        style={{
                                            flex: 1,
                                            padding: '10px',
                                            borderRadius: '4px',
                                            border: '1px solid var(--border-color)',
                                            background: transactionType === 'payment' ? 'var(--success-color)' : 'var(--bg-primary)',
                                            color: transactionType === 'payment' ? 'white' : 'var(--text-primary)',
                                            cursor: 'pointer',
                                            fontWeight: 'bold',
                                            transition: 'all 0.2s'
                                        }}>
                                        {t('paymentCollection')}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTransactionType('debt')}
                                        style={{
                                            flex: 1,
                                            padding: '10px',
                                            borderRadius: '4px',
                                            border: '1px solid var(--border-color)',
                                            background: transactionType === 'debt' ? 'var(--danger-color)' : 'var(--bg-primary)',
                                            color: transactionType === 'debt' ? 'white' : 'var(--text-primary)',
                                            cursor: 'pointer',
                                            fontWeight: 'bold',
                                            transition: 'all 0.2s'
                                        }}>
                                        {t('addDebtManual')}
                                    </button>
                                </div>
                                {transactionType === 'payment' && (
                                    <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center', marginBottom: '0.5rem' }}>
                                        <button
                                            type="button"
                                            onClick={() => setPaymentMethod('cash')}
                                            style={{
                                                flex: 1,
                                                padding: '10px',
                                                borderRadius: '4px',
                                                border: '1px solid var(--border-color)',
                                                background: paymentMethod === 'cash' ? 'var(--success-color)' : 'var(--bg-primary)',
                                                color: paymentMethod === 'cash' ? 'white' : 'var(--text-primary)',
                                                cursor: 'pointer',
                                                fontWeight: 'bold',
                                                transition: 'all 0.2s'
                                            }}>
                                            💵 {t('cash')}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPaymentMethod('pos')}
                                            style={{
                                                flex: 1,
                                                padding: '10px',
                                                borderRadius: '4px',
                                                border: '1px solid var(--border-color)',
                                                background: paymentMethod === 'pos' ? 'var(--accent-color)' : 'var(--bg-primary)',
                                                color: paymentMethod === 'pos' ? 'black' : 'var(--text-primary)',
                                                cursor: 'pointer',
                                                fontWeight: 'bold',
                                                transition: 'all 0.2s'
                                            }}>
                                            💳 {t('creditCard')}
                                        </button>
                                    </div>
                                )}
                                <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '1rem', alignItems: isMobile ? 'stretch' : 'end' }}>
                                    <div style={{ flex: 1 }}>
                                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.9rem' }}>{t('amountTl')}</label>
                                        <input
                                            type="number" inputMode="decimal" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)}
                                            style={{ width: '100%', padding: '10px', borderRadius: '4px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-main)' }}
                                            min="0"
                                        />
                                    </div>
                                    <div style={{ flex: 2 }}>
                                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.9rem' }}>{t('description')}</label>
                                        <input
                                            type="text" value={description} onChange={e => setDescription(e.target.value)} placeholder={`Örn: ${transactionType === 'payment' ? (paymentMethod === 'pos' ? 'Kredi Kartı' : 'Nakit') + ' Tahsilat' : 'Manuel Borç'}`}
                                            style={{ width: '100%', padding: '10px', borderRadius: '4px', border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-main)' }}
                                        />
                                    </div>
                                    <button type="submit" disabled={isSubmitting} style={{ padding: '10px 20px', background: transactionType === 'payment' ? 'var(--success-color)' : 'var(--danger-color)', color: 'white', border: 'none', borderRadius: '4px', cursor: isSubmitting ? 'not-allowed' : 'pointer', opacity: isSubmitting ? 0.6 : 1, height: '42px' }}>
                                        {transactionType === 'payment' ? t('addPayment') : t('addDebt')}
                                    </button>
                                </div>
                            </form>

                            {/* Hesap Hareketleri */}
                            <h3 style={{ marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>{t('accountTransactions')}</h3>
                            <div style={{ overflowX: 'auto', marginBottom: '3rem' }}>
                                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '400px' }}>
                                    <thead>
                                        <tr style={{ color: 'var(--text-muted)', textAlign: 'left' }}>
                                            <th style={{ padding: '10px' }}>{t('date')}</th>
                                            <th style={{ padding: '10px' }}>{t('description')}</th>
                                            <th style={{ padding: '10px', textAlign: 'right' }}>{t('debt')}</th>
                                            <th style={{ padding: '10px', textAlign: 'right' }}>{t('payment')}</th>
                                            <th style={{ padding: '10px', textAlign: 'right' }}>{t('balance')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {(() => {
                                            let runningBal = Number(selectedCustomer?.balance) || 0;
                                            return transactions.map(t => {
                                                const rowBalance = runningBal;
                                                const amt = Number(t.amount) || 0;
                                                // Bir önceki işleme inerken bakiyeyi tersine çevir
                                                if (t.type === 'debt') {
                                                    runningBal -= amt;
                                                } else if (t.type === 'payment') {
                                                    runningBal += amt;
                                                }
                                                return (
                                                    <tr key={t.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                                                        <td style={{ padding: '10px' }}>{new Date(t.createdAt).toLocaleString('tr-TR')}</td>
                                                        <td style={{ padding: '10px' }}>{t.description}</td>
                                                        <td style={{ padding: '10px', textAlign: 'right', color: 'var(--danger-color)' }}>
                                                            {t.type === 'debt' ? `${amt.toFixed(2)} TL` : '-'}
                                                        </td>
                                                        <td style={{ padding: '10px', textAlign: 'right', color: 'var(--success-color)' }}>
                                                            {t.type === 'payment' ? `${amt.toFixed(2)} TL` : '-'}
                                                        </td>
                                                        <td style={{ padding: '10px', textAlign: 'right', fontWeight: 'bold' }}>
                                                            {rowBalance.toFixed(2)} TL
                                                        </td>
                                                    </tr>
                                                );
                                            });
                                        })()}
                                    </tbody>
                                </table>
                            </div>
                            {transactionsTotalPages > transactionsPage && (
                                <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
                                    <button 
                                        className="app-btn app-btn-secondary" 
                                        onClick={() => fetchCustomerTransactions(selectedCustomer.id, transactionsPage + 1)}
                                    >
                                        Daha Fazla İşlem Yükle
                                    </button>
                                </div>
                            )}

                            {/* Detaylı Adisyon Geçmişi */}
                            <h3 style={{ marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>🍔 {t('detailedOrderHistory')}</h3>
                            <div className="flex-col gap-md">
                                {orders && orders.length > 0 ? (
                                    orders.map(order => (
                                            <div key={order.id} className="app-card" style={{ background: 'var(--bg-secondary)', borderLeft: '4px solid var(--accent-color)' }}>
                                                <div className="flex-between mb-sm">
                                                    <span className="font-bold">{new Date(order.createdAt).toLocaleString('tr-TR')}</span>
                                                    <span className="text-accent font-bold">{order.totalAmount} TL</span>
                                                </div>
                                                <div style={{ fontSize: '0.9rem', opacity: 0.8 }}>
                                                    {order.OrderItems.map((item, idx) => (
                                                        <div key={idx} className="flex-between">
                                                            <span>{item.Product?.name || t('product')} x {item.quantity}</span>
                                                            <span>{(item.price * item.quantity).toFixed(2)} TL</span>
                                                        </div>
                                                    ))}
                                                </div>
                                                {order.discount > 0 && (
                                                    <div className="flex-between text-danger text-sm mt-xs" style={{ borderTop: '1px dashed rgba(255,255,255,0.1)', paddingTop: '4px' }}>
                                                        <span>{t('discount')}:</span>
                                                        <span>-{order.discount.toFixed(2)} TL</span>
                                                    </div>
                                                )}
                                            </div>
                                        ))
                                ) : (
                                    <p className="text-muted text-center py-md">{t('noOrderHistoryFound')}</p>
                                )}
                            </div>
                            {ordersTotalPages > ordersPage && (
                                <div style={{ textAlign: 'center', marginTop: '1rem', marginBottom: '2rem' }}>
                                    <button 
                                        className="app-btn app-btn-secondary" 
                                        onClick={() => fetchCustomerOrders(selectedCustomer.id, ordersPage + 1)}
                                    >
                                        Daha Fazla Sipariş Yükle
                                    </button>
                                </div>
                            )}
                        </>
                    ) : (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-muted)' }}>
                            <p>{t('selectCustomerToViewDetails')}</p>
                        </div>
                    )}
                </div>
            </div>

            {selectedCustomer && (
                <ConfirmationModal
                    isOpen={isDeleteModalOpen}
                    title={t('deleteCustomer')}
                    message={`${selectedCustomer.name} ${t('deleteCustomerConfirm')}`}
                    onConfirm={() => {
                        authFetch(`/api/customers/${selectedCustomer.id}`, {
                            method: 'DELETE'
                        })
                            .then(() => {
                                showNotification('Müşteri silindi.');
                                setSelectedCustomer(null);
                                fetchCustomers();
                                setIsDeleteModalOpen(false);
                            });
                    }}
                    onCancel={() => setIsDeleteModalOpen(false)}
                />
            )}

            {/* ADD CUSTOMER MODAL */}
            {showAddCustomerModal && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000
                }}>
                    <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '8px', width: '400px', maxWidth: '90%' }}>
                        <h2 style={{ marginBottom: '1.5rem', color: 'var(--text-primary)' }}>➕ {t('newCustomer')}</h2>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.5rem' }}>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>{t('customerName')}*</label>
                                <input
                                    value={newCustomerName} onChange={e => setNewCustomerName(e.target.value)}
                                    placeholder={t('name')}
                                    style={{ width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px' }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>{t('phone')}</label>
                                <input
                                    value={newCustomerPhone} onChange={e => setNewCustomerPhone(e.target.value)}
                                    placeholder="5XX XXX XX XX"
                                    style={{ width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px' }}
                                />
                            </div>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
                            <button
                                onClick={() => setShowAddCustomerModal(false)}
                                style={{ padding: '10px 20px', background: 'transparent', border: '1px solid var(--danger-color)', color: 'var(--danger-color)', cursor: 'pointer', borderRadius: '4px' }}>
                                {t('cancel')}
                            </button>
                            <button
                                onClick={handleAddCustomer}
                                style={{ padding: '10px 20px', background: 'var(--success-color)', border: 'none', color: 'white', cursor: 'pointer', borderRadius: '4px', fontWeight: 'bold' }}>
                                {t('save')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* EDIT CUSTOMER MODAL */}
            {showEditCustomerModal && (
                <div style={{
                    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                    background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 3000
                }}>
                    <div onClick={(e) => e.stopPropagation()} style={{ background: 'var(--bg-card)', padding: '2rem', borderRadius: '8px', width: '400px', maxWidth: '90%' }}>
                        <h2 style={{ marginBottom: '1.5rem', color: 'var(--text-primary)' }}>✏️ {t('editCustomer')}</h2>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.5rem' }}>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>{t('customerName')}*</label>
                                <input
                                    value={editForm.name} onChange={e => setEditForm({...editForm, name: e.target.value})}
                                    placeholder={t('name')}
                                    style={{ width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px' }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.5rem', color: 'var(--text-muted)' }}>{t('phone')}</label>
                                <input
                                    value={editForm.phone} onChange={e => setEditForm({...editForm, phone: e.target.value})}
                                    placeholder="5XX XXX XX XX"
                                    style={{ width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px' }}
                                />
                            </div>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
                            <button
                                onClick={() => setShowEditCustomerModal(false)}
                                style={{ padding: '10px 20px', background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-muted)', cursor: 'pointer', borderRadius: '4px' }}>
                                {t('cancel')}
                            </button>
                            <button
                                onClick={handleUpdateCustomer}
                                style={{ padding: '10px 20px', background: 'var(--success-color)', border: 'none', color: 'white', cursor: 'pointer', borderRadius: '4px', fontWeight: 'bold' }}>
                                {t('update')}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
