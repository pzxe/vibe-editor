<p align="center"><img src="../../assets/brand/banner.png" alt="Vibe coding? Nahhhh. Vibe editing." width="100%"></p>

<h1 align="center">Vibe Editor</h1>

<p align="center"><b>Vibe coding? Nahhhh. Vibe editing.</b><br><b>Asisten AI gratis dan open source di dalam Adobe Premiere Pro.</b><br>Tulis keinginanmu di chat dan ia mengedit timeline-mu. Judul, teks terjemahan, dan gerakan tetap berupa teks dan keyframe milik Premiere, jadi kamu bisa mengubahnya sendiri setelahnya.</p>

<p align="center"><a href="https://github.com/pzxe/vibe-editor/releases"><b>Unduh untuk Windows</b></a> · Versi 0.3.0 · Gratis · Apache-2.0</p>

[English](../../README.md) · [العربية](README.ar.md) · [বাংলা](README.bn.md) · [Deutsch](README.de.md) · [Español](README.es.md) · [فارسی](README.fa.md) · [Français](README.fr.md) · [हिन्दी](README.hi.md) · [Bahasa Indonesia](README.id.md) · [Italiano](README.it.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Nederlands](README.nl.md) · [Polski](README.pl.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [ไทย](README.th.md) · [Türkçe](README.tr.md) · [اردو](README.ur.md) · [Tiếng Việt](README.vi.md) · [简体中文](README.zh-Hans.md) · [繁體中文](README.zh-Hant.md)

![Vibe Editor](../../assets/demo/edit.gif)

> **Versi awal. Baca ini dulu.** Di Premiere Pro 26.5.1, pemotongan, gerakan, cross dissolve, teks, gambar, musik, dan ekspor sudah berhasil. Banyak bagian lain baru diuji pada Premiere tiruan. Gunakan salinan proyekmu dan [beri tahu kami](https://github.com/pzxe/vibe-editor/issues) jika ada yang salah. Rekaman di halaman ini dibuat di dalam Premiere dengan versi pengembangan yang menjawab lewat Claude Code. Di versi unduhan, chat memakai kunci API milikmu sendiri.

## Mengapa Vibe Editor

Memotong keheningan, mengubah ucapan menjadi teks, dan membersihkan suara sering dijual sebagai langganan bulanan. Di sini gratis.

- **Gratis.** Tanpa langganan, tanpa masa percobaan, tanpa watermark, tanpa akun di tempat kami.
- **Bisa diubah.** Judul dan teks terjemahan adalah teks Premiere, gerakannya keyframe biasa. Klik apa saja lalu edit.
- **Di komputer Anda.** Pengenalan suara, pemotongan jeda, pembersihan suara, dan grafis berjalan di komputer Anda sendiri.
- **Urungkan.** Setiap perubahan menyimpan titik pemulihan. Satu tekan membatalkan seluruh pekerjaan.
- **22 bahasa.** Termasuk bahasa yang ditulis dari kanan ke kiri.
- **Terbuka.** Semua kodenya ada di sini. Siapa pun bisa membaca, memeriksa, dan memperbaikinya.

## Apa yang bisa dilakukan

| Alat | Fungsinya |
|---|---|
| Obrolan | "Potong sepuluh detik pertama", "zoom pelan ke klip ini", "pindahkan ini ke track kedua" |
| Teks dan judul | Teks Premiere asli dengan font, warna, posisi, dan gerakan |
| Potong jeda | Menemukan jeda yang hening, memotongnya, dan merapatkan celahnya |
| Teks dari ucapan | Anda memilih siapa yang didengarkan dan seperti apa tampilan teksnya. Teks mencakup klip yang dipilih atau seluruh timeline |
| File subtitle | Menyimpan file SRT, siap untuk YouTube |
| Bersihkan suara | Derau latar berkurang dan volume merata. File aslinya tetap disimpan, dalam keadaan nonaktif |
| Zoom dan fade | Zoom cepat yang menghentak, zoom pelan, fade |
| Tandai ketukan | Memasang penanda di setiap ketukan atau suara mendadak |
| Suntingan sehari-hari | Potong di posisi playhead, hapus, nonaktifkan dan aktifkan, penanda, track, salin sequence, urungkan |
| Grafis animasi | Judul, lower third, penghitung, papan neon, bentuk 3D, dan lainnya, dengan latar transparan |
| Efek dan transisi | Menambahkannya, mengubah pengaturannya, menganimasikannya |
| Bab YouTube | Membaca apa yang diucapkan dan menulis daftar bab |
| Bagian terbaik | Menemukan momen terbaik dari rekaman yang panjang |
| Gambar, suara, video | Mencari file berlisensi terbuka dan memberi tahu kredit apa yang harus Anda cantumkan |
| File | Membuat dan membaca Word, Excel, PDF, ZIP, gambar, video, dan suara |
| Proyek | Bin, sequence, impor, track teks, ekspor |
| Plugin | 55 plugin dan paket gratis buatan orang lain, dipasang dari daftar di dalam panel |

## Tampilannya

[![Voyager](../../assets/demo/documentary.gif)](https://pzxe.github.io/vibe-editor/)

Film pendek ini dibuat dari chat: naskah, gambar, musik, judul, dan transisi, lalu beberapa pesan singkat untuk perbaikan. Klik gambarnya untuk menonton video dengan suara. [Sumber](../../assets/demo/CREDITS.md)

![Obrolan, Plugin, Pengaturan, Tentang, Claude](../../assets/demo/tour.gif)

| Obrolan | Plugin |
|---|---|
| ![Obrolan](../../assets/screenshots/chat.png) | ![Plugin](../../assets/screenshots/plugins.png) |

| Pengaturan | Tentang |
|---|---|
| ![Pengaturan](../../assets/screenshots/settings.png) | ![Tentang](../../assets/screenshots/about.png) |

## Instal

Anda memerlukan Windows 10 atau 11 (64-bit), Premiere Pro 26.3 atau lebih baru, serta Chrome atau Edge untuk teks dan grafis.

1. Buka [halaman Releases](https://github.com/pzxe/vibe-editor/releases) dan unduh file yang berakhiran `setup.exe`.
2. Buka file itu. Jika Windows menampilkan peringatan, tekan **Info lebih lanjut**, lalu **Tetap jalankan**. Installer-nya belum ditandatangani, karena sertifikat penandatanganan butuh biaya.
3. Biarkan panel Premiere tetap tercentang, lalu selesaikan.
4. Jalankan Premiere, buka salinan proyek Anda, dan pilih **Window > Extensions > Vibe Editor**.
5. Untuk teks: buka **Pengaturan** di panel dan unduh pengenalan suara sekali saja (591 MB). Ada juga model yang lebih lambat dan lebih akurat (3,1 GB).

Untuk menghapusnya, gunakan Pengaturan Windows > Aplikasi.

## Sambungkan Claude

Semua diminta lewat chat, dan chat membutuhkan salah satu dari dua hal ini:

- **Kunci API Anthropic milik Anda sendiri.** Tekan tombol Claude di bagian atas panel dan tempel kuncinya. Anthropic menagih Anda sesuai pemakaian. Kunci disimpan dalam keadaan terenkripsi di komputer Anda.
- **Claude Code milik Anda sendiri.** Centang kotak Claude Code di installer. Lalu minta Claude Code menyunting timeline Anda selagi Premiere dan panel Vibe Editor terbuka.

Dengan Claude, pesan Anda serta gambar, teks, dan detail timeline yang dibutuhkannya dikirim ke Anthropic.

## Yang belum bisa dilakukan

- Hanya berjalan di Windows, dan hanya dengan Premiere Pro.
- Sebagian besar fiturnya belum diuji di Premiere sungguhan.
- Tidak bisa memulai transkripsi bawaan Premiere. Anda mentranskripsi di Premiere, menyimpan file SRT, lalu melampirkannya.
- Teks yang mengikuti setiap kata memakai satu klip teks per kata, jadi video panjang akan punya banyak klip.
- Satu kata dengan warna berbeda di dalam teks belum tampil di Premiere.
- Tidak menghapus kata isian seperti "eh" atau "hmm" dengan sendirinya.
- Tidak ada masker bergerak, color wheel, atau sequence bersarang.
- Claude melihat gambar diam dari video Anda dan gambaran dari suaranya. Ia tidak menonton dan tidak mendengar.
- Beberapa tindakan memakai bagian Premiere yang tidak didokumentasikan Adobe, jadi pembaruan Premiere bisa merusaknya. Anda bisa mematikannya di Pengaturan.
- Terjemahannya dibuat oleh AI dan belum diperiksa oleh penutur asli.

## Plugin buatan orang lain

Halaman Plugin mengarah ke karya mereka. Terima kasih kepada:

[@fayewave](https://github.com/fayewave) · [@eusouored](https://github.com/eusouored) · [@kimichenn](https://github.com/kimichenn) · [@wabimochi](https://github.com/wabimochi) · [@Kuredew](https://github.com/Kuredew) · [@tmoroney](https://github.com/tmoroney) · [@SysAdminDoc](https://github.com/SysAdminDoc) · [@Bulka0a](https://github.com/Bulka0a) · [@theakilvijay](https://github.com/theakilvijay) · [@hughminhphan](https://github.com/hughminhphan) · [@gyroflow](https://github.com/gyroflow) · [@ntsc-rs](https://github.com/ntsc-rs) · [@lukaszomasta](https://github.com/lukaszomasta) · [@Kemerd](https://github.com/Kemerd) · [@werman](https://github.com/werman) · [@lucianodato](https://github.com/lucianodato) · [@ZL-Audio](https://github.com/ZL-Audio) · [@michaelwillis](https://github.com/michaelwillis) · [@surge-synthesizer](https://github.com/surge-synthesizer) · [@jerryuhoo](https://github.com/jerryuhoo) · [@mzuther](https://github.com/mzuther) · [@igorski](https://github.com/igorski) · [@Alex25820](https://github.com/Alex25820) · [@luciansofronie](https://github.com/luciansofronie) · [@eryukselaskar](https://github.com/eryukselaskar)

[Daftar lengkap beserta lisensinya](../PLUGIN_CREDITS.md)

## Ayo bangun bersama

Vibe Editor gratis, kodenya terbuka, dan masih banyak yang bisa diperbaiki. Semua orang dipersilakan ikut, baik kamu menulis kode maupun hanya mengedit. Coba dan [beri tahu kami apa yang rusak](https://github.com/pzxe/vibe-editor/issues), tulis ide, perbaiki terjemahan, atau ubah kodenya. Kamu juga boleh menyalin proyek ini dan membuat versimu sendiri. [Cara berkontribusi](../../CONTRIBUTING.md)

## Bantuan dan ide

Buka **Tentang** di panel untuk melaporkan masalah atau mengirim ide, atau tulis di [halaman Issues](https://github.com/pzxe/vibe-editor/issues). Kalau Vibe Editor membantu Anda, satu bintang membantu orang lain menemukannya.

[Panduan pengguna](../USER_GUIDE.md) · [Masalah dan jawabannya](../TROUBLESHOOTING.md) · [Apa yang berubah](../../CHANGELOG.md) · [Untuk pengembang](../DEVELOPMENT.md) · [Keamanan](../../SECURITY.md) · [Berkontribusi](../../CONTRIBUTING.md)

## Lisensi

[Apache License 2.0](../../LICENSE). Vibe Editor adalah proyek independen. Proyek ini tidak dibuat, didukung, atau disokong oleh Adobe maupun Anthropic. Premiere Pro adalah merek dagang Adobe, dan Claude adalah merek dagang Anthropic. Anda memerlukan Premiere Pro berlisensi milik Anda sendiri.
