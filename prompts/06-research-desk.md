# Fase 06 — Research Desk (+ perisai internal)

## Tujuan
Riset web bersumber dan cek fakta yang berjalan sebagai tugas di latar belakang, menghasilkan
laporan dengan kutipan yang bisa diperiksa.

## Bergantung pada
Fase 05 (rencana + mesin tugas), fase 03 (Tavily, anggaran; riset memakai Sonnet).

## Kerjakan
1. **Alur**: pertanyaan → kartu rencana (sub-pertanyaan, perkiraan pencarian/biaya) → Approve →
   cari (Tavily) → baca halaman → saring → tulis laporan → cek fakta → selesai.
2. **Pengambilan halaman** dari Worker: patuhi robots.txt, batas ukuran, timeout, ≤ 1 request/detik
   per domain, hormati izin situs dari user, batas subrequest Worker (pecah per langkah).
3. **Perisai internal** (dipakai juga oleh File Lab dan Shield nanti): semua konten dari luar
   (halaman web, file) disaring sebelum masuk ke model: deteksi instruksi tersembunyi /
   prompt injection, buang skrip dan teks tak terlihat, tandai konten sebagai data, bukan
   perintah. Konten yang mencurigakan dicatat di jejak kerja dan tidak dipakai sebagai instruksi.
   Buat sebagai modul bersama dengan tes sendiri.
4. **Kutipan** [1][2] yang menunjuk ke sumber asli (URL, judul, tanggal akses, potongan teks
   yang mendukung). Setiap klaim penting diberi tanda **Verified** (didukung ≥ 1 sumber yang
   benar-benar memuat isi tersebut) atau **Couldn't confirm**. Verifikasi dilakukan dengan
   mencocokkan klaim ke teks sumber yang diambil, bukan dengan menanyakan ke model apakah benar.
5. **Laporan**: tampilan web + ekspor **Markdown, PDF, Word (.docx)**, dibuat dengan library
   yang jalan di browser atau Worker (cek ukuran dan lisensi).
6. **Jejak kerja** lengkap (pencarian, halaman dibaca, halaman ditolak + alasan).
7. Kuota: 5 riset/hari untuk user login (dari konfigurasi); tamu tidak bisa riset (atau sesuai
   konfigurasi). Tavily cache 24 jam dipakai.
8. Tombol **"Ask Nythra how to fix this"** / tanya lanjutan di laporan → chat dengan konteks laporan.

## Tidak termasuk
Riset dari file user (File Lab), pemantauan terjadwal (Watchers).

## Kriteria selesai
- Playwright dengan Tavily + model asli: satu riset nyata dari pertanyaan sampai laporan,
  kutipan bisa diklik ke sumber asli, minimal satu klaim Verified dan tanda Couldn't confirm
  muncul bila memang tidak ada sumber; ekspor tiga format bisa diunduh dan dibuka.
- Tes perisai: halaman uji berisi instruksi tersembunyi tidak mengubah perilaku riset dan
  tercatat di jejak kerja.
- Tes: situs yang dilarang user tidak pernah diambil.
