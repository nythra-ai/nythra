# Fase 10 — Visibility Check v1 (SEO + siap AI), tanpa AI

## Tujuan
Memeriksa apakah sebuah situs mudah ditemukan Google dan siap dibaca crawler AI, lalu memberi
file perbaikan siap pakai. Seluruh v1 jalan tanpa model AI ($0).

## Bergantung pada
Fase 09 (modul pengambilan + Site Check bersama), fase 05 (tugas), fase 03 (kuota).

## Kerjakan
1. **SEO Basics**: title, meta description, canonical, struktur heading, alt gambar,
   robots.txt, sitemap, rantai redirect, hreflang, Open Graph, dan **JS rendering gap**
   (bandingkan konten HTML awal dengan yang hanya muncul lewat JavaScript; jelaskan batas
   pengecekan bila render penuh tidak tersedia di plan gratis).
2. **Speed**: PageSpeed Insights API + CrUX API (data lapangan bila ada; katakan jujur bila
   CrUX tidak punya data untuk situs itu). Kunci API Google dari secret.
3. **Schema**: deteksi dan validasi JSON-LD/microdata terhadap tipe Schema.org yang umum
   (generate JSON-LD adalah v2).
4. **AI Ready**: aturan robots.txt untuk bot AI utama (daftar disimpan di konfigurasi, mudah
   diperbarui), keberadaan dan format `llms.txt`.
5. **Fix Kit**: file siap pakai sesuai temuan: robots.txt, llms.txt, sitemap.xml, tag meta,
   dan kerangka JSON-LD yang terisi dari data halaman (bukan karangan). Bisa diunduh satu-satu
   atau ZIP.
6. **Full Site Check**: satu laporan gabungan Shield Site Check + Visibility Check memakai
   mesin yang sama (tanpa mengambil halaman dua kali).
7. **Sopan sebagai crawler**: patuhi robots.txt, ≤ 1 request/detik, User-Agent jujur yang
   menyebut Nythra dan link penjelasan. Satu halaman per cek (multi-halaman v2).

## Tidak termasuk
Generate JSON-LD penuh, citability, accessibility tree, WebMCP, Drift Watch, crawl multi-halaman (v2).

## Kriteria selesai
- Jalankan ke landing Nythra sendiri (lokal/preview) dan situs uji yang sengaja punya masalah:
  temuan sesuai kondisi nyata (tes otomatis untuk situs uji).
- Speed menampilkan data asli dari PageSpeed Insights.
- File Fix Kit valid (robots.txt dan sitemap lolos validasi, JSON-LD lolos parser).
- Tes: tidak ada panggilan model AI di seluruh alur (cek ledger kosong untuk fitur ini).
