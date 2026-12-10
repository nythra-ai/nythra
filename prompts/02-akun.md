# Fase 02 — Akun dan sesi

## Tujuan
User bisa masuk, keluar, dan menghapus seluruh datanya. Tamu tetap bisa memakai Nythra secara terbatas.

## Bergantung pada
Fase 01 (api, D1, kerangka `/app`).

## Kerjakan
1. **Login Google.** OAuth 2.0 Authorization Code + PKCE + `state`, ditangani di Worker.
   Simpan hanya yang perlu (id Google, email, nama tampilan). Tidak meminta scope selain profil/email.
2. **Kode email 6 digit.** Kirim lewat Resend. Kode di-hash di D1, kedaluwarsa 10 menit, sekali
   pakai, maksimal 5 percobaan, rate limit per email dan per IP. Turnstile wajib di form minta kode.
3. **Sesi.** Cookie HttpOnly, Secure, SameSite=Lax, 30 hari, ditandatangani HMAC; sesi juga
   tercatat di D1 supaya bisa dicabut. Rotasi id sesi saat login. Proteksi CSRF untuk semua
   request yang mengubah data.
4. **Tamu.** Identitas tamu sementara (cookie acak) untuk kuota tamu; tidak menyimpan data
   pribadi. Saat tamu login, tidak ada penggabungan data diam-diam.
5. **Halaman akun** (`/app/account`): email, metode login, daftar perangkat/sesi aktif,
   **Log out everywhere**, **Delete all my data**.
6. **Delete all my data.** Konfirmasi eksplisit (ketik kata konfirmasi), lalu hapus semua baris
   milik user di semua tabel + objek R2 + sesi. Buat satu registri penghapusan yang wajib
   diperluas oleh setiap fase berikutnya. Kirim email konfirmasi penghapusan.
7. **Audit log** untuk login, logout, penghapusan (tanpa menyimpan kode/token).
8. **Rate limit** di D1 (pola Ostrak) untuk endpoint auth.

## Tidak termasuk
Kuota pemakaian AI (fase 03). Pemulihan akun via guardian (Nanti).

## Tanyakan ke user
Client ID Google dan domain Resend (user yang membuat; kamu memberi langkah-langkahnya).
Selama domain belum ada, pakai alamat pengirim uji Resend dan origin localhost.

## Kriteria selesai
- Playwright: login lewat kode email asli (baca kode dari inbox uji atau endpoint uji yang hanya
  aktif di dev), logout, logout semua perangkat (sesi lain ikut mati), hapus data (semua baris
  user hilang, dicek lewat query D1).
- Login Google dites manual oleh user (OAuth asli) dan dicatat di laporan.
- Tes kasus ditolak: kode salah 5x, kode kedaluwarsa, Turnstile gagal, cookie dipalsukan.
