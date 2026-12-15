export const getAuthToken = () => {
    if (typeof window === 'undefined') return '';
    return localStorage.getItem('token') || '';
};

export const buildAuthHeaders = (headers = {}) => {
    const resolvedHeaders = { ...headers };
    const token = getAuthToken();

    if (token && !resolvedHeaders.Authorization) {
        resolvedHeaders.Authorization = `Bearer ${token}`;
    }

    return resolvedHeaders;
};

export const authFetch = async (url, options = {}, retries = 2) => {
    try {
        const res = await fetch(url, {
            ...options,
            headers: buildAuthHeaders(options.headers)
        });

        // Lisans sorunu (402 Payment Required / License Required)
        if (res.status === 402) {
            if (window.location.pathname !== '/license') {
                window.location.href = '/license';
            }
            return res;
        }

        // Token süresi dolmuş veya geçersiz — kullanıcıyı login'e yönlendir (N13)
        if (res.status === 401 || res.status === 403) {
            const clone = res.clone();
            try {
                const data = await clone.json();
                const msg = data?.error || '';
                if (
                    msg.includes('süresi dolmuş') ||
                    msg.includes('Geçersiz') ||
                    msg.includes('Token yok') ||
                    msg.includes('sonlandırıldı')
                ) {
                    localStorage.removeItem('token');
                    localStorage.removeItem('currentUser');
                    window.location.href = `/login?reason=session_expired&from=${encodeURIComponent(window.location.pathname)}`;
                    return res;
                }
            } catch (_) {
                // JSON parse hatası — yanıtı olduğu gibi döndür
            }
        }

        return res;
    } catch (err) {
        // Tablet uykudan uyandığında WiFi'ın yeniden bağlanması 1-2 saniye sürebilir
        if (retries > 0 && (err.name === 'TypeError' || err.message?.includes('fetch') || err.message?.includes('network') || !navigator.onLine)) {
            await new Promise(r => setTimeout(r, 600));
            return authFetch(url, options, retries - 1);
        }
        throw err;
    }
};
