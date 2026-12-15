/* Yolum (eski adı Yazılı Duvarı) v2 — bütün yolculuk tek sayfada. Veriler tarayıcıda (localStorage) durur. */
'use strict';

const ANAHTAR = 'yazili-duvar-v1';          // ilerleme anahtarı (v1 ile aynı: ilerleme kaybolmasın)
const SOZEL = ['edebiyat', 'din', 'inkilap'];
const ARALIK = [0, 1, 3, 7, 14];            // kart kutusu → kaç gün sonra tekrar
const TEKRAR_GUN = [1, 3, 7];               // bitirilen konu kaç gün sonra hatırlansın
const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const KGUN = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const HARF = 'ABCDE';
const DENEME_EN_COK = 20;                   // ara denemede en fazla soru

const VARSAYILAN = {
  sinav: { mat: '2027-01-04', fiz: '2027-01-04', kim: '2027-01-04', bio: '2027-01-04', edebiyat: '2027-01-04', din: '2027-01-04', inkilap: '2027-01-04' },
  kap: 200,          // hafta içi evde kaç dakika (4 tur × 50 dk)
  tatilKap: 300,     // tatil günü
  tatiller: ['2027-01-01'],
  carpan: 1.2,       // video süresi × çarpan = gerçek iş süresi
  yeniKartMin: 8     // günde en az kaç yeni kart (her ders için)
};

let D = null;         // içerik
let S = null;         // ilerleme
let KEY = null;       // açık anahtar (soru resimlerini çözmek için)
let gorunum = 'yol';  // 'yol' | ders kimliği | 'kartlar' | 'ayarlar'
let oturum = null;    // kart oturumu
let secilenDeste = 'hepsi';
let test = null;      // açık test / deneme
let Y = null;         // son kurulan yol

/* ---------- tarih yardımcıları ---------- */
const pad = n => String(n).padStart(2, '0');
const anahtar = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const tarih = k => { const [y, m, g] = k.split('-').map(Number); return new Date(y, m - 1, g); };
const bugun = () => anahtar(new Date());
const gunEkle = (k, n) => { const d = tarih(k); d.setDate(d.getDate() + n); return anahtar(d); };
const haftaSonu = k => { const g = tarih(k).getDay(); return g === 0 || g === 6; };
const calismaGunu = k => !haftaSonu(k);
const gunFarki = (a, b) => Math.round((tarih(b) - tarih(a)) / 86400000);
function calismaGunuSay(bas, son) { let n = 0; for (let k = bas; k < son; k = gunEkle(k, 1)) if (calismaGunu(k)) n++; return n; }
const kisaTarih = k => { const d = tarih(k); return `${d.getDate()} ${AYLAR[d.getMonth()]}`; };
const uzunTarih = k => { const d = tarih(k); return `${d.getDate()} ${AYLAR[d.getMonth()]} ${GUNLER[d.getDay()]}`; };
const kapasite = k => S.ayar.tatiller.includes(k) ? S.ayar.tatilKap : S.ayar.kap;

/* ---------- durum ---------- */
function durumYukle() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(ANAHTAR)); } catch (e) { s = null; }
  s = s || {};
  s.ayar = Object.assign({}, VARSAYILAN, s.ayar || {});
  s.ayar.sinav = Object.assign({}, VARSAYILAN.sinav, (s.ayar && s.ayar.sinav) || {});
  delete s.ayar.sinav.ingilizce; // İngilizce kaldırıldı (2026-12-15)
  s.bitti = s.bitti || {};       // görevId → bitirildiği gün
  s.plan = s.plan || {};         // gün → [görevId]  (yol)
  s.tekrar = s.tekrar || [];     // {g, gun, ok}
  s.kart = s.kart || {};         // kartId → {k, g}
  s.kartGun = s.kartGun || {};
  s.aktif = s.aktif || {};
  s.test = s.test || {};         // konuId → {d, t, gun}
  s.soru = s.soru || {};         // soruId → true/false (son cevap doğru mu)
  s.deneme = s.deneme || {};     // ders → [{gun, konular, d, t}]
  return s;
}
const kaydet = () => localStorage.setItem(ANAHTAR, JSON.stringify(S));
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function bildir(m) {
  const b = document.getElementById('bildirim'); b.textContent = m; b.classList.add('goster');
  clearTimeout(bildir.t); bildir.t = setTimeout(() => b.classList.remove('goster'), 2400);
}

/* ---------- şifreli içerik ---------- */
const ANAHTAR_KAYIT = 'yazili-duvar-anahtar';
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64yaz = u => btoa(String.fromCharCode(...new Uint8Array(u)));
let PAKET = null;
async function paketAl() {
  if (!PAKET) PAKET = await fetch('veri.json', { cache: 'no-cache' }).then(r => r.json());
  return PAKET;
}
async function anahtarUret(sifre, p) {
  const ham = await crypto.subtle.importKey('raw', new TextEncoder().encode(sifre), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(p.salt), iterations: p.it, hash: 'SHA-256' },
    ham, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
}
async function coz(k, p) {
  const duz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(p.iv) }, k, b64(p.ct));
  return JSON.parse(new TextDecoder().decode(duz));
}
function veriHazirla(ham) {
  const gorev = ham.gorev; const sozel = {};
  SOZEL.forEach(id => { const x = ham[id]; x.kartlar.forEach((c, i) => c.id = `${x.id}-${i}`); sozel[x.id] = x; });
  const gh = {};
  gorev.dersler.forEach(d => d.gorevler.forEach(g => { g.ders = d.id; gh[g.id] = g; }));
  const konular = ((ham.sorular || {}).konular || []);
  const konu = {}; const gk = {};
  konular.forEach(k => {
    k.sorular = (k.sorular || []).map((q, i) => Object.assign({ id: `${k.id}-${i}` }, q));
    k.gorevler = k.gorevler.filter(id => gh[id]);
    konu[k.id] = k; k.gorevler.forEach(id => gk[id] = k.id);
  });
  return { gorev, sozel, gh, ders: Object.fromEntries(gorev.dersler.map(d => [d.id, d])), konular, konu, gk };
}
async function kayitliAnahtarlaAc() {
  const k = localStorage.getItem(ANAHTAR_KAYIT) || sessionStorage.getItem(ANAHTAR_KAYIT);
  if (!k) return null;
  try {
    const a = await crypto.subtle.importKey('raw', b64(k), 'AES-GCM', true, ['decrypt']);
    const v = veriHazirla(await coz(a, await paketAl())); KEY = a; return v;
  } catch (e) { localStorage.removeItem(ANAHTAR_KAYIT); sessionStorage.removeItem(ANAHTAR_KAYIT); return null; }
}
async function sifreyleAc(sifre, hatirla) {
  const p = await paketAl();
  const a = await anahtarUret(sifre, p);
  const veri = veriHazirla(await coz(a, p)); // yanlış şifrede burada hata fırlar
  KEY = a;
  (hatirla ? localStorage : sessionStorage).setItem(ANAHTAR_KAYIT, b64yaz(await crypto.subtle.exportKey('raw', a)));
  return veri;
}
function kilitle() { localStorage.removeItem(ANAHTAR_KAYIT); sessionStorage.removeItem(ANAHTAR_KAYIT); location.reload(); }
const RESIM = new Map();
function soruResmi(q) { // şifreli soru resmini çöz → geçici adres
  if (!q.f) return Promise.resolve(null);
  if (!RESIM.has(q.f)) RESIM.set(q.f, fetch(q.f).then(r => { if (!r.ok) throw new Error('yok'); return r.arrayBuffer(); })
    .then(b => crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(b, 0, 12) }, KEY, new Uint8Array(b, 12)))
    .then(d => URL.createObjectURL(new Blob([d], { type: q.tip || 'image/png' })))
    .catch(e => { RESIM.delete(q.f); throw e; }));
  return RESIM.get(q.f);
}

