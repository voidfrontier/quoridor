# Pedoman desain

Pertahankan satu siluet jelly **tanpa tangan dan kaki**. Tinggalkan tepi badan berwarna pemain agar empat kursi masih bisa dibedakan. Uji pada ukuran pion di sudut papan, avatar hasil dan kartu kecil.

- Badan dasar membentang sekitar x −28 hingga 28, y −34 hingga 26. Pusat pandang berada di (0, −12), mahkota di (0, −34). Arah y positif ke bawah.
- Gunakan Shape yang sama di SVG dan PixiJS. Pilih circle, ellipse, rect, poly atau path absolut M/L/Q/C/Z. Gunakan warna heksadesimal enam digit, seat atau dark. Gunakan fill null untuk garis.
- Gunakan backEffect di belakang badan, skin dan pattern di bawah kilau, faceAccessory di depan wajah, head untuk topi, pet untuk pendamping dan effect untuk efek sesaat. Urutan lengkap ada di rig.ts.
- Untuk sayap, gambar separuh kanan lalu periksa hasil pencerminan. Untuk mata pengganti, cek ekspresi normal, kedip, kaget dan kembali normal. Bandingkan dengan Pixel Eyes dan Star Eyes.
- Jangan menutup penanda bahaya atau mengubah ukuran sel, zona klik maupun hitungan langkah. Cek tampilan topi tinggi saat meloncat, pet saat sayap terbuka dan kecerahan pada semua warna kursi.

## Review manual

Pilih Gerakan dasar, lalu coba Lompat, Meleleh dan Tertawa. Gunakan penggeser untuk memeriksa kontak dengan tanah saat mendarat. Ulangi dengan topi Classic dan topi berevolusi. Pastikan aset yang baru dibuat tetap terbaca meskipun pengguna mematikan animasi.
