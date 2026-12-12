# Finance 2027 — Hybrid Architecture (Vercel + Google Apps Script)

Aplikasi keuangan pribadi berbasis **Hybrid Architecture**:
- **Frontend (`frontend/`)**: HTML/CSS/Vanilla JS statis yang di-host di Vercel.
- **API Proxy (`api/proxy.mjs`)**: Vercel Serverless Function yang menyembunyikan URL asli Google Apps Script, menangani CORS, dan mengikuti *redirect* `302` Google.
- **Backend & Database (`backend/`)**: Google Apps Script (`Code.gs`) sebagai JSON API murni yang terhubung ke Google Sheets & Gmail.

---

## Struktur Direktori

```text
├── frontend/
│   ├── index.html
│   ├── css/
│   │   └── style.css
│   └── js/
│       └── main.js
├── icons/
│   └── favicon.svg
├── backend/
│   ├── Code.gs
│   └── appsscript.json
├── api/
│   └── proxy.mjs
├── vercel.json
└── README.md
```

---

## 1. Deploy Backend (`backend/Code.gs`) di Google Apps Script

1. Buka Google Spreadsheet Anda → klik menu **Extensions → Apps Script**.
2. Salin isi [backend/Code.gs](backend/Code.gs) ke `Code.gs` di editor Apps Script.
3. Aktifkan tampilan manifest: buka **Project Settings** → centang **Show "appsscript.json" manifest file in editor**, lalu samakan isinya dengan [backend/appsscript.json](backend/appsscript.json).
4. Klik **Deploy → New deployment**:
   - **Select type**: `Web app`
   - **Execute as**: `Me` (`USER_DEPLOYING`)
   - **Who has access**: `Anyone` *(wajib agar dapat diakses oleh Vercel Serverless Proxy tanpa login Google)*
5. Klik **Deploy**, berikan izin akses Spreadsheet/Gmail jika diminta, lalu salin **Web app URL** (`https://script.google.com/macros/s/.../exec`).

> **Catatan Update Kode Backend:**
> Setiap kali Anda mengubah kode di `backend/Code.gs`, URL deployment lama tidak otomatis memakai kode terbaru. Klik **Deploy → Manage deployments → ikon Pensil (Edit) → Version: New version → Deploy** agar perubahan aktif pada URL yang sama.

---

## 2. Hubungkan Repository GitHub ke Vercel

1. Push seluruh isi proyek ini ke repository GitHub Anda.
2. Buka [Vercel Dashboard](https://vercel.com/dashboard) → klik **Add New... → Project**.
3. Import repository GitHub tersebut.
4. Pada **Framework Preset**, biarkan `Other` (karena routing statis & API sudah diatur oleh [vercel.json](vercel.json)), lalu klik **Deploy** (atau tambahkan Environment Variable terlebih dahulu pada langkah berikutnya).

---

## 3. Tambahkan Environment Variable `GAS_WEBAPP_URL` di Vercel

1. Di Vercel Dashboard proyek Anda, buka **Settings → Environment Variables**.
2. Tambahkan variabel baru:
   - **Key**: `GAS_WEBAPP_URL`
   - **Value**: URL Web App Google Apps Script (`https://script.google.com/macros/s/.../exec`)
   - **Environment**: centang `Production`, `Preview`, dan `Development`.
3. Klik **Save**, lalu lakukan **Redeploy** pada tab **Deployments** agar variabel lingkungan langsung terbaca oleh `api/proxy.mjs`.

---

## 4. Pengujian Lokal dengan `vercel dev`

1. Pastikan Vercel CLI sudah terpasang:
   ```bash
   npm i -g vercel
   ```
2. Login dan hubungkan folder proyek lokal ke proyek Vercel (atau buat file `.env.local`):
   ```bash
   vercel login
   vercel link
   ```
   Atau buat file `.env.local` di root proyek:
   ```env
   GAS_WEBAPP_URL=https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec
   ```
3. Jalankan server pengembangan lokal (menjalankan static frontend + serverless proxy `/api/proxy` sekaligus):
   ```bash
   vercel dev
   ```
4. Buka URL lokal yang tampil (biasanya `http://localhost:3000`) dan verifikasi health check API melalui:
   ```bash
   curl "http://localhost:3000/api/proxy?action=health"
   ```