/* ---------- küçük yardımcılar ---------- */
const yt = g => `https://www.youtube.com/watch?v=${g.v}${g.t ? `&t=${g.t}s` : ''}`;
const is = g => Math.round(g.d * S.ayar.carpan);
const SAYISAL = () => D.gorev.dersler.map(d => d.id);
const dersAdi = id => (D.ders[id] || D.sozel[id] || {}).ad || id;
const kisaAd = id => ({ edebiyat: 'Edebiyat', din: 'Din Kültürü', inkilap: 'İnkılap' })[id] || dersAdi(id);
const dersEmoji = id => (D.ders[id] || D.sozel[id] || {}).emoji || '';
const renk = id => `var(--r-${id})`;
const anaGorevler = id => D.ders[id].gorevler.filter(g => !g.ek);
const kalanVideo = id => anaGorevler(id).filter(g => !S.bitti[g.id]).length;
const konuAna = k => k.gorevler.filter(id => !D.gh[id].ek);
const konuBitti = k => konuAna(k).every(id => S.bitti[id]);
const konuSonu = k => { const a = konuAna(k); return a[a.length - 1]; };
const konuTesti = k => { const a = k.sorular.filter(q => !q.d); return a.length ? a : k.sorular; }; // konu testi: ilk testler; d=1 olanlar sadece ara denemede
const sonGun = ids => ids.map(id => S.ayar.sinav[id]).sort().pop();
const TIK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const OYNAT = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
const saat = dk => (Math.round(dk / 6) / 10).toLocaleString('tr-TR');
function dersIlerleme(id) {
  const ana = anaGorevler(id); const biten = ana.filter(x => S.bitti[x.id]).length;
  return { biten, toplam: ana.length, oran: biten / ana.length };
}
function genelIlerleme() {
  let b = 0, t = 0;
  SAYISAL().forEach(id => anaGorevler(id).forEach(g => { t += g.d; if (S.bitti[g.id]) b += g.d; }));
  return t ? b / t : 0;
}

/* =================== YOL: bugünden sınava kadar her gün =================== */
// Bitirilen görev hangi günün satırındaysa orada kalır (çivili). Bitmeyenler her açılışta
// sınav baskısına göre yeniden dağıtılır: geride kalan iş kendiliğinden ileri kayar,
// ileri günün görevini bitirirsen yol kısalır ve öne geçersin.
function yolKur() {
  const t = bugun();
  for (const d of Object.keys(S.plan)) {
    S.plan[d] = S.plan[d].filter(id => D.gh[id]);
    if (d < t) { S.plan[d] = S.plan[d].filter(id => S.bitti[id]); if (!S.plan[d].length) delete S.plan[d]; }
  }
  const son = sonGun(SAYISAL());
  const gunler = []; for (let k = t; k < son; k = gunEkle(k, 1)) if (calismaGunu(k)) gunler.push(k);
  const sira = {}; const kalan = {};
  D.gorev.dersler.forEach(d => {
    sira[d.id] = d.gorevler.filter(g => !g.ek && !S.bitti[g.id]).concat(d.gorevler.filter(g => g.ek && !S.bitti[g.id]));
    kalan[d.id] = sira[d.id].filter(g => !g.ek).reduce((s, g) => s + is(g), 0);
  });
  for (const gun of gunler) {
    const secilen = (S.plan[gun] || []).filter(id => S.bitti[id]);
    let kul = secilen.reduce((s, id) => s + is(D.gh[id]), 0);
    const kap = kapasite(gun); const engel = new Set();
    for (let tur = 0; tur < 60 && kul < kap - 10; tur++) {
      let en = null;
      for (const d of D.gorev.dersler) {
        if (engel.has(d.id) || !sira[d.id].length) continue;
        const kg = calismaGunuSay(gun, S.ayar.sinav[d.id]); if (kg <= 0) continue;
        const g = sira[d.id][0]; const deger = g.ek ? -1 : kalan[d.id] / kg;
        if (!en || deger > en.deger) en = { d: d.id, g, deger };
      }
      if (!en) break;
      if (kul > 0 && kul + is(en.g) > kap + 20) { engel.add(en.d); continue; }
      secilen.push(en.g.id); sira[en.d].shift(); kul += is(en.g);
      if (!en.g.ek) kalan[en.d] -= is(en.g);
    }
    if (secilen.length) S.plan[gun] = secilen; else delete S.plan[gun];
  }
  for (const d of Object.keys(S.plan)) if (d >= son) delete S.plan[d];
  const yetismeyen = D.gorev.dersler.flatMap(d => sira[d.id].filter(g => !g.ek));
  const burada = gunler.find(g => (S.plan[g] || []).some(id => !S.bitti[id])) || null;
  const anaGunler = gunler.filter(g => (S.plan[g] || []).some(id => !D.gh[id].ek));
  const bitis = anaGunler.length ? anaGunler[anaGunler.length - 1] : null;
  // öndelik: bugünün işi bitmişse ve ileri günlerin işini de yaptıysan, kaç iş günü öndesin
  const idx = burada ? gunler.indexOf(burada) : gunler.length;
  const once = gunler[0] === t ? Math.max(0, idx - 1) : idx;
  const bugunBitti = gunler[0] === t && idx >= 1;
  // ileri günleri önceden yaptıysan yol da o kadar erken biter
  const tahmin = bitis ? gunler[Math.max(0, gunler.indexOf(bitis) - once)] : null;
  kaydet();
  return { gunler, burada, once, bugunBitti, bitis: tahmin, yetismeyen };
}

