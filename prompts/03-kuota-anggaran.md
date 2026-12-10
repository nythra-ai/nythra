# Fase 03 — Kuota, anggaran AI, dan admin dasar

## Tujuan
Semua pemakaian yang memakan biaya (AI, Tavily, email) lewat satu gerbang yang menegakkan
kuota dan anggaran, mencatat biaya, dan bisa dihentikan admin kapan saja.

## Bergantung pada
Fase 02 (user, tamu, sesi).

## Kerjakan
1. **Klien OpenRouter** di Worker: streaming, timeout, retry terbatas, catat token in/out dan
   biaya nyata dari respons. Model dipilih lewat konfigurasi: Haiku default, Sonnet untuk
   riset/analisis, model lebih murah dan model gratis sebagai cadangan.
2. **Anggaran harian global** (default $2/hari, reset 00:00 UTC):
   - normal → model default;
   - ≥ 80% → model lebih murah;
   - 100% → model gratis, UI menampilkan "low-power mode" dengan jujur.
   Cek anggaran **sebelum** memanggil model (perkiraan biaya), catat biaya **sesudah** (biaya asli).
3. **Kuota per user dan per IP** (pesan, riset, upload, dll. dari file konfigurasi). Atomik di D1
   (tidak bisa dilewati dengan request paralel). Tamu dihitung per IP + cookie tamu.
   Respons ditolak menyebut sisa kuota dan kapan reset.
4. **Klien Tavily** dengan batas bulanan (~900), cache 24 jam per query yang dinormalisasi,
   hitungan pemakaian di D1.
5. **Ledger biaya**: setiap panggilan AI/Tavily/email tercatat (user/tamu, fitur, model,
   token, biaya, waktu). Bukan log teks bebas.
6. **Admin dasar** (`/app/admin`, hanya email admin di konfigurasi): biaya hari ini dan 30 hari,
   per fitur dan per model; sisa Tavily bulan ini; user aktif; status low-power; tombol
   **Pause** (menghentikan semua panggilan berbayar seketika, UI user menampilkan status jujur).
   Pause boleh langsung; membuka kembali (Unpause) juga langsung di fase ini (guardian di fase 12).
7. **Meter kuota untuk user**: sisa kuota hari ini tampil di UI aplikasi.

## Tidak termasuk
Guardian + timelock (fase 12). Pembayaran.

## Kriteria selesai
- Tes unit: hitungan anggaran, perpindahan model 80%/100%, reset harian, kuota atomik
  (uji paralel), cache Tavily.
- Playwright: panggilan AI asli tercatat di ledger dengan biaya asli; kuota habis → ditolak
  dengan pesan jelas; Pause → panggilan berikutnya ditolak dan UI menampilkan status; admin
  tidak bisa dibuka oleh non-admin.
- Anggaran uji diatur kecil supaya tes tidak menghabiskan uang.
