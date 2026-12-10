# Fase 04 — Chat sebagai pintu perintah

## Tujuan
Chat yang dipakai di semua ruang kerja untuk memberi perintah, bertanya, dan meminta perbaikan.
Bukan chatbot terpisah: chat inilah pintu masuk ke ruang kerja dan rencana (fase 05).

## Bergantung pada
Fase 03 (gerbang AI, kuota, anggaran).

## Kerjakan
1. **Percakapan** tersimpan di D1 (user login) atau hanya di sesi tamu (tamu). Daftar
   percakapan, ganti judul, hapus. Ikut "Delete all my data".
2. **Streaming** jawaban dari Worker ke browser (SSE atau stream fetch). Tombol **Stop**
   benar-benar membatalkan request ke model (biaya berhenti dihitung).
3. **Copy** (teks/markdown) dan **Regenerate** (menghitung kuota lagi, jawaban lama tetap ada
   sebagai versi).
4. **Render** markdown aman (tanpa HTML mentah dari model), blok kode dengan tombol copy.
5. **Konteks ruang kerja**: chat tahu sedang dibuka dari ruang kerja mana dan bisa menerima
   lampiran konteks (mis. temuan laporan) lewat API yang dipakai tombol
   **"Ask Nythra how to fix this"** di fase-fase berikutnya. Bangun API-nya sekarang, pasang
   tombolnya di fitur yang memakainya nanti.
6. **System prompt** Nythra: jujur soal batas, menyebut "I couldn't confirm this" bila tidak
   yakin, tidak berpura-pura sudah menjalankan tindakan, menolak permintaan ofensif. Tulis
   sendiri; simpan di file terpisah yang mudah ditinjau.
7. **Low-power mode & kuota** tampil di chat dengan jujur (model apa yang menjawab, sisa kuota).
8. Aksesibilitas: navigasi keyboard, fokus jelas, `aria-live` untuk jawaban yang mengalir.

## Tidak termasuk
Rencana dan tugas latar belakang (fase 05). Pencarian web (fase 06).

## Kriteria selesai
- Playwright dengan model asli: kirim pesan → jawaban mengalir; Stop di tengah → berhenti dan
  ledger mencatat biaya sebagian; Copy menyalin; Regenerate membuat versi baru dan memakan kuota;
  tamu kena batas ~5 pesan.
- Tes injeksi markdown/HTML dari jawaban model tidak dieksekusi.
