# Gerak dan victory dance

## Pose

`src/client/game/jelly.ts` menyimpan rest, movement dan sampleMotion. Pertahankan alas y=26. squash mengubah tinggi, bend membelokkan badan, twist dan wave mengubah penampang, melt meratakan badan dan hatLift memberi jeda pada topi. Kembalikan rest di awal dan akhir. Untuk ekspresi baru, perbarui Expression, expressionArt, pemicu di board.ts, label review dan tes living-jelly.

Gunakan attachments untuk menentukan apakah layer melekat pada wajah, badan atau puncak. PawnSprite.applyJelly dan jelly-svg.ts harus menerima pose yang sama. Hindari alokasi Graphics, tekstur atau timeline pada setiap frame.

## Dance

1. Tambahkan ID ke DANCES dan cabang eksplisit di choreograph. Cabang default menjalankan Classic, jadi uji gerakan khas di tengah timeline.
2. Susun antisipasi, aksi dan pemulihan. Animasikan p.lift dan p.sway dalam unit papan. Gunakan r0 bila memutar badan agar kursi yang diputar tetap benar.
3. Jika memakai track.jelly, daftarkan ID di jellyDance. Gunakan cue untuk audio. Saat seek mundur, render dari waktu absolut dan hindari memicu audio.
4. Alokasikan dekorasi di danceArt satu kali, ubah pose di render dan hapus lewat destroy termasuk saat replay diulang. Untuk sprite sheet, ikuti bubbles dan playback dalam sheet.ts. Pertahankan gambar vektor jika tekstur gagal dimuat.
5. Periksa mode reduced motion di board.ts, dance-preview.ts dan CSS. Pratinjau wardrobe tidak boleh autoplay dalam mode ini. Halaman review masih dapat digerakkan manual.
6. Catat durasi di test/victory-dance.test.ts dan uji posisi akhir, seek, interupsi, replay serta rematch. Gunakan [template dance](../../.agents/skills/wardrobe/assets/templates/dance.ts).
