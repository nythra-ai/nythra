# Nythra — catatan project

## Aturan kerja (wajib)
- JANGAN membuat, mengubah, atau menghapus file/folder apa pun sebelum user menyuruh secara eksplisit. Boleh membaca dan memeriksa saja.
- Semua laporan, penjelasan, dan pertanyaan ke user pakai bahasa Indonesia. Konten yang dikirim ke publik (teks web, kode, commit, dokumen produk) pakai bahasa Inggris.
- Kalau user bilang "ntar dulu" / "jangan ke mana-mana", berhenti dan tunggu instruksi.
- File `.env` / `.dev.vars` milik project lain jangan dibaca.

## Status project (per 10 Desember 2026)
- **Nythra**: AI agent berbentuk web, **publik gratis**, **seluruh konten berbahasa Inggris** (target global). Nama kata ciptaan, nuansa lembut, misterius, gelap, partikel.
- Prinsip utama dari user: **bukan sekadar chatbot**. Setiap fitur harus benar-benar berfungsi dari ujung ke ujung dengan data asli (tanpa tombol palsu atau "coming soon" yang disamarkan) dan dites otomatis di browser asli (Playwright) sebelum dianggap selesai.
- Kode dimulai dari **landing page** di folder `web/` (Next.js). Adegan 1–6 selesai dan landing siap rilis (optimasi, tampilan cadangan, logo/ikon, SEO, copy dikonfirmasi); tinggal domain + `SITE_URL` (lihat bagian Landing page). Git lokal aktif (branch `main`); GitHub diurus di akhir (fase 12), bersama domain.
- **Cara membangun (diputuskan):** per fase memakai prompt di `prompts/` (`00-master.md` + satu file per fase, 01–12). **Fase 01 (fondasi), 02 (akun), 03 (kuota & anggaran), 04 (chat), 05 (rencana & tugas), 06 (Research Desk), 07 (File Lab), 08 (Watchers) selesai.** Berikutnya fase 09 (Shield).

