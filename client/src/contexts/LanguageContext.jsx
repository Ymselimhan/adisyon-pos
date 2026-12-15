import React, { createContext, useState, useContext, useEffect } from 'react';
import { translations } from '../translations';

const LanguageContext = createContext();

export const useLanguage = () => useContext(LanguageContext);

export const LanguageProvider = ({ children }) => {
    const [language, setLanguage] = useState(localStorage.getItem('language') || 'tr');

    useEffect(() => {
        localStorage.setItem('language', language);
    }, [language]);

    const t = (key, fallback) => {
        const langObj = translations[language] || translations['en'] || translations['tr'];
        if (langObj && langObj[key]) return langObj[key];
        
        // Fallback
        if (translations['en'] && translations['en'][key]) return translations['en'][key];
        if (translations['tr'] && translations['tr'][key]) return translations['tr'][key];
        
        return fallback !== undefined ? fallback : key;
    };

    return (
        <LanguageContext.Provider value={{ language, setLanguage, t }}>
            {children}
        </LanguageContext.Provider>
    );
};
