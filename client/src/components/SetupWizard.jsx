import React, { useState } from "react";
import { useSettings } from "../contexts/SettingsContext";
import { authFetch } from "../utils/authFetch";

export default function SetupWizard() {
    const { updateToggle, shopType, shopName: currentShopName, loading } = useSettings();

    // Kurulum alanlari
    const [shopName, setShopName] = useState(currentShopName && currentShopName !== "LOKANTA" ? currentShopName : "");
    const [newPassword, setNewPassword] = useState("");
    const [selectedType, setSelectedType] = useState("restaurant");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    if (loading) return null;

    // Public veya giriş sayfalarında ya da admin olmayan kullanıcılarda kurulum sihirbazını gösterme
    const path = window.location.pathname;
    if (path === '/license' || path === '/login' || path === '/' || path.startsWith('/menu')) return null;

    let isAdmin = false;
    let currentUser = null;
    try {
        const token = localStorage.getItem('token');
        currentUser = JSON.parse(localStorage.getItem('currentUser') || 'null');
        isAdmin = Boolean(token && currentUser && currentUser.role === 'admin');
    } catch {
        isAdmin = false;
    }
    if (!isAdmin) return null;

    // Kurulum tamamlandı → wizard gizle
    if (shopType) return null;

    // ----- KURULUMU KAYDET -----
    async function handleDukkanKaydet() {
        setError("");
        const trimmedPassword = newPassword.trim();
        if (trimmedPassword && trimmedPassword.length < 4) {
            setError("Yeni admin şifresi en az 4 karakter olmalıdır.");
            return;
        }

        setSaving(true);
        try {
            if (shopName.trim()) {
                await authFetch('/api/settings/update', {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ key: "shopName", value: shopName.trim() })
                });
            }

            const response = await authFetch('/api/settings/update', {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ key: "shopType", value: selectedType })
            });

            if (!response.ok) {
                throw new Error("Ayarlar güncellenemedi");
            }

            if (trimmedPassword && currentUser?.id) {
                const pwRes = await authFetch(`/api/users/${currentUser.id}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ password: trimmedPassword })
                });
                if (!pwRes.ok) {
                    const pwData = await pwRes.json().catch(() => ({}));
                    throw new Error(pwData.error || "Admin şifresi güncellenemedi");
                }
                localStorage.removeItem('token');
                localStorage.removeItem('currentUser');
                window.location.href = '/login';
                return;
            }

            setTimeout(() => window.location.reload(), 400);
        } catch (err) {
            setError(err.message || "Kurulum kaydedilirken hata oluştu.");
            updateToggle("shopType", selectedType);
        } finally {
            setSaving(false);
        }
    }

    // ===== RENDER =====
    return (
        <div style={katmanStil}>
            <div style={kartStil}>
                {/* Logo / Baslik */}
                <div style={{ textAlign: "center", marginBottom: "1.5rem" }}>
                    <div style={{ fontSize: "2.5rem", marginBottom: "0.5rem" }}>🧾</div>
                    <h1 style={{ margin: 0, fontSize: "1.6rem", fontWeight: 700, color: "var(--text-primary)" }}>
                        Adisyon POS
                    </h1>
                    <p style={{ margin: "0.4rem 0 0", fontSize: "0.85rem", color: "var(--text-muted)" }}>
                        İlk Kurulum
                    </p>
                </div>

                <div>
                    <div style={{ marginBottom: "1rem" }}>
                        <label style={labelStil} htmlFor="setup-shop-name">İşletme Adı</label>
                        <input
                            id="setup-shop-name"
                            type="text"
                            value={shopName}
                            onChange={(e) => setShopName(e.target.value)}
                            placeholder="Örn: Lezzet Lokantası"
                            style={textInputStil}
                        />
                    </div>

                    <div style={{ marginBottom: "1.2rem" }}>
                        <label style={labelStil} htmlFor="setup-admin-pass">Yeni Admin Şifresi (isteğe bağlı, en az 4 karakter)</label>
                        <input
                            id="setup-admin-pass"
                            type="password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Varsayılan şifreyi değiştirmek için yazın"
                            style={textInputStil}
                        />
                    </div>

                    <p style={{ marginBottom: "0.8rem", color: "var(--text-muted)", fontSize: "0.9rem" }}>
                        İşletme türünüzü seçin. Bu seçim menü ve sipariş ekranlarını özelleştirir.
                    </p>

                    <div className="flex-col gap-md">
                        {[
                            { id: "restaurant", emoji: "🍽️", baslik: "Lokanta / Restoran", alt: "Masalı servis, detaylı adisyon" },
                            { id: "patisserie", emoji: "🍰", baslik: "Pastane / Fırın", alt: "Kilo ile satış, hızlı paket" },
                            { id: "cafe", emoji: "☕", baslik: "Cafe / Kahve Dükkanı", alt: "Basit menü, self-servis" },
                            { id: "buffet", emoji: "🥪", baslik: "Büfe / Fast Food", alt: "Hızlı satış odaklı" }
                        ].map(({ id, emoji, baslik, alt }) => (
                            <label
                                key={id}
                                id={`dukkan-${id}`}
                                style={secilenKartStil(selectedType === id)}
                                onClick={() => setSelectedType(id)}
                            >
                                <span style={{ fontSize: "1.5rem" }}>{emoji}</span>
                                <div>
                                    <strong>{baslik}</strong>
                                    <div style={{ fontSize: "0.8rem", opacity: 0.7 }}>{alt}</div>
                                </div>
                            </label>
                        ))}
                    </div>

                    {error && <div style={hataStil}>{error}</div>}

                    <button
                        id="dukkan-kaydet-btn"
                        className="app-btn app-btn-primary"
                        style={btnStil(saving)}
                        disabled={saving}
                        onClick={handleDukkanKaydet}
                    >
                        {saving ? "Kaydediliyor..." : "🚀 Kurulumu Tamamla"}
                    </button>
                </div>
            </div>
        </div>
    );
}

// ===== STILLER =====
const katmanStil = {
    position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
    background: "rgba(0,0,0,0.92)",
    backdropFilter: "blur(8px)",
    zIndex: 9999,
    display: "flex", alignItems: "center", justifyContent: "center",
    padding: "20px"
};

const kartStil = {
    background: "var(--bg-card, #1e1e2e)",
    borderRadius: "16px",
    border: "1px solid var(--border-color, #333)",
    padding: "2rem",
    maxWidth: "480px", width: "100%",
    boxShadow: "0 25px 60px rgba(0,0,0,0.5)"
};

const adimGostergesiStil = {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    marginBottom: "0.4rem"
};

const adimDaireStil = (aktif, tamamlandi) => ({
    width: "32px", height: "32px",
    borderRadius: "50%",
    background: aktif ? "var(--primary-color, #6c63ff)" : "var(--bg-secondary, #2a2a3e)",
    color: aktif ? "#fff" : "var(--text-muted, #888)",
    display: "flex", alignItems: "center", justifyContent: "center",
    fontWeight: 700, fontSize: "0.85rem",
    transition: "all 0.3s",
    border: aktif ? "2px solid var(--primary-color, #6c63ff)" : "2px solid var(--border-color, #333)"
});

const adimCizgiStil = (tamamlandi) => ({
    flex: 1, height: "2px",
    background: tamamlandi ? "var(--primary-color, #6c63ff)" : "var(--border-color, #333)",
    margin: "0 8px", transition: "background 0.3s"
});

const labelStil = {
    display: "block", marginBottom: "0.5rem",
    fontSize: "0.85rem", fontWeight: 600,
    color: "var(--text-muted)"
};

const textInputStil = {
    width: "100%", boxSizing: "border-box",
    padding: "0.75rem 0.9rem",
    fontSize: "0.95rem",
    background: "var(--bg-secondary, #2a2a3e)",
    border: "1px solid var(--border-color, #444)",
    borderRadius: "10px",
    color: "var(--text-primary, #fff)",
    outline: "none"
};

const inputStil = (hata, basarili) => ({
    width: "100%", boxSizing: "border-box",
    padding: "0.85rem 1rem",
    fontSize: "1.1rem", letterSpacing: "0.15em",
    fontFamily: "monospace",
    background: "var(--bg-secondary, #2a2a3e)",
    border: `2px solid ${hata ? "#e74c3c" : basarili ? "#2ecc71" : "var(--border-color, #444)"}`,
    borderRadius: "10px",
    color: "var(--text-primary, #fff)",
    textAlign: "center",
    outline: "none",
    transition: "border-color 0.2s"
});

const hataStil = {
    marginTop: "0.5rem", padding: "0.6rem 0.8rem",
    background: "rgba(231,76,60,0.15)", borderLeft: "3px solid #e74c3c",
    borderRadius: "6px", fontSize: "0.85rem", color: "#e74c3c"
};

const basariliStil = {
    marginTop: "0.5rem", padding: "0.6rem 0.8rem",
    background: "rgba(46,204,113,0.15)", borderLeft: "3px solid #2ecc71",
    borderRadius: "6px", fontSize: "0.85rem", color: "#2ecc71"
};

const btnStil = (disabled) => ({
    width: "100%", marginTop: "1.2rem",
    padding: "0.9rem", fontSize: "1rem", fontWeight: 600,
    opacity: disabled ? 0.6 : 1,
    cursor: disabled ? "not-allowed" : "pointer",
    borderRadius: "10px", transition: "all 0.2s"
});

const secilenKartStil = (secili) => ({
    display: "flex", alignItems: "center", gap: "1rem",
    padding: "0.9rem 1rem",
    border: secili ? "2px solid var(--primary-color, #6c63ff)" : "1px solid var(--border-color, #444)",
    borderRadius: "12px", cursor: "pointer",
    background: secili ? "rgba(108,99,255,0.12)" : "var(--bg-secondary, #2a2a3e)",
    transition: "all 0.2s"
});