## Struktur & perintah
- Workspace npm di root: `web/` (Next.js, **ekspor statis**), `api/` (Cloudflare Worker **Hono** + D1, sekaligus menyajikan `web/out` sebagai file statis di domain yang sama; `run_worker_first` hanya untuk `/api/*`), `shared/` (tipe API + `limits.ts`, satu-satunya tempat angka kuota/anggaran), `e2e/` (Playwright).
- Alasan ekspor statis: plan gratis Workers membatasi CPU 10 ms/request, render React di server berisiko; file statis gratis dan tidak memakan CPU. Konsekuensi: tidak ada render server di web; halaman dinamis dirender di browser atau oleh API Worker. `cacheComponents` dimatikan (bentrok dengan ekspor); route robots/sitemap/llms.txt memakai `force-static`.
- Web memanggil API di origin yang sama (`/api/...`); saat dev, Next meneruskan `/api/*` ke `wrangler dev` (port 8787), jadi tanpa CORS.
- Perintah (dari root): `npm run dev` (web :3210 + api :8787, migrasi lokal otomatis), `npm run check` (tsc + eslint semua), `npm run build` (ekspor web + dry-run deploy Worker), `npm run test:unit` (Vitest, logika murni di `api/test/`), `npm run test:e2e` (Playwright, menyalakan build + 2 Worker uji sendiri di :8788 dan :8789 dengan D1 terpisah `api/.wrangler/e2e-*`, nilai uji tetap di `api/scripts/e2e-serve.mjs`, tidak membaca `.dev.vars`; proyek `webgl`, `no-webgl`, `no-js`).
- D1: migrasi di `api/migrations/`; `database_id` di `api/wrangler.jsonc` masih placeholder, ganti saat rilis. Rahasia lokal di `api/.dev.vars` (contoh: `.dev.vars.example`), produksi lewat `wrangler secret`.
- Versi paket visual landing (three, drei, fiber, postprocessing, gsap, lenis) dikunci persis; jangan dinaikkan tanpa cek visual.
- Konfigurasi Worker: variabel publik di `vars` `wrangler.jsonc` (`ENVIRONMENT`, `APP_ORIGIN` daftar origin dipisah koma, yang pertama alamat publik; `TURNSTILE_SITE_KEY`, `EMAIL_FROM`, `GOOGLE_CLIENT_ID`, `EMAIL_SEND_IN_DEV`), rahasia (`SESSION_SECRET` ≥ 32 karakter, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, `GOOGLE_CLIENT_SECRET`) di `.dev.vars`/`wrangler secret`. Nilai kosong = fitur mati (fail closed), dibaca di `api/src/lib/config.ts`. `api/.dev.vars` lokal sudah dibuat (secret acak + kunci uji Turnstile).
- Fase 02 (akun): kode email 6 digit (HMAC di D1, 10 menit, sekali pakai, maks 5 coba, rate limit per email/IP di D1), Turnstile wajib, sesi cookie `__Host-nythra_session` (HttpOnly, Secure, Lax, 30 hari, ditandatangani HMAC, di D1 disimpan SHA-256 tokennya, rotasi saat login), CSRF (mutasi wajib JSON + Origin sendiri/`APP_ORIGIN`), cookie tamu `__Host-nythra_guest` (acak, tanpa data pribadi, tidak digabung saat login), audit log. Halaman `/app/login` dan `/app/account`. Di dev, email masuk **dev outbox** (`GET /api/dev/outbox?to=`, 404 di produksi); `EMAIL_SEND_IN_DEV=1` + `RESEND_API_KEY` untuk kirim sungguhan.
- Fase 03 (gerbang): **semua panggilan berbayar wajib lewat gerbang** `api/src/lib/gateway.ts` (`startAi`) dan `tavily.ts` (`tavilySearch`); jangan panggil OpenRouter/Tavily langsung. Urutan: Pause → kuota (atomik di D1, `quota.ts`, per user/tamu/IP, ditolak dengan sisa + jam reset) → anggaran (`budget.ts`: reservasi estimasi sebelum, biaya asli dari `usage.cost` OpenRouter sesudah) → ledger (`ledger`). Model per peran di `shared/src/models.ts`: **Sonnet 5.5 default dan analisis, Haiku 5.5 mulai 80% anggaran** (keputusan user 10 Des 2026: jangan model yang terlalu irit; saldo OpenRouter diisi $10), **model gratis dikunci ke `nvidia/nemotron-3.5-super-vl:free` dengan `reasoning` dimatikan** (keputusan user; router `openrouter/free` sempat memilih model 1.7B). Tavily: cache 24 jam bersama, batas kredit bulanan atomik. Email: batas 90/hari, tercatat di ledger, **tidak ikut Pause** (login tetap jalan). Admin `/app/admin` (email di `ADMIN_EMAILS`, rahasia; selain admin dapat 404): biaya hari ini/30 hari, Tavily, email, user aktif, Pause/Unpause, uji panggilan AI/pencarian asli. `/api/status` + meter "Left today" + banner jujur (paused/cheaper/low-power); meter hanya menampilkan kuota yang fiturnya sudah jalan (`LIVE_QUOTAS` di `routes/status.ts`).
- Kunci di `api/.dev.vars`: `OPENROUTER_API_KEY`, `TAVILY_API_KEY` (sudah diisi user), `ADMIN_EMAILS`. Worker e2e membaca hanya dua kunci provider itu dari `.dev.vars`, dengan angka uji kecil (`TEST_LIMITS`: anggaran $0,05/hari, 4 pesan/user; hanya berlaku saat `ENVIRONMENT=development`) dan admin uji `admin-e2e@example.test`. Tes AI/Tavily dilewati (skip) kalau kunci tidak ada.
- Fase 04 (chat): `/app/chat` (`web/src/app/app/chat/Chat.tsx`), API `api/src/routes/chat.ts` (`POST /api/chat` balas SSE: start/delta/done/error; `GET/PATCH/DELETE /api/conversations[/:id]`), tabel `conversations` + `messages` (migrasi 0004), prompt sistem `api/src/prompts/system.ts` (jujur, tidak pura-pura bertindak, ruang kerja yang belum jalan disebut belum ada, konteks lampiran = data). Tamu: riwayat hanya di sessionStorage tab (`nythra.guest-chat`), dikirim ulang ke server dan divalidasi, tidak disimpan. User login: tersimpan, baris ditulis hanya setelah gerbang mengizinkan. Stop = klien memutus stream → `cancel()` membatalkan panggilan OpenRouter; biaya sebagian dari endpoint generation. Regenerate = versi baru (`reply_to` sama), memakan kuota. Markdown jawaban: `react-markdown` + `skipHtml`, link hanya http/mailto, gambar jadi link (`web/src/components/Markdown.tsx`). Lampiran dari ruang kerja: `openChatWithContext(attachment, router.push)` di `web/src/lib/chat-context.ts` (lewat sessionStorage, bukan URL). Batas teks di `CHAT_LIMITS` (`shared/src/api.ts`).
- Fase 05 (tugas): mesin = **Cloudflare Workflows + D1** (keputusan user; Free: 3.000 langkah/hari, 10 ms CPU per langkah, 100 instance bersamaan). Binding `TASKS` (kelas `TaskWorkflow`, `api/src/tasks/workflow.ts`), satu instance per run (`<taskId>-r<run>`); state asli (status, checkpoint, jejak) di D1 (`tasks`, `task_steps`, `user_prefs`, migrasi 0005). Mesin di `api/src/tasks/engine.ts`: tiap langkah membaca ulang tugas dari D1 (Cancel/hapus data/izin berlaku di langkah berikut; langkah AI mengecek Cancel tiap 1,5 dtk), langkah `done` dilewati saat Resume (tidak bayar ulang), izin dicek sebelum tiap langkah dan tiap redirect (`checkResources` di `shared/src/tasks.ts`, fail closed). Gateway bisa dipakai di luar request: `startAi(gate, …)` dengan `Gate` (`gateOf(c)` untuk request). Jenis tugas v1 satu saja: `summarize-conversation` (bagian percakapan → cek link opsional → ringkasan akhir), rencana dihitung tanpa AI (`api/src/tasks/plan.ts`). Status: proposed → waiting → running → done/failed/cancelled; satu-satunya jalan mulai = `POST /api/tasks/:id/approve` (cek Pause, batas bersamaan atomik, kuota `tasks`). Batas (keputusan user "longgar"): login 20 tugas/hari, 3 bersamaan, 20 langkah, 60 menit; **tamu boleh tanpa login** (keputusan user): 2/hari, 1 bersamaan, tanpa email, dihapus cron harian setelah 7 hari (`api/src/tasks/cleanup.ts`, cron `17 3 * * *`; uji lokal `GET /cdn-cgi/local/scheduled`). Tugas kecil (≤ 3 langkah) boleh jalan tanpa rencana hanya jika user login mematikan "Show me the plan before small tasks too". Notifikasi: email (bisa dimatikan) + notifikasi browser selama ada tab Nythra terbuka (`TaskNotifier`, tanpa push service). UI: `/app/tasks` (papan, `?id=` detail + kartu rencana + "How I got this"), tombol "Summarize as a task" di chat, "Task settings" di akun. Uji Resume memakai `testFailStep` (hanya `ENVIRONMENT=development`).
- Fase 06 (Research Desk, `/app/research`): tugas jenis `research` di mesin yang sama. Rencana: satu panggilan AI kecil (feature `research.plan`, ±$0,003, tidak memakai kuota, ditampilkan di kartu rencana) memecah pertanyaan jadi 2–4 sub-pertanyaan; langkah = per sub-pertanyaan "Search" (Tavily, `includeDomains`/`excludeDomains` dari izin) + "Read sources" (≤ 2 halaman), lalu "Pick the relevant passages" (tanpa AI) → "Write the report" (peran `analysis`, JSON klaim+kutipan, maks 4.000 token, JSON terpotong dipulihkan) → "Check every claim" (tanpa AI). Kuota `research` dipakai saat Approve (5/hari login; tamu 0 → 403). Kode: `api/src/research/` (`plan.ts`, `steps.ts`, `fetch-page.ts`, `robots.ts`, `evidence.ts`, `report.ts`).
- Pengambilan halaman (`fetch-page.ts`): izin situs dicek sebelum request dan di setiap redirect (situs terlarang tidak pernah diminta), robots.txt (user-agent `NythraBot`, cache D1 `robots_cache` 24 jam; gagal ambil = dilarang sementara, diulang setelah 10 menit), ≤ 1 request/detik/host (`fetch_hosts`), ≤ 512 KB, HTML/teks saja, ≤ 3 redirect, ekstraksi HTMLRewriter (buang skrip/nav/menu/teks tersembunyi; HTMLRewriter hanya menyimpan SATU handler `onEndTag` per elemen). Tenggat keras `withDeadline` (`api/src/lib/deadline.ts`; `AbortSignal.timeout` saja tidak cukup, fetch ke host diam bisa menunggu ±5 menit): halaman 12 dtk, seluruh baca satu halaman 20 dtk, satu langkah baca 40 dtk. Dev route `/api/dev/read-page?url=` untuk diagnosis.
- **Perisai internal** `api/src/shield/sanitize.ts` (modul bersama untuk File Lab/Shield): buang karakter tak terlihat/tag Unicode, teks tersembunyi, baris instruksi untuk AI (pola dites agar tidak membuang tulisan biasa tentang AI), penanda peran, link pencuri data; temuan masuk jejak kerja; materi luar dibungkus `asData()` sebagai data.
- Verifikasi klaim (`evidence.ts`): Verified hanya jika kutipan ditemukan (≥ 90% kata dalam satu jendela) di sumber yang dikutip, semua angka klaim ada di sekitarnya, dan ≥ 1/3 kata kunci klaim cocok; bukti ditampilkan dengan kata-kata asli halaman. Laporan: tampilan web + ekspor Markdown/PDF (pdf-lib + fontkit, font Manrope OFL di `web/public/fonts`)/Word (`docx`), dimuat saat diklik. "Ask Nythra about this report" → chat dengan konteks. Uji perisai memakai halaman `/api/dev/fixtures/larkspur-rail` dan `testSources` (hanya dev, host diizinkan lewat `TEST_FETCH_HOSTS`).
- Fase 07 (File Lab, `/app/files`): file TIDAK diunggah. Parsing di browser: PDF dengan `pdfjs-dist` (worker sendiri), DOCX/PPTX/XLSX/CSV/TXT dengan parser sendiri (`fflate` + pola XML, karena Web Worker tidak punya DOMParser) di Web Worker `web/src/lib/files/parser.worker.ts` (`new Worker(new URL(...))`, dibundel Turbopack; salinan `.ts` mentah ikut ke `out/`, jadi `out` dikecualikan di tsconfig web). Jenis file dicek dari isi (`sniff.ts`), ekstensi tidak cocok/>10 MB/PDF scan ditolak jujur. Pertanyaan angka: `POST /api/files/query` hanya menerima pertanyaan + nama/tipe kolom + ≤ 5 baris contoh (lebih ditolak 400), disaring perisai, model (kuota `messages`) mengembalikan operasi JSON; dihitung oleh `web/src/lib/files/compute.ts` (aggregate/group/pivot/compare/rows, rumus ditampilkan, "What was sent to the AI"). Pertanyaan teks: passage dipilih di browser (`selectPassages` di `shared/src/text.ts`), ditampilkan, lalu dikirim ke chat sebagai konteks setelah user klik; SEMUA konteks chat kini disaring perisai di server. Banding file (`diff.ts`): dokumen per baris + angka berubah, tabel per sel. Grafik SVG sendiri (`chart.ts`), ekspor CSV/XLSX (penulis sendiri)/PNG/SVG/Markdown/PDF (`web/src/lib/pdf-simple.ts`). `POST /api/files/open` hanya kuota `uploads` (jenis + ukuran; 10/hari, tamu 0 → perlu login). Simpan ke Library (R2) menunggu fase 12. File uji asli di `e2e/fixtures/files` (data contoh buatan, dibuat ulang dengan `node e2e/fixtures/make-files.mjs`; `exceljs`/`pptxgenjs` hanya devDependency tes). Unit test web: `npm run test -w @nythra/web` (Vitest, ikut `npm run test:unit`).
- Fase 08 (Watchers, `/app/watchers`, `/app/inbox`, `/app/unsubscribe`): jenis halaman (opsional CSS selector), berita (Tavily topic news), kompetitor (2–5 URL); harian/mingguan. Dibuat lewat kartu rencana (task kind `watcher`: snapshot awal per URL → "Start watching"; robots.txt/izin melarang = langkah diblokir, watcher tidak dibuat). Cek berkala: cron `*/15 * * * *` (`dispatchDue`, 5 per putaran, klaim lewat `running_since`) → Workflow `WATCH` (`WatchWorkflow`: begin → cek per target → report). Snapshot = teks dinormalisasi (`api/src/watchers/normalize.ts`: tanggal/jam/"x ago"/hitungan view/token acak/label iklan disamarkan), bacaan baru disimpan `pending` dulu dan baru menjadi baseline setelah laporan; model (feature `watcher.summary`, tanpa kuota pesan, lewat gerbang anggaran) hanya merangkum hasil diff. Pause admin/low-power: cek ditunda dengan alasan di `last_result`. Gagal 3x berturut-turut → status `failing` + inbox + email. Email berisi link berhenti berlangganan (`/app/unsubscribe`, token HMAC id watcher, tanpa login). Maks 3 watcher aktif (atomik saat dibuat/Resume). Halaman yang dipantau boleh pendek (`minChars: 20`). Tabel `watchers`, `watcher_snapshots`, `watcher_events` (migrasi 0007), ikut "Delete all my data". Tes memakai situs uji `e2e/support/test-site.mjs` (port 8790, robots.txt melarang `/private/`, halaman bisa diubah; dimulai Playwright) dan memicu cron dengan `GET /cdn-cgi/local/scheduled?cron=*/15+*+*+*+*`. `diffLines` dipindah ke `shared/src/diff.ts`.
- ID instance Workflow wajib diawali huruf/angka/`_` (`instanceId()` memberi awalan `task_`). Cancel dicek dengan timer (1,5 dtk), juga sebelum model mulai menjawab. Anggaran uji e2e $0,15/hari.
- Catatan terbuka: di `wrangler dev`, baca halaman di dalam Workflow kadang jauh lebih lambat dari request biasa (sebab belum pasti); tenggat membuatnya tetap selesai. Cek ulang perilakunya di Cloudflare setelah deploy.
- Ledger menulis `user_id` hanya kalau user masih ada (biaya yang selesai setelah "Delete all my data" jadi anonim). Body API maks 16 KB, kecuali `/api/chat` dan `/api/tasks` 256 KB (riwayat tamu).
- Semua fetch keluar wajib punya batas waktu (Workers tidak punya timeout bawaan): Turnstile 10 dtk (gagal = tolak), Resend 15 dtk, Google 10 dtk, OpenRouter mulai 30 dtk / diam 45 dtk / total 120 dtk, Tavily 20 dtk.
- Catatan terbuka tes: di rangkaian e2e panjang sesekali satu request ke Worker uji lokal menggantung (tidak bisa direproduksi terpisah; dugaan runtime `wrangler dev`). Tes chat dan tugas memakai `retries: 1` (tugas: timeout 180 dtk per tes).
- **Registri "Delete all my data"**: `api/src/deletion.ts`. Setiap fase yang menambah tabel/prefix R2 berisi data user WAJIB menambahkannya di sini; tes e2e gagal kalau ada tabel D1 yang tidak ada di registri maupun di daftar `NO_USER_DATA_TABLES`.
- Catatan teknis: D1 menolak pola `LIKE` yang panjang ("pattern too complex"), pakai `instr()`. Kunci rahasia uji Turnstile "1x" menerima token apa pun (beda dari dokumentasi); tes gagal-Turnstile memakai Worker kedua dengan kunci "2x". Header `CF-Connecting-IP` di tes hanya untuk request ke Worker (kalau ikut ke server Turnstile, widget ditolak).
- npm 11: skrip instal `esbuild` dan `workerd` disetujui lewat `allowScripts` di `package.json` root.
- Ketersediaan domain/merek "Nythra" BELUM dicek.
- Isi folder: `referensi desain web.mp4`, `CLAUDE.md`, `web/`.

