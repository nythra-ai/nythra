# Fase 01 — Fondasi

## Tujuan
Menyiapkan kerangka yang dipakai semua fase berikutnya: repo, Worker API dengan D1, jalur dev
lokal web + API, dan kerangka UI aplikasi. Belum ada fitur untuk user di fase ini.

## Bergantung pada
Landing page di `web/` (selesai). Baca `CLAUDE.md` bagian Stack dan Landing page.

## Kerjakan
1. **Git.** Kalau folder belum jadi repo git, tanya user dulu, lalu `git init` + `.gitignore`
   (`node_modules`, `.next`, `.wrangler`, `.env*`, `.dev.vars`).
2. **Struktur.** Usulkan ke user sebelum membuat:
   - `web/` tetap Next.js (landing + UI aplikasi di bawah route `/app`).
   - `api/` Cloudflare Worker (TypeScript, router ringan; usulkan Hono atau router sendiri,
     beri alasan).
   - Tipe bersama antara web dan api (folder `shared/` atau workspace npm), tanpa menduplikasi tipe.
3. **D1.** Skema awal + sistem migrasi (wrangler migrations). Tabel dasar: `users`, `sessions`,
   `rate_limits`, `audit_log`. Konvensi: id acak (bukan auto-increment yang bisa ditebak),
   timestamp UTC, kolom `deleted_at` hanya bila memang perlu.
4. **Konfigurasi.** Satu file konfigurasi untuk semua angka kuota/anggaran (lihat prompt induk).
   Rahasia lewat `.dev.vars` lokal dan `wrangler secret` di produksi; buat `.dev.vars.example`
   tanpa nilai.
5. **Dev lokal.** Satu perintah untuk menjalankan web + api bersama. Web memanggil api lewat
   URL dari env. CORS hanya mengizinkan origin web sendiri.
6. **Deploy target.** Cek dokumentasi terbaru cara deploy Next.js 16.5 ke Cloudflare
   (mis. OpenNext untuk Cloudflare) vs ekspor statis untuk landing. Laporkan pilihan + alasan
   sebelum memasang apa pun. Jangan deploy ke produksi di fase ini.
7. **Kerangka UI `/app`.** Layout aplikasi (sidebar ruang kerja, area utama, header akun)
   memakai bahasa desain landing. Ruang kerja yang belum dibangun **tidak ditampilkan**.
   Halaman `/app` untuk sekarang cukup menampilkan status koneksi ke api (`/health`) yang asli.
8. **Endpoint `/health`** di api: versi, waktu server, status D1 (query nyata).
9. **Tes.** Playwright: buka `/app`, status api tampil dari respons asli. Tes landing lama tetap lolos.

## Tidak termasuk
Login, AI, kuota (fase berikutnya). Jangan mengubah tampilan landing.

## Tanyakan ke user
Struktur folder final, pilihan router Worker, cara deploy web.

## Kriteria selesai
- `npm run dev` (atau setara) menjalankan web + api; `/app` menampilkan status asli dari D1.
- Migrasi D1 bisa dijalankan ulang dari nol.
- tsc, eslint, build web, `wrangler deploy --dry-run` lolos.
- Tes Playwright fase ini + tes landing lolos.
