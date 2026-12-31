import test from "node:test";
import assert from "node:assert/strict";
import { extractPromoLinks, scrapeIdwebhostPromos } from "../idwebhost.js";

const listingHtml = `<!doctype html>
<html><body>
<header><article><a href="/promo/1/menu-harus-diabaikan">Menu</a></article></header>
<main>
  <article>
    <img src="https://idwebhost.com/image.webp">
    <a href="https://www.idwebhost.com/promo/123/promo-domain/?utm_source=test#harga">
      <h3>Promo Domain</h3>
    </a>
  </article>
  <article><a href='/promo/456/hosting-murah'>Hosting</a></article>
  <article><a href="/promo/123/promo-domain/">Duplikat</a></article>
  <article><a href="https://example.com/promo/789/external">External</a></article>
</main>
<footer><article><a href="/promo/999/footer">Footer</a></article></footer>
</body></html>`;

test("extracts only canonical article promo links without images or duplicates", () => {
  assert.deepEqual(extractPromoLinks(listingHtml), [
    "https://idwebhost.com/promo/123/promo-domain",
    "https://idwebhost.com/promo/456/hosting-murah"
  ]);
});

test("handles nested article content and rejects malformed detail URLs", () => {
  const html = `<main><article><div><article>
    <a href="/promo/12/nested-promo">Nested</a>
  </article></div></article></main>`;
  assert.deepEqual(extractPromoLinks(html), [
    "https://idwebhost.com/promo/12/nested-promo"
  ]);

  assert.deepEqual(extractPromoLinks(
    '<main><article><a href="/promo/12/nested&amp;promo">Invalid slug</a></article></main>'
  ), []);
});

test("returns an empty list when no promo cards exist", () => {
  assert.deepEqual(extractPromoLinks("<main><p>Belum ada promo</p></main>"), []);
});

test("ESM fetches and parses a listing using the injected fetch implementation", async () => {
  let requestedUrl;
  const fetchImpl = async (url) => {
    requestedUrl = String(url);
    return new Response(listingHtml, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" }
    });
  };

  const links = await scrapeIdwebhostPromos("https://www.idwebhost.com/promo/", { fetchImpl });
  assert.equal(requestedUrl, "https://idwebhost.com/promo");
  assert.equal(links.length, 2);
});

test("rejects unsupported listing URLs and non-HTML responses", async () => {
  await assert.rejects(() => scrapeIdwebhostPromos("https://example.com/promo"), /host idwebhost.com/);
  await assert.rejects(() => scrapeIdwebhostPromos("https://idwebhost.com/domain-murah"), /Hanya halaman daftar/);
  await assert.rejects(
    () => scrapeIdwebhostPromos("https://idwebhost.com/promo", {
      fetchImpl: async () => new Response("{}", {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    }),
    /Respons bukan HTML/
  );
});
