# Fase 07 — File Lab

## Tujuan
User mengolah PDF, Word, Excel, CSV, PowerPoint, dan TXT. File dibuka di browser user; angka
dihitung oleh kode, bukan ditebak AI.

## Bergantung pada
Fase 05 (rencana/tugas), fase 06 (perisai internal), fase 04 (chat).

## Kerjakan
1. **Parsing di browser** (Web Worker supaya UI tidak macet): PDF (teks), DOCX, XLSX/CSV, PPTX, TXT.
   Batas 10 MB, cek tipe dari isi file (bukan hanya ekstensi). PDF hasil scan tanpa lapisan
   teks: beri tahu dengan jujur bahwa belum didukung (OCR di luar v1).
2. **Hitungan oleh kode**: jumlah, rata-rata, filter, grup, pivot sederhana, persentase,
   perbandingan antar kolom. Model hanya memilih operasi dan menjelaskan hasil; angka di jawaban
   berasal dari hasil eksekusi kode dan ditampilkan bersama rumus/operasinya.
3. **Kirim seperlunya**: hanya potongan yang dibutuhkan tugas yang dikirim ke model, setelah
   lewat perisai internal. Tampilkan ke user apa yang dikirim.
4. **Grafik** dari hasil hitungan (library grafik ringan, bukan gambar buatan AI).
5. **Bandingkan dua dokumen**: perbedaan teks dan perbedaan angka/tabel.
6. **Ekspor hasil**: CSV/XLSX untuk tabel, PNG/SVG untuk grafik, Markdown/PDF untuk ringkasan.
7. **Penyimpanan**: secara default file tidak diunggah ke server. Kalau user menyimpan hasil ke
   Library, yang disimpan hasilnya (dan file hanya bila user memilih), di R2, ikut
   "Delete all my data".
8. Kuota: 10 upload/hari (konfigurasi).

## Tidak termasuk
OCR, file > 10 MB, format lain.

## Kriteria selesai
- Playwright dengan file uji asli (buat file contoh yang jujur, bukan data karangan yang
  disajikan sebagai data nyata): tiap format terbaca; pertanyaan angka di Excel/CSV dijawab
  dengan angka yang sama persis dengan hitungan independen di tes; grafik muncul; perbandingan
  dua dokumen menunjukkan perbedaan yang benar; ekspor bisa dibuka.
- Tes: file > 10 MB dan file palsu (ekstensi tidak cocok) ditolak; tidak ada request yang
  membawa isi file utuh ke server tanpa persetujuan.
