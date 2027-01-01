// İçeriği şifreler: kaynak/*.json  →  veri.json (AES-GCM 256, anahtar PBKDF2-SHA256 ile şifreden)
// Soru resimleri: kaynak/soru/*  →  s/<ad>.bin (aynı anahtar; dosya = 12 bayt iv + şifreli resim)
// Kullanım: node sifrele.mjs   (şifre SIFRE.txt'den okunur; SIFRE.txt ve kaynak/ GitHub'a gitmez)
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
const yol = f => new URL(f, import.meta.url);
const sifre = readFileSync(yol('./SIFRE.txt'), 'utf8').trim();
const oku = f => JSON.parse(readFileSync(yol(`./kaynak/${f}.json`), 'utf8'));
const veri = { gorev: oku('gorevler') };
for (const d of ['edebiyat', 'din', 'inkilap']) veri[d] = oku(d);
veri.kartlar = {}; for (const d of ['fiz', 'bio']) if (existsSync(yol(`./kaynak/kart-${d}.json`))) veri.kartlar[d] = oku(`kart-${d}`); // fizik/biyoloji kartları
veri.sorular = existsSync(yol('./kaynak/sorular.json')) ? oku('sorular') : { konular: [] };
const b64 = u => Buffer.from(u).toString('base64');
const IT = 600000;
// tuz sabit kalsın: kayıtlı anahtarlar içerik güncellenince de çalışsın (şifre değişirse yeni tuz)
let tuz = crypto.getRandomValues(new Uint8Array(16));
if (existsSync(yol('./veri.json')) && !process.argv.includes('--yeni-tuz')) tuz = Buffer.from(JSON.parse(readFileSync(yol('./veri.json'), 'utf8')).salt, 'base64');
const ham = await crypto.subtle.importKey('raw', new TextEncoder().encode(sifre), 'PBKDF2', false, ['deriveKey']);
const anahtar = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: tuz, iterations: IT, hash: 'SHA-256' }, ham, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);

// soru resimleri
const TUR = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
if (!existsSync(yol('./s/'))) mkdirSync(yol('./s/'));
const yazilan = new Set(); let resim = 0, cozum = 0;
// çözüm videosu (Yusuf 2026-12-22): kaynak/cozum/video/<soru resminin adı>.mp4 varsa → q.coz; q.et = sorunun kaynağı (video | kazanim | yusuf)
async function dosyaSifrele(kf, bayt) {
  const ad = createHash('sha256').update(b64(tuz) + kf + createHash('sha256').update(bayt).digest('hex')).digest('hex').slice(0, 20) + '.bin';
  if (!existsSync(yol(`./s/${ad}`))) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, anahtar, bayt));
    writeFileSync(yol(`./s/${ad}`), Buffer.concat([Buffer.from(iv), Buffer.from(ct)]));
  }
  yazilan.add(ad); return `s/${ad}`;
}
// konu anlatım videosu (Yusuf 2026-12-26): görevde "dosya" → kaynak/cozum/anlatim/<dosya>.mp4 → g.f
for (const d of veri.gorev.dersler) for (const g of d.gorevler) if (g.dosya) { const kf = `./kaynak/cozum/anlatim/${g.dosya}.mp4`; g.f = await dosyaSifrele(kf, readFileSync(yol(kf))); delete g.dosya; }
// benzer sorular (Yusuf 2026-12-23): kaynak/benzer/yap.py → kaynak/benzer.json; metin sorusu, resim yok; çözüm videosu kaynak/cozum/benzer-video/<id>.mp4 → coz
const benzer = existsSync(yol('./kaynak/benzer.json')) ? oku('benzer') : {}; let benzerSay = 0, benzerCoz = 0;
for (const b of Object.values(benzer).flat()) { const cz = `./kaynak/cozum/benzer-video/${b.id}.mp4`; if (existsSync(yol(cz))) { b.coz = await dosyaSifrele(cz, readFileSync(yol(cz))); benzerCoz++; } }
for (const k of veri.sorular.konular) for (const q of k.sorular || []) if (q.no && benzer[`${k.ders}-${q.no}`]) { q.benzer = benzer[`${k.ders}-${q.no}`]; benzerSay += q.benzer.length; }
for (const k of veri.sorular.konular) for (const q of k.sorular || []) {
  if (!q.img) { const cz = `./kaynak/cozum/video/${q.id}.mp4`; if (q.h && existsSync(yol(cz))) { q.coz = await dosyaSifrele(cz, readFileSync(yol(cz))); cozum++; } continue; } // yazılı soru (kimya temelleri)
  q.et = q.et || (q.img.startsWith('fiz-cap') ? 'yusuf' : 'kazanim');
  const cz = `./kaynak/cozum/video/${q.img.replace(/\.[a-z]+$/i, '')}.mp4`;
  if (existsSync(yol(cz))) { q.coz = await dosyaSifrele(cz, readFileSync(yol(cz))); cozum++; }
  const bayt = readFileSync(yol(`./kaynak/soru/${q.img}`));
  const ad = createHash('sha256').update(b64(tuz) + q.img + createHash('sha256').update(bayt).digest('hex')).digest('hex').slice(0, 20) + '.bin';
  if (!existsSync(yol(`./s/${ad}`))) { // aynı resim zaten şifreliyse dokunma
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, anahtar, bayt));
    writeFileSync(yol(`./s/${ad}`), Buffer.concat([Buffer.from(iv), Buffer.from(ct)]));
  }
  q.f = `s/${ad}`; q.tip = TUR[q.img.split('.').pop().toLowerCase()] || 'image/png';
  delete q.img; yazilan.add(ad); resim++;
}
// özet sesleri (Yusuf 2026-12-21): kaynak/ses/<ders>-NN.m4a → s/<ad>.bin, bölüm başına bir dosya
let ses = 0;
for (const d of ['edebiyat', 'din', 'inkilap']) {
  veri[d].ses = [...veri[d].ozet.map((_, i) => String(i + 1).padStart(2, '0')), 'hepsi'].map(n => { // son eleman = tek parça tam ses
    const kf = `./kaynak/ses/${d}-${n}.m4a`;
    if (!existsSync(yol(kf))) return null;
    const bayt = readFileSync(yol(kf));
    const ad = createHash('sha256').update(b64(tuz) + kf + createHash('sha256').update(bayt).digest('hex')).digest('hex').slice(0, 20) + '.bin';
    if (!existsSync(yol(`./s/${ad}`))) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      return [ad, iv, bayt];
    }
    return [ad];
  });
  for (let i = 0; i < veri[d].ses.length; i++) { const x = veri[d].ses[i]; if (!x) continue;
    if (x.length > 1) { const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: x[1] }, anahtar, x[2])); writeFileSync(yol(`./s/${x[0]}`), Buffer.concat([Buffer.from(x[1]), Buffer.from(ct)])); }
    yazilan.add(x[0]); veri[d].ses[i] = `s/${x[0]}`; ses++; }
  veri[d].sesHepsi = veri[d].ses.pop();
}
// özet videosu (Yusuf 2027-01-01): kaynak/ozet-video/<ders>.mp4 (tek parça) + <ders>.json = bölüm aralıkları [[başla sn, bitir sn], …]
for (const d of ['edebiyat', 'din', 'inkilap']) { const kf = `./kaynak/ozet-video/${d}.mp4`; if (!existsSync(yol(kf))) continue;
  const ar = JSON.parse(readFileSync(yol(`./kaynak/ozet-video/${d}.json`), 'utf8'));
  if (ar.length !== veri[d].ozet.length) throw new Error(`${d}: ${ar.length} video aralığı, ${veri[d].ozet.length} bölüm`);
  veri[d].vid = await dosyaSifrele(kf, readFileSync(yol(kf))); veri[d].vidBol = ar; }
