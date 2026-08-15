# PANCAA CODINGG V9.0 PREMIUM

## Local / Termux
```bash
npm install
npm start
```
Buka `http://127.0.0.1:3000`.

## Vercel
1. Import repository/folder ini ke Vercel.
2. Build Command: kosong/default.
3. Output Directory: kosong/default.
4. Vercel akan memakai `api/index.js` + `vercel.json`.
5. Isi Environment Variables: `SESSION_SECRET`, `PUBLIC_URL`, `APP_URL`, dan credential OAuth bila digunakan.
6. Untuk domain custom, pasang domain di Vercel lalu set `PUBLIC_URL`/`APP_URL` ke URL HTTPS final.

## Catatan
Vercel serverless memiliki filesystem sementara. Data yang harus persisten (database JSON, uploads, plugin upload) sebaiknya dipindahkan ke database/object storage persisten sebelum dipakai sebagai produksi skala besar.
