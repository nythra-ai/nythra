# Fase 08 — Watchers

## Tujuan
Agen terjadwal yang memantau halaman, berita, atau kompetitor dan memberi tahu user hanya saat
ada perubahan yang berarti.

## Bergantung pada
Fase 05 (mesin tugas), fase 06 (pengambilan halaman + perisai), fase 03 (Tavily, anggaran).

## Kerjakan
1. **Jenis watcher**: halaman (URL tertentu, opsional bagian/selector), berita (topik lewat
   Tavily), kompetitor (kumpulan URL). Jadwal: harian atau mingguan (cek batas Cron Trigger
   plan gratis; satu cron membagi kerja ke banyak watcher secara bergiliran).
2. **Deteksi perubahan**: simpan snapshot teks yang dinormalisasi (bukan HTML mentah), diff,
   abaikan perubahan kosmetik (tanggal, iklan, token acak). Model hanya merangkum perubahan
   yang sudah terdeteksi oleh diff.
3. **Pemberitahuan**: email (Resend) + **inbox web** di `/app/inbox`. Email berisi ringkasan,
   link sumber, dan link berhenti berlangganan per watcher.
4. **Kelola**: buat (lewat kartu rencana), jeda, lanjutkan, hapus, lihat riwayat perubahan.
5. **Batas**: ~3 watcher aktif per user (konfigurasi); patuhi robots.txt, ≤ 1 request/detik
   per domain; watcher yang gagal berulang dijeda otomatis dan user diberi tahu.
6. **Biaya**: setiap jalan watcher lewat gerbang biaya; saat Pause admin atau low-power, watcher
   ditunda dengan jujur, bukan diam-diam dilewati.
7. Ikut "Delete all my data".

## Tidak termasuk
Drift Watch Visibility (v2), Security Watch (v2).

## Kriteria selesai
- Tes dengan halaman uji yang kamu kendalikan (mis. halaman lokal/Worker uji yang isinya bisa
  diubah): watcher mendeteksi perubahan asli, tidak berbunyi untuk perubahan kosmetik, email
  terkirim (inbox uji) dan muncul di inbox web.
- Playwright: buat, jeda, hapus watcher; batas 3 watcher ditegakkan.
- Tes: watcher menghormati robots.txt yang melarang.