/* =================== GÖRÜNÜM =================== */
function ustCiz() {
  const g = bugun(); let en = null;
  for (const [d, t] of Object.entries(S.ayar.sinav)) { const f = gunFarki(g, t); if (f >= 0 && (!en || f < en)) en = f; }
  const s = seri(); const kd = kartDurumu('hepsi');
  document.getElementById('ustBilgi').innerHTML = `
    ${en !== null ? `<span class="cip">${en === 0 ? '📝 Bugün sınav' : `⏳ Sınava <b>${en}</b> gün`}</span>` : ''}
    <span class="cip ${s >= 3 ? 'sicak' : ''}">🔥 <b>${s}</b> gün seri</span>
    <button class="ust-btn ${gorunum === 'kartlar' ? 'secili' : ''}" data-act="git" data-g="kartlar">🃏 Kartlar${kd.vadeli + kd.yeni ? `<i>${kd.vadeli + kd.yeni}</i>` : ''}</button>
    <button class="ust-btn kare ${gorunum === 'ayarlar' ? 'secili' : ''}" data-act="git" data-g="ayarlar" aria-label="Ayarlar">⚙︎</button>`;
}

function yanCiz() {
  const kd = id => { const x = kartDurumu(id); return x.vadeli + x.yeni; };
  const oge = (id, alt, ek) => `<button class="yan-oge ${gorunum === id ? 'secili' : ''}" data-act="git" data-g="${id}" style="--renk:${renk(id)}">
      <span class="emo">${dersEmoji(id)}</span><span class="ad">${esc(kisaAd(id))}<small>${alt}</small></span>${ek || ''}</button>`;
  document.getElementById('yan').innerHTML = `
    <button class="yan-oge yol ${gorunum === 'yol' ? 'secili' : ''}" data-act="git" data-g="yol">
      <span class="emo">🗺️</span><span class="ad">Bütün yol<small>%${Math.round(100 * genelIlerleme())} tamam</small></span></button>
    <div class="yan-baslik">Evde · video + soru</div>
    ${SAYISAL().map(id => {
      const k = kalanVideo(id); const p = dersIlerleme(id); const dn = denemeDurumu(id);
      return oge(id, k ? `${k} video kaldı` : 'Videolar bitti ✓', (dn && dn.hazir ? '<i class="rozet">Deneme</i>' : '') + `<span class="mini"><i style="width:${100 * p.oran}%"></i></span>`);
    }).join('')}
    <div class="yan-baslik">Okulda · özet + kart</div>
    ${SOZEL.map(id => { const n = kd(id); return oge(id, n ? `${n} kart bugün` : 'Bugünlük kart bitti ✓'); }).join('')}`;
}

/* ---------- yol şeridi ---------- */
function seritCiz() {
  const t = bugun(); const son = sonGun([...SAYISAL(), ...SOZEL]);
  const gecmis = Object.keys(S.plan).filter(d => d < t).sort();
  let bas = gecmis.length ? gecmis[Math.max(0, gecmis.length - 10)] : t;
  if (gunFarki(bas, t) > 14) bas = gunEkle(t, -14);
  const sinavlar = {}; Object.entries(S.ayar.sinav).forEach(([d, k]) => (sinavlar[k] = sinavlar[k] || []).push(d));
  const gunler = []; for (let k = bas; k <= son; k = gunEkle(k, 1)) gunler.push(k);
  const hucre = gunler.map(k => {
    const p = S.plan[k] || []; const hs = haftaSonu(k);
    let c = hs ? 'hs' : p.length ? (p.every(id => S.bitti[id]) ? 'tamam' : 'plan') : 'bos';
    if (k < t && !p.length && !hs) c = 'bos';
    const sn = sinavlar[k];
    return `<div class="g ${c} ${k === t ? 'bugun' : ''} ${k === Y.burada ? 'burada' : ''} ${sn ? 'sinav' : ''}" title="${uzunTarih(k)}">
      ${k === Y.burada ? '<span class="pin">📍 Buradasın</span>' : ''}
      ${sn ? '<span class="bayrak">🏁</span>' : '<span class="n"></span>'}
      <span class="tt">${k === t ? 'Bugün' : sn ? 'Sınav' : hs ? '' : tarih(k).getDate()}</span></div>`;
  }).join('');
  const idx = Y.burada ? gunler.indexOf(Y.burada) : gunler.length - 1;
  const dolu = Math.max(0, Math.min(100, 100 * (idx + 0.5) / gunler.length));
  let soz;
  if (!Y.burada) soz = Y.yetismeyen.length ? '' : '🎉 Bütün videolar bitti. Şimdi soru ve tekrar zamanı.';
  else if (Y.once > 0) soz = `🚀 <b>${Y.once} gün öndesin.</b> Böyle devam edersen sınavdan önce rahat tekrar yaparsın.`;
  else if (Y.bugunBitti) soz = '🎉 <b>Bugünün işi bitti.</b> Vaktin varsa yarının ilk görevine geç, öne geçersin.';
  else { const kalan = (S.plan[t] || []).filter(id => !S.bitti[id]).length; soz = calismaGunu(t) ? `Bugün <b>${kalan} görev</b> seni bekliyor.` : 'Bugün iş günü. Yol pazartesi devam ediyor.'; }
  const bitis = Y.bitis ? `Yolun <b>${kisaTarih(Y.bitis)}</b> günü bitiyor · ilk sınav <b>${kisaTarih(Object.values(S.ayar.sinav).sort()[0])}</b>` : '';
  const uyari = Y.yetismeyen.length ? `<div class="uyari">⚠️ ${Y.yetismeyen.length} görev sınava yetişmiyor. Sağ üstteki ⚙︎ ile günlük süreyi artır.</div>` : '';
  return `<section class="serit"><div class="serit-ust"><p>${soz}</p><p class="soluk">${bitis}</p></div>
    <div class="hat" style="--dolu:${dolu}%">${hucre}</div>${uyari}</section>`;
}

