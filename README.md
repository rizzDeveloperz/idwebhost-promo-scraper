# IDwebhost Promo Scraper

CLI dan module ESM untuk mengambil detail promo dari [IDwebhost Promo](https://idwebhost.com/promo). Setiap hasil memuat URL produk, periode, kode kupon, deskripsi, serta tombol/link **Beli Sekarang**. Scraper tidak mengunduh atau mengembalikan gambar.

## Syarat

- Node.js 18 atau lebih baru.
- Tidak ada dependensi npm.
- Koneksi internet ke IDwebhost.

## CLI

```bash
node idwebhost.js
```

Output default adalah JSON array. Contoh bentuk hasil:

```json
[
  {
    "url": "https://idwebhost.com/promo/83883/domain-murah-ai-id-yes-2026",
    "judul": "Promo .AI.ID Year End Sale 2026",
    "periode": "25 Desember 2026 - 4 Januari 2027",
    "kodeKupon": ["TANPA KODE KUPON"],
    "deskripsi": "Perkembangan Artificial Intelligence (AI) membuka banyak kesempatan baru...",
    "tombol": {
      "teks": "Beli Sekarang",
      "link": "https://idwebhost.com/domain-id"
    }
  }
]
```

Tampilkan format teks yang mudah dibaca:

```bash
node idwebhost.js --text
```

Gunakan URL daftar secara eksplisit atau lihat bantuan:

```bash
node idwebhost.js --url 'https://idwebhost.com/promo'
node idwebhost.js --help
```

## Module ESM

```js
import { scrapeIdwebhostPromos } from './idwebhost.js';

const promos = await scrapeIdwebhostPromos();
console.log(promos);
```

Setiap objek memiliki field berikut:

- `url`: URL canonical halaman promo/produk.
- `judul`: nama promo.
- `periode`: periode promo yang ditampilkan situs.
- `kodeKupon`: array kode kupon; dapat berisi `TANPA KODE KUPON` sesuai informasi situs.
- `deskripsi`: ringkasan resmi dari halaman detail, dibatasi hingga sekitar 500 karakter.
- `tombol`: objek `{ teks, link }` untuk tombol beli/klaim, atau `null` jika tidak tersedia.

Parser HTML juga diekspor:

```js
import { extractPromoCards, extractPromoDetails, extractPromoLinks } from './idwebhost.js';

const cards = extractPromoCards(listingHtml);
const detail = extractPromoDetails(detailHtml, cards[0]);
const links = extractPromoLinks(listingHtml); // helper kompatibilitas: URL saja
```

## Cara kerja

- Membaca kartu promo di dalam `<main>` pada halaman daftar.
- Membaca halaman detail setiap promo secara **berurutan dengan jeda 250 ms** untuk memperoleh deskripsi dan tombol beli.
- Menormalkan URL, menghapus query/hash pada URL promo, serta menghilangkan duplikat.
- Tidak mengambil gambar, ikon, stylesheet, JavaScript, atau aset lainnya.
- Membatasi setiap respons HTML hingga 5 MiB dan waktu permintaan hingga 15 detik.

Struktur HTML situs dapat berubah. Scraper memvalidasi URL, field wajib, kupon, tombol, host redirect, content-type, encoding UTF-8, timeout 15 detik, dan ukuran respons maksimal 5 MiB. Jika data wajib tidak lengkap atau struktur berubah, proses berhenti dengan error yang menyebut promo terkait—tidak mengembalikan output yang tidak lengkap. Daftar tanpa kartu promo yang dapat dibaca juga ditolak agar kegagalan parser tidak dianggap sebagai hasil kosong yang sukses.

Jika terjadi HTTP 403/429 atau gangguan jaringan, hentikan sementara dan periksa halaman melalui browser. Scraper tidak mencoba melewati pembatasan akses. Gunakan sesuai ketentuan dan izin situs.

## Cek sintaks

```bash
node --check idwebhost.js
```

## Lisensi

MIT. Proyek ini independen dan tidak berafiliasi dengan IDwebhost.
