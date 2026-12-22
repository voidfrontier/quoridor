# Notifikasi Quick Match untuk GM

Bot mengirim pesan ke satu chat pribadi saat ada pemain selain GM yang menunggu lawan. Tombol **Quick Match** membuka antrean biasa sesuai mode. Pemain lain tetap bisa mengisi slot lebih dulu. Tautan tidak memuat kunci GM dan tidak menjamin lawan tertentu.

## 1. Buat bot khusus

1. Buka [@BotFather](https://t.me/BotFather) di Telegram, pilih **Start**, lalu kirim `/newbot`.
2. Pilih nama tampilan dan username unik berakhiran `bot`. Simpan token dari BotFather di pengelola kata sandi. Jangan kirim ke chat, masukkan ke URL browser, atau commit ke Git.
3. Buka bot yang baru dibuat, tekan **Start**, lalu aktifkan suara notifikasi. Tidak perlu membuat grup, webhook, atau Mini App. Gunakan bot khusus agar tidak bentrok dengan layanan lain yang membaca pesan.

## 2. Ambil Chat ID di Windows

Dari folder utama repo, jalankan di PowerShell:

```powershell
.\scripts\telegram-chat-id.ps1
```

Tempel token di prompt tersembunyi. Kirim seluruh pesan `/start <kode>` yang ditampilkan skrip ke bot di chat pribadi, kemudian tekan Enter di terminal. Salin angka setelah `TELEGRAM_CHAT_ID =`. Skrip hanya memanggil [getUpdates](https://core.telegram.org/bots/api#getupdates) sekali dan memilih pesan dengan kode tadi. Jika tidak ditemukan, jalankan ulang dengan kode baru. Telegram tidak mengizinkan getUpdates saat webhook aktif.

## 3. Atur GitHub Actions

Di repo, buka **Settings → Secrets and variables → Actions**. Buat dua **Repository secrets** dan satu **Repository variable**. Nama harus persis seperti berikut.

| Tab | Nama | Isi |
| --- | --- | --- |
| Secrets | `TELEGRAM_BOT_TOKEN` | Token dari BotFather |
| Secrets | `TELEGRAM_CHAT_ID` | Angka dari skrip |
| Variables | `TELEGRAM_ENABLED` | `true` |

Setelah perubahan masuk ke main, ikuti [proses release](releasing.md) melalui **Actions → Release & Deploy**. Release sungguhan menerbitkan versi game. Dry run tidak mengirim konfigurasi. Perubahan GitHub baru berlaku setelah deploy berikutnya. Perintah lokal `npm run deploy` tidak membaca GitHub Secrets.

Workflow memasang kedua nilai sebagai [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) melalui file sementara di runner. Alamat tombol berasal dari `VITE_SITE_URL` di `.env.production`. Jika salah satu secret kosong atau sakelar tidak bernilai `true`, notifikasi dinonaktifkan. Untuk mematikan, ubah variabel ke `false` dan deploy ulang. Menonaktifkan fitur tidak menghapus secret yang sudah tersimpan di Cloudflare. Jika token bocor, cabut melalui BotFather, ganti secret GitHub, lalu deploy ulang.

## 4. Uji setelah deploy

Saat pesan berubah menjadi **Matched**, tekan **Copy Code** untuk menyalin kode saja. Buka PWA → **Play with Friends**, tempel kode room, lalu tekan **Watch**. Jika tombol salin tidak muncul, gunakan kode yang tertulis di pesan. **Spectate** tetap membuka pertandingan lewat tautan. Kode baru tersedia setelah room terbentuk.

1. Gunakan browser atau profil kedua tanpa GM. Mulai Quick Match 1v1 saat antrean kosong. Pastikan pesan masuk dan menunjukkan 1/2.
2. Tekan **Quick Match** dari perangkat GM. Pastikan game membuka mode yang sama dan pesan berubah menjadi **Matched** dengan tombol **Spectate**. Browser internal Telegram bisa memiliki profil berbeda. Buka tautan di browser tempat GM sudah aktif untuk memakai identitas tersebut.
3. Ulangi dengan 4 pemain biasa dan Team Battle. Cek jumlah pemain berubah pada pesan yang sama. Batalkan semua pencarian sebelum pertandingan terbentuk dan pastikan tombol hilang.
4. Coba antre sendirian dengan GM terverifikasi. Seharusnya tidak ada pesan baru.

## Batasan dan privasi

- Nama tampilan, mode dan jumlah pemain dikirim ke Telegram. Pesan pertandingan juga berisi tautan spectate dengan kode room. Jaga chat tetap pribadi. Pesan menunjukkan hasil matchmaking, bukan hasil akhir permainan.
- Tidak ada polling, cron, database atau Worker tambahan. ID pesan disimpan pada metadata WebSocket. Permintaan keluar tetap memakai resource selama aktif.
- Pengiriman bersifat best effort dengan batas 3 detik per panggilan. Kegagalan tidak menghentikan matchmaking. Jika Telegram membatasi pengiriman, status lama bisa tertinggal. Cek log Worker untuk `Telegram queue notification failed`. Tidak ada retry berkala.
- Pencarian ulang oleh pemain pembuka yang sama dalam 5 detik dapat dilewati selama Matchmaker masih aktif. Antrean yang langsung penuh bisa selesai tanpa pesan. Jika tombol lama ditekan, game tetap membuka antrean biasa.
