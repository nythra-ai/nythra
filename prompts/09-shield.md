# Fase 09 — Shield v1 (keamanan, defensif saja)

## Tujuan
Pemeriksaan keamanan pasif yang menghasilkan laporan bernilai A–F dengan bukti, cara
memperbaiki, dan rujukan standar. Tidak ada satu pun fitur ofensif.

## Bergantung pada
Fase 05 (tugas), fase 06 (perisai internal, pengambilan halaman), fase 03 (kuota).

## Kerjakan
1. **Site Check (pasif)**: header keamanan (CSP, HSTS, X-Frame-Options/frame-ancestors,
   Referrer-Policy, Permissions-Policy, X-Content-Type-Options), HTTPS dan redirect, atribut
   cookie, SPF/DMARC/DKIM lewat DNS-over-HTTPS, `security.txt`. Hanya request biasa seperti
   pengunjung; tidak ada probing, fuzzing, atau tebak path sensitif (itu v2 dengan verifikasi domain).
   Mesin pengambilan dan pemeriksaan dibuat sebagai modul bersama karena dipakai Visibility Check.
2. **Dependency Check**: input `package.json`/lockfile (upload) atau repo GitHub publik.
   Cek kerentanan lewat OSV.dev, deteksi typosquatting (kemiripan nama dengan paket populer),
   paket mencurigakan (baru, unduhan sangat rendah, script install), risiko dependency confusion.
3. **Secret Leak Check**: 100% di browser (pola + entropi) untuk teks/file yang ditempel user;
   tidak ada isi yang dikirim ke server. Setiap temuan disertai panduan rotasi kunci untuk
   layanan yang terdeteksi. Rahasia tidak pernah disimpan atau dicatat.
4. **CI/CD Check**: file GitHub Actions: action tidak di-pin ke SHA, `pull_request_target`
   berbahaya, injeksi ekspresi `${{ }}` ke `run`, `permissions` terlalu luas, rahasia di log.
5. **Prompt Injection Scanner**: memeriksa teks/halaman memakai modul perisai internal (fase 06).
6. **Laporan**: nilai A–F dengan rumus yang terdokumentasi, setiap temuan punya bukti
   (header/baris/nilai asli), dampak, cara memperbaiki, rujukan OWASP/CWE/MITRE ATT&CK yang
   benar. Ekspor PDF, link share (memakai Library di fase 12; sampai itu jadi, share disembunyikan,
   bukan dipalsukan). Tombol "Ask Nythra how to fix this".
7. **Pagar**: tolak permintaan memeriksa/menyerang sistem pihak lain di luar cek pasif;
   tidak ada eksploit, payload, atau pemindaian port. Kuota 5 cek/hari.
8. **Atribusi**: konten yang diadaptasi dari repo keamanan berlisensi Apache-2.0 diberi atribusi
   sesuai aturan di `CLAUDE.md`. Kalau aturan lisensi bertentangan dengan aturan itu, tanya user.

## Tidak termasuk
Cek aktif, verifikasi domain, MCP & Skill Check, Contract Check, Security Watch (semua v2).

## Kriteria selesai
- Site Check dijalankan ke situs uji yang kamu kendalikan dengan header sengaja salah dan
  benar: nilai dan temuan sesuai (tes otomatis), plus satu situs publik nyata untuk bukti.
- Dependency Check pada lockfile uji dengan paket rentan yang diketahui → CVE/GHSA asli dari OSV muncul.
- Secret Leak Check: tes memastikan tidak ada request jaringan yang membawa isi teks.
- CI/CD Check menemukan masalah di workflow uji yang sengaja rentan.
- PDF laporan bisa diunduh dan dibuka.