## Logo (sudah dipilih)
- Simbol **tetesan air kaca bening dengan lubang di tengah** (versi "kaca vektor"), efek glass diperkuat, tanpa warna-warni.
- Paket logo (hero, simbol, lockup, ikon, aturan) ada di artifact canvas: https://claude.ai/artifact/2rxK6osv9Devte1aUga4Uq (page "paket").
- Path tetesan (viewBox 0 0 160 200): `M80 6 C84 18 102.6 49.3 125.6 68.6 A71 71 0 1 1 34.4 68.6 C57.4 49.3 76 18 80 6 Z`, lubang r28 di cy 120 (versi ikon r22 di cy 121).
- Palet: BG `#0B0812`, PANEL `#120D1C`, INK `#EDE8F5`, LAV `#B9A6F0`, DEEP `#1E1533`, PAPER `#F4F1EA`, MUTED `#A79FB8`, LABEL `#8E86A0`.
- File logo di `web/public/brand/` (`nythra-mark.svg` kaca bening untuk latar gelap, `nythra-icon.svg` ubin gelap). Ikon situs: `web/src/app/icon.svg`, `favicon.ico` (16/32/48), `apple-icon.png`. Versi kaca vektor di komponen `NythraMark`.

## Stack (keputusan)
- **TypeScript** di semua bagian.
- Web: **Next.js (SSR / prerender)** + React Three Fiber untuk landing 3D. Alasan: konten dan metadata harus ada di HTML tanpa JavaScript supaya terbaca Google dan AI crawler (SPA murni ditolak).
- Server: **Cloudflare Workers + D1 + Cron** (+ R2 untuk file/website user). Target biaya server $0.
- AI: Claude lewat **OpenRouter** (Sonnet 5.5 default, Haiku 5.5 saat anggaran ≥ 80%, Nemotron gratis saat habis). Anggaran AI harian global (usulan $2/hari); kalau hampir habis pindah ke model lebih murah, kalau habis ke model gratis ("low-power mode").
- Pencarian web: **Tavily** (gratis 1.000/bulan, batas ~900, cache 24 jam).
- Email: **Resend**. Anti-bot: **Cloudflare Turnstile**.
- Pola dari project lama user: AgentFloor (budget harian, kuota, fallback model, Tavily), Ostrak (auth, sesi HMAC, rate limit di D1, ledger biaya), GTA (kartu "The Plan" yang dikonfirmasi user), Hierophant (scanner repo/MCP/skill).

