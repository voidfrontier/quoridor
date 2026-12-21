# Tournament Hub

Spesifikasi desain untuk fitur Competitive Tournament 1 vs 1 di Quoridor. Implementasi lokal tersedia untuk diuji. Bagian keputusan produk mencatat sasaran desain.

## Keputusan produk

- Menu utama membuka Tournament Hub dengan gaya visual game yang ada.
- Discover menampilkan Live, Registration Open, dan Upcoming. My Tournaments memisahkan Participating dan Hosting. Sediakan Create Tournament, Join by Code, dan History.
- Semua pemain boleh membuat turnamen. Host dapat memilih ikut bermain atau hanya menyelenggarakan.
- Akses dapat berupa Public, Private lewat kode atau tautan, Approval, atau Invite Only.
- Turnamen dapat dimulai langsung oleh host atau dijadwalkan dengan check-in.
- Gunakan ID, nama, rating Elo, jumlah game, dan kemenangan dari profil yang ada. Jumlah peserta dinamis dengan bye sesuai format.
- Dukung Single Elimination, Double Elimination, Round Robin, Swiss, dan Group Stage + Knockout. Tampilkan klasemen untuk fase liga dan Swiss serta bracket untuk fase gugur.
- Seeding dapat acak, manual, berdasarkan ranking, semiacak, atau kombinasi. Pemisahan berdasarkan klub hanya tersedia jika data asal tersedia.
- Host dapat memilih BO1, BO3, BO5, atau target kemenangan khusus per babak. Pemain pertama dapat ditentukan manual, diacak setiap game, diacak lalu bergantian, atau diacak lalu diberikan kepada pihak yang kalah.
- Sistem langsung memasukkan kedua pemain ke room saat giliran mereka tiba. Hasil memperbarui progres otomatis. Pemain offline kalah lewat walkover setelah batas waktu yang ditentukan host.
- Sertakan live spectator, statistik, podium, riwayat, dan kontrol host. Gunakan pengali Elo berdasarkan babak.
- Hadiah berupa Elo sesuai hasil pertandingan, podium, dan trofi digital di profil pemenang.
- Pemain dapat beralih antara Interactive Bracket dan Round View di desktop maupun ponsel. Bracket dapat digeser dan diperbesar. Round View mengelompokkan pertandingan per ronde. Pertahankan fokus pada pertandingan yang dipilih saat berganti tampilan.
- Kedua tampilan memperbarui hasil secara real-time, menyorot perjalanan pemain, dan menyediakan Find My Match, detail pertandingan, serta akses menonton laga berlabel LIVE. Untuk Double Elimination, sediakan navigasi Winners dan Losers Bracket.

- Saat menunggu giliran dalam turnamen aktif, peserta boleh menjelajahi game, menonton laga, atau berlatih melawan bot. Peserta tidak dapat memulai pertandingan lain melawan manusia. Saat laga turnamen siap, hentikan latihan atau sesi menonton dan masukkan peserta ke room turnamen secara otomatis.

## Default yang direkomendasikan

- Sebelum latihan, beri tahu peserta bahwa sesi akan berhenti otomatis saat laga turnamen siap. Latihan yang terhenti karena perpindahan ini tidak dihitung sebagai kekalahan.

- Berikan satu trofi kepada juara pertama setelah hasil turnamen final. Tampilkan nama turnamen, tanggal, dan tautan ke hasil di profil. Pemrosesan ulang hasil tidak boleh menggandakan trofi.
- Buka check-in 15 menit sebelum jadwal. Susun bracket dari peserta yang check-in. Sediakan pratinjau, pengacakan ulang, dan penguncian posisi sebelum mulai.
- Acak pemain pertama lalu bergantian. Jalankan pertandingan independen secara paralel. Gunakan waktu tunggu awal 3 menit dan reconnect 2 menit. Jika keduanya absen, minta keputusan host tanpa perubahan Elo.
- Simpan progres di server. Host tidak dapat mengubah hasil pertandingannya sendiri secara sepihak. Penonton hanya dapat menonton. Perebutan posisi ketiga opsional.
- Hitung Elo satu kali per seri yang selesai. Kecualikan bye dan walkover. Hindari pencatatan Elo reguler per game dalam seri. Pastikan pengiriman hasil berulang tidak menggandakan perubahan rating.
- Usulan pengali untuk penyisihan, 16 besar, perempat final, semifinal, dan final berturut-turut 1,25x, 1,5x, 1,75x, 2x, dan 2,5x.

## Aturan Elo yang disepakati

- Mulai dari 8 peserta, sistem menentukan pengali Elo berdasarkan babak. Host tidak dapat mengubah pengali.
- Di bawah 8 peserta, gunakan Elo normal. Juara tetap mendapat trofi.
- Walkover tidak mengubah Elo. Hasil yang diubah host tidak mendapat bonus Elo.
- Batasi bonus Elo untuk pertemuan berulang antara dua pemain yang sama.

## Implementasi dan biaya Cloudflare Free

- Satu Durable Object SQLite mengelola satu turnamen. Room tetap menangani setiap game. WebSocket memakai hibernasi. Tidak ada polling untuk skor atau countdown. Saat skor berubah dalam ronde yang sama, server hanya mengirim pertandingan dan dua entri pemain yang berubah.
- Alarm menangani jadwal mulai dan pembuatan maksimal delapan room per batch. Lobby langsung yang belum dimulai kedaluwarsa setelah 24 jam. Check-in dibuka 15 menit sebelum mulai. Jika kurang dari dua pemain siap saat jadwal tiba, turnamen dibatalkan.
- D1 menyimpan katalog, penerima trofi, dan bukti bonus. Cache publik Discover berlaku 10 detik dan menampilkan 40 entri per status. Riwayat peserta memakai daftar lokal perangkat. Data ronde tersimpan di Durable Object.
- Bonus dihitung dari jumlah peserta yang benar-benar masuk bagan. Maksimal satu bonus per pasangan per hari UTC. Swiss, liga, dan grup memakai 1,25× untuk turnamen yang memenuhi syarat. Kedua jalur eliminasi mengikuti jumlah pemain tersisa.
- Round Robin menghasilkan satu ronde setiap kali. Total seri untuk n pemain tetap n × (n − 1) / 2. Untuk 64 peserta, Round Robin membutuhkan 2.016 seri, Swiss 192, dan Single Elimination tanpa perebutan peringkat ketiga 63. BO3 dapat menggunakan hingga tiga Room per seri.
- Kuota digunakan bersama seluruh game. Ukuran data aktif masih dibatasi penyimpanan satu nilai per turnamen. Belum ada pengukuran batas peserta produksi. Identitas tetap memakai guest ID lokal sehingga pembatasan Elo tidak mencegah pembuatan identitas baru.

## Verifikasi lokal

Jalankan `npm run db:migrate:local`, `npm run build`, lalu `npm run dev:worker -- --port 8794 --local`. Dengan Worker aktif, jalankan `node scripts/e2e-cups.mjs` dan `node scripts/e2e-cup-bonus.mjs`. Kedua skrip memakai database lokal dan membuat profil uji. Migrasi D1 0007 dan binding CUP v3 diperlukan saat rilis.
