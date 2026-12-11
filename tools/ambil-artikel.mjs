// tools/ambil-artikel.mjs — dijalankan GitHub Actions (Node 20+, tanpa library).
// Mengambil RSS lalu menulis berkas statis yang dibaca index.html:
//   data/artikel/<bahasa>-<kategori>.json   artikel terbaru (maks 60)
//   data/arsip/id-<kategori>.json           artikel lama Mongabay (periode 1, 2, 3, 6 bulan lalu)
//   data/teks/<id>.json                     teks lengkap, HANYA untuk sumber yang diberi  teks: true
// Logika penyaringan dipindahkan dari worker.js.

import { mkdir, readFile, writeFile, readdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";

const DATA = process.env.DATA_DIR || "data";
const PERIODE_ARSIP = [1, 2, 3, 6];

// teks: true = teks lengkap disalin ke repo. Aktifkan hanya untuk sumber yang lisensinya
// mengizinkan (periksa sendiri syarat tiap situs). Sumber lain tampil sebagai ringkasan + tautan.
const SUMBER = {
  id: {
    saintek: [
      { name: "The Conversation Indonesia", url: "https://theconversation.com/id/articles.atom", teks: true },
      { name: "Mongabay Indonesia", url: "https://www.mongabay.co.id/feed/", arsip: "https://www.mongabay.co.id", teks: true },
      { name: "Antara News (Tekno)", url: "https://www.antaranews.com/rss/tekno.xml" },
    ],
    soshum: [
      { name: "The Conversation Indonesia", url: "https://theconversation.com/id/articles.atom", kebalik: true, sub: "Sosial", teks: true },
      { name: "Mongabay Indonesia", url: "https://www.mongabay.co.id/feed/", kebalik: true, sub: "Lingkungan", arsip: "https://www.mongabay.co.id", teks: true },
      { name: "Antara News (Humaniora)", url: "https://www.antaranews.com/rss/humaniora.xml", sub: "Sosial" },
      { name: "Antara News (Hukum)", url: "https://www.antaranews.com/rss/hukum.xml", sub: "Hukum" },
    ],
  },
  en: {
    saintek: [
      { name: "The Conversation (Global)", url: "https://theconversation.com/articles.atom", bhs: "en", saring: true, teks: true },
      { name: "New Scientist", url: "https://www.newscientist.com/feed/home/" },
      { name: "Live Science", url: "https://www.livescience.com/feeds/all" },
    ],
    soshum: [
      { name: "The Conversation (Global)", url: "https://theconversation.com/articles.atom", bhs: "en", kebalik: true, sub: "Sosial", teks: true },
      { name: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml", sub: "Sosial" },
      { name: "Our World in Data", url: "https://ourworldindata.org/atom.xml", sub: "Ekonomi", teks: true },
      { name: "Smithsonian Magazine (History)", url: "https://www.smithsonianmag.com/rss/history/", sub: "Sejarah" },
      { name: "BBC Culture", url: "https://www.bbc.com/culture/feed.rss", sub: "Budaya" },
    ],
  },
};

const SAINTEK_ID = [
  "fisika", "kimia", "biologi", "gempa", "cuaca", "iklim", "genetik", "genetika", "sel", "ekosistem",
  "spesies", "reaksi kimia", "energi", "gravitasi", "atom", "molekul", "evolusi", "virus", "bakteri",
  "fotosintesis", "sains", "ilmuwan", "ilmuan", "peneliti", "astronomi", "planet", "satelit", "antariksa",
  "luar angkasa", "satwa", "hewan", "tumbuhan", "hutan", "ekologi", "konservasi", "vaksin", "penyakit",
  "otak", "dna", "fosil", "arkeolog", "geologi", "gunung berapi", "tsunami", "robot", "kecerdasan buatan",
  "nuklir", "matahari", "bintang", "pemanasan global", "emisi karbon", "terumbu karang", "mamalia",
  "burung", "serangga", "mikroba", "organisme", "gelombang", "galaksi", "asteroid", "komet", "fusi",
];
const SAINTEK_EN = [
  "science", "scientist", "scientists", "scientific", "research", "researchers", "study", "physics", "quantum",
  "chemistry", "biology", "planet", "planets", "space", "astronomers", "galaxy", "universe", "atmosphere",
  "climate", "species", "animal", "animals", "wildlife", "whale", "whales", "fossil", "fossils", "dna", "gene",
  "genes", "genetic", "virus", "bacteria", "evolution", "evolutionary", "brain", "neurons", "nerves", "cancer",
  "cells", "disease", "medicine", "medical", "drug", "vaccine", "ocean", "earth", "energy", "weather", "storms",
  "drones", "robot", "robots", "archaeologists", "archaeology", "ecosystem", "mice", "dinosaur", "volcano",
  "earthquake", "telescope", "satellite", "asteroid", "particle", "molecule", "atoms", "mathematics",
];
const POLA_NOISE_EN = /twisteddoodles|tom gauld|new questions|last word|book club|our verdict|feedback/i;
const POLA_PANDUAN = /^(cara|doa|langkah|syarat|benarkah|apa arti|daftar|jadwal|bacaan|niat|tata cara)\b/i;
const KATA_GOSIP = [
  "artis", "selebritas", "selebriti", "seleb", "selebgram", "influencer", "youtuber", "tiktoker", "konten kreator",
  "aktris", "aktor", "penyanyi", "pedangdut", "biduan", "presenter", "pelawak", "komedian", "model seksi",
  "gosip", "viral", "heboh", "netizen", "warganet", "kekasih", "pacar", "mantan pacar", "bercerai", "perceraian",
  "cerai", "rujuk", "pernikahan artis", "pasangan artis", "lamaran", "hamil", "melahirkan anak", "baby bump",
  "kpop", "k pop", "drakor", "drama korea", "boyband", "girlband", "idol", "konser", "fansmeet", "fan meeting",
  "sinetron", "infotainment", "skandal", "unggahan", "instagram", "tiktok", "podcast", "ramalan zodiak", "zodiak",
  "shio", "horoskop", "tebak skor", "prediksi skor",
];
const kata = (teks) => " " + teks.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
const cocokEn = (t) => { t = kata(t); return SAINTEK_EN.some((k) => t.includes(" " + k + " ")); };
const cocokSaintek = (t) => { t = kata(t); return SAINTEK_ID.some((k) => t.includes(" " + k + " ")); };
const gosip = (t) => { t = kata(t); return KATA_GOSIP.some((k) => t.includes(" " + k + " ")); };

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const UA_FEED = "Mozilla/5.0 (LumenHistAcademy/1.0)";
const MAKS_HTML = 700000;

// ---------- util teks ----------
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”" };
function dekode(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(+n); } catch (e) { return ""; } })
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => { try { return String.fromCodePoint(parseInt(n, 16)); } catch (e) { return ""; } })
    .replace(/&([a-z]+);/gi, (m, n) => (ENT[n.toLowerCase()] !== undefined ? ENT[n.toLowerCase()] : m));
}
function bersih(s) {
  return dekode(String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}
const idDari = (link) => createHash("sha1").update(link).digest("hex").slice(0, 16);

// ---------- RSS / Atom ----------
function ambilTag(blok, nama) {
  const m = blok.match(new RegExp("<" + nama + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + nama + ">", "i"));
  return m ? m[1] : "";
}
function parseFeed(xml, sumber) {
  const out = [];
  const re = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(xml)) && out.length < 40) {
    const b = m[2];
    let link = bersih(ambilTag(b, "link"));
    if (!link) {
      const a = b.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i) || b.match(/<link[^>]*href=["']([^"']+)["']/i);
      link = a ? dekode(a[1]) : "";
    }
    const judul = bersih(ambilTag(b, "title"));
    if (!judul || !/^https?:\/\//i.test(link)) continue;
    const ring = bersih(ambilTag(b, "description") || ambilTag(b, "summary") || ambilTag(b, "content") || ambilTag(b, "content:encoded"));
    const tgl = bersih(ambilTag(b, "pubDate") || ambilTag(b, "published") || ambilTag(b, "updated") || ambilTag(b, "dc:date"));
    const t = tgl ? new Date(tgl) : null;
    out.push({
      id: idDari(link), judul, link, ringkasan: ring.slice(0, 400),
      tanggal: t && !isNaN(t) ? t.toISOString() : null,
      sumber: sumber.name, sub: sumber.sub || null, _teks: !!sumber.teks,
    });
  }
  return out;
}
function saringItems(items, sumber) {
  if (/antaranews\.com/.test(sumber.url)) items = items.filter((a) => !POLA_PANDUAN.test(a.judul) && !gosip(a.judul + " " + a.ringkasan));
  if (sumber.bhs === "en" || /newscientist|livescience|theconversation\.com\/articles/.test(sumber.url)) items = items.filter((a) => !POLA_NOISE_EN.test(a.judul + " " + a.ringkasan));
  const cocok = (a) => (sumber.bhs === "en" ? cocokEn : cocokSaintek)(a.judul + " " + a.ringkasan);
  if (sumber.saring) items = items.filter(cocok);
  if (sumber.kebalik) items = items.filter((a) => !cocok(a));
  return items;
}