## Landing page
- Ikut **nuansa** video referensi (3D gelap, kaca, partikel) dengan konten dan aset sendiri; jangan menjiplak.
- Urutan kasar: loader partikel → tetesan kaca → hero 3D + "Start talking" → fitur andalan → demo cara kerja (kartu rencana, kutipan sumber) → privasi → "What Nythra can't do yet" → penutup.
- Hindari ciri desain AI: gradasi ungu, neon cyber, ikon emoji, kartu bergaris kiri, label kapital di atas setiap judul, angka/testimoni karangan. Aksen lavender dipakai hemat.
- **Rantai HANYA pengganti kolom tulang di carousel kartu (Adegan 3). Jangan pakai rantai di tempat lain.**
- **Font**: judul = **Unbounded 700** (user tidak suka font pixel/titik-titik seperti Doto); teks kecil/nav/menu = Space Mono; teks isi = Manrope.

### Kode landing (`web/`)
- Next.js 16.5 (baca `web/node_modules/next/dist/docs/` dulu, API beda dari versi lama), React 19, three 0.187, @react-three/fiber 9, drei 10, postprocessing, gsap + lenis (scroll halus).
- Jalankan dan cek: lihat "Struktur & perintah" di atas (dari root, bukan dari `web/`).
- Satu `<Canvas>` tetap di belakang halaman; semua animasi digerakkan posisi scroll (satuan "p" = layar ke-berapa). Alur/fase & tata letak ada di `web/src/components/scene/stage.ts`.
- Teks yang digambar di 3D juga ada sebagai teks HTML (sr-only) supaya terbaca Google/AI crawler.
- Adegan selesai:
  1. **Liontin** (p 0–0.6): tetesan kaca berputar di tali kaca angka 8, debu emas, light leak. (`Pendant`, `GoldDust`, `Atmosphere`)
  2. **Ledakan + hero** (p 0.6–2.25): kilatan emas + sorot cahaya, panel hitam miring naik, judul "THE AGENT / THAT DOES / THE WORK" muncul glitch, tetesan kaca menimpa judul. Logo kaca **bening** (efek frosted dihapus atas permintaan user), tinggi 0.44; judul di kiri atas supaya tidak bentrok dengan logo, paragraf di kanan. Panel bawah memudar ke carousel (`uExit`). (`Flare`, `HeroPanel`, tata letak di `heroLayout`)
  3. **Carousel 6 ruang kerja** (p 2.25–6.3): kartu kaca spiral mengelilingi rantai chrome iridescent, judul kartu efek acak, semburan partikel, menu kiri "What do you need done?" yang bisa diklik (memutar ke kartunya; dites Playwright), menu baru muncul saat carousel tiba (p 2.7–3.0). Perpindahan kartu beranimasi (disukai user): pegas yang sedikit memantul (`carouselMotion.ts`), kartu depan maju + membesar, kartu condong/miring mengikuti kecepatan, isi beriak + teks buram pecah warna saat bergerak, kilau menyapu kaca saat tiba, partikel mekar saat berganti. Kalau scroll berhenti di tengah putaran antara dua kartu, halaman meluncur ke kartu terdekat (condong ke arah scroll; di HP setelah jari lepas; `carouselSnapTarget` + `SmoothScroll`). (`Carousel`, `WorkspaceCard`, `Chain`, `Blossoms`, `WorkspaceMenu`, `carouselMotion`)
  4. **Ruang mesin** (p 6.3–9.0): turun menyusuri rantai/kabel, reaktor (mahkota, tiang, 40 kabel, platform bercahaya, batu), kristal tersusun jadi tetesan Nythra, lantai basah (trik cermin), teks "From a question to finished work" + 4 langkah. (`Reactor`, `Crystals`)
  5. **Gelembung kaca dasar laut** (p 9.0–11.3): tembus ke air, dasar laut dengan caustic, kelp, sorot cahaya, salju laut, gelembung naik, gelembung kaca berisi tetesan Nythra; teks HTML terlihat "Your work stays yours". Tampilan akhir laut dipilih user: reaktor berhenti naik di posisi p ≈ 9.9 (`DIVE_HOLD` 0.97; di layar tegak lebih rendah, `DIVE_HOLD_PORTRAIT` 0.62) sehingga kabelnya tetap menjuntai ke air dan dinding ruang reaktor terlihat, bertahan sampai tirai gelap (p 12.5). (`Lab`, `Reactor`)
  6. **Komet + kembali ke liontin** (p 11.3–14.6): komet naik, tirai gelap (`Veil`), liontin kembali (loop), penutup HTML "Nythra is still being built" + daftar "What Nythra can't do yet" + tombol "Back to the top". **Tanpa formulir early access** (pilihan user); link nav EARLY ACCESS menuju `#access` di penutup. (`Comet`, `Veil` di `Scene`, `BackToTop`)
