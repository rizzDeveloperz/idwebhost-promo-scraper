#!/usr/bin/env node

/**
 * IDwebhost promo scraper.
 * Returns promo details and claim/purchase links; never downloads images.
 *
 * CLI: node idwebhost.js [--url <URL>] [--text]
 * ESM: import { scrapeIdwebhostPromos } from './idwebhost.js'
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

export const SITE_BASE = "https://idwebhost.com";
export const PROMO_URL = `${SITE_BASE}/promo`;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_HTML_BYTES = 5 * 1024 * 1024;
const DETAIL_DELAY_MS = 250;
const DESCRIPTION_LIMIT = 500;

function decodeEntities(value) {
  const named = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"' };
  return String(value).replace(/&(#x[\da-f]+|#\d+|amp|apos|gt|lt|nbsp|quot);/gi, (entity, code) => {
    const lower = code.toLowerCase();
    if (lower.startsWith("#x") || lower.startsWith("#")) {
      const hex = lower.startsWith("#x");
      const point = Number.parseInt(lower.slice(hex ? 2 : 1), hex ? 16 : 10);
      try {
        return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
      } catch {
        return entity;
      }
    }
    return named[lower] ?? entity;
  });
}

function cleanText(value) {
  return decodeEntities(String(value ?? "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function findElementEnd(html, start, tagName) {
  const pattern = new RegExp(`<\\/?${tagName}\\b[^>]*>`, "gi");
  pattern.lastIndex = start;
  let depth = 1;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    depth += match[0].startsWith("</") ? -1 : 1;
    if (depth === 0) return pattern.lastIndex;
  }
  return -1;
}

function getMainHtml(html) {
  const match = /<main\b[^>]*>/i.exec(html);
  if (!match) return "";
  const end = findElementEnd(html, match.index + match[0].length, "main");
  return end < 0 ? "" : html.slice(match.index + match[0].length, end);
}

function getArticles(html, className) {
  const articles = [];
  const pattern = className
    ? new RegExp(`<article\\b(?=[^>]*\\bclass\\s*=\\s*(["'])[^"']*\\b${className}\\b[^"']*\\1)[^>]*>`, "gi")
    : /<article\b[^>]*>/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    const start = pattern.lastIndex;
    const end = findElementEnd(html, start, "article");
    if (end < 0) break;
    articles.push(html.slice(start, end));
    pattern.lastIndex = end;
  }
  return articles;
}

function getAnchors(html) {
  return [...html.matchAll(/<a\b([^>]*?)href\s*=\s*(["'])(.*?)\2([^>]*)>([\s\S]*?)<\/a>/gi)].map((match) => ({
    attributes: `${match[1]} ${match[4]}`,
    href: match[3],
    text: cleanText(match[5])
  }));
}

function getMetaContent(html, name) {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const nameMatch = /\bname\s*=\s*(["'])(.*?)\1/i.exec(tag);
    if (nameMatch?.[2].toLowerCase() !== name) continue;
    const content = /\bcontent\s*=\s*(["'])(.*?)\1/is.exec(tag);
    if (content) return cleanText(content[2]);
  }
  return "";
}

function normalizeHttpUrl(input, base = SITE_BASE) {
  let url;
  try {
    url = new URL(decodeEntities(String(input).trim()), base);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.port) return null;
  if (/\.(?:avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(url.pathname)) return null;
  url.hash = "";
  url.username = "";
  url.password = "";
  return url.href;
}

function normalizePromoUrl(input) {
  const url = normalizeHttpUrl(input);
  if (!url) return null;
  const parsed = new URL(url);
  if (!["idwebhost.com", "www.idwebhost.com"].includes(parsed.hostname.toLowerCase())) return null;
  if (!/^\/promo\/\d+\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/i.test(parsed.pathname)) return null;
  parsed.protocol = "https:";
  parsed.hostname = "idwebhost.com";
  parsed.port = "";
  parsed.pathname = parsed.pathname.replace(/\/$/, "");
  parsed.search = "";
  return parsed.href;
}

function extractLabelValue(article, label) {
  const pattern = new RegExp(`<div\\b[^>]*>\\s*${label}\\s*<\\/div>([\\s\\S]*?)<\\/div>`, "i");
  const match = pattern.exec(article);
  return match ? cleanText(match[1]) : "";
}

function truncateDescription(value) {
  const text = cleanText(value);
  if (text.length <= DESCRIPTION_LIMIT) return text;
  const slice = text.slice(0, DESCRIPTION_LIMIT + 1);
  const word = slice.match(/^([\s\S]*)\s+\S*$/);
  return `${(word?.[1] || slice.slice(0, DESCRIPTION_LIMIT)).trim()}…`;
}

/** Extracts listing cards. Detail fields are enriched by scrapeIdwebhostPromos. */
export function extractPromoCards(html) {
  if (typeof html !== "string") throw new TypeError("HTML harus berupa string.");
  const cards = new Map();

  for (const article of getArticles(getMainHtml(html))) {
    const anchors = getAnchors(article);
    const promoAnchor = anchors.find((anchor) => normalizePromoUrl(anchor.href));
    const url = promoAnchor ? normalizePromoUrl(promoAnchor.href) : null;
    if (!url || cards.has(url)) continue;

    const coupon = extractLabelValue(article, "Kode Kupon")
      .replace(/\b(Salin|Tersalin)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    cards.set(url, {
      url,
      judul: promoAnchor.text || cleanText(article.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1]),
      periode: extractLabelValue(article, "Periode"),
      kodeKupon: coupon ? [coupon] : [],
      deskripsi: "",
      tombol: null
    });
  }

  return [...cards.values()];
}

