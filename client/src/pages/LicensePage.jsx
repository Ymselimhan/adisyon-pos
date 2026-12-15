import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

const LicensePage = () => {
    const [status, setStatus] = useState(null);
    const [message, setMessage] = useState('');
    const [cihazID, setCihazID] = useState('');
    const [licenseKey, setLicenseKey] = useState('');
    const [loading, setLoading] = useState(true);
    const navigate = useNavigate();

    useEffect(() => {
        checkStatus();
    }, []);

    const checkStatus = async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/license/status');
            const data = await res.json();
            setStatus(data.status);
            setMessage(data.message);
            setCihazID(data.cihazID);
            
            if (data.status === 'GECERLI') {
                navigate('/login');
            }
        } catch (error) {
            setMessage('Sunucuya baglanilamadi.');
        } finally {
            setLoading(false);
        }
    };

    const handleVerify = async (e) => {
        e.preventDefault();
        if (!licenseKey.trim()) return;

        setLoading(true);
        try {
            const res = await fetch('/api/license/update', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ key: licenseKey.trim() })
            });
            const data = await res.json();
            
            if (data.success) {
                setMessage('Lisans dogrulandi! Sisteme yonlendiriliyorsunuz...');
                setStatus('GECERLI');
                setTimeout(() => navigate('/login'), 2000);
            } else {
                setMessage(data.message || 'Lisans dogrulanamadi.');
                setStatus('GECERSIZ');
            }
        } catch (error) {
            setMessage('Dogrulama sirasinda hata olustu.');
        } finally {
            setLoading(false);
        }
    };

    if (loading && !status) {
        return (
            <div style={styles.container}>
                <div style={styles.glassCard}>
                    <h2 style={{ color: '#fff' }}>Yükleniyor...</h2>
                </div>
            </div>
        );
    }

    return (
        <div className="safe-area-page" style={styles.container}>
            <div style={styles.glassCard}>
                <div style={styles.iconContainer}>
                    <svg viewBox="0 0 24 24" style={styles.icon}>
                        <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9V6zm9 14H6V10h12v10zm-6-3c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z" />
                    </svg>
                </div>
                
                <h1 style={styles.title}>Lisans Doğrulama</h1>
                
                <p style={styles.subtitle}>
                    Sistemi kullanmaya devam etmek için lütfen lisans anahtarınızı girin.
                </p>

                {message && (
                    <div style={{ ...styles.alert, backgroundColor: status === 'GECERLI' ? 'rgba(46, 204, 113, 0.2)' : 'rgba(231, 76, 60, 0.2)', borderLeftColor: status === 'GECERLI' ? '#2ecc71' : '#e74c3c' }}>
                        {message}
                    </div>
                )}

                <form onSubmit={handleVerify} style={styles.form}>
                    <div style={styles.inputGroup}>
                        <label style={styles.label}>Lisans Anahtarı</label>
                        <input
                            type="text"
                            value={licenseKey}
                            onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
                            style={styles.input}
                            disabled={loading}
                        />
                    </div>

                    <button type="submit" style={styles.button} disabled={loading || !licenseKey.trim()}>
                        {loading ? 'Doğrulanıyor...' : 'Lisansı Aktive Et'}
                    </button>
                </form>

                <div style={styles.footer}>
                    <p style={styles.deviceText}>Cihaz Kimliği (Makine ID):</p>
                    <code style={styles.deviceId}>{cihazID || 'Yükleniyor...'}</code>
                    <p style={styles.supportText}>Lütfen lisans satın alırken bu Cihaz Kimliğini bayinizle paylaşın.</p>
                </div>
            </div>
        </div>
    );
};

const styles = {
    container: {
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #0f2027 0%, #203a43 50%, #2c5364 100%)',
        fontFamily: "'Inter', sans-serif",
        padding: '20px'
    },
    glassCard: {
        background: 'rgba(255, 255, 255, 0.05)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        border: '1px solid rgba(255, 255, 255, 0.1)',
        borderRadius: '24px',
        padding: '40px',
        maxWidth: '500px',
        width: '100%',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        animation: 'fadeIn 0.5s ease-out'
    },
    iconContainer: {
        background: 'rgba(255, 255, 255, 0.1)',
        borderRadius: '50%',
        padding: '16px',
        marginBottom: '24px',
        boxShadow: '0 0 20px rgba(255,255,255,0.05)'
    },
    icon: {
        width: '32px',
        height: '32px',
        fill: '#fff'
    },
    title: {
        color: '#fff',
        fontSize: '28px',
        fontWeight: '700',
        marginBottom: '12px',
        textAlign: 'center',
        letterSpacing: '0.5px'
    },
    subtitle: {
        color: 'rgba(255, 255, 255, 0.7)',
        fontSize: '15px',
        textAlign: 'center',
        marginBottom: '30px',
        lineHeight: '1.5'
    },
    form: {
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px'
    },
    inputGroup: {
        display: 'flex',
        flexDirection: 'column',
        gap: '8px'
    },
    label: {
        color: 'rgba(255, 255, 255, 0.9)',
        fontSize: '14px',
        fontWeight: '500'
    },
    input: {
        width: '100%',
        padding: '16px',
        background: 'rgba(0, 0, 0, 0.2)',
        border: '1px solid rgba(255, 255, 255, 0.1)',
        borderRadius: '12px',
        color: '#fff',
        fontSize: '16px',
        letterSpacing: '1px',
        textAlign: 'center',
        outline: 'none',
        transition: 'all 0.3s ease',
        fontFamily: 'monospace'
    },
    button: {
        width: '100%',
        padding: '16px',
        background: 'linear-gradient(135deg, #00b4db 0%, #0083b0 100%)',
        border: 'none',
        borderRadius: '12px',
        color: '#fff',
        fontSize: '16px',
        fontWeight: '600',
        cursor: 'pointer',
        transition: 'transform 0.2s, box-shadow 0.2s',
        boxShadow: '0 4px 15px rgba(0, 180, 219, 0.3)'
    },
    alert: {
        width: '100%',
        padding: '12px 16px',
        borderRadius: '8px',
        color: '#fff',
        fontSize: '14px',
        marginBottom: '20px',
        borderLeft: '4px solid',
        textAlign: 'center'
    },
    footer: {
        marginTop: '40px',
        paddingTop: '20px',
        borderTop: '1px solid rgba(255, 255, 255, 0.1)',
        width: '100%',
        textAlign: 'center'
    },
    deviceText: {
        color: 'rgba(255, 255, 255, 0.5)',
        fontSize: '13px',
        marginBottom: '8px'
    },
    deviceId: {
        background: 'rgba(0, 0, 0, 0.3)',
        padding: '8px 12px',
        borderRadius: '6px',
        color: '#00b4db',
        fontSize: '14px',
        letterSpacing: '1px',
        display: 'inline-block',
        marginBottom: '12px'
    },
    supportText: {
        color: 'rgba(255, 255, 255, 0.4)',
        fontSize: '12px',
        lineHeight: '1.4'
    }
};

export default LicensePage;
