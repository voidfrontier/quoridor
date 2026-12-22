# Backlog Wardrobe

## Wardrobe setelah Phase E · codex/wardrobe-engine-v2

### Skin karakter · Tersedia lokal

- [x] Gojo Satoru — rambut putih, penutup mata hitam dan kerah ungu.
- [x] Ryomen Sukuna — rambut merah muda, pola wajah dan mata merah.

Gojo Satoru terbuka di level 20 dan Ryomen Sukuna di level 25. Keduanya mempertahankan bentuk jelly tanpa tangan dan kaki. Gunakan topi Classic dan kosongkan aksesori wajah untuk melihat desain lengkap. Sinkronisasi tersedia saat klien dan server menggunakan Phase F.

### Phase F–H · Implementasi lokal

- [x] **F** — Skin, Aura, Trail, Spawn FX dan Victory FX memakai parameter opsional `fx` pada koneksi room. Versi 1 memakai lima kode slot tetap. Server hanya menerima ID katalog, tanpa membaca XP lokal. Replay dan penonton menerima pilihan dari data kursi yang sudah ada. Pengaturan visibilitas aura dan jejak tetap per perangkat.
- [x] **G** — Reaksi Fokus dan Tertawa, deformasi bertahap, pantulan topi dan penggunaan ulang sampel garis lengkung jelly.
- [x] **H** — Gravity Bloom dan Crimson Cross dengan palet efek sesuai skin. Aura Azure Orbit dan Crimson Rift. Pilih kombinasi cepat lewat `/review/`.

### Anggaran Cloudflare Free

Saat ada efek, koneksi pemain menambahkan 10 karakter ASCII termasuk `&fx=`. Snapshot room dan replay menyimpan ID sehingga ukurannya bertambah. Animasi berjalan di klien tanpa frame jaringan, timer server, atau operasi penyimpanan tambahan. Pertahankan auto-response heartbeat dan hibernasi. Uji ulang dengan `npm run test:e2e -- http://127.0.0.1:8787 --wardrobe` di Wrangler lokal. Ukur kuota produksi secara terpisah setelah rilis.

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

- [x] Collection book menghitung item terbuka dan empat lencana set. Filter koleksi, status, dan rarity bekerja bersama di tab aktif. Tiga slot menyimpan semua item yang sedang dipakai, termasuk aksesori P3. Wear memeriksa kembali level dan mengganti bagian yang hilang atau terkunci dengan Classic. Save dan Replace menyimpan pilihan aktif, tanpa pratinjau.
- [x] Star trails dan Glow aura berlaku untuk semua pion pada papan berikutnya di perangkat ini. Keduanya awalnya nonaktif. Jejak maksimal 16 partikel per papan, umur 360 ms. Reduced motion mematikan jejak dan denyut aura. Aura peringatan menjelang finis selalu diprioritaskan.
- [x] Moody Cloud (38) bereaksi jika wall lawan menambah jarak. Sleepy Cat (39) bangun saat lompatan lurus atau diagonal. React menampilkan ekspresi kedua di Wardrobe. Seek membangun ulang pion tanpa reaksi lama dan membersihkan jejak.
- [x] Rarity dan lencana lokal mengikuti katalog. Level 1–7 Common, 8–17 Rare, 18–28 Epic, 29 ke atas Legendary. Dragon Egg dan Dragon Awakening termasuk Mythic. Rarity hanya label. Lencana lengkap dihitung dari item yang terbuka, tanpa hadiah XP atau klaim berulang.

### Kompatibilitas

Slot dan efek memakai kunci lokal qp.wardrobe.v1. Data qp.progress lama tetap dibaca dengan rumus XP yang sama. Format hat.wall.dance tidak berubah. Klien lama menampilkan Classic untuk topi yang belum dikenali. Sebelum menambah efek online, negosiasikan dukungan versi pada koneksi, gunakan properti opsional di luar tiga ID, serta abaikan nilai asing pada room dan replay lama.

### Achievement pertandingan online · codex/wardrobe-online-achievements

Buka Wardrobe → Collection book → Online badges. Hadiah berupa lencana permanen untuk identitas tamu di browser tersebut. Lencana yang baru didapat muncul melalui notifikasi privat setelah transaksi berhasil. Refresh membaca ulang progres dari server jika pemain sudah keluar ketika hasil selesai disimpan.

