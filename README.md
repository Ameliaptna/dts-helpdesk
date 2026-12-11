# DTS Helpdesk

Website helpdesk dengan HTML/CSS/JavaScript, Node.js + Express, SQLite, upload lampiran, login IT, tracking tiket, balasan teknisi, dan notifikasi email opsional.

## Menjalankan di Windows

1. Install Node.js versi LTS dari https://nodejs.org/.
2. Ekstrak folder `dts-helpdesk-project` ke lokasi yang mudah, misalnya `C:\Users\Nama\Downloads\dts-helpdesk-project`.
3. Buka folder itu di VS Code: **File → Open Folder**.
4. Buka terminal VS Code (**Terminal → New Terminal**), pastikan terminal berada di folder yang berisi `package.json`.
5. Jalankan:

   ```powershell
   npm install
   ```

6. Salin `.env.example` menjadi `.env`. Kamu bisa mulai tanpa mengatur SMTP; fitur email akan dilewati sampai SMTP dikonfigurasi.
7. Jalankan:

   ```powershell
   npm start
   ```

8. Buka http://localhost:3000 di browser.

## Login IT awal

- Email: `it@dts.co.id`
- Password: `GantiPassword123!`

**Penting:** Ganti password awal dan `SESSION_SECRET` di `.env` sebelum dipakai selain demo lokal. Login contoh ini adalah satu akun admin yang dikonfigurasi melalui environment, bukan sistem pengelolaan banyak akun.

## Email notifikasi (opsional)

Isi `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, dan `MAIL_FROM` pada `.env`. Untuk Gmail, gunakan App Password, bukan password utama akun. Email konfirmasi dan pembaruan status/balasan akan dikirim jika SMTP telah dikonfigurasi dengan benar.

## Database

SQLite otomatis dibuat pada `data/helpdesk.sqlite` saat server pertama kali berjalan. Data tiket dan aktivitas tersimpan lokal. Database awal akan berisi satu tiket contoh `HD-2026-0143` agar tampilan tracking/dashboard dapat langsung diuji.

## Catatan

- Desain dibuat mengikuti referensi visual yang diberikan, namun ukuran font dan jarak dapat terlihat sedikit berbeda tergantung ukuran layar, browser, dan font sistem.
- Ini fondasi aplikasi untuk pengembangan. Sebelum dipakai produksi, tambahkan HTTPS, pembatasan percobaan login, kebijakan retensi lampiran, backup database, dan manajemen akun/role IT yang lebih lengkap.
