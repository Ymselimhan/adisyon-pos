import React, { useState, useEffect } from 'react';

export default function PWAInstallPrompt() {
    const [deferredPrompt, setDeferredPrompt] = useState(null);
    const [showInstallBtn, setShowInstallBtn] = useState(false);
    const [showHelp, setShowHelp] = useState(false);

    useEffect(() => {
        const handler = (e) => {
            e.preventDefault();
            setDeferredPrompt(e);
            setShowInstallBtn(true);
        };

        window.addEventListener('beforeinstallprompt', handler);

        return () => {
            window.removeEventListener('beforeinstallprompt', handler);
        };
    }, []);

    const handleInstallClick = async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            setDeferredPrompt(null);
            setShowInstallBtn(false);
        }
    };

    if (!showInstallBtn && !showHelp) {
        // Show help button if it's not installable automatically (likely local IP)
        return (
            <button
                onClick={() => setShowHelp(true)}
                style={{
                    position: 'fixed', bottom: '20px', right: '20px', zIndex: 9999,
                    padding: '10px 15px', borderRadius: '50px', background: 'var(--accent-color)',
                    color: 'black', border: 'none', fontWeight: 'bold', boxShadow: '0 4px 10px rgba(0,0,0,0.3)',
                    cursor: 'pointer', fontSize: '13px'
                }}
            >
                📱 Uygulama Olarak Yükle
            </button>
        );
    }

    return (
        <>
            {showInstallBtn && (
                <button
                    onClick={handleInstallClick}
                    style={{
                        position: 'fixed', bottom: '20px', right: '20px', zIndex: 9999,
                        padding: '12px 20px', borderRadius: '50px', background: 'var(--success-color)',
                        color: 'white', border: 'none', fontWeight: 'bold', boxShadow: '0 4px 15px rgba(0,0,0,0.4)',
                        cursor: 'pointer'
                    }}
                >
                    📥 Uygulamayı İndir
                </button>
            )}

            {showHelp && (
                <div 
                    onClick={() => setShowHelp(false)}
                    style={{
                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                        background: 'rgba(0,0,0,0.8)', zIndex: 10000, display: 'flex',
                        alignItems: 'center', justifyContent: 'center', padding: '20px'
                    }}
                >
                    <div 
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            background: 'var(--bg-card)', padding: '25px', borderRadius: '15px',
                            maxWidth: '400px', width: '100%', border: '1px solid var(--border-color)',
                            maxHeight: '80vh', overflowY: 'auto'
                        }}
                    >
                        <h3 style={{ marginBottom: '15px' }}>📱 Mobil Yükleme Kılavuzu</h3>

                        <div style={{ textAlign: 'left', fontSize: '14px', lineHeight: '1.6' }}>
                            <p><strong>iOS (iPhone):</strong></p>
                            <ol>
                                <li>Safari'de simgesine (Paylaş) dokunun.</li>
                                <li>Aşağı kaydırıp <b>"Ana Ekrana Ekle"</b> deyin.</li>
                            </ol>

                            <p style={{ marginTop: '15px' }}><strong>Android (Chrome):</strong></p>
                            <ol>
                                <li>Sağ üstteki üç noktaya dokunun.</li>
                                <li><b>"Uygulamayı Yüklü"</b> veya <b>"Ana Ekrana Ekle"</b> deyin.</li>
                            </ol>

                            <div style={{
                                background: 'rgba(56, 189, 248, 0.1)', padding: '10px',
                                borderLeft: '3px solid #38bdf8', marginTop: '15px', fontSize: '12px'
                            }}>
                                ⚠️ <b>Not:</b> Eğer düğme görünmüyorsa, tarayıcıda <code>chrome://flags</code> adresine gidip <code>"Insecure origins treated as secure"</code> ayarına bu IP adresini eklemeniz gerekebilir.
                            </div>
                        </div>

                        <button
                            onClick={() => setShowHelp(false)}
                            style={{
                                width: '100%', marginTop: '20px', padding: '10px',
                                borderRadius: '8px', border: 'none', background: 'var(--accent-color)',
                                color: 'black', fontWeight: 'bold', cursor: 'pointer'
                            }}
                        >
                            Anladım
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}
