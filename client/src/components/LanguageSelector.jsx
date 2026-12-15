import React, { useState, useRef, useEffect } from 'react';
import { useLanguage } from '../contexts/LanguageContext';

const languages = [
    { code: 'tr', name: 'Türkçe', country: 'tr' },
    { code: 'en', name: 'English', country: 'gb' },
    { code: 'zh', name: '中文', country: 'cn' },
    { code: 'hi', name: 'हिन्दी', country: 'in' },
    { code: 'es', name: 'Español', country: 'es' },
    { code: 'ar', name: 'العربية', country: 'sa' },
    { code: 'fr', name: 'Français', country: 'fr' },
    { code: 'bn', name: 'বাংলা', country: 'bd' },
    { code: 'pt', name: 'Português', country: 'pt' },
    { code: 'id', name: 'Indonesia', country: 'id' },
    { code: 'ur', name: 'اردو', country: 'pk' },
    { code: 'ru', name: 'Русский', country: 'ru' },
    { code: 'de', name: 'Deutsch', country: 'de' },
    { code: 'ja', name: '日本語', country: 'jp' },
    { code: 'pcm', name: 'Pidgin', country: 'ng' },
    { code: 'arz', name: 'مصرى', country: 'eg' },
];

export default function LanguageSelector() {
    const { language, setLanguage, t } = useLanguage();
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef(null);

    const toggleDropdown = () => setIsOpen(!isOpen);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const selectedLang = languages.find(l => l.code === language) || languages[0];

    return (
        <div className="language-selector" ref={dropdownRef} style={{ position: 'relative', display: 'inline-block' }}>
            <button 
                type="button"
                onClick={toggleDropdown}
                className="app-btn"
                title={t('changeLanguage', 'Dil Değiştir')}
                style={{ 
                    fontSize: '0.95rem', 
                    fontWeight: 'bold', 
                    display: 'flex', 
                    alignItems: 'center', 
                    justifyContent: 'center',
                    gap: '6px',
                    padding: '0 12px',
                    minWidth: '80px',
                    height: '40px',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-color)',
                    color: 'var(--text-main)',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap'
                }}
            >
                <img src={`https://flagcdn.com/w20/${selectedLang.country}.png`} alt={selectedLang.code} style={{ width: '20px', borderRadius: '2px', display: 'block' }} />
                <span style={{ lineHeight: 1 }}>{selectedLang.code.toUpperCase()}</span>
                <span style={{ fontSize: '0.7rem', opacity: 0.7, marginLeft: '2px' }}>▼</span>
            </button>
            
            {isOpen && (
                <div style={{
                    position: 'absolute',
                    top: '100%',
                    right: 0,
                    marginTop: '8px',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-color)',
                    borderRadius: '12px',
                    boxShadow: 'var(--shadow-lg)',
                    zIndex: 9999,
                    minWidth: '180px',
                    maxHeight: '350px',
                    overflowY: 'auto',
                    scrollbarWidth: 'thin',
                    padding: '8px 0',
                }}>
                    {languages.map(lang => (
                        <div 
                            key={lang.code}
                            onClick={() => {
                                setLanguage(lang.code);
                                setIsOpen(false);
                            }}
                            style={{
                                padding: '10px 16px',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '12px',
                                cursor: 'pointer',
                                background: language === lang.code ? 'var(--accent-color)' : 'transparent',
                                color: language === lang.code ? 'var(--text-on-accent)' : 'var(--text-main)',
                                fontWeight: language === lang.code ? 'bold' : 'normal',
                                transition: 'background 0.2s',
                            }}
                            onMouseEnter={(e) => {
                                if (language !== lang.code) e.currentTarget.style.background = 'var(--bg-secondary)';
                            }}
                            onMouseLeave={(e) => {
                                if (language !== lang.code) e.currentTarget.style.background = 'transparent';
                            }}
                        >
                            <img src={`https://flagcdn.com/w20/${lang.country}.png`} alt={lang.code} style={{ width: '24px', borderRadius: '3px' }} />
                            <span style={{ fontSize: '0.95rem' }}>{lang.name}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