/* ---------- görev satırı ---------- */
function testCipi(id) {
  const k = D.konu[D.gk[id]];
  if (!k || !k.sorular.length || konuSonu(k) !== id) return '';
  const r = S.test[k.id];
  return `<button class="cip-test ${r ? 'yapildi' : ''}" data-act="test" data-k="${k.id}">${r ? `📝 ${r.d}/${r.t}` : '📝 Test'}</button>`;
}
function gorevSatiri(id, tarihGoster) {
  const g = D.gh[id]; const b = !!S.bitti[id];
  let gunYazi = '';
  if (tarihGoster) {
    if (b) gunYazi = ` · ✓ ${kisaTarih(S.bitti[id])}`;
    else { const gun = Object.keys(S.plan).find(d => S.plan[d].includes(id)); gunYazi = gun ? ` · ${kisaTarih(gun)}` : ''; }
  }
  return `<div class="gorev ${b ? 'bitti' : ''}" data-act="gorev" data-id="${id}" style="--renk:${renk(g.ders)}" title="${b ? 'Geri almak için tıkla' : 'Bitirince tıkla'}">
    <span class="tik">${TIK}</span>
    <div class="gv"><div class="gb">${esc(g.b)}</div>
      <div class="ga">${dersEmoji(g.ders)} ${esc(dersAdi(g.ders))} · ${g.d} dk${g.prova ? ' · <span class="etiket">Prova</span>' : ''}${g.ek ? ' · <span class="etiket">Vakit kalırsa</span>' : ''}${gunYazi}</div></div>
    ${testCipi(id)}
    <a class="oynat" href="${yt(g)}" target="_blank" rel="noopener" aria-label="Videoyu aç">${OYNAT}</a></div>`;
}

/* ---------- Bütün yol ---------- */
function denemeSeridi() {
  return SAYISAL().map(id => {
    const dn = denemeDurumu(id); if (!dn || !dn.hazir) return '';
    const n = Math.min(DENEME_EN_COK, dn.biten.reduce((s, k) => s + k.sorular.length, 0));
    return `<div class="duyuru" style="--renk:${renk(id)}"><span>🧪 <b>${esc(dersAdi(id))} ara denemesi hazır</b> · bitirdiğin ${dn.biten.length} konudan ${n} soru</span>
      <button class="btn" data-act="deneme" data-d="${id}">Başla</button></div>`;
  }).join('');
}
function yolCiz() {
  const t = bugun(); const son = sonGun([...SAYISAL(), ...SOZEL]);
  const sinavlar = {}; Object.entries(S.ayar.sinav).forEach(([d, k]) => (sinavlar[k] = sinavlar[k] || []).push(d));
  const gecmis = Object.keys(S.plan).filter(d => d < t);
  const gecmisN = gecmis.reduce((s, d) => s + S.plan[d].length, 0);
  let h = gecmis.length ? `<div class="gecmis">✓ Geçmiş ${gecmis.length} günde ${gecmisN} görev bitirdin.</div>` : '';
  for (let k = t; k <= son; k = gunEkle(k, 1)) {
    const sn = sinavlar[k];
    if (haftaSonu(k) && !sn) {
      const ikinci = gunEkle(k, 1);
      const ikiGun = tarih(k).getDay() === 6 && ikinci <= son && !sinavlar[ikinci];
      h += `<div class="gun ince"><div class="tar"><b>${tarih(k).getDate()}${ikiGun ? '–' + tarih(ikinci).getDate() : ''}</b><span>${ikiGun ? 'Hafta sonu' : GUNLER[tarih(k).getDay()]}</span></div>
        <div class="ic soluk">💼 İş günü · görev yok${k === t ? ' · istersen 10 dk kart' : ''}</div></div>`;
      if (ikiGun) k = ikinci;
      continue;
    }
    const p = S.plan[k] || [];
    const bitenN = p.filter(id => S.bitti[id]).length;
    const dk = p.reduce((s, id) => s + is(D.gh[id]), 0);
    let ic = '';
    if (sn) ic += `<div class="sinav-sat">📝 Sınav: ${sn.map(d => `<span style="--renk:${renk(d)}">${dersEmoji(d)} ${esc(kisaAd(d))}</span>`).join('')}</div>`;
    ic += p.map(id => gorevSatiri(id, false)).join('');
    if (k === t) {
      const tekrarlar = S.tekrar.filter(x => !x.ok && x.gun <= t && S.bitti[x.g] && D.gh[x.g]).slice(0, 6);
      ic += tekrarlar.map(x => `<div class="gorev hatirla" data-act="tekrar" data-id="${x.g}" data-gun="${x.gun}" style="--renk:${renk(D.gh[x.g].ders)}">
        <span class="tik">${TIK}</span><div class="gv"><div class="gb">↻ Hatırla: ${esc(D.gh[x.g].b)}</div><div class="ga">Kitaba bakmadan 3 madde yaz, sonra kontrol et · 5 dk</div></div></div>`).join('');
      const kd = kartDurumu('hepsi');
      if (kd.vadeli + kd.yeni) ic += `<div class="gorev kartsat" data-act="git" data-g="kartlar"><span class="tik bos">🃏</span>
        <div class="gv"><div class="gb">Okulda kartlar: ${kd.vadeli} tekrar + ${kd.yeni} yeni</div><div class="ga">Teneffüste ve boş derste · günde 1 saat</div></div></div>`;
    }
    if (!sn && !p.length && k !== t) ic += '<div class="ic soluk">Boş gün · eski konuları tekrar et, kart çalış</div>';
    if (!ic) ic = '<div class="ic soluk">Bugün görev yok</div>';
    h += `<div class="gun ${k === t ? 'bugun' : ''} ${k === Y.burada ? 'burada' : ''} ${p.length && bitenN === p.length ? 'tamam' : ''}">
      <div class="tar"><b>${tarih(k).getDate()}</b><span>${k === t ? 'Bugün' : GUNLER[tarih(k).getDay()]}</span>
        ${p.length ? `<em>${bitenN}/${p.length} · ~${saat(dk)} sa</em>` : ''}${k === Y.burada && k !== t ? '<em class="pin2">📍 Buradasın</em>' : ''}</div>
      <div class="ic">${ic}</div></div>`;
  }
  return seritCiz() + denemeSeridi() + `<section class="gunler">${h}</section>`;
}

