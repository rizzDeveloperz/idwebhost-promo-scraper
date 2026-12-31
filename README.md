# IDwebhost Promo Scraper

CLI dan module ESM untuk mengambil tautan promo dari halaman [IDwebhost Promo](https://idwebhost.com/promo). Output hanya berupa URL halaman promo; scraper tidak mengunduh atau mengembalikan gambar.

## Syarat

- Node.js 18 atau lebih baru.
- Tidak ada dependensi npm.
- Koneksi internet ke IDwebhost.

## CLI

Ambil seluruh tautan promo yang tersedia pada halaman daftar:

```bash
node idwebhost.js
```

Output default adalah JSON array:

```json
[
  "https://idwebhost.com/promo/83883/domain-murah-ai-id-yes-2026"
]
```

Tampilkan satu URL per baris:

```bash
node idwebhost.js --text
```

URL halaman daftar dapat ditentukan secara eksplisit:

```bash
node idwebhost.js --url 'https://idwebhost.com/promo'
```

Lihat bantuan:

```bash
node idwebhost.js --help
```

## Module ESM

```js
import { scrapeIdwebhostPromos } from './idwebhost.js';

const links = await scrapeIdwebhostPromos();
console.log(links); // string[] berisi URL promo saja
```

Gunakan URL daftar secara eksplisit jika diperlukan:

```js
const links = await scrapeIdwebhostPromos('https://idwebhost.com/promo');
```

Fungsi parser HTML juga diekspor untuk memproses dokumen yang sudah dimiliki:

```js
import { extractPromoLinks } from './idwebhost.js';

const links = extractPromoLinks(html);
```

## Cara kerja

- Membaca HTML halaman `/promo` dengan `fetch` bawaan Node.js.
- Membatasi ekstraksi pada elemen `<article>` di dalam `<main>`.
- Menerima tautan detail berpola `/promo/<id>/<slug>` pada host IDwebhost.
- Menormalkan URL ke HTTPS dan `idwebhost.com`, menghapus query/hash, serta menghilangkan duplikat.
- Tidak mengambil gambar, ikon, stylesheet, JavaScript, atau halaman detail promo.
- Membatasi respons HTML hingga 5 MiB dan waktu permintaan hingga 15 detik.

Struktur HTML situs dapat berubah. Jika daftar promo kosong atau terjadi HTTP 403/429, hentikan sementara dan periksa halaman melalui browser. Scraper tidak mencoba melewati pembatasan akses. Gunakan sesuai ketentuan dan izin situs.

## Cek sintaks

```bash
node --check idwebhost.js
```

## Lisensi

MIT. Proyek ini independen dan tidak berafiliasi dengan IDwebhost.
