import React from 'react';
import { useSettings } from '../contexts/SettingsContext';

const Receipt = React.forwardRef(({ order, width = '80mm', table, user }, ref) => {
    const { shopName, shopLogo } = useSettings();
    if (!order) return null;

    const total = order.OrderItems.reduce((acc, item) => acc + (item.price * item.quantity), 0);
    const date = new Date().toLocaleString('tr-TR');

    return (
        <div id="print-area" ref={ref} className={`receipt receipt-${width}`}>
            <div className="receipt-header">
                {shopLogo && <img src={shopLogo} alt="Logo" style={{ height: '40px', marginBottom: '5px', objectFit: 'contain' }} onError={(e) => e.target.style.display = 'none'} />}
                <h2 className="receipt-title">{shopName}</h2>
                <div className="receipt-info">
                    <p>Tarih: {date}</p>
                    <p>Masa: {table ? table.name : order.TableId}</p>
                    <p>No: #{order.id}</p>
                    {user && <p>Garson: {user.username}</p>}
                </div>
            </div>

            <table className="receipt-table">
                <thead>
                    <tr>
                        <th>Ürün</th>
                        <th style={{ width: '30px' }}>Ad.</th>
                        <th style={{ textAlign: 'right', width: '40px' }}>Tut.</th>
                    </tr>
                </thead>
                <tbody>
                    {order.OrderItems.map((item, index) => (
                        <tr key={index}>
                            <td>{item.Product ? item.Product.name : 'Unknown'}</td>
                            <td>{item.quantity}</td>
                            <td style={{ textAlign: 'right' }}>{(item.price * item.quantity).toFixed(2)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>

            <div className="receipt-total">
                TOPLAM: {total.toFixed(2)} TL
            </div>

            <div className="receipt-footer">
                <p>Afiyet Olsun!</p>
                <p>Bizi tercih ettiğiniz için teşekkürler.</p>
            </div>
        </div>
    );
});

export default Receipt;