/* ---------- Sayısal ders sayfası ---------- */
function sayisalCiz(id) {
  const d = D.ders[id]; const p = dersIlerleme(id); const dn = denemeDurumu(id);
  const konular = D.konular.filter(k => k.ders === id);
  const konusuz = d.gorevler.filter(g => !D.gk[g.id]);
  const blok = (baslik, ids, k) => {
    let sag = '';
    if (k && k.sorular.length) {
      const r = S.test[k.id];
      sag = konuBitti(k) ? `<button class="btn ${r ? 'ikinci' : ''}" data-act="test" data-k="${k.id}">${r ? `Test ${r.d}/${r.t} · yeniden çöz` : `Teste başla · ${konuTesti(k).length} soru`}</button>`
        : `<span class="soluk kucuk">📝 ${konuTesti(k).length} soruluk test, videolar bitince açılır</span>`;
    } else if (k) sag = '<span class="soluk kucuk">MEB testi yakında</span>';
    return `<div class="konu" style="--renk:${renk(id)}"><div class="konu-bas"><h3>${esc(baslik)}</h3>${sag}</div>${ids.map(x => gorevSatiri(x, true)).join('')}</div>`;
  };
  const denemeler = (S.deneme[id] || []).map(x => `<span class="cip">🧪 ${kisaTarih(x.gun)} · ${x.d}/${x.t}</span>`).join('');
  return `<section class="ders-bas" style="--renk:${renk(id)}">
      <div><p class="soluk">${esc(d.hoca)} · sınav ${uzunTarih(S.ayar.sinav[id])}</p><h1>${d.emoji} ${esc(d.ad)}</h1>
      <p><b>${kalanVideo(id)}</b> video kaldı · ${p.biten}/${p.toplam} bitti</p>
      <div class="cubuk"><i style="width:${100 * p.oran}%"></i></div></div>
      ${dn && dn.hazir ? `<button class="btn" data-act="deneme" data-d="${id}">🧪 Ara deneme hazır · Başla</button>` : ''}</section>
    <p class="ipucu">💡 ${esc(d.ipucu)}</p>
    ${dn && !dn.hazir ? `<p class="soluk kucuk">🧪 Ara deneme: ${dn.esik - dn.yeni.length} konu daha bitirince kendiliğinden hazır olur.${denemeler ? ' ' + denemeler : ''}</p>` : denemeler ? `<p>${denemeler}</p>` : ''}
    ${konular.map(k => blok(k.ad, k.gorevler.filter(x => !D.gh[x].ek), k) + (k.gorevler.some(x => D.gh[x].ek) ? blok('Vakit kalırsa: ' + k.ad, k.gorevler.filter(x => D.gh[x].ek), null) : '')).join('')}
    ${konusuz.length ? blok('Yazılı provası', konusuz.map(g => g.id), null) : ''}`;
}

/* ---------- Sözel ders sayfası (özet) ---------- */
function maddeYaz(m) { const i = m.indexOf(':'); return i > 0 && i < 48 ? `<b>${esc(m.slice(0, i))}:</b>${esc(m.slice(i + 1))}` : esc(m); }
function sozelCiz(id) {
  const o = D.sozel[id]; const kd = kartDurumu(id);
  return `<section class="ders-bas" style="--renk:${renk(id)}">
      <div><p class="soluk">Sınav ${uzunTarih(S.ayar.sinav[id])} · ${o.ozet.length} bölüm · ${o.kartlar.length} kart</p><h1>${o.emoji} ${esc(o.ad)}</h1>
      <p>${esc(o.kapsam)}</p></div>
      <button class="btn" data-act="kartbasla" data-d="${id}">🃏 Kartlara başla${kd.vadeli + kd.yeni ? ` · ${kd.vadeli + kd.yeni}` : ''}</button></section>
    <article class="metin" style="--renk:${renk(id)}">
      ${o.videolar.length ? `<div class="videolar">${o.videolar.map(v => `<a class="vkart" target="_blank" rel="noopener" href="${esc(v.url)}"><span class="oynat">${OYNAT}</span><span>${esc(v.baslik)}</span></a>`).join('')}</div>` : ''}
      ${o.ozet.map((b, i) => `<h2><span class="no">${pad(i + 1)}</span>${esc(b.h.replace(/^\d+[.)]\s*/, ''))}</h2><ul>${b.m.map(m => `<li>${maddeYaz(m)}</li>`).join('')}</ul>`).join('')}
    </article>`;
}

