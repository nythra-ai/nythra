# Fase 12 — Library + share, guardian + timelock, Status, rilis v1

## Tujuan
Menyimpan dan membagikan hasil kerja, mengamankan aksi admin yang berbahaya, membuka status
sistem ke publik, lalu merilis v1.

## Bergantung pada
Semua fase sebelumnya.

## Kerjakan
1. **Library** (`/app/library`): hasil riset, laporan Shield/Visibility, hasil File Lab dan
   Studio yang disimpan user. Cari, filter per ruang kerja, hapus. Ikut "Delete all my data".
2. **Share**: link publik acak yang tidak bisa ditebak, bisa dicabut kapan saja. Halaman share
   SSR (terbaca crawler) dengan `noindex` default. Sidik jari **"Unedited · verified"**: hash isi
   hasil ditandatangani server saat dibuat; halaman share memverifikasi ulang dan hanya
   menampilkan label itu bila isinya tidak berubah. Pasang share di fitur yang sebelumnya
   menyembunyikannya (Shield, dll.).
3. **Guardian + timelock v1** untuk aksi admin berbahaya (ganti kunci API, ubah anggaran/kuota,
   hapus data user lain, ubah daftar admin): propose → disetujui 2 dari 3 guardian (email di
   konfigurasi, login wajib) → timelock 24 jam → execute. Pause tetap boleh kapan saja oleh satu
   admin; Unpause sekarang lewat guardian. Semua langkah tercatat di audit log.
4. **Halaman Status** publik: status API, low-power mode, Pause, ruang kerja yang aktif,
   insiden terakhir. Data asli dari sistem, bukan teks statis.
5. **Halaman Limitations** publik: apa yang belum bisa dilakukan Nythra (selaraskan dengan
   daftar "What Nythra can't do yet" di landing).
6. **Landing → aplikasi**: link EARLY ACCESS / tombol masuk mengarah ke aplikasi. Kalimat di
   landing yang memakai bentuk "will" untuk fitur yang **sekarang sudah jalan** diubah ke bentuk
   sekarang; buat ulang `opengraph-image.png`; perbarui `llms.txt` otomatis lewat konstanta.
7. **Rilis**:
   - cek ketersediaan domain/merek "Nythra" bersama user, isi `SITE_URL`, siapkan domain
     Resend dan OAuth Google untuk domain produksi;
   - tinjauan keamanan menyeluruh (auth, sesi, CSRF, kuota, izin, rahasia, CORS, header
     keamanan situs sendiri, Shield Site Check ke situs sendiri harus A);
   - jalankan seluruh tes Playwright semua fase di build produksi;
   - deploy produksi **hanya setelah user menyetujui** daftar periksa rilis.

## Kriteria selesai
- Playwright: simpan hasil ke Library → share → buka di sesi tanpa login → label verified
  tampil; ubah isi di D1 secara langsung → label hilang; cabut link → 404.
- Guardian: aksi berbahaya tidak bisa dieksekusi sebelum 2 persetujuan + 24 jam (dites dengan
  jam yang bisa dimajukan di lingkungan uji), Pause tetap instan.
- Halaman Status berubah mengikuti Pause/low-power asli.
- Visibility Check dan Shield Site Check ke situs Nythra sendiri: tidak ada temuan merah.
- Daftar periksa rilis disetujui user, lalu deploy.