/** Backwards-compatible helper: returns only the promo URLs. */
export function extractPromoLinks(html) {
  return extractPromoCards(html).map((promo) => promo.url);
}

/** Extracts official description, coupon, and claim/purchase button from a detail page. */
export function extractPromoDetails(html, current = {}) {
  const main = getMainHtml(html);
  const article = getArticles(main)[0] || main;
  const coupons = [];
  const couponLabel = /<div\b[^>]*>\s*Kode Kupon\s*<\/div>/i.exec(article);
  if (couponLabel) {
    const labelEnd = couponLabel.index + couponLabel[0].length;
    const sectionEnd = findElementEnd(article, labelEnd, "div");
    if (sectionEnd >= 0) {
      const couponSection = cleanText(article.slice(labelEnd, sectionEnd))
        .replace(/\b(Salin|Tersalin)\b/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (couponSection) coupons.push(couponSection);
    }
  }

  const action = getAnchors(article).find((anchor) =>
    /\b(beli|klaim|order|checkout)\b/i.test(anchor.text) &&
    !/\b(cara|langkah|tutorial|kembali|semua)\b/i.test(anchor.text) &&
    /\b(btn|button)\b/i.test(anchor.attributes)
  );
  const buttonUrl = action ? normalizeHttpUrl(action.href) : null;
  const metaDescription = getMetaContent(html, "description").replace(/^Promo\s*/i, "");
  const firstParagraph = cleanText(article.match(/<div\b[^>]*class\s*=\s*(["'])[^"']*\bprose\b[^"']*\1[^>]*>[\s\S]*?<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[2]);
  const description = firstParagraph || metaDescription;

  return {
    url: current.url,
    judul: current.judul || cleanText(main.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]),
    periode: current.periode || extractLabelValue(article, "Periode"),
    kodeKupon: [...new Set([...(current.kodeKupon || []), ...coupons])],
    deskripsi: truncateDescription(description || current.deskripsi),
    tombol: action && buttonUrl ? { teks: action.text, link: buttonUrl } : null
  };
}

async function fetchHtml(url, fetchImpl, expectedHost) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "accept-language": "id-ID,id;q=0.9,en;q=0.8",
        "user-agent": "Mozilla/5.0 (compatible; IdwebhostPromoScraper/2.0)"
      },
      redirect: "follow",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    if (error?.name === "AbortError" || error?.name === "TimeoutError") {
      throw new Error(`Permintaan melebihi batas 15 detik untuk ${url}.`);
    }
    throw new Error(`Gagal menghubungi ${url}: ${error?.message || String(error)}`);
  }
  if (!response.ok) throw new Error(`IDwebhost HTTP ${response.status} untuk ${url}. Coba lagi nanti.`);
  if (response.url) {
    let finalUrl;
    try {
      finalUrl = new URL(response.url);
    } catch {
      throw new Error(`URL redirect tidak valid untuk ${url}.`);
    }
    if (finalUrl.protocol !== "https:" || !expectedHost.includes(finalUrl.hostname.toLowerCase())) {
      throw new Error(`Redirect keluar dari host resmi IDwebhost: ${response.url}`);
    }
  }
  const contentType = response.headers.get("content-type") || "";
  if (!/^text\/html\b/i.test(contentType)) throw new Error(`Respons bukan HTML untuk ${url}.`);
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_HTML_BYTES) {
    await response.body?.cancel();
    throw new Error("Ukuran HTML melebihi batas 5 MiB.");
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const html = await response.text();
    const bytes = Buffer.from(html);
    if (bytes.byteLength > MAX_HTML_BYTES) throw new Error("Ukuran HTML melebihi batas 5 MiB.");
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error(`Encoding HTML bukan UTF-8 valid untuk ${url}.`);
    }
  }
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_HTML_BYTES) {
      await reader.cancel();
      throw new Error("Ukuran HTML melebihi batas 5 MiB.");
    }
    chunks.push(value);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    throw new Error(`Encoding HTML bukan UTF-8 valid untuk ${url}.`);
  }
}