/* ---------- Kartlar ---------- */
function tumKartlar(ders) {
  const ids = ders && ders !== 'hepsi' ? [ders] : SOZEL;
  return ids.flatMap(id => D.sozel[id].kartlar.map(c => Object.assign({ ders: id }, c)));
}
function yeniKota(ders) {
  const gorulmemis = D.sozel[ders].kartlar.filter(c => !S.kart[c.id]).length;
  const kalanGun = Math.max(1, calismaGunuSay(bugun(), S.ayar.sinav[ders]));
  const kota = Math.max(S.ayar.yeniKartMin, Math.ceil(gorulmemis / kalanGun));
  const alinan = ((S.kartGun[bugun()] || {}).yeni || {})[ders] || 0;
  return Math.max(0, Math.min(gorulmemis, kota - alinan));
}
function kartDurumu(ders) {
  const g = bugun(); const ks = tumKartlar(ders);
  const vadeli = ks.filter(c => S.kart[c.id] && S.kart[c.id].g <= g).length;
  const ids = ders && ders !== 'hepsi' ? [ders] : SOZEL;
  return { vadeli, yeni: ids.reduce((t, id) => t + yeniKota(id), 0), toplam: ks.length };
}
function oturumBaslat(ders, hepsi) {
  secilenDeste = ders || 'hepsi';
  const g = bugun(); const ks = tumKartlar(ders);
  let sira;
  if (hepsi) sira = ks.slice();
  else {
    const vadeli = ks.filter(c => S.kart[c.id] && S.kart[c.id].g <= g);
    const ids = ders && ders !== 'hepsi' ? [ders] : SOZEL;
    const gruplar = ids.map(id => D.sozel[id].kartlar.filter(c => !S.kart[c.id]).slice(0, yeniKota(id)).map(c => Object.assign({ ders: id }, c)));
    const yeniler = [];
    for (let i = 0; gruplar.some(x => i < x.length); i++) gruplar.forEach(x => { if (x[i]) yeniler.push(x[i]); });
    sira = vadeli.concat(yeniler);
  }
  gorunum = 'kartlar';
  if (!sira.length) { oturum = null; ciz(); bildir('Bugünlük kart yok 🎉'); return; }
  oturum = { ders, sira, i: 0, goster: false, dogru: 0, yanlis: 0, tekrarEdildi: new Set() };
  ciz();
}
function kartCevap(bildi) {
  const c = oturum.sira[oturum.i]; const g = bugun(); const ilk = !S.kart[c.id];
  S.kartGun[g] = S.kartGun[g] || { yeni: {}, n: 0 };
  if (ilk) S.kartGun[g].yeni[c.ders] = (S.kartGun[g].yeni[c.ders] || 0) + 1;
  const eski = S.kart[c.id] ? S.kart[c.id].k : 0;
  let k;
  if (bildi) { k = ilk ? 2 : Math.min(eski + 1, 4); oturum.dogru++; }
  else { k = 1; oturum.yanlis++; if (!oturum.tekrarEdildi.has(c.id)) { oturum.tekrarEdildi.add(c.id); oturum.sira.push(c); } }
  S.kart[c.id] = { k, g: gunEkle(g, ARALIK[k]) }; S.kartGun[g].n++;
  aktifYap(); kaydet();
  oturum.i++; oturum.goster = false; ciz();
}
function depoCubugu(id) {
  const ks = D.sozel[id].kartlar; const say = [0, 0, 0, 0, 0]; let yeni = 0;
  ks.forEach(c => { const x = S.kart[c.id]; if (!x) yeni++; else say[x.k]++; });
  const par = [['var(--kirmizi)', say[1], 'zor'], ['var(--turuncu)', say[2], 'orta'], ['var(--sari)', say[3], 'iyi'], ['var(--yesil)', say[4], 'ezber']];
  return `<div class="depo">${par.map(p => p[1] ? `<i style="width:${100 * p[1] / ks.length}%;background:${p[0]}"></i>` : '').join('')}</div>
    <div class="depo-lejant">${par.map(p => `<span style="--c:${p[0]}">${p[2]} ${p[1]}</span>`).join('')}<span style="--c:#d6d3cc">görülmedi ${yeni}</span></div>`;
}
function kartlarCiz() {
  const secim = (oturum && oturum.ders) || secilenDeste;
  const sec = `<div class="deste">${['hepsi', ...SOZEL].map(d => `<button class="${d === secim ? 'secili' : ''}" data-act="deste" data-d="${d}">${d === 'hepsi' ? 'Hepsi' : dersEmoji(d) + ' ' + esc(kisaAd(d))}</button>`).join('')}</div>`;
  let govde;
  if (oturum && oturum.i < oturum.sira.length) {
    const c = oturum.sira[oturum.i];
    govde = `<div class="sayac"><span>${oturum.i + 1} / ${oturum.sira.length}</span><div class="cubuk"><i style="width:${100 * oturum.i / oturum.sira.length}%"></i></div><span>✓ ${oturum.dogru} · ✕ ${oturum.yanlis}</span></div>
      <div class="sahne"><div class="flash ${oturum.goster ? 'cevrik' : ''}" data-act="goster" style="--renk:${renk(c.ders)}">
        <div class="yuz"><div class="fders">${esc(kisaAd(c.ders))}</div><div class="soru">${esc(c.q)}</div><div class="ipucu2">Çevirmek için tıkla ya da boşluk tuşu</div></div>
        <div class="yuz arka"><div class="fders">Cevap</div><div class="cvp">${esc(c.a)}</div></div></div></div>
      <div class="cevap-btn" id="cevapBtn" ${oturum.goster ? '' : 'style="visibility:hidden"'}>
        <button class="btn kirmizi" data-act="cevap" data-v="0">Bilemedim <span class="tus">1</span></button>
        <button class="btn yesil" data-act="cevap" data-v="1">Bildim <span class="tus">2</span></button></div>`;
  } else if (oturum) {
    govde = `<div class="tebrik"><div style="font-size:48px">🎉</div><h2>Oturum bitti</h2>
      <p class="soluk">✓ ${oturum.dogru} bildin · ✕ ${oturum.yanlis} bilemedin. Bilemediklerin yarın yine gelecek.</p>
      <button class="btn ikinci" data-act="git" data-g="yol">Yola dön</button></div>`;
  } else {
    const kd = kartDurumu(secim);
    govde = `<div class="kart-giris"><div><h2>Bugünün destesi</h2><p class="soluk"><b style="color:var(--turuncu)">${kd.vadeli}</b> tekrar · <b style="color:var(--mavi)">${kd.yeni}</b> yeni · destede ${kd.toplam} kart</p>
        <p class="soluk kucuk">Bildiğin kart 3–14 gün sonra, bilemediğin yarın yine gelir.</p></div>
        <div class="sag-btn"><button class="btn" data-act="kartbasla" data-d="${secim}">Başla</button><button class="btn ikinci" data-act="hepsi" data-d="${secim}">Bütün deste bir tur</button></div></div>
      <div class="depolar">${SOZEL.map(id => `<div class="depo-sat" style="--renk:${renk(id)}"><div class="depo-ad">${dersEmoji(id)} ${esc(kisaAd(id))}<span class="soluk"> · sınav ${kisaTarih(S.ayar.sinav[id])} · ${D.sozel[id].kartlar.length} kart</span></div>${depoCubugu(id)}</div>`).join('')}</div>`;
  }
  return `<section class="ders-bas"><div><h1>🃏 Kartlar</h1><p class="soluk">Önce cevabı içinden söyle, sonra çevir. Kendine karşı dürüst ol.</p></div></section>` + sec + govde;
}
function cevir() {
  if (!oturum || oturum.goster) return;
  oturum.goster = true;
  const f = document.querySelector('.flash'); if (f) f.classList.add('cevrik');
  const b = document.getElementById('cevapBtn'); if (b) b.style.visibility = '';
}