// ---------- ambil dari jaringan (dengan memo supaya satu alamat tidak diunduh dua kali) ----------
const memo = new Map();
function sekali(kunci, fn) {
  if (!memo.has(kunci)) memo.set(kunci, fn().catch(() => null));
  return memo.get(kunci);
}
const ambilXml = (url) => sekali("xml " + url, async () => {
  const r = await fetch(url, { headers: { "user-agent": UA_FEED }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error("status " + r.status);
  return (await r.text()).slice(0, MAKS_HTML);
});
const ambilWp = (host, periode) => sekali("wp " + host + periode, async () => {
  const HARI = 86400000, now = Date.now();
  const sesudah = new Date(now - periode * 30 * HARI).toISOString().slice(0, 19);
  const sebelum = new Date(now - (periode - 1) * 30 * HARI).toISOString().slice(0, 19);
  const api = host + "/wp-json/wp/v2/posts?per_page=100&orderby=date&order=desc&_fields=date_gmt,link,title,excerpt,content&after=" + sesudah + "&before=" + sebelum;
  const r = await fetch(api, { headers: { "user-agent": UA_FEED, accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error("status " + r.status);
  const d = await r.json();
  if (!Array.isArray(d)) throw new Error("bukan array");
  return d;
});

async function ambilFeed(sumber) {
  const xml = await ambilXml(sumber.url);
  if (!xml) return { ok: false, items: [] };
  return { ok: true, items: saringItems(parseFeed(xml, sumber), sumber) };
}
async function ambilArsip(sumber, periode) {
  const d = await ambilWp(sumber.arsip, periode);
  if (!d) return { ok: false, items: [] };
  const items = d.map((p) => {
    const link = p.link;
    return {
      id: idDari(link || ""), judul: bersih(p.title && p.title.rendered), link,
      ringkasan: bersih(p.excerpt && p.excerpt.rendered).slice(0, 400),
      tanggal: p.date_gmt ? p.date_gmt + "Z" : null, sumber: sumber.name, sub: sumber.sub || null, periode,
      _isi: sumber.teks ? ekstrak(String((p.content && p.content.rendered) || "")).join("\n\n") : "",
    };
  }).filter((a) => a.judul && /^https?:\/\//i.test(a.link || ""));
  return { ok: true, items: saringItems(items, sumber) };
}

// ---------- ekstrak teks artikel ----------
function ekstrak(html) {
  html = html.slice(0, MAKS_HTML);
  html = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|form|nav|header|footer|aside|button|template)\b[\s\S]*?<\/\1>/gi, " ");
  let area = "";
  const re = /<article\b[\s\S]*?<\/article>/gi;
  let m;
  while ((m = re.exec(html))) if (m[0].length > area.length) area = m[0];
  if (area.length < 500) {
    const mm = html.match(/<main\b[\s\S]*?<\/main>/i);
    if (mm && mm[0].length > area.length) area = mm[0];
  }
  if (area.length < 500) area = html;
  const paras = [];
  const pre = /<(p|h2|h3|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  while ((m = pre.exec(area))) {
    const tag = m[1].toLowerCase();
    const t = bersih(m[2]);
    if (!t) continue;
    if ((tag === "p" || tag === "li" || tag === "blockquote") && !bersih(m[2].replace(/<a\b[\s\S]*?<\/a>/gi, " "))) continue; // hanya tautan (artikel terkait)
    if (tag === "p" || tag === "blockquote") { if (t.length >= 40) paras.push(t); }
    else if (tag === "li") { if (t.length >= 60) paras.push(t); }
    else if (t.length >= 4 && t.length <= 140) paras.push(t);
  }
  const hasil = [];
  paras.forEach((p) => {
    if (/^(baca juga|read more|related|advertisement|iklan|share|bagikan|sign up|subscribe|copyright)/i.test(p)) return;
    if (hasil[hasil.length - 1] !== p) hasil.push(p);
  });
  // judul "artikel terkait" di akhir: pendek dan tidak ditutup tanda baca kalimat
  while (hasil.length > 1) {
    const akhir = hasil[hasil.length - 1];
    if (akhir.length < 200 && !/[.!?"”’)…:]$/.test(akhir)) hasil.pop(); else break;
  }
  return hasil;
}

const HOST_OK = new Set();
Object.values(SUMBER).forEach((k) => Object.values(k).forEach((l) => l.forEach((s) => HOST_OK.add(new URL(s.url).hostname.toLowerCase()))));
const hostBoleh = (host) => { host = host.toLowerCase(); return [...HOST_OK].some((h) => host === h || host.endsWith("." + h) || (h.endsWith("." + host) && host.split(".").length > 2)); };

// hasil: "ok" | "kosong" (halaman tidak bisa diekstrak, jangan dicoba lagi) | "galat" (coba lagi nanti)
async function simpanTeks(a) {
  try {
    const u = new URL(a.link);
    if (!hostBoleh(u.hostname)) return "kosong";
    const r = await fetch(u, { headers: { "user-agent": UA, "accept-language": "id,en;q=0.8" }, redirect: "follow", signal: AbortSignal.timeout(20000) });
    if (!r.ok) return "galat";
    if (r.url && !hostBoleh(new URL(r.url).hostname)) return "kosong";
    const paras = ekstrak(await r.text());
    const teks = paras.join("\n\n");
    if (teks.length < 400) return "kosong";
    await writeFile(`${DATA}/teks/${a.id}.json`, JSON.stringify({ judul: a.judul, teks, kata: teks.split(/\s+/).length }));
    return "ok";
  } catch (e) { return "galat"; }
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}
async function bacaJson(path) { try { return JSON.parse(await readFile(path, "utf8")); } catch (e) { return null; } }

// tulis hanya kalau isi artikel berubah, supaya tidak ada commit sia-sia
async function tulisJika(path, artikel, ekstra) {
  const lama = await bacaJson(path);
  if (lama && JSON.stringify(lama.articles) === JSON.stringify(artikel)) return false;
  await writeFile(path, JSON.stringify(Object.assign({ diperbarui: new Date().toISOString() }, ekstra, { articles: artikel })));
  return true;
}
const bersihkanInternal = (a) => { const { _teks, _isi, ...rest } = a; return rest; };

async function main() {
  await mkdir(`${DATA}/artikel`, { recursive: true });
  await mkdir(`${DATA}/arsip`, { recursive: true });
  await mkdir(`${DATA}/teks`, { recursive: true });

  // 1) daftar terbaru
  const daftar = {};
  for (const lang of Object.keys(SUMBER)) for (const kat of Object.keys(SUMBER[lang])) {
    const feeds = await Promise.all(SUMBER[lang][kat].map(ambilFeed));
    console.log(lang, kat, feeds.map((f, i) => SUMBER[lang][kat][i].name + ":" + (f.ok ? f.items.length : "GAGAL")).join(" | "));
    if (!feeds.some((f) => f.ok)) { console.log("  semua sumber gagal, berkas lama dipertahankan"); continue; }
    let arts = feeds.map((f) => f.items).flat();
    if (lang === "id" && kat === "saintek") arts = arts.filter((a) => cocokSaintek(a.judul + " " + a.ringkasan));
    const seen = new Set();
    arts = arts.filter((a) => (seen.has(a.link) ? false : (seen.add(a.link), true)));
    arts.sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""));
    daftar[lang + "-" + kat] = arts.slice(0, 60);
  }

  // 2) arsip Mongabay (hanya bahasa Indonesia), isi artikel ikut diambil dari API-nya
  const arsip = {};
  for (const kat of ["saintek", "soshum"]) {
    const sumberArsip = SUMBER.id[kat].filter((s) => s.arsip);
    const lama = (await bacaJson(`${DATA}/arsip/id-${kat}.json`)) || { articles: [] };
    let semua = [], adaGagal = 0;
    for (const p of PERIODE_ARSIP) {
      const hasil = await Promise.all(sumberArsip.map((s) => ambilArsip(s, p)));
      if (hasil.every((h) => h.ok)) semua.push(...hasil.map((h) => h.items).flat());
      else { adaGagal++; semua.push(...lama.articles.filter((a) => a.periode === p)); }
    }
    console.log("arsip", kat, semua.length, "artikel,", adaGagal, "periode memakai data lama");
    if (kat === "saintek") semua = semua.filter((a) => cocokSaintek(a.judul + " " + a.ringkasan));
    const seen = new Set();
    semua = semua.filter((a) => (seen.has(a.link) ? false : (seen.add(a.link), true)));
    semua.sort((a, b) => (b.tanggal || "").localeCompare(a.tanggal || ""));
    arsip[kat] = semua;
  }

  // 3) teks lengkap (hanya sumber bertanda teks: true)
  const butuh = new Map();   // artikel terbaru yang teksnya harus diunduh dari situs
  Object.values(daftar).flat().forEach((a) => { if (a._teks) butuh.set(a.id, a); });
  const dipakai = new Set(butuh.keys());   // semua id teks yang masih boleh disimpan
  const VERSI = "2";
  if ((await bacaJson(`${DATA}/teks-versi.json`)) !== VERSI) {
    for (const f of await readdir(`${DATA}/teks`)) await rm(`${DATA}/teks/${f}`, { force: true });
    await writeFile(`${DATA}/teks-kosong.json`, "[]");
    await writeFile(`${DATA}/teks-versi.json`, JSON.stringify(VERSI));
    console.log("aturan ekstraksi berubah: teks lama dibuat ulang");
  }
  const ada = new Set((await readdir(`${DATA}/teks`)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)));
  const kosong = new Set(((await bacaJson(`${DATA}/teks-kosong.json`)) || []));

  // arsip: isinya sudah ada dari API, tinggal ditulis
  for (const arts of Object.values(arsip)) for (const a of arts) {
    dipakai.add(a.id);
    if (!ada.has(a.id) && a._isi && a._isi.length >= 400) {
      await writeFile(`${DATA}/teks/${a.id}.json`, JSON.stringify({ judul: a.judul, teks: a._isi, kata: a._isi.split(/\s+/).length }));
      ada.add(a.id);
    }
  }

  const antri = [...butuh.values()].filter((a) => !ada.has(a.id) && !kosong.has(a.id));
  console.log("teks:", butuh.size, "artikel terbaru bersumber terbuka,", antri.length, "perlu diambil");
  await pool(antri, 5, async (a) => {
    const h = await simpanTeks(a);
    if (h === "ok") ada.add(a.id); else if (h === "kosong") kosong.add(a.id);
  });
  // buang teks yang artikelnya sudah tidak ada di daftar maupun arsip
  for (const id of [...ada]) if (!dipakai.has(id)) { await rm(`${DATA}/teks/${id}.json`, { force: true }); ada.delete(id); }
  await writeFile(`${DATA}/teks-kosong.json`, JSON.stringify([...kosong].filter((id) => butuh.has(id))));

  // 4) tulis daftar dan arsip
  const tandai = (arts) => arts.map((a) => { const o = bersihkanInternal(a); if (ada.has(a.id)) o.teks = true; else delete o.teks; return o; });
  for (const [kunci, arts] of Object.entries(daftar)) await tulisJika(`${DATA}/artikel/${kunci}.json`, tandai(arts));
  for (const [kat, arts] of Object.entries(arsip)) await tulisJika(`${DATA}/arsip/id-${kat}.json`, tandai(arts));
}

export { parseFeed, ekstrak, saringItems };
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
