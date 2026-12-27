# Verifikasi wardrobe

Jalankan dari root repo. Gunakan Node 22 seperti CI. Pada checkout baru jalankan `npm ci`.

## Uji cepat

```sh
npm run wardrobe:validate
npm run typecheck
npm run lint
```

Validator memakai Vitest dan ikut berjalan di `npm test`. Ia memeriksa ID, level, geometri dasar, fallback wall, layer efek, urutan kode jaringan, panjang gabungan ID, template dan kompatibilitas item. Uji koreografi mencocokkan durasi dengan daftar dance. Tambahkan pemeriksaan pose khas untuk dance baru. Validator tidak menilai kualitas ilustrasi.

## Regresi visual

```sh
npx playwright install chromium --only-shell
npm run wardrobe:visual
```

Skrip membuka Vite lokal dan Chromium sementara. Tidak perlu akun Cloudflare atau Worker. Lima adegan mencakup Classic, Dragon dengan aksesori, Meltdown, Gravity Bloom dan Crimson Cross. Masing-masing punya PNG PixiJS dan SVG di `test/wardrobe-images/`. Bandingkan setiap renderer terhadap baseline sendiri. Efek CSS otomatis dihentikan dan fase awal aksesori dikunci. Browser juga menguji reduced motion, empat pion, batas 16 jejak dan pembersihan sesudah gerak.

- Gagal bila ukuran berbeda, gambar hilang, panel kosong atau lebih dari 0,2% piksel berubah dengan selisih kanal di atas 24. Periksa `wardrobe-results/*.actual.png` dan `*.diff.png`. Warna merah muda menandai perbedaan.
- Telusuri dahulu perbedaan pada `/review/`. Untuk perubahan yang memang diinginkan jalankan `npm run wardrobe:visual -- --update` secara lokal. Periksa semua PNG yang berubah, lalu jalankan kembali tanpa opsi update. Jangan memperbarui gambar untuk menyembunyikan regresi.
- Tambah kasus pada scenes di `scripts/wardrobe/visual.mjs`. Urutan opsi adalah topi, outfit, sayap, wajah, pet, skin dan aura. Posisi seek bernilai 0–1000 dan mencakup jeda akhir. Sertakan perubahan gambar bersama implementasinya.
- Baseline dibuat pada Windows. Workflow Wardrobe visual regression memakai Windows dan Chromium dari versi Playwright terkunci pada PR terkait atau pemicu manual. Hasil beda tersedia sebagai artefak selama lima hari. Periksa perbedaan antarmesin sebelum mengubah toleransi.

## Sebelum PR

Jalankan `npm test` dan `npm run build`. Bila protokol atau replay berubah, gunakan D1 lokal dan Wrangler setelah build.

```sh
npm run db:migrate:local
npm run dev:worker -- --local --port 8787
```

Di terminal kedua jalankan `npm run test:e2e -- http://127.0.0.1:8787 --wardrobe`. Gunakan lingkungan lokal yang dapat menerima data uji.

## Pemeriksaan manusia

Coba kartu terkunci (hanya preview), one-tap equip, Undo, None, simpan dan muat ulang tiga outfit. Jalankan `node scripts/wardrobe/equip-visual.mjs` untuk smoke test 320/390/1280 piksel. Periksa ukuran ponsel dan desktop, semua warna, label, clipping saat meloncat, pendaratan, layer wajah dan mata, kondisi bahaya, reduced motion serta replay setelah undo. Bandingkan aksesori lama dan baru pada kedua renderer. Tambahkan hasil serta keterbatasan ke deskripsi PR.
