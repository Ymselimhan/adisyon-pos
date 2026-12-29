[🇬🇧 English](README.md) | [🇹🇷 Türkçe](README.tr.md)

# Adisyon POS

![Version](https://img.shields.io/badge/version-v1.1.0-orange)

A self-hosted, open-source Restaurant, Cafe, Patisserie, and Fast-Food Point of Sale (POS) & Order Management System built with **React + Vite**, **Node.js + Express**, **Socket.IO**, and **PostgreSQL**.

### What's New in `v1.1.0`
- **Modular Backend Architecture:** Split Express routes under `server/src/routes/` (`orders.js`, `reports.js`, `courier.js`, `tables.js`, `customers.js`, `expenses.js`), `server/src/middleware/security.js`, and `server/src/utils/finance.js`.
- **Automated Tests:** Added unit tests under `server/tests/` (`finance.test.js`, `modules.test.js`, `security.test.js`).
- **Updated Frontend UX:** Improved Waiter, Cashier, Admin, GoogleMenu, SplitPaymentModal, and QuantityKeypadModal components.

## Features & Roles

- **Admin (`/admin`)**: Menu, category & stock management, staff & role permissions, table layout, daily/monthly revenue & expense analytics, database backup/restore, thermal receipt & shop settings.
- **Cashier (`/cashier`)**: Fast table & takeaway checkout, split payments (cash/card/credit), discounts, credit book (`/credit-book`), daily cash register & expense tracking, receipt printing.
- **Waiter (`/waiter`)**: Mobile-friendly table map, real-time order taking, extra items, order notes, table transfers, and instant kitchen notifications.
- **Kitchen (`/kitchen`)**: Real-time Kitchen Display System (KDS) with live Socket.IO order stream, elapsed time alerts, and one-tap order-ready status updates.
- **Courier (`/courier`)**: Delivery & takeaway queue, customer address/phone details, delivery status updates (`on_the_way`, `delivered`), and cash/card collection summary.
- **QR Menu (`/menu/qr` & `/menu`)**: Contactless digital menu for guests with category navigation, product photos, prices, and multi-language support.

## Tech Stack

- **Frontend**: React 19, Vite, Tailwind CSS, Socket.IO Client, PWA (installable on tablets & phones)
- **Backend**: Node.js 20, Express, Sequelize ORM, Socket.IO, JWT Authentication
- **Database**: PostgreSQL 14+

---

## Quick Start (Docker Compose — Recommended)

### 1. Prepare environment file

```bash
cp .env.example .env
```

Edit `.env` and set strong values for `DB_PASS`, `SECRET_KEY`, `ROOT_PASSWORD`, and `CLOUD_SECRET`.
You can generate a strong random secret with:

```bash
node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
```

### 2. Start the stack

```bash
mkdir -p yedek uploads data
if [ ! -f data/machine-id ]; then cat /proc/sys/kernel/random/uuid | tr -d '-' > data/machine-id; fi
docker compose up -d --build
```

Or simply run the included helper script:

```bash
./baslat.sh
```

The application will be available at: **http://localhost:5624**

---

## Local Development (Node.js)

### Prerequisites

- Node.js 20+
- PostgreSQL 14+ running locally

### 1. Configure Backend

```bash
cd server
cp .env.example .env
# Edit server/.env with your PostgreSQL credentials and secrets
npm install
npm start
```

### 2. Run Frontend

```bash
cd client
npm install
npm run dev
```

Frontend dev server runs at **http://localhost:5555** (proxying `/api` and `/socket.io` to `http://127.0.0.1:3000`).

---

## First-Time Setup

1. Open the app and sign in with the default administrator account seeded on a fresh database:
   - **Username**: `admin`
   - **Password**: `123`
2. The **First-Time Setup Wizard** will appear automatically:
   - Enter your **Business Name**.
   - Set a **new Admin Password** (strongly recommended).
   - Select your **Business Type** (Restaurant, Patisserie, Cafe, or Fast Food).
3. Start adding your categories, products, tables, and staff accounts from the Admin Dashboard.

## Helper Scripts

| Script | Description |
| :--- | :--- |
| `./baslat.sh` | Builds the Docker image and starts all services |
| `./durdur.sh` | Stops running Docker containers |
| `./guncelle.sh` | Rebuilds and restarts services after pulling updates |