- Catatan teknis:
  - drei `MeshTransmissionMaterial`: nilai asli ada di `uniforms` (`_transmission`, `thickness`, dll.); mengubah properti `transmission` biasa lewat ref tidak berefek.
  - Shader: jangan `pow()` dengan basis negatif (hasil NaN → layar rusak di GPU Mac/Metal); pakai `x*x` atau `abs()`.
  - Lint: tanpa `Math.random` di komponen (pakai `createRandom`), ubah nilai lewat ref/uniforms.
  - Uji GPU: Chrome dengan `--use-angle=metal`, viewport 1470×860; gerakan diuji dengan scroll roda mouse + rekam frame (screenshot diam tidak menangkap animasi). Ukur performa dengan hitung fps + draw call per titik scroll.
  - Performa: material kaca liontin (MTM) menggambar ulang seluruh adegan tiap frame kecuali **material**-nya disembunyikan (`material.visible`), menyembunyikan grup saja tidak cukup. Resolusi adaptif: maks dpr 1.5, turun bertahap ke 1 lewat drei `PerformanceMonitor`. Hasil di laptop Retina: semua bagian ≥ 60 fps.
- Tampilan cadangan: skrip di `<head>` (layout) cek WebGL sebelum paint dan set `data-scene="on"`; tanpa itu (tanpa WebGL/JS, atau 3D error lewat `SceneBoundary`) tampil layout statis terbaca (aturan CSS `html:not([data-scene="on"])`). Teks yang digambar 3D ada di HTML (sr-only) dan tampil di versi statis.
- SEO & siap AI: metadata lengkap (OG, Twitter, canonical), `opengraph-image.png` (screenshot hero asli; buat ulang kalau teks hero berubah), `robots.ts` (terbuka untuk semua crawler), `sitemap.ts`, `llms.txt` (dibangkitkan dari konstanta di `stage.ts`), JSON-LD (WebSite + WebApplication). Alamat situs dari env **`SITE_URL`** (`web/src/lib/site.ts`); **wajib diisi sebelum deploy**, default masih localhost.
- Catatan terbuka:
  - Copy sudah dikonfirmasi user (10 Des 2026) dengan aturan: kalimat tentang fitur yang belum ada memakai bentuk "will". Slogan "The agent that does the work" dan frasa tanpa kata kerja tetap. Kalau fitur sudah benar-benar jalan, ubah kalimatnya ke bentuk sekarang (dan buat ulang OG image).
  - Label "2 Issues" di overlay dev Next hanya muncul di browser user (Chrome bersih tanpa extension: tidak ada issue); kemungkinan dari extension, belum dipastikan.
  - Tes landing (3D, menu, EARLY ACCESS, Back to top, tampilan cadangan) sudah ada di `e2e/`; screenshot/ukur performa ad-hoc masih pakai `playwright-core` di scratchpad.

