# Arsitektur wardrobe

Semua jalur di tabel relatif terhadap `src/`.

| Perubahan | Registrasi dan titik gambar |
| --- | --- |
| Hat | `shared/cosmetics.ts` → HATS, HAT_ART dan hatArt. Bentuk bertahap di `shared/evolution.ts`. |
| Wall | WALLS dan WALL_ART di file yang sama. Periksa wallSvg di `client/game/looks.ts` dan makeWall di `client/game/board.ts` untuk orientasi vertikal. |
| Outfit, wings, face, pet | `shared/accessories.ts` → accessories, art, accessoryArt. Pertahankan urutan slots. |
| Skin, aura, trail, spawn, victory | `shared/cosmetics.ts` → effects dan wireEffects. `client/game/effects.ts` membuat Accent. Efek peristiwa juga punya pemicu di board.ts. |
| Dance | DANCES, `client/game/dances.ts`, dance-art.ts dan dance-preview.ts. |
| Emote dan badge | EMOTE_ITEMS dan `shared/protocol.ts`. Hadiah online memakai `shared/achievements.ts` dan verifikasi server tersendiri. |

## Aliran data

1. ALL_ITEMS menggabungkan katalog. Gunakan ID stabil huruf kecil, angka dan tanda hubung. Pengecualian yang sudah ada mencakup classic dan emoji. Level 1 langsung tersedia. Level 2–50 memuat satu atau dua hadiah per level, kecuali level 20 dan 25 yang masing-masing memuat tiga hadiah termasuk skin karakter. Jangan memindahkan hadiah lama untuk membuat ruang.
2. `client/wardrobe.ts` membuat pratinjau sementara. Equip melewati `client/progress.ts` dan menyimpan `qp.progress`. `client/collection.ts` memulihkan tiga slot serta pengaturan perangkat dari `qp.wardrobe.v1`. Periksa cleanCosmetics, wearable dan wearOutfit saat menambah slot.
3. `client/game/rig.ts` menentukan urutan layer. `looks.ts` menyediakan drawShapes untuk PixiJS dan shapesSvg untuk SVG. PawnSprite mengelola node di board.ts, sedangkan pawnSvg membentuk grup data-slot. Pertahankan nama layer dan kecocokan transformasi.
4. GameScreen memakai pilihan kursi untuk papan serta avatar. Replay mengisi BoardView dari info.seats. Data yang hilang harus tetap bisa dibuka.
5. Kategori baru juga memerlukan perubahan tab, filter, label, opsi lepas, grid, penyimpanan dan `client/review/review.ts`. Untuk item dalam kategori yang ada, mulai dari daftar katalog agar menu terisi otomatis.
