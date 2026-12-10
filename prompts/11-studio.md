# Fase 11 — Studio v1: Design Review + Slop Check

## Tujuan
Dua alat desain: penilaian desain dari screenshot (dengan AI) dan pengecekan ciri "bikinan AI"
serta keterbacaan (tanpa AI).

## Bergantung pada
Fase 03 (gerbang AI, kuota), fase 04 (chat untuk tanya lanjutan).

## Kerjakan
1. **Design Review**: user mengunggah screenshot (PNG/JPG, batas ukuran). Model dengan
   kemampuan gambar menilai **6 dimensi** dengan bobot terbesar pada konsep. Kriteria dan bobot
   ditulis sendiri (ide boleh dari huashu-design, MIT; jangan salin prompt-nya), disimpan di file
   yang mudah ditinjau. Hasil: skor per dimensi + **radar chart**, **Keep / Fix / Quick Wins**
   yang merujuk ke bagian gambar yang nyata. Model diminta menyebut ketidakpastian, bukan
   mengarang detail yang tidak terlihat. Kuota 5/hari.
2. **Slop Check** (tanpa AI, lampu merah/kuning/hijau):
   - ciri desain "bikinan AI": gradasi ungu, glow/neon berlebihan, emoji sebagai ikon, kartu
     bergaris kiri, label kapital di atas setiap judul, dsb. (daftar aturan di file terpisah);
   - keterbacaan: font < 14px, kontras teks < 4.5:1 (WCAG AA).
   Usulkan ke user bentuk input sebelum membangun: URL (analisis HTML/CSS yang diambil) atau
   HTML yang ditempel dan dirender di iframe sandbox di browser user untuk membaca style yang
   terhitung. Jelaskan batas tiap pilihan dengan jujur.
3. Setiap temuan menunjuk elemen/nilai nyata (selector, ukuran font, pasangan warna + rasio).
4. Tombol "Ask Nythra how to fix this" ke chat dengan konteks temuan.
5. Gambar yang diunggah tidak disimpan kecuali user menyimpan hasil ke Library; ikut
   "Delete all my data".

## Tidak termasuk
Three Directions, Deck Maker, Taste Memory, Sites, Promo Film (v2/v3).

## Tanyakan ke user
Bentuk input Slop Check; 6 dimensi dan bobot Design Review (beri usulan, user yang memutuskan).

## Kriteria selesai
- Design Review dengan model asli pada 2 screenshot nyata yang berbeda kualitasnya: skor
  dan saran berbeda secara masuk akal, radar tampil, kuota ditegakkan.
- Slop Check pada halaman uji yang sengaja punya font kecil, kontras buruk, dan ciri AI:
  semua terdeteksi dengan nilai yang benar (dibandingkan hitungan WCAG independen di tes);
  halaman bersih tidak menghasilkan temuan palsu.
- Tes: Slop Check tidak memanggil model AI.