## Fitur — 6 ruang kerja

### 1. Research Desk
Riset web bersumber + cek fakta. Kutipan [1][2], tanda Verified / Couldn't confirm. Hasil berupa laporan PDF/Word/Markdown. Jalan di latar belakang.

### 2. File Lab
Olah PDF, Word, Excel, CSV, PowerPoint, TXT. File diproses di browser user. Angka dihitung oleh kode, bukan ditebak AI. Grafik, ekspor hasil, bandingkan dua dokumen. Batas 10 MB.

### 3. Watchers
Agent terjadwal (Cloudflare Cron): pantau halaman, berita, kompetitor. Hasil dikirim ke email + inbox web. Kuota ~3 watcher aktif per user.

### 4. Shield (keamanan, defensif saja)
- v1: Site Check pasif (header, HTTPS/HSTS, cookie, SPF/DMARC/DKIM, security.txt) · Dependency Check (OSV.dev, typosquatting, package mencurigakan, dependency confusion) · Secret Leak Check (100% di browser + panduan rotasi) · CI/CD Check (GitHub Actions) · Prompt Injection Scanner · laporan (nilai A–F, temuan + bukti, cara perbaiki, OWASP/CWE/MITRE, PDF, share) · perisai internal (konten yang dibaca Research Desk/File Lab disaring dulu).
- v2: verifikasi domain + cek aktif (CORS, file sensitif, rate limit) · MCP & Skill Check (pakai ruleset Hierophant) · Contract Check ("AI-assisted review, not an audit") · Security Watch mingguan + email CVE baru.
- Nanti: Slither/Semgrep/ZAP di server terpisah · GitHub App untuk PR.
- Pagar: tanpa fitur ofensif, cek aktif hanya domain terverifikasi, rahasia tidak disimpan, tolak permintaan menyerang pihak lain. Konten dari repo Anthropic-Cybersecurity-Skills diadaptasi dengan atribusi Apache-2.0 tanpa memakai nama "Anthropic". Kuota ~5 cek/hari, 2 Security Watch.

