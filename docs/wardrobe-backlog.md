# Backlog Wardrobe

## P1 · Selesai di branch codex/wardrobe-p0-p1

| Koleksi | Hat | Wall | Victory dance |
| --- | --- | --- | --- |
| Baby Dragon | Dragon Egg (30) | Magma Scale (29) | Dragon Awakening (31) |
| Cosmic Dream | Tiny Universe (32) | Galaxy Rift (33) | Supernova (34) |
| Sakura Spirit | Kitsune Ears (35) | Sakura Wood (36) | Thousand Blossoms (37) |

Ketuk item untuk mencoba, termasuk yang terkunci. Replay mengulang animasi. Equip menyimpan item yang terbuka. Cancel, ganti tab, dan menutup Wardrobe membatalkan pratinjau. Emote yang terbuka otomatis tersedia di panel percakapan.

Next form menampilkan tahap Dragon Egg. Telur menetas pada jarak 3–5 langkah, sayap muncul pada 1–2 langkah, dan pemenang mendapat mahkota. Rute yang memanjang dapat mengembalikan tahap sebelumnya. Naga yang mengitari pemenang dan menyemburkan api merupakan dance tersendiri sehingga bisa dipadukan dengan semua topi.

## P0 · Verifikasi lokal

- [x] Chrome headless dengan viewport 375×667 dan 1280×850. Cek pratinjau item terkunci, pilihan tersimpan, pembatalan, emote dan keempat warna di papan. Ukuran mahkota disesuaikan agar tidak terpotong di baris teratas.
- [x] Dua pemain dan satu penonton WebSocket di Wrangler lokal. Bandingkan kondisi papan, wall horizontal dan vertikal, undo, menyerah, semua tahap pada replay, dan reset saat rematch. Ulangi dengan `npm run test:e2e -- http://127.0.0.1:18972 --wardrobe` saat Wrangler berjalan di port tersebut.
- [x] Papan PixiJS empat pemain dengan tiga wall. Cek animasi baru, pose statis Dragon Awakening dengan 14 topi, serta penempatan wall dengan dan tanpa reduced motion. Sampel requestAnimationFrame selama dua detik stabil di sekitar 180 callback/detik pada mesin uji. Angka ini bukan pengukuran FPS perangkat seluler.
- Lingkup pengujian terbatas pada Chrome desktop dengan ukuran layar simulasi dan server lokal. Uji perangkat fisik dan jaringan produksi belum dilakukan.

## P2 · Setelah tiga koleksi tersedia

- [ ] Tambahkan buku koleksi, filter, dan tiga slot outfit lokal. Pulihkan item yang valid setelah reload dan gunakan Classic jika ID sudah hilang.
- [ ] Prototipe Trails dan Aura dengan batas partikel serta opsi nonaktif. Tentukan kompatibilitas klien lama sebelum menambah slot online.
- [ ] Uji Living Hats reaktif lewat Moody Cloud saat rute memanjang dan Sleepy Cat saat pawn melompat. Jangan memicu efek lama saat seek replay.
- [ ] Rancang achievement dan rarity. Tentukan cara memvalidasi hasil online, mencegah hadiah ganda, dan menjaga progres XP lama.

Semua kosmetik wajib mempertahankan aturan, hitbox, dan informasi permainan yang sama.
