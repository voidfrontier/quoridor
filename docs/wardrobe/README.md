# Membuat wardrobe Quoridor

Mulai dari satu item yang bisa dicoba di papan dan di Wardrobe. Contoh kerja tersedia di [skill wardrobe](../../.agents/skills/wardrobe/SKILL.md). Gunakan `$wardrobe` jika agent mendukung skill repositori.

1. Jalankan `npm ci` pada checkout baru, lalu `npm run dev`. Buka `/review/` pada URL Vite yang tercetak. Dua panel menampilkan PixiJS dan SVG. Pilihan di halaman ini tidak menulis progres.
2. Pilih kategori lewat [peta arsitektur](architecture.md). Periksa ID, level dan slot sebelum menggambar.
3. Ikuti [pedoman visual](design-guidelines.md) dan [panduan gerak](animation-guide.md). Untuk contoh yang bisa dikompilasi, buka [skin](../../.agents/skills/wardrobe/assets/templates/skin.ts), [topi](../../.agents/skills/wardrobe/assets/templates/hat.ts) atau [dance](../../.agents/skills/wardrobe/assets/templates/dance.ts).
4. Periksa [protokol dan replay](multiplayer.md). Jalankan [validasi dan tes visual](testing.md) sebelum memasukkan perubahan ke PR.

**Contoh Frost Glass** — Salin metadata contoh ke `effects`, tambahkan bentuk ke `accents` ketika skin dipilih, lalu tambahkan ID di ujung daftar kode skin. Uji pratinjau terkunci, one-tap equip, Undo, pemuatan ulang, lepas item dan pemulihan outfit lama. File contoh tidak mendaftarkan item di game.

Katalog aktif di `src/shared/cosmetics.ts` merupakan acuan ID dan level. [Backlog](../wardrobe-backlog.md) mencatat riwayat fitur.