| Lencana | Syarat |
| --- | --- |
| Wallless Warrior | Menang tanpa wall milik sendiri di papan terakhir, termasuk jika lawan menyerah |
| The Architect | Memasang 500 wall sah secara kumulatif |
| Leap of Faith | Melompati pion 50 kali secara kumulatif, termasuk lompatan diagonal |

- [x] Hanya pertandingan online selesai dengan pemenang yang dihitung. Quick Match dan room teman menggunakan logika yang sama. Aksi manual pemain tetap dihitung meskipun kalah. Bot, gerakan otomatis, penonton, permainan lokal, replay yang diputar, serta ronde batal tidak menambah hitungan wall atau lompatan.
- [x] Room menghitung aksi saat server menerapkannya. Snapshot sebelum aksi ikut dipulihkan oleh undo. Batas panjang replay tidak memotong progres. Rematch memiliki resultId baru dan penghitung baru.
- [x] D1 menyimpan skor, riwayat, kontribusi, total dan klaim dalam satu batch atomik. Kunci unik (match_id, player_id) melindungi kontribusi dan (player_id, achievement_id) melindungi lencana. Hanya klaim baru mengirim notifikasi. Retry setelah respons hilang mempertahankan hasil yang sama dan tidak menggandakan hadiah.
- [x] Hadiah tidak mengubah XP, winDay, fresh, rating, atau aturan permainan. Tidak ada penghitungan mundur untuk ronde lama.

#### Identitas dan batasan

POST /api/achievements menyiapkan cookie HttpOnly qp_badges sebelum koneksi pemain. Masa aktifnya diperbarui selama satu tahun setiap kali bergabung. Kunci privat berasal dari cookie dan ID tamu. GET /api/achievements?pid=... membaca progres pasangan tersebut tanpa cache. Profil publik dan replay tidak memuat kunci ini. Reconnect dengan browser yang berbeda tidak mengambil alih kredit ronde berjalan.

Cookie yang diblokir, kedaluwarsa, atau dihapus serta perubahan ID tamu membuat progres lama tidak dapat diakses. Kegagalan membuat sesi baru tidak menghalangi permainan. Akun terverifikasi dan pemindahan hadiah lintas perangkat belum tersedia.

#### Migrasi dan verifikasi

Terapkan migrations/0005_achievements.sql sebelum memakai Worker baru. Alur rilis standar sudah menjalankan migrasi D1 sebelum deploy. Perintah lokal dari worktree Wardrobe:

```powershell
npm run db:migrate:local
npm run build
npx wrangler dev --local --port 18973 --inspector-port 19273
```

Dari terminal lain di worktree yang sama:

```powershell
npm test
npm run test:e2e -- http://127.0.0.1:18973 --badges
npm run test:e2e -- http://127.0.0.1:18973 --wardrobe
```

Tes SQLite mencakup ambang 500 dan 50, penyimpanan bersamaan, pembatalan transaksi, pemulihan setelah kegagalan, dan pemisahan identitas. Uji WebSocket mencakup undo, reconnect, penonton, notifikasi privat dan rematch. Chrome headless menguji notifikasi kemenangan dan Refresh di Collection book pada server lokal.

### Verifikasi P2

Chrome headless pada 375×667 dan 1100×980 menguji filter, tiga slot, reload, ekspresi, dan opsi efek. Papan lokal menguji detour, lompatan, seek, batas jejak dan reduced motion. Pengujian ini tidak mencakup perangkat fisik atau backend hadiah online.

## P3 · Kostum, sayap, wajah, dan companion

| Koleksi | Outfits | Wings | Faces | Pets |
| --- | --- | --- | --- | --- |
| Cloud Picnic | Berry Scarf (6) | Cloud Wings (8) | Peach Blush (7) | Mint Slime (10) |
| Sun Guard | Sun Armor (40) | Ember Wings (41) | Sun Marks (42) | Fire Chick (43) |
| Moon Parade | Moon Cloak (44) | Luna Wings (45) | Star Freckles (46) | Moon Wisp (47) |