// konu PDF'leri (Yusuf 2026-12-23): kaynak/pdf/uret.mjs → <konu>-not.pdf, <konu>-soru.pdf
let pdf = 0;
for (const k of veri.sorular.konular) for (const t of ['not', 'soru']) { const kf = `./kaynak/pdf/${k.id}-${t}.pdf`; if (existsSync(yol(kf))) { (k.pdf = k.pdf || {})[t] = await dosyaSifrele(kf, readFileSync(yol(kf))); pdf++; } }
for (const f of readdirSync(yol('./s/'))) if (f.endsWith('.bin') && !yazilan.has(f)) unlinkSync(yol(`./s/${f}`)); // artık kullanılmayanlar

// Sadece Yusuf'a ait bilgi (1. yazılı notları): içerik anahtarını ikinci hesap da bildiği için Yusuf'un kişisel anahtarıyla ayrıca şifrelenir (app.js kisiselAc)
if (existsSync(yol('./kaynak/kisisel.json'))) {
  const kod = t => new TextEncoder().encode(t), pb = await crypto.subtle.importKey('raw', kod(sifre.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const kisi = Buffer.from(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: kod('yolum-kisi-v2:' + b64(tuz)), iterations: IT, hash: 'SHA-256' }, pb, 256)).toString('hex');
  const ka = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', kod('yolum-kisisel-v1:' + kisi)), 'AES-GCM', false, ['encrypt']);
  const kiv = crypto.getRandomValues(new Uint8Array(12));
  veri.kisisel = { iv: b64(kiv), ct: b64(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: kiv }, ka, kod(JSON.stringify(oku('kisisel')))))) };
}
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, anahtar, new TextEncoder().encode(JSON.stringify(veri)));
writeFileSync(yol('./veri.json'), JSON.stringify({ v: 1, it: IT, salt: b64(tuz), iv: b64(iv), ct: b64(new Uint8Array(ct)) }));
console.log('veri.json hazır:', Math.round(ct.byteLength / 1024), 'KB şifreli ·', resim, 'soru resmi ·', cozum, 'çözümlü soru ·', ses, 'ses ·', benzerSay, 'benzer soru ·', benzerCoz, 'benzer videosu ·', pdf, 'konu PDF');
