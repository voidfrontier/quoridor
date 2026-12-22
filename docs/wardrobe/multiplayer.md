# Multiplayer dan anggaran Cloudflare Free

RoomConnection.open di `src/client/net.ts` mengirim pilihan saat membuka WebSocket. `src/server/room.ts` mendekode ID ke cos pada kursi. Snapshot yang sama dipakai pemain dan penonton. Replay menyimpan pilihan kursi pada info.seats.

| Field | Format | Kontrak |
| --- | --- | --- |
| cos | hat.wall.dance | Batas dekode 60 karakter. ID tak dikenal kembali ke classic. |
| wear | 1.outfit.wings.face.pet | Opsional, maksimal 64 karakter. Pertahankan slot kosong dan posisi. |
| fx | 1 + lima digit basis 36 | Urutan skin, aura, trail, spawn, victory. Kode 0 kosong. Parameter hilang saat semua kosong. |

Contoh `fx=141321` menghasilkan Gojo, Lightning, Afterimage, Dissolve dan Nova Burst. Versi atau panjang salah menghapus seluruh pilihan FX. Kode slot asing diabaikan sendiri. Server memeriksa ID katalog. XP tetap lokal. Jangan perlakukan ID kosmetik sebagai bukti pencapaian.

**Tambahkan kode di ujung** wireEffects untuk slot terkait. Pertahankan indeks lama dan isi fixture di test/wardrobe-validator.test.ts. Setiap digit menyediakan 35 pilihan selain kosong. Jika habis atau jumlah slot berubah, gunakan versi baru dengan dekoder lama tetap aktif. Uji pemain tanpa fx, klien baru, spectator dan replay lama.

## Biaya

Kirim keadaan pilihan sekali saat koneksi dibuat atau diulang. Parameter fx menambah 10 karakter ASCII bila terisi. ID yang disimpan memperbesar snapshot. Render pose dan efek waktu nyata di klien. Pertahankan hibernasi dan auto-response heartbeat. Hindari pesan per frame, timer server, akses D1, atau penulisan storage untuk animasi. Jaga batas trail 16 dan magic 24 per papan. Pengaturan aura dan trail bersifat lokal. Kuota produksi perlu diukur terpisah dari tes browser.

## Avatar lobby

`src/client/avatar-portrait.ts` renders the existing `SeatView.cos` snapshot as a decorative inline SVG. Skin-only, hats, accessories and static auras are visible without a new field, fetch, WebSocket message, animation loop or storage write. Empty seats and old/default looks keep the plain avatar. Lobby-only CSS freezes motion and bounds the art. Do not add an image service or per-frame synchronization for these portraits. Run `node scripts/lobby/visual.mjs` after installing Chromium; it uses a simulated local room at 320px, 390px and desktop widths, and verifies that room updates render without extra API or socket traffic.

Community Replays reuses this renderer. Newly opted-in publications store compact visual-only IDs in the existing summary JSON, after proof verification or Champion validation. No new D1 statements, rows, schema, per-replay fetches, or backfill; only a few bytes per customized seat in the existing stored summary and listing response. Older publications and old clients remain plain. Full online replay/Share sanitization remains unchanged. Never expose title, wall, dance, trail, spawn, victory, proof, publisher or guest ID through the portrait summary.