### 5. Studio (desain) — 7 modul
Ide dari huashu-design (MIT) dan video-shotcraft (Apache-2.0), ditulis ulang sendiri, tidak menyalin prompt.
1. **Design Review**: upload screenshot → nilai 6 dimensi (konsep berbobot terbesar), radar, Keep/Fix/Quick Wins. 5/hari. **v1**
2. **Slop Check**: deteksi ciri "bikinan AI" + keterbacaan (font <14px, kontras <4.5:1) tanpa AI, lampu merah/kuning. **v1**
3. **Three Directions**: brief → 6 kandidat → 3 desain HTML sungguhan → user pilih. 1/hari. **v2**
4. **Deck Maker**: hasil riset/dokumen → slide HTML → PPTX yang bisa diedit + PDF (pptxgenjs/pdf-lib di browser). 2/hari. **v2**
5. **Taste Memory**: ingat selera user kata per kata + riwayat tampilan supaya desain tidak itu-itu saja. **v2**
6. **Promo Film** (versi ramping): upload screenshot + palet brand otomatis · storyboard mode Template/Auto dengan kartu adegan yang bisa diedit + preview langsung · 8–10 shot · musik latar + beat sync + paket SFX CC0 · export MP4 16:9 & 9:16 + GIF. 1 film/hari, maks 45 detik. **v3**. Ditunda: capture dari URL, mode Co-create, editor timeline, Freesound, rasio 1:1. Diputuskan saat v3: render di browser (WebCodecs, saran) vs server, dan cek lisensi Remotion (kalau tidak cocok, engine sendiri).
7. **Sites** (website builder statis): brief → 3 arah → build → edit lewat chat/klik → **Quality Gate** (Slop Check + Design Review + Visibility Check + Shield) → publish.
   - v2: website 1 halaman, edit lewat chat, Quality Gate, download ZIP, preview link.
   - v3: publish ke `namakamu.nythra.site` (R2 + Worker), multi-halaman, klik-untuk-edit, riwayat versi, form kontak (Turnstile).
   - Nanti: domain sendiri (Cloudflare for SaaS), deploy ke GitHub/Vercel/Netlify, blog, gambar AI, toko online.
   - Pagar anti-phishing: dilarang input password/kartu kredit/seed phrase di web yang di-host, tolak nama/subdomain peniru merek, cek Shield + Google Safe Browsing sebelum publish, script luar hanya dari allowlist, footer "Made with Nythra" + Report abuse + takedown. Kuota: 1 web baru/hari, 20 edit/hari, maks 3 web tayang per user.

### 6. Visibility Check (SEO + siap AI)
Ide dari claude-seo (MIT). Memakai mesin yang sama dengan Shield Site Check; bisa jadi satu laporan "Full Site Check".
- **SEO Basics** (v1): title/meta/canonical/heading/alt, robots.txt, sitemap, redirect, hreflang, JS rendering gap, Open Graph.
- **Speed** (v1): PageSpeed Insights API + CrUX API.
- **Schema** (v1 deteksi/validasi, v2 generate JSON-LD).
- **AI Ready** (v1: akses bot AI di robots.txt + llms.txt; v2: citability, accessibility tree, deteksi WebMCP).
- **Fix Kit** (v1): file perbaikan siap pakai (robots.txt, llms.txt, JSON-LD, meta, sitemap).
- **Drift Watch** (v2): snapshot mingguan via Watchers + email kalau ada yang rusak.
- Dibuang: Cited check. Ditunda: tes WAF bot AI (Nanti), crawl multi-halaman (v2, maks 50 halaman, dipecah per batch karena batas 50 subrequest Workers gratis).
- Seluruh v1 jalan tanpa AI ($0). Hanya baca seperti crawler, patuhi robots.txt, ≤1 request/detik.

