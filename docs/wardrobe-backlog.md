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

## P2 · Implementasi lokal di codex/wardrobe-p2

- [x] Collection book menghitung item terbuka dan empat lencana set. Filter koleksi, status, dan rarity bekerja bersama di tab aktif. Tiga slot menyimpan hat, wall, dan dance yang sudah dipakai. Wear memeriksa kembali level dan mengganti bagian yang hilang atau terkunci dengan Classic. Save dan Replace menyimpan pilihan aktif, tanpa pratinjau.
- [x] Star trails dan Glow aura berlaku untuk semua pion pada papan berikutnya di perangkat ini. Keduanya awalnya nonaktif. Jejak maksimal 16 partikel per papan, umur 360 ms. Reduced motion mematikan jejak dan denyut aura. Aura peringatan menjelang finis selalu diprioritaskan.
- [x] Moody Cloud (38) bereaksi jika wall lawan menambah jarak. Sleepy Cat (39) bangun saat lompatan lurus atau diagonal. React menampilkan ekspresi kedua di Wardrobe. Seek membangun ulang pion tanpa reaksi lama dan membersihkan jejak.
- [x] Rarity dan lencana lokal mengikuti katalog. Level 1–7 Common, 8–17 Rare, 18–28 Epic, 29 ke atas Legendary. Dragon Egg dan Dragon Awakening termasuk Mythic. Rarity hanya label. Lencana lengkap dihitung dari item yang terbuka, tanpa hadiah XP atau klaim berulang.

### Kompatibilitas dan rancangan achievement online

Slot dan efek memakai kunci lokal qp.wardrobe.v1. Data qp.progress lama tetap dibaca dengan rumus XP yang sama. Format hat.wall.dance tidak berubah. Klien lama menampilkan Classic untuk topi yang belum dikenali. Sebelum menambah efek online, negosiasikan dukungan versi pada koneksi, gunakan properti opsional di luar tiga ID, serta abaikan nilai asing pada room dan replay lama.

Achievement pertandingan berikut masih rancangan. Wallless Warrior membutuhkan kemenangan tanpa memasang wall, The Architect menghitung 500 wall sah, dan Leap of Faith menghitung 50 lompatan. Hanya hitung pertandingan online selesai dari log aksi server yang sudah memperhitungkan undo. Abaikan penonton, replay yang diputar ulang, dan pertandingan batal. Gunakan identitas pemain terverifikasi sebelum mengaktifkan hadiah lintas perangkat.

Server harus menyimpan ID pertandingan unik per ronde termasuk rematch. Dalam satu transaksi, catat kontribusi dengan kunci unik (match_id, player_id), tambahkan statistik hanya untuk entri baru, lalu simpan klaim unik (player_id, achievement_id). Pengulangan permintaan mengembalikan hasil lama. Uji pengiriman ulang simultan, reconnect, undo, rematch, dan pemulihan setelah kegagalan. Hadiah awal berupa badge saja. Migrasi tidak menimpa XP, winDay atau fresh.

### Verifikasi P2

Chrome headless pada 375×667 dan 1100×980 menguji filter, tiga slot, reload, ekspresi, dan opsi efek. Papan lokal menguji detour, lompatan, seek, batas jejak dan reduced motion. Pengujian ini tidak mencakup perangkat fisik atau backend hadiah online.

Semua kosmetik wajib mempertahankan aturan, hitbox, dan informasi permainan yang sama.