/* =================== TEST ve ARA DENEME =================== */
function denemeDurumu(dersId) {
  const ks = D.konular.filter(k => k.ders === dersId && k.sorular.length);
  if (!ks.length) return null;
  const onceki = new Set((S.deneme[dersId] || []).flatMap(x => x.konular));
  const biten = ks.filter(konuBitti);
  const yeni = biten.filter(k => !onceki.has(k.id));
  const esik = Math.min(ks.length, ks.length >= 6 ? 3 : 2);
  return { hazir: yeni.length >= esik, biten, yeni, esik };
}
const karistir = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function testAc(konuId) {
  const k = D.konu[konuId]; if (!k || !k.sorular.length) return;
  test = { tur: 'konu', ders: k.ders, konu: k.id, baslik: k.ad, sorular: konuTesti(k).slice(), i: 0, secim: null, dogru: 0, yanlis: [] };
  testCiz();
}
function denemeAc(dersId) {
  const dn = denemeDurumu(dersId); if (!dn || !dn.biten.length) return;
  const havuz = dn.biten.flatMap(k => k.sorular);
  const puan = q => (S.soru[q.id] === false ? 0 : S.soru[q.id] === undefined ? 1 : 2) + Math.random();
  const yeniIds = new Set(dn.yeni.map(k => k.id));
  // önce yeni bitirilen konular, sonra yanlış yapılanlar
  const sec = havuz.sort((a, b) => (yeniIds.has(a.id.replace(/-\d+$/, '')) ? 0 : 1) - (yeniIds.has(b.id.replace(/-\d+$/, '')) ? 0 : 1) || puan(a) - puan(b)).slice(0, DENEME_EN_COK);
  test = { tur: 'deneme', ders: dersId, konular: dn.biten.map(k => k.id), baslik: `${dersAdi(dersId)} ara denemesi`, sorular: karistir(sec), i: 0, secim: null, dogru: 0, yanlis: [] };
  testCiz();
}
function testCiz() {
  const kat = document.getElementById('katman');
  if (!test) { kat.classList.remove('acik'); kat.innerHTML = ''; document.body.classList.remove('kilitli'); return; }
  document.body.classList.add('kilitli'); kat.classList.add('acik');
  const n = test.sorular.length;
  if (test.i >= n) {
    const oran = Math.round(100 * test.dogru / n);
    kat.innerHTML = `<div class="test" style="--renk:${renk(test.ders)}"><div class="test-ust"><b>${esc(test.baslik)}</b><button class="kapat" data-act="testkapat" aria-label="Kapat">✕</button></div>
      <div class="test-son"><div class="buyuk-sayi">${test.dogru}<span>/${n}</span></div>
        <p>${oran >= 80 ? '🎉 Harika! Bu konu sende.' : oran >= 50 ? '👍 İyi gidiyor. Yanlışlarının videosunu bir daha izle.' : '💪 Bu konuya bir tur daha lazım. Videoyu 1x hızda tekrar izle.'}</p>
        ${test.yanlis.length ? `<p class="soluk">Yanlış: ${test.yanlis.map(i => `${i + 1}. soru`).join(', ')}</p>` : ''}
        <button class="btn" data-act="testkapat">Yola dön</button></div></div>`;
    return;
  }
  const q = test.sorular[test.i]; const sik = HARF.slice(0, q.s || 5).split('');
  const secildi = test.secim !== null;
  kat.innerHTML = `<div class="test" style="--renk:${renk(test.ders)}">
    <div class="test-ust"><b>${esc(test.baslik)}</b><span class="soluk">${test.i + 1} / ${n} · ✓ ${test.dogru}</span><button class="kapat" data-act="testkapat" aria-label="Kapat">✕</button></div>
    <div class="cubuk"><i style="width:${100 * test.i / n}%"></i></div>
    <div class="soru-alan"><div><div class="soru-resim" id="soruResim"><span class="soluk">Soru yükleniyor…</span></div>${q.k ? `<p class="kaynak">${esc(q.k)}</p>` : ''}</div>
      <div class="siklar">${sik.map((h, i) => {
        let c = '';
        if (secildi) { if (h === q.c) c = 'dogru'; else if (h === test.secim) c = 'yanlis'; else c = 'pasif'; }
        return `<button class="sik ${c}" data-act="sik" data-h="${h}" ${secildi ? 'disabled' : ''}>${h}<small>${i + 1}</small></button>`;
      }).join('')}
        ${secildi ? `<p class="sonuc ${test.secim === q.c ? 'iyi' : 'kotu'}">${test.secim === q.c ? '✓ Doğru' : `✕ Doğru cevap ${q.c}`}</p>
        <button class="btn ileri" data-act="ileri">${test.i + 1 < n ? 'Sonraki soru →' : 'Sonucu gör →'}</button>` : '<p class="soluk kucuk">Önce kâğıtta çöz, sonra şıkkı seç.</p>'}</div></div></div>`;
  soruResmi(q).then(u => { const r = document.getElementById('soruResim'); if (r && test && test.sorular[test.i] === q) r.innerHTML = u ? `<img src="${u}" alt="Soru ${test.i + 1}">` : '<span class="soluk">Bu sorunun resmi yok.</span>'; })
    .catch(() => { const r = document.getElementById('soruResim'); if (r) r.innerHTML = '<span class="soluk">Soru resmi açılamadı (internet?).</span>'; });
}
function sikSec(h) {
  if (!test || test.secim !== null || test.i >= test.sorular.length) return;
  const q = test.sorular[test.i]; test.secim = h;
  const ok = h === q.c; S.soru[q.id] = ok;
  if (ok) test.dogru++; else test.yanlis.push(test.i);
  aktifYap(); kaydet(); testCiz();
}
function ileri() {
  if (!test || test.secim === null) return;
  test.i++; test.secim = null;
  if (test.i >= test.sorular.length) {
    const g = bugun();
    if (test.tur === 'konu') S.test[test.konu] = { d: test.dogru, t: test.sorular.length, gun: g };
    else (S.deneme[test.ders] = S.deneme[test.ders] || []).push({ gun: g, konular: test.konular, d: test.dogru, t: test.sorular.length });
    kaydet(); ciz();
  }
  testCiz();
}
function testKapat() { test = null; testCiz(); ciz(); }

/* ---------- işaretleme ---------- */
function aktifYap() { S.aktif[bugun()] = true; }
function gorevDegistir(id) {
  const g = D.gh[id]; const t = bugun();
  if (S.bitti[id]) {
    delete S.bitti[id];
    S.tekrar = S.tekrar.filter(x => x.g !== id);
    kaydet(); ciz(); return;
  }
  S.bitti[id] = t; aktifYap();
  if (!Object.values(S.plan).some(p => p.includes(id))) { // yolda değilse bugünün satırına çivile
    const gun = calismaGunu(t) ? t : Object.keys(S.plan).filter(d => d > t).sort()[0] || t;
    S.plan[gun] = (S.plan[gun] || []).concat(id);
  }
  if (!g.prova) TEKRAR_GUN.forEach(n => S.tekrar.push({ g: id, gun: gunEkle(t, n), ok: false }));
  kaydet(); ciz();
  const k = D.konu[D.gk[id]];
  if (k && k.sorular.length && !g.ek && konuBitti(k) && !S.test[k.id]) { bildir(`✅ ${k.ad} bitti. Şimdi MEB testi!`); setTimeout(() => testAc(k.id), 500); }
  else if (k && konuBitti(k) && !k.sorular.length && !g.ek) bildir(`✅ ${k.ad} konusu bitti!`);
  else bildir('Aferin! ✅ Tekrarları ben hatırlatacağım.');
  const dn = denemeDurumu(g.ders); if (dn && dn.hazir && !g.ek) setTimeout(() => bildir(`🧪 ${dersAdi(g.ders)} ara denemesi hazır!`), 2600);
}

/* ---------- seri ---------- */
function seri() {
  let k = bugun(); let n = 0;
  if (!S.aktif[k]) k = gunEkle(k, -1);
  for (let i = 0; i < 400; i++, k = gunEkle(k, -1)) {
    if (haftaSonu(k)) { if (S.aktif[k]) n++; continue; }
    if (S.aktif[k]) n++; else break;
  }
  return n;
}

