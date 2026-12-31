#!/usr/bin/env node

/**
 * IDwebhost promo-link scraper.
 * Returns only canonical promo URLs; never downloads or returns images.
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

function decodeEntities(value) {
  const named = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"'
  };

  return String(value).replace(/&(#x[\da-f]+|#\d+|amp|apos|gt|lt|nbsp|quot);/gi, (entity, code) => {
    const lower = code.toLowerCase();
    if (lower.startsWith("#x")) {
      const point = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
    }
    if (lower.startsWith("#")) {
      const point = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : entity;
    }
    return named[lower] ?? entity;
  });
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

function normalizePromoUrl(input, base = SITE_BASE) {
  let url;
  try {
    url = new URL(decodeEntities(String(input).trim()), base);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" || !["idwebhost.com", "www.idwebhost.com"].includes(url.hostname.toLowerCase())) {
    return null;
  }

  // Detail links have the form /promo/<numeric-id>/<slug>.
  if (!/^\/promo\/\d+\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/i.test(url.pathname)) {
    return null;
  }

  url.protocol = "https:";
  url.hostname = "idwebhost.com";
  url.port = "";
  url.pathname = url.pathname.replace(/\/$/, "");
  url.search = "";
  url.hash = "";
  url.username = "";
  url.password = "";
  return url.href;
}

/**
 * Extracts canonical promo-detail URLs from a promo listing HTML document.
 * Only anchors inside <article> elements in <main> are considered. Image URLs,
 * menu links, footer links, and external links are excluded.
 *
 * @param {string} html
 * @returns {string[]}
 */
export function extractPromoLinks(html) {
  if (typeof html !== "string") {
    throw new TypeError("HTML harus berupa string.");
  }

  const links = new Set();
  const mainPattern = /<main\b[^>]*>/gi;
  let main;

  while ((main = mainPattern.exec(html)) !== null) {
    const mainEnd = findElementEnd(html, mainPattern.lastIndex, "main");
    if (mainEnd < 0) continue;

    const mainHtml = html.slice(mainPattern.lastIndex, mainEnd);
    const articlePattern = /<article\b[^>]*>/gi;
    let article;

    while ((article = articlePattern.exec(mainHtml)) !== null) {
      const articleStart = articlePattern.lastIndex;
      const articleEnd = findElementEnd(mainHtml, articleStart, "article");
      if (articleEnd < 0) continue;

      // Scan the entire element, including nested articles and their anchors.
      const articleHtml = mainHtml.slice(articleStart, articleEnd);
      const anchorPattern = /<a\b[^>]*?href\s*=\s*(["'])(.*?)\1[^>]*>/gis;
      let anchor;

      while ((anchor = anchorPattern.exec(articleHtml)) !== null) {
        const link = normalizePromoUrl(anchor[2]);
        if (link) links.add(link);
      }
    }

    mainPattern.lastIndex = mainEnd;
  }

  return [...links];
}

async function fetchListing(url, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: {
      accept: "text/html,application/xhtml+xml",
      "accept-language": "id-ID,id;q=0.9,en;q=0.8",
      "user-agent": "Mozilla/5.0 (compatible; IdwebhostPromoLinkScraper/1.0)"
    },
    redirect: "follow",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  if (!response.ok) {
    throw new Error(`IDwebhost HTTP ${response.status}. Coba lagi nanti.`);
  }

  const contentType = response.headers.get("content-type") || "";
  if (!/^text\/html\b/i.test(contentType)) {
    throw new Error(`Respons bukan HTML (Content-Type: ${contentType || "tidak diketahui"}).`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const html = await response.text();
    if (Buffer.byteLength(html) > MAX_HTML_BYTES) throw new Error("Ukuran HTML melebihi batas 5 MiB.");
    return html;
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

  return Buffer.concat(chunks).toString("utf8");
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
  if (url.pathname.replace(/\/$/, "") !== "/promo") {
    throw new Error("Hanya halaman daftar https://idwebhost.com/promo yang didukung.");
  }

  return PROMO_URL;
}

/**
 * Fetches the IDwebhost promo page and returns its promo-detail URLs only.
 *
 * @param {string} [url=PROMO_URL]
 * @param {{fetchImpl?: typeof fetch}} [options]
 * @returns {Promise<string[]>}
 */
export async function scrapeIdwebhostPromos(url = PROMO_URL, { fetchImpl = fetch } = {}) {
  const listingUrl = normalizeListingInput(url);
  const html = await fetchListing(listingUrl, fetchImpl);
  return extractPromoLinks(html);
}

function parseArgs(argv) {
  const options = { url: PROMO_URL, text: false, help: false };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--text") {
      options.text = true;
    } else if (arg === "--url") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) throw new Error("Nilai --url wajib diisi.");
      options.url = value;
      index += 1;
    } else {
      throw new Error(`Opsi tidak dikenal: ${arg}`);
    }
  }

  return options;
}

function printHelp() {
  console.log(`
IDwebhost Promo Scraper — hanya menampilkan tautan promo; tidak mengambil gambar.

Usage:
  node idwebhost.js [--url https://idwebhost.com/promo] [--text]

Options:
  --url <URL>  Halaman daftar promo; default ${PROMO_URL}.
  --text       Cetak satu URL per baris (default: JSON array).
  --help       Tampilkan bantuan ini.

ESM:
  import { scrapeIdwebhostPromos } from './idwebhost.js';
  const links = await scrapeIdwebhostPromos();
`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const links = await scrapeIdwebhostPromos(options.url);
  console.log(options.text ? links.join("\n") : JSON.stringify(links, null, 2));
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((error) => {
    console.error(JSON.stringify({ error: error?.message || String(error) }, null, 2));
    process.exitCode = 1;
  });
}