## Fitur pendukung
- Chat sebagai "pintu perintah" di semua ruang (streaming, Stop, Copy, Regenerate) + tombol "Ask Nythra how to fix this".
- **The Plan**: kartu rencana untuk tugas besar, jalan setelah user setuju.
- **Tasks**: papan tugas (Waiting → Running → Done/Failed), lanjut dari titik terakhir (checkpoint), jejak kerja "How I got this".
- Izin dari user (wajib rencana, situs yang boleh/dilarang dicari, hanya dari file), prinsip fail closed.
- **Library** + **share** dengan link publik dan sidik jari "Unedited · verified".
- Notifikasi browser + email.
- Login: kode email 6 digit, sesi cookie HttpOnly 30 hari, "Delete all my data", "Log out everywhere". **Login Google tidak dipakai** (keputusan user 10 Des 2026): kodenya sudah ada dan dites tapi mati selama `GOOGLE_CLIENT_ID`/`SECRET` kosong (tombol tidak muncul). **Tamu bisa langsung mencoba tanpa login**; login hanya untuk fitur yang butuh identitas (Watchers, Library/share, kuota lebih besar, hapus data).
- Kuota harian per user dan per IP (tamu ~5 pesan; login ~30 pesan, 5 riset, 10 upload).
- Halaman admin: catatan biaya AI, sisa Tavily, user aktif, tombol Pause.
- Halaman Status + bagian "Limitations".
- **Guardian + timelock**: v1 untuk aksi berbahaya di panel admin (off-chain: propose → 2 dari 3 guardian → timelock 24 jam → execute; Pause boleh kapan saja). v2: kontrak `NythraRegistry` di Robinhood Chain (Merkle root harian jawaban yang di-share; guardian + timelock untuk ganti kunci executor, tandai catatan superseded, pause). Pemulihan akun user via guardian: Nanti.
- Usulan dari 15 repo (belum disetujui tegas oleh user): **Memory** (panel "What Nythra remembers"), **Recipes**, **kutipan nomor halaman** di File Lab, **Trend Briefing**, **mesin hemat token**.

## Urutan tahap (ringkas)
- **v1**: Research Desk · File Lab · Watchers · Tasks/The Plan/checkpoint/jejak kerja · Library + share · login · kuota & anggaran · admin + guardian/timelock · Status · Shield v1 · Studio (Design Review, Slop Check) · Visibility Check v1.
- **v2**: MCP server · kontrak `NythraRegistry` · branch dari langkah mana pun · Shield v2 · Studio (Three Directions, Deck Maker, Taste Memory, Sites v2) · Visibility Check v2.
- **v3**: Promo Film · Sites v3 (publish ke nythra.site).
- **Nanti**: Telegram (sengaja dikeluarkan dulu atas permintaan user) · bayar per tugas (x402) · multi-agen · suara · OCR PDF scan.

## Belum diputuskan
1. ~~Proses pembangunan~~ → diputuskan: per fase dengan `prompts/`.
2. Konfirmasi usulan 15 repo (Memory, Recipes, kutipan halaman, Trend Briefing, hemat token).
3. Angka final kuota dan anggaran harian.
4. Cek domain/merek "Nythra".
5. (Saat v3) lokasi render Promo Film dan lisensi Remotion.

## Skill global terkait (di ~/.claude/skills)
threejs-*, gsap-*, impeccable, hyperframes, huashu-design, video-shotcraft, seo / seo-* (claude-seo, dipasang manual tanpa hook; `/seo setup` belum dijalankan), dan 31 skill keamanan defensif.

## Isi video `referensi desain web.mp4`
- 14 detik, vertikal 720x1280, rekaman orang men-scroll website portofolio studio kreatif. Karya orang lain (watermark @jerrythewebdev), teks overlay "Sorry, Claude can't do this".
- Gaya: website WebGL/3D gelap dan imersif. Ada loader berupa simbol partikel emas, transisi ledakan partikel, hero "CREATIVE DIGITAL EXPERIENCES" dengan font monospace/pixel dan objek 3D kaca/chrome holografik iridescent, kartu project kaca 3D melayang dengan bunga/kristal pink-ungu, ruang 3D ungu, section "THE LAB" dengan permukaan air dan panel heksagon, lalu kembali ke simbol partikel di akhir.
- UI tetap: navbar pill kecil di kanan atas (WORK — CONTACT) dan scrollbar tipis.
- Perkiraan teknologi: Three.js / React Three Fiber, shader kustom, scroll-driven camera (GSAP ScrollTrigger / Lenis), aset model 3D.
- Dipakai sebagai referensi nuansa landing page: ambil gaya dan nuansanya dengan konten serta aset sendiri, jangan menjiplak persis.