- [x] Keempat slot opsional bisa dipadukan dengan topi dan set lain. Pilih None lalu Remove untuk melepas satu item. Outfit lama mengosongkan slot tambahan saat dipakai kembali.
- [x] Gerakan sayap dan companion mengikuti pengaturan reduced motion. Ukuran sayap dan posisi companion di papan disesuaikan dengan batas petak.
- [x] Parameter opsional `wear=1.outfit.wings.face.pet` mendampingi `cos=hat.wall.dance`. Server hanya menerima ID dari kategori yang tepat. Versi asing atau data lama tanpa wear menghasilkan pion tanpa aksesori tambahan. Room dan replay menyimpan ID di objek cos.
- [x] Chrome headless pada viewport 375×667 dan 1100×900 menguji preview, Remove, pemulihan outfit, posisi empat pion berdampingan dan reduced motion. Uji Wrangler lokal memeriksa kedua klien, penonton, rematch, dan replay, termasuk satu klien tanpa parameter wear.

## P4 · Magical Evolution

| Topi Mythic | Level | 6+ langkah | 3–5 langkah | 1–2 langkah | Menang |
| --- | --- | --- | --- | --- | --- |
| Dragon Egg | 30 | Egg | Hatching | Wings | Crowned |
| Butterfly Dream | 48 | Caterpillar | Cocoon | Butterfly | Fairy |
| World Tree | 49 | Sprout | Sapling | Tree | Bloom |
| Cosmic Genesis | 50 | Stardust | Star | Planet | Galaxy |

- [x] Pilih bentuk langsung di Wardrobe atau gunakan Next form. Pratinjau tersedia sebelum unlock. Collection book memberi lencana Magical Evolution setelah ketiga topi baru terbuka.
- [x] Tahap mengikuti jarak terpendek saat ini. Wall yang memperpanjang rute bisa mengembalikan tahap sebelumnya. Menang karena lawan menyerah tetap menampilkan bentuk terakhir.
- [x] Kenaikan tahap memicu percikan sesuai topi, maksimal 24 partikel per papan. Undo, seek dan sinkronisasi tidak memicu percikan. Reduced motion menonaktifkan gerakan tambahan dan percikan.
- [x] Uji lokal Chrome headless, 375×667 dan 1100×950. Uji Wrangler dengan dua pemain dan satu penonton mencakup keempat topi, undo, replay, kemenangan karena penyerahan, dan rematch.

Semua kosmetik wajib mempertahankan aturan, hitbox, dan informasi permainan yang sama.

## P5 — Achievement Expansion

- [x] Tiga tingkat per jalur. Tingkat I mempertahankan badge lama. Tingkat II membuka gelar dan tingkat III membuka companion eksklusif.

| Statistik online | I | II | III |
| --- | --- | --- | --- |
| Menang tanpa memasang tembok | 1 | 5 · Pathfinder | 10 · Ember Fox |
| Tembok terpasang | 500 | 1.000 · Citadel Keeper | 1.500 · Castle Cub |
| Pion dilompati | 50 | 100 · Sky Dancer | 150 · Moon Bunny |

- [x] Pilih satu gelar dan satu companion di Collection book → Online badges. Pilihan berlaku saat masuk room, terpisah dari slot outfit. Lepas companion online untuk kembali ke pet biasa.
- [x] Server memeriksa klaim milik guest dan browser yang sama. Klaim tidak menambah XP. Jalankan migrasi D1 0006 sebelum rilis untuk memberikan hadiah dari total lama tanpa menduplikasi klaim.
- [x] Uji D1 lokal dan Chrome mencakup sepuluh kemenangan tanpa tembok, pemilihan hadiah dan verifikasi di room berikutnya.

## P6 — Seasonal Collections

Ditunda. Tidak menjadi prasyarat P7.

## P7 — Mythic Cosmetics

- [x] Prism Waltz (48), Grove Rising (49) dan Eclipse Orbit (50) hadir bersama topi evolusi di level yang sama. Masing-masing bisa dipilih secara terpisah dari topi lewat Dances.
- [x] Pratinjau sebelum unlock, milestone Mythic Dances, gerakan kemenangan dan partikel sesuai tema. Pilihan tarian tersimpan di outfit dan replay.
- [x] Glow aura dan Star trails tetap mengikuti pengaturan lokal penonton. Aura peringatan lebih diutamakan. Reduced motion menonaktifkan jejak serta animasi kemenangan Mythic dan membuat aura statis.
- [x] Uji Chrome pada pratinjau ponsel dan papan empat pemain. Uji Wrangler lokal memeriksa kedua pemain, penonton, replay, undo dan rematch.
