import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { getDemoProgress } from './demoMockApi';
import { DEMO_TASKS } from './DemoRoleSelect';

export default function DemoGuideWidget() {
    const location = useLocation();
    const [progress, setProgress] = useState(() => getDemoProgress());
    const [open, setOpen] = useState(false);
    const [dismissed, setDismissed] = useState(() => sessionStorage.getItem('yms_demo_guide_hidden') === '1');
    const [toast, setToast] = useState('');

    useEffect(() => {
        const onState = (e) => setProgress(e.detail || getDemoProgress());
        const onToast = (e) => {
            const msg = e?.detail?.message;
            if (!msg) return;
            setToast(msg);
        };
        window.addEventListener('demo-state-change', onState);
        window.addEventListener('demo-toast', onToast);
        return () => {
            window.removeEventListener('demo-state-change', onState);
            window.removeEventListener('demo-toast', onToast);
        };
    }, []);

    useEffect(() => {
        if (!toast) return;
        const timer = setTimeout(() => setToast(''), 3200);
        return () => clearTimeout(timer);
    }, [toast]);

    const hideGuide = () => {
        setDismissed(true);
        setOpen(false);
        try {
            sessionStorage.setItem('yms_demo_guide_hidden', '1');
        } catch (_) {}
    };

    const isRoleOrMenuPage =
        location.pathname === '/' ||
        location.pathname === '/login' ||
        location.pathname.startsWith('/menu');

    const completedCount = DEMO_TASKS.filter((t) => progress[t.key]).length;

    return (
        <>
            {toast && (
                <div
                    role="status"
                    style={{
                        position: 'fixed',
                        bottom: '22px',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        zIndex: 10050,
                        background: '#18181b',
                        color: '#fef3c7',
                        border: '1px solid #f59e0b88',
                        borderRadius: '12px',
                        padding: '10px 16px',
                        fontSize: '0.86rem',
                        fontWeight: 600,
                        boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        maxWidth: 'calc(100vw - 32px)'
                    }}
                >
                    <span className="material-symbols-outlined" style={{ fontSize: '18px', color: '#f59e0b' }}>info</span>
                    <span>{toast}</span>
                </div>
            )}

            {!isRoleOrMenuPage && !dismissed && (
                <div
                    style={{
                        position: 'fixed',
                        right: '16px',
                        bottom: '16px',
                        zIndex: 10040,
                        fontFamily: "'Inter', sans-serif"
                    }}
                >
                    {open ? (
                        <div
                            style={{
                                width: '286px',
                                background: '#141418',
                                color: '#f8fafc',
                                border: '1px solid #2a2a32',
                                borderRadius: '14px',
                                padding: '14px',
                                boxShadow: '0 12px 32px rgba(0,0,0,0.5)'
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', fontWeight: 700 }}>
                                    <span className="material-symbols-outlined" style={{ fontSize: '17px', color: '#f59e0b' }}>checklist</span>
                                    <span>Demo Rehberi ({completedCount}/4)</span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    <button
                                        type="button"
                                        onClick={() => setOpen(false)}
                                        title="Küçült"
                                        style={{ background: 'transparent', border: 'none', color: '#9ca3af', cursor: 'pointer', padding: '2px', display: 'flex' }}
                                    >
                                        <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>expand_more</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={hideGuide}
                                        title="Rehberi kapat"
                                        style={{ background: 'transparent', border: 'none', color: '#9ca3af', cursor: 'pointer', padding: '2px', display: 'flex' }}
                                    >
                                        <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>close</span>
                                    </button>
                                </div>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
                                {DEMO_TASKS.map((task) => {
                                    const done = Boolean(progress[task.key]);
                                    return (
                                        <div
                                            key={task.key}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'flex-start',
                                                gap: '8px',
                                                padding: '7px 9px',
                                                borderRadius: '9px',
                                                background: done ? '#10b98114' : '#1b1b22',
                                                border: `1px solid ${done ? '#10b98144' : '#26262e'}`
                                            }}
                                        >
                                            <span
                                                className="material-symbols-outlined"
                                                style={{ fontSize: '17px', marginTop: '1px', color: done ? '#10b981' : '#6b7280' }}
                                            >
                                                {done ? 'check_circle' : 'radio_button_unchecked'}
                                            </span>
                                            <div>
                                                <div style={{ fontSize: '0.8rem', fontWeight: 700, textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.78 : 1 }}>
                                                    {task.label}
                                                </div>
                                                <div style={{ fontSize: '0.72rem', color: '#9ca3af', lineHeight: 1.3 }}>
                                                    {task.hint}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                            <div style={{ marginTop: '9px', fontSize: '0.71rem', color: '#9ca3af', textAlign: 'center' }}>
                                Rol değiştirmek için sağ üstten <strong>Çıkış Yap</strong> kullanın.
                            </div>
                        </div>
                    ) : (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <button
                                type="button"
                                onClick={() => setOpen(true)}
                                style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    padding: '7px 12px',
                                    borderRadius: '999px',
                                    background: '#141418ee',
                                    color: '#f8fafc',
                                    border: '1px solid #f59e0b66',
                                    boxShadow: '0 6px 18px rgba(0,0,0,0.4)',
                                    fontSize: '0.78rem',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                }}
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: '16px', color: '#f59e0b' }}>help</span>
                                <span>Rehber ({completedCount}/4)</span>
                            </button>
                            <button
                                type="button"
                                onClick={hideGuide}
                                title="Gizle"
                                style={{
                                    width: '26px',
                                    height: '26px',
                                    borderRadius: '50%',
                                    background: '#141418dd',
                                    color: '#9ca3af',
                                    border: '1px solid #2a2a32',
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center'
                                }}
                            >
                                <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>close</span>
                            </button>
                        </div>
                    )}
                </div>
            )}
        </>
    );
}
