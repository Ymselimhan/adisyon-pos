[🇬🇧 English](README.md) | [🇹🇷 Türkçe](README.tr.md)

# Adisyon POS

Restoran, lokanta, kafe, pastane ve büfeler için **React + Vite**, **Node.js + Express**, **Socket.IO** ve **PostgreSQL** ile geliştirilmiş açık kaynaklı, kendi sunucunuzda çalıştırabileceğiniz (self-hosted) Adisyon & Sipariş Yönetim Sistemi.

## Özellikler ve Roller

- **Yönetici / Admin (`/admin`)**: Menü, kategori ve stok yönetimi, personel ve rol yetkileri, masa düzeni, günlük/aylık ciro ve gider raporları, veritabanı yedekleme/geri yükleme, fiş ve işletme ayarları.
- **Kasiyer (`/cashier`)**: Hızlı masa ve paket servis tahsilatı, parçalı ödeme (nakit/kart/veresiye), indirim, veresiye defteri (`/credit-book`), günlük kasa ve gider takibi, adisyon/fiş yazdırma.
- **Garson (`/waiter`)**: Mobil uyumlu masa ekranı, anlık sipariş alma, ekstra ürün ve not ekleme, masa taşıma/birleştirme ve anlık mutfak bildirimi.
- **Mutfak (`/kitchen`)**: Socket.IO tabanlı canlı Mutfak Ekranı (KDS), bekleme süresi uyarıları ve tek dokunuşla sipariş hazır bildirimi.
- **Kurye (`/courier`)**: Paket servis sipariş listesi, müşteri adres/telefon bilgileri, teslimat durum güncelleme (`yolda`, `teslim edildi`) ve tahsilat özeti.
- **QR Menü (`/menu/qr` ve `/menu`)**: Müşteriler için temassız dijital menü, kategori gezintisi, ürün görselleri, güncel fiyatlar ve çoklu dil desteği.

## Teknoloji Yığını

- **Arayüz (Frontend)**: React 19, Vite, Tailwind CSS, Socket.IO Client, PWA (tablet ve telefonlara kurulabilir)
- **Sunucu (Backend)**: Node.js 20, Express, Sequelize ORM, Socket.IO, JWT Kimlik Doğrulama
- **Veritabanı**: PostgreSQL 14+

---

## Hızlı Kurulum (Docker Compose — Önerilen)

### 1. Ortam dosyasını hazırlayın

```bash
cp .env.example .env
```

`.env` dosyasını açıp `DB_PASS`, `SECRET_KEY`, `ROOT_PASSWORD` ve `CLOUD_SECRET` alanlarına güçlü değerler yazın.
Güçlü bir anahtar üretmek için:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

### 2. Sistemi başlatın

```bash
mkdir -p yedek uploads data
if [ ! -f data/machine-id ]; then cat /proc/sys/kernel/random/uuid | tr -d '-' > data/machine-id; fi
docker compose up -d --build
```

Alternatif olarak hazır başlatma betiğini kullanabilirsiniz:

```bash
./baslat.sh
```

Uygulama şu adresten erişilebilir olacaktır: **http://localhost:5624**

---

## Yerel Kurulum (Node.js)

### Gereksinimler

- Node.js 20+
- Yerelde çalışan PostgreSQL 14+

### 1. Backend Kurulumu

```bash
cd server
cp .env.example .env
# server/.env dosyasını PostgreSQL bilgileriniz ve anahtarlarınızla düzenleyin
npm install
npm start
```

### 2. Frontend Kurulumu

```bash
cd client
npm install
npm run dev
```

Geliştirme arayüzü **http://localhost:5555** adresinde açılır (`/api` ve `/socket.io` istekleri otomatik olarak `http://127.0.0.1:3000` sunucusuna yönlendirilir).

---

## İlk Kurulum Adımları

1. Uygulamayı açın ve boş veritabanında otomatik oluşturulan varsayılan yönetici hesabıyla giriş yapın:
   - **Kullanıcı Adı**: `admin`
   - **Şifre**: `123`
2. **İlk Kurulum Sihirbazı** otomatik olarak açılır:
   - **İşletme Adınızı** girin.
   - Güvenliğiniz için **yeni Admin Şifrenizi** belirleyin.
   - **İşletme Türünüzü** seçin (Lokanta/Restoran, Pastane/Fırın, Cafe veya Büfe/Fast Food).
3. Yönetici panelinden kategorilerinizi, ürünlerinizi, masalarınızı ve personel hesaplarınızı ekleyerek hemen kullanmaya başlayın.

## Yardımcı Betikler

| Betik | Açıklama |
| :--- | :--- |
| `./baslat.sh` | Docker imajını derler ve servisleri başlatır |
| `./durdur.sh` | Çalışan Docker konteynerlerini durdurur |
| `./guncelle.sh` | Güncelleme sonrası imajı yeniden derleyip servisleri başlatır |