function normalizeListingInput(input) {
  let url;
  try {
    url = new URL(String(input), SITE_BASE);
  } catch {
    throw new Error(`URL tidak valid: ${input}`);
  }
  if (url.protocol !== "https:" || !["idwebhost.com", "www.idwebhost.com"].includes(url.hostname.toLowerCase())) {
    throw new Error("URL harus menggunakan HTTPS dan host idwebhost.com.");
  }
  if (url.pathname.replace(/\/$/, "") !== "/promo") throw new Error("Hanya halaman daftar /promo yang didukung.");
  return PROMO_URL;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const OFFICIAL_HOSTS = ["idwebhost.com", "www.idwebhost.com"];

function validatePromo(promo) {
  const label = promo?.url || "promo tanpa URL";
  let parsed;
  try {
    parsed = new URL(promo?.url);
  } catch {
    throw new Error(`URL promo tidak valid: ${label}`);
  }
  if (parsed.protocol !== "https:" || !OFFICIAL_HOSTS.includes(parsed.hostname.toLowerCase())) {
    throw new Error(`URL promo keluar dari host resmi: ${label}`);
  }
  for (const field of ["judul", "periode", "deskripsi"]) {
    if (typeof promo[field] !== "string" || !promo[field].trim()) {
      throw new Error(`Field ${field} kosong untuk ${label}. Struktur situs mungkin berubah.`);
    }
  }
  if (!Array.isArray(promo.kodeKupon) || promo.kodeKupon.some((code) => typeof code !== "string" || !code.trim())) {
    throw new Error(`Field kodeKupon tidak valid untuk ${label}.`);
  }
  if (promo.tombol !== null) {
    if (!promo.tombol || typeof promo.tombol.teks !== "string" || !promo.tombol.teks.trim()) {
      throw new Error(`Teks tombol tidak valid untuk ${label}.`);
    }
    const button = normalizeHttpUrl(promo.tombol.link);
    if (!button || button !== promo.tombol.link) {
      throw new Error(`Link tombol tidak valid untuk ${label}.`);
    }
  }
  const serialized = JSON.stringify(promo);
  if (/\.(?:avif|bmp|gif|jpe?g|png|svg|webp)(?:$|\?)/i.test(serialized) || Object.hasOwn(promo, "image")) {
    throw new Error(`Output mengandung gambar untuk ${label}.`);
  }
  return promo;
}

/**
 * Returns promo objects with url, judul, periode, kodeKupon, deskripsi, dan tombol.
 * Detail pages are fetched sequentially with a short delay. No images are requested.
 */
export async function scrapeIdwebhostPromos(url = PROMO_URL, { fetchImpl = fetch, detailDelayMs = DETAIL_DELAY_MS } = {}) {
  if (!Number.isFinite(detailDelayMs) || detailDelayMs < 0) throw new Error("detailDelayMs tidak boleh negatif.");
  const listingHtml = await fetchHtml(normalizeListingInput(url), fetchImpl, OFFICIAL_HOSTS);
  if (!getMainHtml(listingHtml)) throw new Error("Elemen <main> tidak ditemukan; struktur halaman listing mungkin berubah.");
  const cards = extractPromoCards(listingHtml);
  if (cards.length === 0) throw new Error("Tidak ada kartu promo yang dapat dibaca; struktur halaman listing mungkin berubah.");
  const promos = [];

  for (let index = 0; index < cards.length; index += 1) {
    if (index > 0) await wait(detailDelayMs);
    const detailHtml = await fetchHtml(cards[index].url, fetchImpl, OFFICIAL_HOSTS);
    if (!getMainHtml(detailHtml)) throw new Error(`Elemen <main> tidak ditemukan pada detail ${cards[index].url}.`);
    promos.push(validatePromo(extractPromoDetails(detailHtml, cards[index])));
  }
  return promos;
}

function parseArgs(argv) {
  const options = { url: PROMO_URL, text: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--text") options.text = true;
    else if (arg === "--url") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("Nilai --url wajib diisi.");
      options.url = value;
      index += 1;
    } else throw new Error(`Opsi tidak dikenal: ${arg}`);
  }
  return options;
}

function formatText(promos) {
  return promos.map((promo) => [
    `Produk : ${promo.judul || "-"}`,
    `URL    : ${promo.url}`,
    `Periode: ${promo.periode || "-"}`,
    `Kode Kupon: ${promo.kodeKupon.length ? promo.kodeKupon.join(", ") : "-"}`,
    `Deskripsi: ${promo.deskripsi || "-"}`,
    `Tombol : ${promo.tombol ? `${promo.tombol.teks} (${promo.tombol.link})` : "Tidak tersedia"}`
  ].join("\n")).join("\n\n");
}

function printHelp() {
  console.log(`
IDwebhost Promo Scraper — detail promo dan link beli; tidak mengambil gambar.

Usage:
  node idwebhost.js [--url https://idwebhost.com/promo] [--text]

Output objek: url, judul, periode, kodeKupon (array), deskripsi, tombol ({teks, link} atau null).
--text menampilkan format yang mudah dibaca; default adalah JSON.
Detail dibaca berurutan dengan jeda 250 ms.
`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) return printHelp();
  const promos = await scrapeIdwebhostPromos(options.url);
  console.log(options.text ? formatText(promos) : JSON.stringify(promos, null, 2));
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((error) => {
    console.error(JSON.stringify({ error: error?.message || String(error) }, null, 2));
    process.exitCode = 1;
  });
}
