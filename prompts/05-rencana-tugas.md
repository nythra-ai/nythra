# Fase 05 — The Plan, Tasks, checkpoint, jejak kerja, izin

## Tujuan
Tugas besar tidak langsung jalan: Nythra menyusun rencana, user menyetujui, lalu tugas berjalan
di latar belakang, bisa dilanjutkan dari titik terakhir, dan meninggalkan jejak kerja yang bisa diperiksa.

## Bergantung pada
Fase 04 (chat), fase 03 (gerbang biaya).

## Kerjakan
1. **The Plan** (kartu rencana): langkah-langkah, perkiraan pemakaian kuota/biaya, sumber atau
   file yang akan dipakai. Tombol **Approve**, **Edit** (ubah langkah sebelum jalan), **Cancel**.
   Tidak ada langkah yang jalan sebelum Approve.
2. **Mesin tugas** di Cloudflare. Cek batas plan gratis terbaru lalu usulkan ke user mekanisme
   yang dipakai (mis. Durable Objects, Queues, atau Cron + D1) beserta alasannya, sebelum membangun.
   Tugas harus tahan terhadap batas waktu/CPU Worker: dipecah per langkah.
3. **Status**: Waiting → Running → Done / Failed / Cancelled. Papan **Tasks** di `/app/tasks`
   menampilkan status asli dan progres per langkah.
4. **Checkpoint**: hasil setiap langkah tersimpan; tugas yang gagal atau terputus bisa
   **Resume** dari langkah terakhir yang sukses tanpa mengulang biaya langkah sebelumnya.
5. **Jejak kerja "How I got this"**: daftar langkah, sumber/file yang dipakai, model, waktu,
   biaya per langkah. Tampil di hasil tugas.
6. **Izin dari user** (per tugas, dengan default dari pengaturan): wajib rencana untuk tugas
   besar, situs yang boleh/dilarang dicari, "hanya dari file saya". Mesin tugas menegakkan izin
   di setiap langkah (fail closed).
7. **Notifikasi** saat tugas selesai/gagal: notifikasi browser (dengan izin) + email (Resend, bisa dimatikan).
8. Ikut "Delete all my data". Tugas yang sedang jalan dibatalkan saat data dihapus.

## Tidak termasuk
Isi langkah spesifik ruang kerja (riset, file, dsb.); fase ini menyediakan mesinnya dan satu
jenis tugas uji sederhana yang asli (mis. merangkum beberapa pesan chat dalam beberapa langkah).

## Tanyakan ke user
Mekanisme mesin tugas; batas langkah dan durasi per tugas.

## Kriteria selesai
- Playwright: minta tugas → kartu rencana muncul → Approve → status berubah sampai Done,
  jejak kerja tampil dengan biaya asli; Cancel menghentikan tugas; tugas yang dipaksa gagal di
  langkah 2 bisa Resume dari langkah 2; izin "dilarang" benar-benar memblokir langkah.
- Tes: tidak ada langkah yang jalan tanpa Approve (termasuk lewat API langsung).