/* ---------- Ayarlar ---------- */
function ayarlarCiz() {
  const a = S.ayar; const tum = [...SAYISAL(), ...SOZEL];
  return `<section class="ders-bas"><div><h1>⚙︎ Ayarlar</h1><p class="soluk">Değiştirdiğin an yol kendini yeniden kurar.</p></div></section>
  <div class="ayar">
    <h3>Sınav tarihleri</h3>
    <div class="grup">${tum.map(id => `<label class="sat"><span>${dersEmoji(id)} ${esc(kisaAd(id))}</span><input class="alan" type="date" data-sinav="${id}" value="${a.sinav[id]}"></label>`).join('')}</div>
    <h3>Süreler</h3>
    <div class="grup">
      <label class="sat"><span>Hafta içi evde (dakika)</span><input class="alan" type="number" min="50" step="10" data-ayar="kap" value="${a.kap}"></label>
      <label class="sat"><span>Tatil günü (dakika)</span><input class="alan" type="number" min="50" step="10" data-ayar="tatilKap" value="${a.tatilKap}"></label>
      <label class="sat"><span>Günde en az yeni kart (ders başı)</span><input class="alan" type="number" min="1" step="1" data-ayar="yeniKartMin" value="${a.yeniKartMin}"></label></div>
    <h3>Yedek ve güvenlik</h3>
    <div class="grup">
      <div class="sat"><span>İlerlemeyi indir</span><button class="btn ikinci" data-act="yedekal">Yedek indir</button></div>
      <div class="sat"><span>Yedekten geri yükle</span><label class="btn ikinci">Dosya seç<input type="file" accept=".json" data-act="yedekyukle" hidden></label></div>
      <div class="sat"><span>Bu cihazda kilitle</span><button class="btn ikinci" data-act="kilitle">Kilitle</button></div>
      <div class="sat"><span style="color:var(--kirmizi)">Bütün ilerlemeyi sil</span><button class="btn ikinci" style="color:var(--kirmizi)" data-act="sifirla">Sıfırla</button></div></div>
    <p class="soluk kucuk">İlerlemen sadece bu tarayıcıda saklanır; kimse göremez. Arada bir yedek al.</p></div>`;
}

/* ---------- ana çizim ---------- */
function ciz() {
  Y = yolKur();
  ustCiz(); yanCiz();
  let h;
  if (gorunum === 'yol') h = yolCiz();
  else if (gorunum === 'kartlar') h = kartlarCiz();
  else if (gorunum === 'ayarlar') h = ayarlarCiz();
  else if (D.ders[gorunum]) h = sayisalCiz(gorunum);
  else if (D.sozel[gorunum]) h = sozelCiz(gorunum);
  else { gorunum = 'yol'; h = yolCiz(); }
  document.getElementById('icerik').innerHTML = h;
}
function git(g) {
  if (g !== 'kartlar' && oturum && oturum.i >= oturum.sira.length) oturum = null;
  gorunum = g; ciz(); window.scrollTo(0, 0);
}

/* ---------- olaylar ---------- */
document.addEventListener('click', e => {
  if (e.target.closest('a[href]')) return;            // video bağlantısı: sadece aç
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'gorev') gorevDegistir(b.dataset.id);
  else if (act === 'git') git(b.dataset.g);
  else if (act === 'tekrar') { const x = S.tekrar.find(t => t.g === b.dataset.id && t.gun === b.dataset.gun); if (x) { x.ok = true; aktifYap(); kaydet(); ciz(); bildir('Tekrar tamam 👍'); } }
  else if (act === 'test') testAc(b.dataset.k);
  else if (act === 'deneme') denemeAc(b.dataset.d);
  else if (act === 'sik') sikSec(b.dataset.h);
  else if (act === 'ileri') ileri();
  else if (act === 'testkapat') testKapat();
  else if (act === 'kartbasla') oturumBaslat(b.dataset.d || 'hepsi', false);
  else if (act === 'hepsi') oturumBaslat(b.dataset.d || 'hepsi', true);
  else if (act === 'deste') { secilenDeste = b.dataset.d; oturum = null; ciz(); }
  else if (act === 'goster') cevir();
  else if (act === 'cevap') kartCevap(b.dataset.v === '1');
  else if (act === 'yedekal') yedekAl();
  else if (act === 'kilitle') kilitle();
  else if (act === 'sifirla') { if (confirm('Bütün ilerleme silinecek. Emin misin?')) { localStorage.removeItem(ANAHTAR); S = durumYukle(); ciz(); } }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.sinav) { if (t.value) { S.ayar.sinav[t.dataset.sinav] = t.value; kaydet(); ciz(); bildir('Sınav tarihi kaydedildi, yol yeniden kuruldu'); } }
  else if (t.dataset.ayar) { S.ayar[t.dataset.ayar] = Number(t.value); kaydet(); ciz(); bildir('Kaydedildi'); }
  else if (t.dataset.act === 'yedekyukle' && t.files[0]) {
    const r = new FileReader();
    r.onload = () => { try { localStorage.setItem(ANAHTAR, JSON.stringify(JSON.parse(r.result))); S = durumYukle(); ciz(); bildir('Yedek yüklendi'); } catch (x) { bildir('Dosya okunamadı'); } };
    r.readAsText(t.files[0]);
  }
});
document.addEventListener('keydown', e => {
  if (!D || e.target.tagName === 'INPUT') return;
  if (test) {
    if (e.key === 'Escape') testKapat();
    else if (test.secim === null) {
      const n = test.i < test.sorular.length ? (test.sorular[test.i].s || 5) : 0;
      const i = '12345'.indexOf(e.key) >= 0 ? '12345'.indexOf(e.key) : 'abcde'.indexOf(e.key.toLowerCase());
      if (i >= 0 && i < n) sikSec(HARF[i]);
    } else if (e.key === 'Enter' || e.key === 'ArrowRight') ileri();
    return;
  }
  if (gorunum !== 'kartlar' || !oturum || oturum.i >= oturum.sira.length) return;
  if (e.code === 'Space') { e.preventDefault(); cevir(); }
  else if (oturum.goster && (e.key === '1' || e.key === 'ArrowLeft')) kartCevap(false);
  else if (oturum.goster && (e.key === '2' || e.key === 'ArrowRight')) kartCevap(true);
});
function yedekAl() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }));
  a.download = `yazili-duvari-yedek-${bugun()}.json`; a.click();
}

let sonGunKayit = null;
setInterval(() => { if (!D || test) return; if (bugun() !== sonGunKayit) { sonGunKayit = bugun(); ciz(); } }, 60000);

function ac(veri) {
  D = veri; sonGunKayit = bugun();
  document.getElementById('kilit').classList.add('gizli');
  document.getElementById('uygulama').classList.remove('gizli');
  ciz();
}
(async function bas() {
  S = durumYukle();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  const v = await kayitliAnahtarlaAc().catch(() => null);
  if (v) return ac(v);
  const form = document.getElementById('kilitForm'); const hata = document.getElementById('kilitHata');
  form.addEventListener('submit', async e => {
    e.preventDefault(); hata.textContent = 'Açılıyor…';
    try { ac(await sifreyleAc(document.getElementById('sifre').value, document.getElementById('hatirla').checked)); }
    catch (x) {
      hata.textContent = x instanceof TypeError ? 'İnternet yok ya da dosya açılamadı.' : 'Şifre yanlış.';
      form.classList.remove('salla'); void form.offsetWidth; form.classList.add('salla');
      document.getElementById('sifre').select();
    }
  });
})();
