/* Yolum (eski adı Yazılı Duvarı) v2 — bütün yolculuk tek sayfada. Veriler tarayıcıda (localStorage) + internetteki kasada (Supabase) durur. */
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
                // videoya elle bağlı sorulardan en çok kaçı bir seferde
const VIDEO_SORU = 5;                       // her videodan sonra kaç soru (Yusuf 2026-12-16)

const VARSAYILAN = {
  sinav: { mat: '2027-01-12', fiz: '2027-01-04', kim: '2027-01-07', bio: '2027-01-05', edebiyat: '2027-01-08', din: '2027-01-08', inkilap: '2027-01-05' },
  kap: 200,          // hafta içi evde kaç dakika (4 tur × 50 dk)
  tatilKap: 300,     // tatil günü
  tatiller: ['2027-01-01'],
  carpan: 1.2,       // video süresi × çarpan = gerçek iş süresi
  yeniKartMin: 8     // günde en az kaç yeni kart (her ders için)
};

let D = null;         // içerik
let S = null;         // ilerleme
let ESIT = null;      // internetteki kasayla son ortak hâl {surum, veri}
let YEREL = ANAHTAR;  // bu hesabın tarayıcıdaki kaydı (Yusuf: ANAHTAR; e-postalı hesap: ANAHTAR:<kimlik>)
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

/* ---------- durum ---------- */
function durumYukle() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(YEREL)); } catch (e) { s = null; }
  s = s || {};
  ESIT = s.esit || null; delete s.esit; // internetteki kasayla en son aynı olduğumuz hâl
  return tamamla(s);
}
function tamamla(s) {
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
  s.video = s.video || {};       // videoId → {d, t, gun}  (video sonrası 5 soru)
  return s;
}
function yerelYaz() { // tarayıcı yazamazsa (disk dolu vb.) bile internete gönderme sürsün
  try { localStorage.setItem(YEREL, JSON.stringify(ESIT ? Object.assign({}, S, { esit: ESIT }) : S)); } catch (e) { console.warn('yerel kayıt olmadı', e); }
}
const kaydet = () => { yerelYaz(); esitle(); };

/* ---------- internetteki kasa (Yusuf 2026-12-28: kayıtlar kesinlikle kaybolmasın) ----------
   Her işaret anında Supabase'e de yazılır (ozel.yolum_kayit; her hâl ozel.yolum_gecmis'te durur).
   Tarayıcı silinirse açılışta kendiliğinden geri gelir. İki cihaz/pencere birbirini ezmez: üçlü birleştirme
   (ESIT = son ortak hâl, S = buradaki, uzak = kasadaki); burada değişen kazanır, gerisi kasadan alınır. */
const KASA = 'https://qcvpjdpqswyevjmhskyx.supabase.co/rest/v1/rpc/';
const KASA_KAPI = 'sb_publishable_ivgTx4S7XM3p_S_NjvAGDw_R7eQkB7z'; // herkese açık kapı anahtarı; asıl anahtar şifreden üretilir
let kasaAnahtar = null, esitIs = null, esitTekrar = false, esitZaman = null, esitHata = 0;
const duzenli = x => Array.isArray(x) ? x.map(duzenli) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, duzenli(x[k])])) : x;
const ayni = (a, b) => JSON.stringify(duzenli(a)) === JSON.stringify(duzenli(b));
const duzNesne = x => !!x && typeof x === 'object' && !Array.isArray(x);
function birlestir(taban, bura, uzak, derin) {
  const c = {};
  for (const k of new Set([...Object.keys(uzak), ...Object.keys(bura)])) {
    const v = derin(k) && duzNesne(bura[k]) && duzNesne(uzak[k]) ? birlestir(taban[k] || {}, bura[k], uzak[k], x => k === 'ayar' && x === 'sinav')
      : ayni(bura[k], taban[k]) ? uzak[k] : bura[k];
    if (v !== undefined) c[k] = v;
  }
  return c;
}
async function kasaIste(ad, govde) {
  const metin = JSON.stringify(govde);
  const r = await fetch(KASA + ad, { method: 'POST', headers: { apikey: KASA_KAPI, 'Content-Type': 'application/json' }, body: metin,
    keepalive: metin.length < 30000, signal: AbortSignal.timeout(15000) }); // keepalive: pencere hemen kapansa da gider
  if (!r.ok) throw Object.assign(new Error('kasa ' + r.status), { durum: r.status });
  return r.json();
}
async function kasaCagir(ad, govde) {
  const g = Object.assign({ p_anahtar: kasaAnahtar }, govde);
  try { return await kasaIste(ad, g); }
  catch (e) { // Yusuf'un v76 öncesi kaydı: eski anahtar içerik anahtarından üretiliyordu → ilk açılışta kişisel anahtara taşınır
    if ((e.durum !== 401 && e.durum !== 403) || YEREL !== ANAHTAR) throw e;
    const ham = new Uint8Array(await crypto.subtle.exportKey('raw', KEY)), ek = new TextEncoder().encode('yolum-kayit-v1');
    const b = new Uint8Array(ham.length + ek.length); b.set(ham); b.set(ek, ham.length);
    await kasaIste('yolum_tasi', { p_eski: onalti(await crypto.subtle.digest('SHA-256', b)), p_yeni: kasaAnahtar });
    return kasaIste(ad, g);
  }
}
async function esitTur(oku) {
  let uzak = oku || !ESIT ? await kasaCagir('yolum_oku', {}) : null;
  for (let i = 0; i < 20; i++) {
    if (uzak) {
      const u = tamamla(JSON.parse(JSON.stringify(uzak.veri || {}))), once = S;
      S = tamamla(birlestir(ESIT ? ESIT.veri : tamamla({}), S, u, () => true));
      ESIT = { surum: uzak.surum, veri: u }; yerelYaz();
      if (!ayni(once, S)) kasadanCiz();
    }
    if (ayni(S, ESIT.veri)) return;
    const giden = JSON.parse(JSON.stringify(S));
    const c = await kasaCagir('yolum_yaz', { p_surum: ESIT.surum, p_veri: giden });
    if (c.tamam) { ESIT = { surum: c.surum, veri: giden }; yerelYaz(); uzak = null; } else uzak = c;
  }
}
function esitle(oku) {
  if (!KEY || !S || !kasaAnahtar) return;
  if (esitIs) { esitTekrar = true; return; }
  clearTimeout(esitZaman);
  esitIs = esitTur(oku).then(() => { const vardi = esitHata; esitHata = 0; if (vardi) kasadanCiz(); },
    e => { console.warn('internete kaydedilemedi', e); esitHata++; if (esitHata === 2) kasadanCiz(); esitZaman = setTimeout(() => esitle(true), Math.min(60000, 3000 * 2 ** esitHata)); })
    .finally(() => { esitIs = null; if (esitTekrar) { esitTekrar = false; if (!esitHata) esitle(); } });
}
// Kasadan yeni bilgi gelince ekranı tazele; soru, kart ya da video açıkken bölme
function kasadanCiz() { if (D && !test && !oturum && gorunum !== 'ayarlar' && !document.querySelector('.cozum, .pdf-kat')) ciz(); }
window.addEventListener('online', () => esitle(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden) esitle(true); });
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
  const kimlik = x => x.kartlar.forEach((c, i) => { const n = c.i ?? i; c.id = x.kartSurum ? `${x.id}-v${x.kartSurum}-${n}` : `${x.id}-${n}`; });
  const deste = {};
  SOZEL.forEach(id => { const x = ham[id]; kimlik(x); sozel[x.id] = x; deste[x.id] = x; });
  Object.values(ham.kartlar || {}).forEach(x => { kimlik(x); deste[x.id] = x; }); // fizik/biyoloji kartları (Yusuf 2026-12-16)
  const gh = {};
  gorev.dersler.forEach(d => d.gorevler.forEach(g => { g.ders = d.id; gh[g.id] = g; }));
  const konular = ((ham.sorular || {}).konular || []);
  const konu = {}; const gk = {};
  konular.forEach(k => {
    k.sorular = (k.sorular || []).map((q, i) => Object.assign({ id: `${k.id}-${i}` }, q));
    k.gorevler = k.gorevler.filter(id => gh[id]);
    konu[k.id] = k; k.gorevler.forEach(id => gk[id] = k.id);
  });
  return { gorev, sozel, deste, gh, ders: Object.fromEntries(gorev.dersler.map(d => [d.id, d])), konular, konu, gk };
}
/* ---------- hesaplar (Yusuf 2026-12-31: arkadaşı da kendi hesabıyla kullansın) ----------
   İçerik anahtarı (KEY) herkeste aynı; ilerlemenin anahtarı (kasaAnahtar) kişiye özel ve kişinin şifresinden üretilir.
   Yusuf: sadece şifre. Diğerleri: e-posta + şifre; içerik anahtarını giriş yapınca kasadan alırlar (yolum_giris).
   Hesap açmak davet bağlantısı ister (#davet=…, tek kullanımlık). Şifrenin kendisi internete hiç gitmez. */
const KISI_KAYIT = 'yolum-kisi', MOD_KAYIT = 'yolum-giris-turu';
const onalti = u => [...new Uint8Array(u)].map(x => x.toString(16).padStart(2, '0')).join('');
async function kisiAnahtari(sifre, tuz) {
  const kod = t => new TextEncoder().encode(t);
  const ham = await crypto.subtle.importKey('raw', kod(sifre.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  return onalti(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: kod(tuz), iterations: 600000, hash: 'SHA-256' }, ham, 256));
}
function kisiKur(a, kisi) { // hepsi bir arada değişir: bir hesabın kaydı ötekine karışmasın
  kasaAnahtar = kisi.a; YEREL = kisi.h ? `${ANAHTAR}:${kisi.h}` : ANAHTAR; KEY = a; S = durumYukle();
}
const kayitli = k => localStorage.getItem(k) || sessionStorage.getItem(k);
async function kayitliAnahtarlaAc() {
  const k = kayitli(ANAHTAR_KAYIT), kisi = kayitli(KISI_KAYIT);
  if (!k || !kisi) return null; // v76 öncesinden kalan cihaz: şifre bir kez daha sorulur
  try {
    const a = await crypto.subtle.importKey('raw', b64(k), 'AES-GCM', true, ['decrypt']);
    const v = veriHazirla(await coz(a, await paketAl())); kisiKur(a, JSON.parse(kisi)); return v;
  } catch (e) { for (const x of [ANAHTAR_KAYIT, KISI_KAYIT]) { localStorage.removeItem(x); sessionStorage.removeItem(x); } return null; }
}
async function kisiHatirla(a, kisi, hatirla) {
  const d = hatirla ? localStorage : sessionStorage;
  d.setItem(ANAHTAR_KAYIT, b64yaz(await crypto.subtle.exportKey('raw', a))); d.setItem(KISI_KAYIT, JSON.stringify(kisi));
  localStorage.setItem(MOD_KAYIT, kisi.h ? 'giris' : 'sifre');
  kisiKur(a, kisi);
}
async function sifreyleAc(sifre, hatirla) {
  const p = await paketAl();
  const a = await anahtarUret(sifre, p);
  const veri = veriHazirla(await coz(a, p)); // yanlış şifrede burada hata fırlar
  await kisiHatirla(a, { a: await kisiAnahtari(sifre, 'yolum-kisi-v2:' + p.salt), h: '' }, hatirla);
  return veri;
}
async function epostaylaAc(eposta, sifre, hatirla, davet) { // davet varsa hesap açar, yoksa giriş yapar
  const p = await paketAl();
  const kisi = { a: await kisiAnahtari(sifre, 'yolum-hesap-v1:' + eposta),
    h: onalti(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(eposta))).slice(0, 12) };
  const k = davet ? await kasaIste('yolum_kayit_ol', { p_davet: davet, p_eposta: eposta, p_anahtar: kisi.a }) : await kasaIste('yolum_giris', { p_anahtar: kisi.a });
  const a = await crypto.subtle.importKey('raw', b64(k), 'AES-GCM', true, ['decrypt']);
  const veri = veriHazirla(await coz(a, p));
  await kisiHatirla(a, kisi, hatirla);
  return veri;
}
const RESIM = new Map();
// Soru resimleri (2026-12-21): okul ağı github.io'yu engelleyince sorular açılmıyordu (site önbellekten açılıyor ama
// resimler önbellekte değildi). Artık: 1) kalıcı 'yolum-soru' önbelleği 2) kendi site 3) yedek adres raw.githubusercontent.
// Resimler zaten şifreli; açılınca hepsi arka planda önbelleğe indirilir, sonra internetsiz de çalışır.
const SORU_ONBELLEK = 'yolum-soru';
const YEDEK_ADRES = f => `https://raw.githubusercontent.com/youssefawal2009-star/yazili-duvar/main/${f}`;
const zamanli = (u, ms) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); return fetch(u, { signal: c.signal }).finally(() => clearTimeout(t)); };
async function soruBayt(f, ms = 15000) {
  const ob = 'caches' in self ? await caches.open(SORU_ONBELLEK).catch(() => null) : null;
  const hazir = ob && await ob.match(f).catch(() => null);
  if (hazir) return hazir.arrayBuffer();
  for (const u of [f, YEDEK_ADRES(f)]) {
    try {
      const r = await zamanli(u, ms); if (!r.ok) continue;
      const b = await r.arrayBuffer();
      if (ob) ob.put(f, new Response(b.slice(0))).catch(() => {});
      return b;
    } catch (e) { /* sıradaki adrese geç */ }
  }
  throw new Error('yok');
}
function soruResmi(q) { // şifreli soru resmini çöz → geçici adres
  if (!q.f) return Promise.resolve(null);
  if (!RESIM.has(q.f)) RESIM.set(q.f, soruBayt(q.f)
    .then(b => crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(b, 0, 12) }, KEY, new Uint8Array(b, 12)))
    .then(d => URL.createObjectURL(new Blob([d], { type: q.tip || 'image/png' })))
    .catch(e => { RESIM.delete(q.f); throw e; }));
  return RESIM.get(q.f);
}
// Çözüm videosu (Yusuf 2026-12-22): "▶ Çözümü izle" cevaptan önce de sonra da açılır → sesli, renkli çizimli video
function cozumAc() {
  const q = test && test.sorular[test.i]; const kutu = document.querySelector('#katman .test'); if (!q || !(q.coz || q.y) || !kutu || kutu.querySelector('.cozum')) return;
  if (!q.coz) { const d = document.createElement('div'); d.className = 'cozum yazili bs';
    d.innerHTML = `<button class="kapat" data-act="cozumkapat" aria-label="Çözümü kapat">✕</button><div class="cozum-ic"><h3>📖 Çözüm</h3><ol>${q.y.map(x => `<li>${x}</li>`).join('')}</ol><p class="cozum-cevap">Cevap: ${q.c}</p></div>`; kutu.appendChild(d); return; }
  const d = document.createElement('div'); d.className = 'cozum';
  d.innerHTML = '<button class="kapat" data-act="cozumkapat" aria-label="Çözümü kapat">✕</button><span class="soluk">Çözüm yükleniyor…</span>'; kutu.appendChild(d);
  videoYukle(d, q.coz);
}
// Kendi konu anlatım videomuz (g.f): aynı oynatıcı, tam ekran üstte (Yusuf 2026-12-26)
function anlatimAc(id) {
  const g = D.gh[id]; if (!g || !g.f || document.querySelector('.cozum')) return;
  const d = document.createElement('div'); d.className = 'cozum'; d.style.setProperty('--renk', renk(g.ders));
  d.innerHTML = '<button class="kapat" data-act="cozumkapat" aria-label="Videoyu kapat">✕</button><span class="soluk">Video yükleniyor…</span>'; document.body.appendChild(d);
  videoYukle(d, g.f);
}
function videoYukle(d, f) {
  soruBayt(f, 90000).then(b => crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(b, 0, 12) }, KEY, new Uint8Array(b, 12))).then(b => {
    if (!d.isConnected) return;
    const v = document.createElement('video'); v.controls = true; v.playsInline = true; v.autoplay = true;
    v.src = d.dataset.u = URL.createObjectURL(new Blob([b], { type: 'video/mp4' }));
    d.querySelector('span').replaceWith(v); hizTuslari(d, v); v.play().catch(() => {});
  }).catch(() => { const y = d.querySelector('span'); if (y) y.textContent = 'Video açılamadı (internet?).'; });
}
// Video hızı: sadece açık olan video için; her açılışta 1x (Yusuf 2026-12-26)
const HIZLAR = [1, 1.25, 1.5, 1.75, 2];
function hizTuslari(d, v) {
  const s = document.createElement('div'); s.className = 'hiz'; d.appendChild(s);
  const kur = h => { v.defaultPlaybackRate = v.playbackRate = h; s.innerHTML = HIZLAR.map(x => `<button data-act="hiz" data-h="${x}" class="${x === h ? 'secili' : ''}" aria-pressed="${x === h}">${String(x).replace('.', ',')}x</button>`).join(''); };
  d.hizKur = kur;
  kur(1);
}
function cozumKapat() { const d = document.querySelector('.cozum'); if (!d) return false; if (d.dataset.u) URL.revokeObjectURL(d.dataset.u); d.remove(); return true; }
async function sorulariOnbellegeAl() { // arka planda, 4'er 4'er; önbellekte olanı atlar
  if (!('caches' in self) || !D) return;
  const ob = await caches.open(SORU_ONBELLEK).catch(() => null); if (!ob) return;
  const var_ = new Set((await ob.keys()).map(r => new URL(r.url).pathname.split('/').pop()));
  // önce soru resimleri, sonra özet sesleri (okulda internetsiz çalsın; Yusuf 2026-12-21)
  const sesler = Object.values(D.sozel).flatMap(o => [...(o.ses || []), o.sesHepsi]);
  const hepsi = [...new Set([...D.konular.flatMap(k => k.sorular.map(q => q.f)), ...D.konular.flatMap(k => Object.values(k.pdf || {})), ...sesler, ...D.konular.flatMap(k => k.sorular.map(q => q.coz)), ...Object.values(D.gh).map(g => g.f)].filter(Boolean))];
  const eksik = hepsi.filter(f => !var_.has(f.split('/').pop()));
  for (let i = 0; i < eksik.length; i += 4) await Promise.all(eksik.slice(i, i + 4).map(f => soruBayt(f).catch(() => {})));
  // benzer soruların videoları topluca inmez (telefonda yer kaplamasın), izlenen kalır
  const gerekli = new Set([...hepsi, ...D.konular.flatMap(k => k.sorular.flatMap(q => (q.benzer || []).map(b => b.coz)))].filter(Boolean).map(f => f.split('/').pop())); // artık kullanılmayan eski resimleri sil
  (await ob.keys()).forEach(r => { if (!gerekli.has(new URL(r.url).pathname.split('/').pop())) ob.delete(r); });
}

/* ---------- küçük yardımcılar ---------- */
const yt = g => `https://www.youtube.com/watch?v=${g.v}${g.t ? `&t=${g.t}s` : ''}`;
const is = g => Math.round(g.d * S.ayar.carpan);
const SAYISAL = () => D.gorev.dersler.map(d => d.id);
const dersAdi = id => (D.ders[id] || D.sozel[id] || {}).ad || id;
const kisaAd = id => ({ edebiyat: 'Edebiyat', din: 'Din Kültürü', inkilap: 'İnkılap' })[id] || dersAdi(id);
const dersEmoji = id => (D.ders[id] || D.sozel[id] || {}).emoji || '';
const renk = id => `var(--r-${id})`;
// hepsi sayılır (Yusuf 2026-12-16; provalar ve soru çözümü videoları 2026-12-26'da kalktı); tek istisna sorular.json'da "az": true olan konu (logaritma: 6 video, 1 soru; Yusuf 2026-12-23)
const azKonu = id => !!(D.konu[D.gk[id]] || {}).az;
const anaGorevler = id => D.ders[id].gorevler.filter(g => !azKonu(g.id) && !g.yedek); // yedek = anlamazsa açılır, sayılmaz (Yusuf 2026-12-26)
// Matematik ve fizikte SADECE Yusuf'un verdiği sorular (2026-12-22): soru bağlanmamış videoda soru düğmesi/tiki yok
const SADECE_HOCA = { mat: 1, fiz: 1 };
function soruluVideo(id) { const k = D.konu[D.gk[id]]; return !!(k && k.sorular.length && !D.gh[id].prova && !D.gh[id].yedek && !SADECE_HOCA[k.ders]); } // mat + fizik: videoda soru yok, sorular üstteki listede (Yusuf 2026-12-26)
// Bir video ancak hem Video hem Sorular tikliyse bitmiş sayılır (Yusuf 2026-12-16)
const tamam = id => !!S.bitti[id] && (!soruluVideo(id) || !!S.video[id]);
const konuAna = k => k.gorevler.filter(id => !D.gh[id].ek && !D.gh[id].yedek);
const konuBitti = k => k.gorevler.every(id => D.gh[id].yedek || tamam(id)) && (!SADECE_HOCA[k.ders] || k.sorular.every(q => q.az || S.soru[q.id] !== undefined)); // mat + fizik: videolar izlendi + konunun soruları çözüldü (ara deneme için)
const konuSonu = k => { const a = konuAna(k); return a[a.length - 1]; };
const konuTesti = k => { const a = k.sorular.filter(q => !q.d); return a.length ? a : k.sorular; }; // konu testi: ilk testler; d=1 olanlar sadece ara denemede
const sonGun = ids => ids.map(id => S.ayar.sinav[id]).sort().pop();
const TIK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const OYNAT = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
const saat = dk => (Math.round(dk / 6) / 10).toLocaleString('tr-TR');
// Görev = emek (Yusuf 2026-12-26): 1 görev ≈ 12 dk iş = 1 mat/fizik sorusu + 3 benzeri. Kimya + biyolojide videonun dakikası + soru başına 2 dk; uzun iş daha çok görev sayılır
const GOREV_DK = 12, SORU_DK = 2;
const soruDk = id => soruluVideo(id) ? videoSorulari(id).length * SORU_DK : 0;
const gorevSay = id => Math.max(1, Math.round((D.gh[id].d + soruDk(id)) / GOREV_DK));
// her tik kendi dakikası kadar ilerletir: Video tiki videonun payını, Sorular tiki soruların payını ekler
const adimOran = id => { const v = D.gh[id].d, s = soruDk(id); return ((S.bitti[id] ? v : 0) + (S.video[id] ? s : 0)) / (v + s); };
// Matematik ve fizikte ilerleme = hocanın çözülen soruları (Yusuf 2026-12-23): video/soru tikleri durur ama sayaca işlemez. Soru, kendisi + bütün benzerleri doğruysa sayılır; S.soru son cevabı tuttuğu için sonradan biri yanlış çözülürse sayılmaktan çıkar (Yusuf 2026-12-26). "az": true sorular (logaritmada 8 ve 28 dışındakiler) sayılmaz
const sayilanSorular = id => hocaSorulari(id).filter(q => !q.az);
const soruCozuldu = (id, no) => D.konular.some(k => k.ders === id && k.sorular.some(q => q.no === no && S.soru[q.id] === true && (q.benzer || []).every(b => S.soru[b.id] === true))); // aynı soru iki konuda olabilir
const VIDEO_SAYILIR = { fiz: 1 }; // fizikte izlenen konu videoları da ilerletir, 1 görev ≈ 12 dk (Yusuf 2026-12-29); matematikte sadece sorular
function dersIlerleme(id) {
  if (SADECE_HOCA[id]) {
    // videolar toplam dakikasıyla sayılır (kısa parça = az, uzun video = çok); 12 dk = 1 görev
    const l = sayilanSorular(id), vs = VIDEO_SAYILIR[id] ? anaGorevler(id) : [], pay = a => a.reduce((t, x) => t + D.gh[x.id].d, 0) / GOREV_DK;
    const soru = l.filter(q => soruCozuldu(id, q.no)).length, izlenen = pay(vs.filter(x => S.bitti[x.id])), hepsi = pay(vs), tum = l.length + hepsi;
    return { biten: soru + Math.round(izlenen), toplam: l.length + Math.round(hepsi), oran: tum ? (soru + izlenen) / tum : 0, birim: vs.length ? 'görev' : 'soru' };
  }
  const ana = anaGorevler(id), toplam = ana.reduce((t, x) => t + gorevSay(x.id), 0), yapilan = ana.reduce((t, x) => t + gorevSay(x.id) * adimOran(x.id), 0);
  return { biten: Math.floor(yapilan + 1e-9), toplam, birim: 'görev', oran: toplam ? yapilan / toplam : 0 };
}
function genelIlerleme() {
  let b = 0, t = 0;
  sinavKalan(SAYISAL()).forEach(id => { const p = dersIlerleme(id); t += p.toplam; b += p.toplam * p.oran; }); // dersin ağırlığı = görev sayısı
  return t ? b / t : 0;
}

/* =================== GÖRÜNÜM =================== */
function ustCiz() { // üst sağ boş (Yusuf 2026-12-16: kum saati, Kartlar, Ayarlar kalksın)
  document.getElementById('ustBilgi').innerHTML = '';
}


// İzlenecek aralık (Yusuf 2026-12-26: "hangi dakikalar arasını izleyeceğimi kim söyleyecek"): g.ar = [[başla sn, bitir sn], …]
const dkSn = n => `${Math.floor(n / 60)}:${pad(n % 60)}`;
const aralik = g => g.ar ? `⏱ <b class="aralik">${g.ar.map(([a, b]) => `${dkSn(a)} – ${dkSn(b)}`).join('</b> ve <b class="aralik">')}</b> · ` : '';
/* ---------- görev satırı ---------- */
function gorevSatiri(id) { // [✓ Video] [✓ Sorular]   [▶ Video] [📝 Sorular] — tikler aynı, tuşlar aynı (Yusuf 2026-12-16)
  const g = D.gh[id]; const b = !!S.bitti[id]; const sor = soruluVideo(id); const r = S.video[id];
  const tik = (act, ok, ad) => `<button class="tikcip ${ok ? 'tamam' : ''}" data-act="${act}" data-id="${id}" title="${ok ? 'Geri almak için tıkla' : 'Bitirince işaretle'}"><span class="tik">${TIK}</span>${ad}</button>`;
  return `<div class="gorev ${tamam(id) ? 'bitti' : ''} ${g.yedek ? 'yedek' : ''}" style="--renk:${renk(g.ders)}">
    <div class="gv"><div class="gb">${esc(g.b)}</div>
      <div class="ga">${SADECE_HOCA[g.ders] ? '' : aralik(g)}${g.d} dk${sor ? ` · ${videoSorulari(id).length} soru` : ''}${g.yedek ? ' · <span class="etiket">' + esc(typeof g.yedek === 'string' ? g.yedek : 'Sadece anlamazsan aç, sayılmaz') + '</span>' : ''}</div></div>
    <div class="sat-tus">
      ${g.yedek ? '' : tik('gorev', b, SADECE_HOCA[g.ders] ? 'İzledim' : 'Video')}${sor ? tik('sorutik', !!r, 'Sorular') : ''}
      ${g.f ? `<button class="git-btn" data-act="anlatim" data-id="${id}">▶ Video</button>` : `<a class="git-btn" href="${yt(g)}" target="_blank" rel="noopener">▶ Video</a>`}${sor ? `<button class="git-btn" data-act="vtest" data-id="${id}">📝 Sorular</button>` : ''}
    </div></div>`;
}

/* ---------- Bütün yol ---------- */
function denemeSeridi() {
  return sinavKalan(SAYISAL()).map(id => {
    const dn = denemeDurumu(id); if (!dn || !dn.hazir) return '';
    const n = Math.min(DENEME_EN_COK, dn.biten.reduce((s, k) => s + k.sorular.length, 0));
    return `<div class="duyuru" style="--renk:${renk(id)}"><span>🧪 <b>${esc(dersAdi(id))} ara denemesi hazır</b> · bitirdiğin ${dn.biten.length} konudan ${n} soru</span>
      <button class="btn" data-act="deneme" data-d="${id}">Başla</button></div>`;
  }).join('');
}
// "Burada olmalısın" işareti (Yusuf 2026-12-23): hiç video bitmemiş gibi 23 Aralık'ta 0'dan başlar, ilk sayısal sınavdan 2 gün önce %100 olur; her gün ilerler
const HEDEF_BAS = '2026-12-23', HEDEF_PAY = 2;
function hedefOran(g) {
  const ilk = SAYISAL().map(id => S.ayar.sinav[id]).filter(Boolean).sort()[0]; if (!ilk || g > ilk) return null; // sınav başladıysa işaret kalkar
  const n = gunFarki(HEDEF_BAS, gunEkle(ilk, -HEDEF_PAY)) + 1;
  return n < 1 ? 1 : Math.min(1, Math.max(0, (gunFarki(HEDEF_BAS, g) + 1) / n));
}
// Bugünden son güne yol (Yusuf 2026-12-26): her günün işareti nerede, oraya varmak için kaç görev kaldı.
// Son günün sayısı = ders kutularındaki kalanların toplamı; aradaki günler ilerleme yüzdesine göre paylaştırılır
function kalanGorev(h, oran) {
  if (oran >= h - 1e-9) return 0;
  const kalan = sinavKalan(SAYISAL()).reduce((t, id) => { const p = dersIlerleme(id); return t + p.toplam - p.biten; }, 0);
  return Math.max(1, Math.ceil(kalan * (h - oran) / (1 - oran) - 1e-9));
}
function hedefGunler(g) {
  const l = [];
  for (let x = g, h; (h = hedefOran(x)) !== null && l.length < 60; x = gunEkle(x, 1)) { l.push({ g: x, h }); if (h >= 1) break; }
  return l;
}
function hedefYolu(g, oran) {
  const l = hedefGunler(g); if (l.length < 2) return '';
  const sira = l.findIndex(x => oran < x.h - 1e-9);
  return `<div class="hedef-gunler">${l.map((x, i) => { const n = kalanGorev(x.h, oran); const t = new Date(x.g + 'T12:00:00');
    const ad = i === 0 ? 'Bugün' : i === 1 ? 'Yarın' : t.toLocaleDateString('tr-TR', { weekday: 'long' });
    return `<div class="hg ${n ? '' : 'gecti'} ${i === sira ? 'sira' : ''}"><b>${ad}</b><small>${t.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} · %${Math.round(100 * x.h)}</small><span>${n ? `<strong>${n}</strong> görev` : '✓ geçtin'}</span></div>`; }).join('')}</div>`;
}
function sayisalCubuk(g) {
  const oran = genelIlerleme(), h = hedefOran(g), yuzde = Math.round(100 * oran);
  const ust = `<div class="gc-ust"><span>Sayısal ilerleme</span><b>%${yuzde}</b></div>`, dolu = `<div class="cubuk"><i style="width:${yuzde}%"></i></div>`;
  if (h === null) return `<div class="genel-cubuk">${ust}${dolu}</div>`;
  const hy = Math.round(100 * h), fark = oran < h ? -kalanGorev(h, oran) : Math.round((oran - h) * sinavKalan(SAYISAL()).reduce((t, id) => t + dersIlerleme(id).toplam, 0));
  const noktalar = hedefGunler(g).slice(1).map(x => `<span class="hedef-nokta ${oran >= x.h - 1e-9 ? 'gecti' : ''}" style="left:${100 * x.h}%"></span>`).join('');
  const soz = oran >= 1 ? '🏆 Hepsi bitti, helal olsun!' : fark > 0 ? `🔥 <b>${fark} görev öndesin</b>, böyle devam!`
    : fark < 0 ? `💪 Çizgiye <b>${-fark} görev</b> kaldı, yetişirsin!` : '🎯 <b>Tam olman gereken yerdesin!</b>';
  return `<div class="genel-cubuk hedefli ${oran >= h ? 'onde' : 'geride'}">${ust}<div class="hedef-yol">${dolu}${noktalar}<span class="hedef-cizgi" style="left:${hy}%"></span></div>
      <div class="hedef-ad" style="--h:${h}"><span>📍 Bugün burada olmalısın · %${hy}</span></div><div class="hedef-soz">${soz}</div>${hedefYolu(g, oran)}</div>`;
}
// Sınav sırası (Yusuf 2026-12-31): bütün sınavlar gün gün; İngilizce sadece burada görünür (dersi yok).
// Sınav başladıktan 1 saat sonra "bitti" sayılır ve siteden kalkar. Telafi: Ayarlar'dan tarih değişince sınav yeniden açılır (saati bilinmediği için yazılmaz, o gün 16.00'da biter)
const SINAV_TAKVIM = { fiz: ['2027-01-04', '09.50'], bio: ['2027-01-05', '09.50'], inkilap: ['2027-01-05', '11.30'], kim: ['2027-01-07', '09.50'], din: ['2027-01-08', '09.50'], edebiyat: ['2027-01-08', '11.30'], ing: ['2027-01-11', '09.50'], mat: ['2027-01-12', '09.50'] };
const sinavTarihi = id => S.ayar.sinav[id] || (SINAV_TAKVIM[id] || [])[0] || '';
const sinavSaati = id => { const t = SINAV_TAKVIM[id]; return t && t[0] === sinavTarihi(id) ? t[1] : ''; };
const sinavBitti = (id, simdi = new Date()) => { const x = sinavTarihi(id); if (!x) return false; const h = sinavSaati(id);
  return simdi >= new Date(new Date(`${x}T${h ? h.replace('.', ':') : '15:00'}:00`).getTime() + 3600000); };
const sinavAnahtar = id => sinavTarihi(id) + (sinavSaati(id) || '15.00');
const sinavaGore = l => [...l].sort((a, b) => sinavAnahtar(a).localeCompare(sinavAnahtar(b)));
const sinavAdi = id => id === 'ing' ? 'İngilizce' : kisaAd(id), sinavEmoji = id => id === 'ing' ? '🇬🇧' : dersEmoji(id);
const sinavKalan = l => sinavaGore(l.filter(id => !sinavBitti(id))); // biten ders sitede hiç görünmez (Yusuf 2026-12-31); kaydı silinmez
function sinavSirasi(g) {
  const gunler = {}; sinavKalan(Object.keys(SINAV_TAKVIM)).forEach(id => { const x = sinavTarihi(id); (gunler[x] = gunler[x] || []).push(id); });
  const l = Object.keys(gunler).sort(); if (!l.length) return '';
  return `<div class="sinav-sira" style="--n:${l.length}">${l.map((x, i) => { const t = new Date(x + 'T12:00:00'), f = gunFarki(g, x);
    return `<div class="ss-gun ${i ? '' : 'sira'}">
      <div class="ss-bas"><b>${t.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}</b><small>${t.toLocaleDateString('tr-TR', { weekday: 'long' })}</small>
      <span>${f === 0 ? 'Bugün' : f === 1 ? 'Yarın' : `${f} gün`}</span></div>
      <div class="ss-ders">${gunler[x].map(id => { const ic = `<i>${sinavEmoji(id)}</i><b>${esc(sinavAdi(id))}</b><small>${sinavSaati(id)}</small>`;
        return id === 'ing' ? `<div class="ss-sinav">${ic}</div>` : `<button class="ss-sinav" data-act="git" data-g="${id}">${ic}</button>`; }).join('')}</div></div>`; }).join('')}</div>`;
}
// Ana ekran açık dururken sınav bitince ders kendiliğinden kalksın
let sinavIz = ''; const sinavIzi = () => bugun() + Object.keys(SINAV_TAKVIM).filter(id => sinavBitti(id)).join();
setInterval(() => { if (sinavIz && document.querySelector('.yolum-bas') && sinavIzi() !== sinavIz) ciz(); }, 60000);
function yolCiz() { // Ana ekran "Yolum": günlük plan yok; her şey önünde
  const g = bugun(); let en = null;
  sinavIz = sinavIzi();
  for (const x of Object.keys(SINAV_TAKVIM).filter(id => !sinavBitti(id)).map(sinavTarihi)) { const f = gunFarki(g, x); if (f >= 0 && (en === null || f < en)) en = f; }
  // Her dersin kendi sınavına kalan gün (Yusuf 2026-12-21)
  const gunRozet = id => { const x = S.ayar.sinav[id]; if (!x) return ''; const f = gunFarki(g, x);
    if (f < 0) return '<span class="gun-rozet bitti"><b>✓</b><small>bitti</small></span>';
    if (f === 0) return '<span class="gun-rozet bugun"><b>📝</b><small>bugün</small></span>';
    return `<span class="gun-rozet" title="Sınav: ${uzunTarih(x)}"><b>${f}</b><small>gün</small></span>`; };
  const kartSay = id => { const ks = D.sozel[id].kartlar; return { gor: ks.filter(c => S.kart[c.id]).length, top: ks.length }; };
  const kutu = (id, alt, oran) => `<button class="genel-kutu" data-act="git" data-g="${id}" style="--renk:${renk(id)}">
      <span class="emo">${dersEmoji(id)}</span><span class="ad">${esc(kisaAd(id))}<small>${alt}</small></span>
      ${gunRozet(id)}<span class="mini"><i style="width:${100 * oran}%"></i></span></button>`;
  return `<section class="yolum-bas">
      <h1>Yolum</h1>
      ${en !== null ? `<div class="geri-sayim"><span class="gs-sayi">${en === 0 ? '📝' : en}</span><span class="gs-yazi">${en === 0 ? '<b>Bugün sınav!</b>' : '<b>gün kaldı</b>'}</span></div>` : ''}
      ${sinavSirasi(g)}
      ${sinavKalan(SAYISAL()).length ? sayisalCubuk(g) : ''}
    </section>
    ${denemeSeridi()}
    ${sinavKalan(SAYISAL()).length ? '<h3 class="genel-baslik">Evde · video + soru</h3>' : ''}
    <div class="genel-izgara">${sinavKalan(SAYISAL()).map(id => { const p = dersIlerleme(id); const k = p.toplam - p.biten; return kutu(id, `${k ? `${k} ${p.birim} kaldı` : 'Hepsi bitti ✓'} · ${p.biten}/${p.toplam}`, p.oran); }).join('')}</div>
    ${sinavKalan(SOZEL).length ? '<h3 class="genel-baslik">Okulda · özet + kart</h3>' : ''}
    <div class="genel-izgara">${sinavKalan(SOZEL).map(id => { const k = kartSay(id); return kutu(id, `Özet + ${k.top} kart · ${k.gor} kartı gördün`, k.gor / k.top); }).join('')}</div>
    ${bosMu() && YEREL === ANAHTAR ? '<label class="alt-ayar">Yedekten geri yükle<input type="file" accept=".json" data-act="yedekyukle" hidden></label>' : ''}
    ${esitHata > 1 ? '<p class="alt-ayar">⚠️ Son işaretlerin henüz internete kaydolmadı</p>' : ''}
    <button class="alt-ayar" data-act="git" data-g="ayarlar">Ayarlar</button>`;
}

/* ---------- Sayısal ders sayfası ---------- */
// Dört sayısal dersin başlığı (Yusuf 2026-12-26): sadece ad + boydan boya çizgi; 📍 yanında yüzde, 🏁 bitiş
const dersYolu = p => `<div class="ders-yol ${p.oran >= 1 ? 'bitti' : ''}" role="img" aria-label="${p.toplam} ${p.birim} içinden ${p.biten} tanesi bitti"><div class="dy-cizgi"><i style="width:${100 * p.oran}%"></i><span class="dy-ben" style="left:${100 * p.oran}%">📍<b class="${p.oran > .7 ? 'sola' : ''}">%${Math.round(100 * p.oran)}</b></span></div><span class="dy-son">🏁</span></div>`;
function sayisalCiz(id) {
  const d = D.ders[id]; const p = dersIlerleme(id); const dn = denemeDurumu(id);
  const konular = D.konular.filter(k => k.ders === id);
  const blok = (baslik, ids, k) => {
    let sag = '';
    if (k && k.sorular.length) {
      const r = S.test[k.id];
      sag = konuBitti(k) && !SADECE_HOCA[id] ? `<button class="btn ${r ? 'ikinci' : ''}" data-act="test" data-k="${k.id}">${r ? `Test ${r.d}/${r.t} · yeniden çöz` : `Teste başla · ${konuTesti(k).length} soru`}</button>`
        : '';
    }
    // başlığın yanında sadece "Sınavda N soru", dört derste aynı (Yusuf 2026-12-26)
    const sv = (k && k.sinav) || {}, sinav = sv.n ? `<b class="hoca-sinav">📝 Sınavda ${sv.n} soru</b>` : '';
    return `<div class="konu" style="--renk:${renk(id)}"><div class="konu-bas"><div class="hoca-bas"><h3>${esc(baslik)}</h3>${sinav}</div>${sag}</div>${ids.map(x => gorevSatiri(x, true)).join('')}</div>`;
  };
  const denemeler = (S.deneme[id] || []).map(x => `<span class="cip">🧪 ${kisaTarih(x.gun)} · ${x.d}/${x.t}</span>`).join('');
  return `<section class="ders-bas yollu" style="--renk:${renk(id)}">
      <div><h1>${d.emoji} ${esc(d.ad)}</h1></div>
      <div class="sag-tuslar">${D.deste[id] ? (() => { const kd = kartDurumu(id); return `<button class="btn ikinci" data-act="kartbasla" data-d="${id}">🃏 Kartlar${kd.vadeli + kd.yeni ? ` · ${kd.vadeli + kd.yeni}` : ''}</button>${gorduMu(id) ? `<button class="btn ikinci" data-act="kartsifirla" data-d="${id}">↺ Kartları sıfırla</button>` : ''}`; })() : ''}
      ${dn && dn.hazir ? `<button class="btn" data-act="deneme" data-d="${id}">🧪 Ara deneme hazır · Başla</button>` : ''}</div>
      ${dersYolu(p)}</section>
    ${denemeler ? `<p>${denemeler}</p>` : ''}
    ${SADECE_HOCA[id] && hocaSorulari(id).length ? hocaKonular(id) : konular.map(k => blok(k.ad, k.gorevler, k)).join('')}`;
}
// Matematik + fizik: konunun videoları kendi kutusundaki 🎬 Videolar düğmesiyle açılır, altta ayrı bölüm yok (Yusuf 2026-12-29)
let videoAcik = {}; // konu kimliği → açık mı

/* ---------- Sözel ders sayfası (özet) ---------- */
function maddeYaz(m) { const i = m.indexOf(':'); return i > 0 && i < 48 ? `<b>${esc(m.slice(0, i))}:</b>${esc(m.slice(i + 1))}` : esc(m); }
// Özeti PDF olarak kaydet: sadece özet metniyle temiz bir baskı sayfası açar (Chrome: Hedef → "PDF olarak kaydet")
function ozetPdf(id) {
  const o = D.sozel[id];
  let y = document.getElementById('yazdir'); if (!y) { y = document.createElement('div'); y.id = 'yazdir'; document.body.appendChild(y); }
  y.innerHTML = `<h1>${o.emoji} ${esc(o.ad)} · 2. yazılı özeti</h1>` +
    o.ozet.map((b, i) => `<h2>${pad(i + 1)}. ${esc(b.h.replace(/^\d+[.)]\s*/, ''))}</h2><ul>${b.m.map(m => `<li>${maddeYaz(m)}</li>`).join('')}</ul>`).join('');
  const eski = document.title; document.title = `${o.ad} özeti`;
  setTimeout(() => { window.print(); document.title = eski; }, 50);
}

function sozelCiz(id) {
  const o = D.sozel[id]; const kd = kartDurumu(id);
  return `<section class="ders-bas" style="--renk:${renk(id)}">
      <div><p class="soluk">${o.ozet.length} bölüm · ${o.kartlar.length} kart</p><h1>${o.emoji} ${esc(o.ad)}</h1></div>
      <div class="sag-tuslar">${sesVar(id) ? `<button class="btn ikinci" data-act="dinle" data-d="${id}" data-b="-1">${SES.d === id && SES.hepsi ? '⏹ Durdur' : '🔊 Hepsini dinle'}</button>` : ''}<button class="btn ikinci" data-act="pdf" data-d="${id}">📄 PDF indir</button>
      <button class="btn" data-act="kartbasla" data-d="${id}">🃏 Kartlara başla${kd.vadeli + kd.yeni ? ` · ${kd.vadeli + kd.yeni}` : ''}</button>${gorduMu(id) ? `<button class="btn ikinci" data-act="kartsifirla" data-d="${id}">↺ Kartları sıfırla</button>` : ''}</div></section>
    <article class="metin" style="--renk:${renk(id)}">
      ${o.ozet.map((b, i) => `<h2><span class="no">${pad(i + 1)}</span><span class="h2-ad">${esc(b.h.replace(/^\d+[.)]\s*/, ''))}</span>${(o.ses || [])[i] ? `<button class="ses-tus${SES.d === id && SES.b === i ? ' caliyor' : ''}" data-act="dinle" data-d="${id}" data-b="${i}" aria-label="Bu bölümü dinle">${SES.d === id && SES.b === i ? '⏸' : '🔊'}</button>` : ''}</h2><ul>${b.m.map(m => `<li>${maddeYaz(m)}</li>`).join('')}</ul>`).join('')}
    </article>`;
}

/* ---------- Özet sesi (Yusuf 2026-12-21): her bölümün yanında 🔊, üstte "Hepsini dinle" (bölümler sırayla) ---------- */
const SES = { d: null, b: -1, hepsi: false, url: null };
const sesVar = id => !!D.sozel[id].sesHepsi;
function sesCubugu() {
  let c = document.getElementById('ses-cubuk');
  if (!c) { c = document.createElement('div'); c.id = 'ses-cubuk'; c.hidden = true;
    c.innerHTML = '<span class="sc-ad"></span><audio controls preload="auto"></audio><button class="kapat" data-act="sesdur" aria-label="Kapat">✕</button>';
    document.body.appendChild(c);
    c.querySelector('audio').addEventListener('ended', () => sesDur());
  }
  return c;
}
function sesDur() {
  const c = document.getElementById('ses-cubuk'); if (c) { c.querySelector('audio').pause(); c.hidden = true; }
  if (SES.url) URL.revokeObjectURL(SES.url);
  Object.assign(SES, { d: null, b: -1, hepsi: false, url: null }); if (D.sozel[gorunum]) ciz();
}
async function sesCal(id, b, hepsi) { // hepsi = tek parça tam ses (çubukta toplam süre; Yusuf 2026-12-21)
  const o = D.sozel[id]; const f = hepsi ? o.sesHepsi : (o.ses || [])[b]; if (!f) return;
  const ad = hepsi ? `${kisaAd(id)} · Tamamı` : `${kisaAd(id)} · Bölüm ${b + 1}`;
  const c = sesCubugu(); const a = c.querySelector('audio');
  a.pause(); if (SES.url) URL.revokeObjectURL(SES.url);
  Object.assign(SES, { d: id, b, hepsi, url: null });
  c.hidden = false; c.style.setProperty('--renk', renk(id));
  c.querySelector('.sc-ad').textContent = `${ad} · yükleniyor…`;
  if (D.sozel[gorunum]) ciz();
  try {
    const bayt = await soruBayt(f);
    const duz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(bayt, 0, 12) }, KEY, new Uint8Array(bayt, 12));
    if (SES.d !== id || SES.b !== b) return; // bu arada başka tuşa basıldı
    SES.url = URL.createObjectURL(new Blob([duz], { type: 'audio/mp4' }));
    a.src = SES.url; c.querySelector('.sc-ad').textContent = ad;
    await a.play().catch(() => {});
  } catch (e) { if (SES.d === id && SES.b === b) { sesDur(); bildir('Ses açılamadı, internete bağlanınca tekrar dene'); } }
}
function sesTus(id, b) {
  const a = document.querySelector('#ses-cubuk audio');
  if (b === -1) { if (SES.d === id && SES.hepsi) return sesDur(); return sesCal(id, -1, true); }
  if (SES.d === id && SES.b === b && a) { if (a.paused) a.play(); else a.pause(); return; }
  sesCal(id, b, false);
}

/* ---------- Kartlar ---------- */
function tumKartlar(ders) {
  const ids = ders && ders !== 'hepsi' ? [ders] : SOZEL;
  return ids.flatMap(id => D.deste[id].kartlar.map(c => Object.assign({ ders: id }, c)));
}
const gorduMu = id => D.deste[id].kartlar.some(c => S.kart[c.id]);
function kartSifirla(id) { // Yusuf 2026-12-17: bir dersin bütün kart ilerlemesi baştan (kartlar sınır yok, tekrar en baştan)
  if (!confirm(`${kisaAd(id)} kartlarının bütün ilerlemesi silinsin mi? Hepsi hiç görmediğin kart olarak baştan başlar.`)) return;
  D.deste[id].kartlar.forEach(c => { delete S.kart[c.id]; });
  oturum = null; kaydet(); ciz(); bildir('Kartlar sıfırlandı ↺');
}
function yeniKota(ders) { // günlük sınır yok: görmediğin kartların hepsi açık, istediğin yerde bırakırsın
  return D.deste[ders].kartlar.filter(c => !S.kart[c.id]).length;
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
    const gruplar = ids.map(id => D.deste[id].kartlar.filter(c => !S.kart[c.id]).slice(0, yeniKota(id)).map(c => Object.assign({ ders: id }, c)));
    const yeniler = [];
    for (let i = 0; gruplar.some(x => i < x.length); i++) gruplar.forEach(x => { if (x[i]) yeniler.push(x[i]); });
    sira = vadeli.concat(yeniler);
  }
  gorunum = 'kartlar';
  if (!sira.length) { oturum = null; ciz(); bildir('Bütün kartları gördün; tekrar zamanı gelen kart yok 🎉'); return; }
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
  const ks = D.deste[id].kartlar; const say = [0, 0, 0, 0, 0]; let yeni = 0;
  ks.forEach(c => { const x = S.kart[c.id]; if (!x) yeni++; else say[x.k]++; });
  const par = [['var(--kirmizi)', say[1], 'zor'], ['var(--turuncu)', say[2], 'orta'], ['var(--sari)', say[3], 'iyi'], ['var(--yesil)', say[4], 'ezber']];
  return `<div class="depo">${par.map(p => p[1] ? `<i style="width:${100 * p[1] / ks.length}%;background:${p[0]}"></i>` : '').join('')}</div>
    <div class="depo-lejant">${par.map(p => `<span style="--c:${p[0]}">${p[2]} ${p[1]}</span>`).join('')}<span style="--c:#d6d3cc">görülmedi ${yeni}</span></div>`;
}
function kartlarCiz() {
  const secim = (oturum && oturum.ders) || secilenDeste;
  const sec = ''; // başka derslerin destesine geçiş yok (Yusuf 2026-12-16)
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
      <button class="btn ikinci" data-act="git" data-g="${secim !== 'hepsi' ? secim : 'yol'}">${secim !== 'hepsi' ? '← ' + esc(kisaAd(secim)) : 'Yolum’a dön'}</button></div>`;
  } else {
    const kd = kartDurumu(secim);
    govde = `<div class="kart-giris"><div><h2>Deste</h2><p class="soluk"><b style="color:var(--turuncu)">${kd.vadeli}</b> tekrar · <b style="color:var(--mavi)">${kd.yeni}</b> görmediğin · destede ${kd.toplam} kart</p></div>
        <div class="sag-btn"><button class="btn" data-act="kartbasla" data-d="${secim}">Başla</button><button class="btn ikinci" data-act="hepsi" data-d="${secim}">Bütün deste bir tur</button></div></div>
      <div class="depolar">${SOZEL.filter(id => secim === 'hepsi' || id === secim).map(id => `<div class="depo-sat" style="--renk:${renk(id)}"><div class="depo-ad">${dersEmoji(id)} ${esc(kisaAd(id))}<span class="soluk"> · sınav ${kisaTarih(S.ayar.sinav[id])} · ${D.deste[id].kartlar.length} kart</span></div>${depoCubugu(id)}</div>`).join('')}</div>`;
  }
  return `<section class="ders-bas"><div><h1>🃏 ${secim !== 'hepsi' ? esc(kisaAd(secim)) + ' kartları' : 'Kartlar'}</h1></div></section>` + sec + govde;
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
// Video sonrası mini test: konunun MEB havuzundan 5 soru. Her MEB testi (1.TEST-A, 1.TEST-B…) konuyu baştan
// sona tarar; soru, kendi testindeki yeri videonun konudaki yerine en yakın olanlardan seçilir.
// Önce hiç çözülmemiş, sonra yanlış yapılmış sorular; konu testinin soruları mümkünse ayrılmaz (taze kalsın).
function videoSorulari(id) {
  const k = D.konu[D.gk[id]];
  // Hocanın PDF'i (Yusuf 2026-12-21): sorular videonun içeriğine göre elle eşleştirildi (q.v = video kimlikleri)
  const esli = k.sorular.filter(q => q.v && q.v.includes(id));
  if (esli.length || SADECE_HOCA[k.ders]) return esli; // hepsi: listeden kendisi seçer (Yusuf 2026-12-26)
  const ana = konuAna(k);
  const sira = Math.max(0, ana.indexOf(id)); const n = Math.max(1, ana.length);
  const hedef = D.gh[id].ek ? 0.5 : (sira + 0.5) / n;
  const testAdi = q => (q.k || '').split(',')[0];
  const grup = {}; k.sorular.forEach(q => (grup[testAdi(q)] = grup[testAdi(q)] || []).push(q));
  const yer = q => { const g = grup[testAdi(q)]; return (g.indexOf(q) + 0.5) / g.length; };
  const testte = new Set(konuTesti(k).map(q => q.id));
  const puan = q => (S.soru[q.id] === undefined ? 0 : S.soru[q.id] === false ? 10 : 20) + (testte.has(q.id) ? 3 : 0) + Math.abs(yer(q) - hedef) + Math.random() * 0.05;
  return k.sorular.map((q, i) => ({ q, i, p: puan(q) })).sort((a, b) => a.p - b.p).slice(0, VIDEO_SORU).sort((a, b) => a.i - b.i).map(x => x.q);
}
// Videonun soruları (Yusuf 2026-12-26): "Sorular" → numaralı liste; yeşil doğru, kırmızı yanlış; istediğini seçer, sorudan çıkınca listeye döner
function videoTestAc(id) {
  const k = D.konu[D.gk[id]]; if (!soruluVideo(id)) return;
  test = { tur: 'video', liste: true, ders: k.ders, konu: k.id, video: id, baslik: D.gh[id].b, sorular: videoSorulari(id), i: 0, secim: null, dogru: 0, yanlis: [] };
  testCiz();
}
const soruSay = l => ({ d: l.filter(q => S.soru[q.id] === true).length, y: l.filter(q => S.soru[q.id] === false).length });
function videoSoruAc(n) { if (!test || !test.liste || !test.sorular[n]) return; test.liste = false; test.i = n; test.secim = null; test.cizim = {}; testCiz(); }
function videoListeCiz(kat) {
  const l = test.sorular, { d, y } = soruSay(l), kalan = l.length - d - y, sira = l.findIndex(q => S.soru[q.id] === undefined);
  const gruplar = [...new Set(l.map(q => q.kb || ''))];
  const tus = q => { const x = S.soru[q.id], n = l.indexOf(q); return `<button class="hoca-no ${x === true ? 'dogru' : x === false ? 'yanlis' : ''}" data-act="videosoru" data-n="${n}" aria-label="${n + 1}. soru${x === true ? ', doğru' : x === false ? ', yanlış' : ''}">${n + 1}</button>`; };
  kat.innerHTML = `<div class="test" style="--renk:${renk(test.ders)}"><div class="test-ust"><b>${esc(test.baslik)}</b><button class="kapat" data-act="testkapat" aria-label="Kapat">✕</button></div>
    <p class="liste-ozet"><span class="d">✓ ${d} doğru</span><span class="y">✕ ${y} yanlış</span><span>${kalan} kaldı</span></p>
    ${gruplar.map(g => `${g ? `<h4 class="liste-bas">${esc(g)}</h4>` : ''}<div class="hoca-izgara">${l.filter(q => (q.kb || '') === g).map(tus).join('')}</div>`).join('')}
    <div class="sag-tuslar liste-alt">${sira >= 0 ? `<button class="btn" data-act="videosoru" data-n="${sira}">${d + y ? 'Sıradaki' : 'Başla'} · ${sira + 1}. soru →</button>` : '<span class="soluk">Hepsini çözdün 🎉 Kırmızıya dokun, yeniden çöz.</span>'}</div></div>`;
}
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
// 📋 Hocanın soruları: matematik ve fizik sayfasında konu konu, videoların önünde (Yusuf 2026-12-24)
const hocaSorulari = dersId => { const g = new Set(); return D.konular.filter(k => k.ders === dersId).flatMap(k => k.sorular).filter(q => q.no && !g.has(q.no) && g.add(q.no)).sort((a, b) => a.no - b.no); };
function hocaKonular(dersId) {
  const hepsi = hocaSorulari(dersId), var_ = new Set(hepsi);
  const tus = q => { const d = S.soru[q.id]; return `<button class="hoca-no ${q.az ? 'az-soru ' : ''}${d === true ? 'dogru' : d === false ? 'yanlis' : ''}" data-act="hocasoru" data-d="${dersId}" data-n="${q.no}" aria-label="${q.no}. soru${q.yildiz ? ', hoca sorabilir' : ''}${q.az ? ', sayılmaz' : ''}${d === true ? ', doğru' : d === false ? ', yanlış' : ''}">${q.no}${q.yildiz ? '<i>⭐</i>' : ''}${benzerNokta(q)}</button>`; };
  return D.konular.filter(k => k.ders === dersId).map(k => { const l = k.sorular.filter(q => var_.has(q)).sort((a, b) => a.no - b.no), v = k.gorevler; if (!l.length && !v.length) return '';
    const sv = k.sinav || {}, yazi = sv.yazi || (sv.n ? `Sınavda ${sv.n} soru` : ''), acik = !!videoAcik[k.id]; // başlık altında açıklama yok, sadece soru sayısı (Yusuf 2026-12-26)
    const pdf = k.pdf && l.length ? `<button data-act="konupdf" data-k="${k.id}" data-t="not">📌 Önemli notlar</button><button data-act="konupdf" data-k="${k.id}" data-t="soru">🖨️ ${l.filter(q => !q.az).length * (1 + BENZER_SAYI)} soruyu yazdır</button>` : '';
    const vid = v.length ? `<button class="video-tus" data-act="videoac" data-k="${k.id}" aria-expanded="${acik}">🎬 Videolar ${acik ? '▴' : '▾'}</button>` : '';
    return `<div class="konu hoca" style="--renk:${renk(dersId)}"><div class="hoca-bas"><h3>${esc(k.ad)}</h3>${yazi ? `<b class="hoca-sinav">${sv.yazi ? '⭐' : '📝'} ${esc(yazi)}</b>` : ''}</div>${pdf || vid ? `<div class="hoca-pdf">${pdf}${vid}</div>` : ''}${vid && acik ? `<div class="konu-video">${v.map(x => gorevSatiri(x)).join('')}</div>` : ''}${l.length ? `<div class="hoca-izgara">${l.map(tus).join('')}</div>` : ''}</div>`; }).join('');
}
// Konu PDF'i (Yusuf 2026-12-23): tek dokunuş → bilgisayarda yazdırma penceresi (oradan PDF de kaydedilir), telefonda paylaş ekranı (Yazdır / Dosyalar'a Kaydet)
const DOKUNMATIK = () => matchMedia('(pointer:coarse)').matches;
function pdfKapat() { const d = document.querySelector('.pdf-kat'); if (!d) return false; if (d.dataset.u) { const u = d.dataset.u; setTimeout(() => URL.revokeObjectURL(u), 60000); } d.remove(); return true; }
function konuPdf(id, tur) {
  const k = D.konu[id]; if (!k || !k.pdf || !k.pdf[tur]) return; pdfKapat();
  const ad = `${k.ad} - ${tur === 'not' ? 'önemli notlar' : 'sorular'}.pdf`;
  const d = document.createElement('div'); d.className = 'pdf-kat'; d.style.setProperty('--renk', renk(k.ders)); d.innerHTML = `<div class="pdf-kutu" role="dialog" aria-label="${esc(ad)}"><button class="kapat" data-act="pdfkapat" aria-label="Kapat">✕</button><b>${tur === 'not' ? '📌 Önemli notlar' : '🖨️ Sorular'}</b><p>${esc(k.ad)}</p><span class="soluk">PDF hazırlanıyor…</span></div>`; document.body.appendChild(d);
  soruBayt(k.pdf[tur], 60000).then(b => crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(b, 0, 12) }, KEY, new Uint8Array(b, 12))).then(b => {
    if (!d.isConnected) return;
    const dosya = new File([b], ad, { type: 'application/pdf' }), u = d.dataset.u = URL.createObjectURL(dosya);
    const paylas = DOKUNMATIK() && navigator.canShare && navigator.canShare({ files: [dosya] });
    d.querySelector('span').outerHTML = `<div class="sag-tuslar"><button class="btn" data-act="pdfyazdir">${paylas ? '📤 Yazdır ya da kaydet' : '🖨️ Yazdır'}</button><a class="btn ikinci" href="${u}" download="${esc(ad)}">⬇️ PDF indir</a></div>`;
    d.yazdir = () => {
      if (paylas) return navigator.share({ files: [dosya] }).catch(() => {}); // vazgeçilirse tuşlar ekranda kalır
      let f = d.querySelector('iframe'); if (f) { f.contentWindow.focus(); f.contentWindow.print(); return; }
      f = document.createElement('iframe'); f.title = ad; f.onload = () => setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { bildir('Yazdırma açılamadı, “PDF indir”e bas'); } }, 300); f.src = u; d.appendChild(f);
    };
    d.yazdir();
  }).catch(() => { const y = d.querySelector('span'); if (y) y.textContent = 'PDF açılamadı (internet?).'; });
}
function hocaAc(dersId, no) {
  const sorular = hocaSorulari(dersId).filter(q => !q.az || q.no === no); const i = sorular.findIndex(q => q.no === no); if (i < 0) return;
  test = { tur: 'hoca', ders: dersId, baslik: 'Hocanın soruları', sorular, i, secim: null, dogru: 0, yanlis: [] }; testCiz();
}
// 🔁 Benzer sorular (Yusuf 2026-12-23): hocanın her sorusunun 3 benzeri. q.benzer = [{id,img,c,coz}]; olmayanlar boş ("hazırlanıyor") görünür
const BENZER_SAYI = 3;
const benzerler = q => Array.from({ length: BENZER_SAYI }, (_, i) => ((q.benzer || [])[i] && { et: 'benzer', ...q.benzer[i] }) || { id: `${q.id}-b${i + 1}`, bos: true });
const benzerTus = q => { if (!q.no) return ''; const c = benzerler(q).filter(b => S.soru[b.id] !== undefined).length;
  return `<button class="btn ikinci benzer-tus" data-act="benzer">🔁 ${BENZER_SAYI} benzerini çöz${c ? ` · ${c}/${BENZER_SAYI}` : ''}</button>`; };
// listede sorunun altındaki 3 nokta: yeşil doğru, kırmızı yanlış, boş çözülmedi
const benzerNokta = q => `<span class="benzer-nokta">${benzerler(q).map(b => `<u class="${S.soru[b.id] === true ? 'd' : S.soru[b.id] === false ? 'y' : ''}"></u>`).join('')}</span>`;
const cozumTus = q => q.coz ? '<button class="btn ikinci" data-act="cozum">▶ Çözümü izle</button>' : q.y ? '<button class="btn ikinci" data-act="cozum">📖 Çözümü gör</button>' : '';
function benzerListe() { if (!test || test.tur === 'benzer' || !(test.sorular[test.i] || {}).no) return; test.benzerAcik = true; testCiz(); }
function benzerAc(i) {
  if (!test || !test.benzerAcik) return; const q = test.sorular[test.i];
  test = { tur: 'benzer', ders: test.ders, ust: test, baslik: `${q.no}. sorunun benzerleri`, sorular: benzerler(q), i, secim: null, dogru: 0, yanlis: [] }; testCiz();
}
function benzerCiz(kat) {
  const q = test.sorular[test.i];
  kat.innerHTML = `<div class="test" style="--renk:${renk(test.ders)}"><div class="test-ust"><b>🔁 ${q.no}. sorunun benzerleri</b><button class="kapat" data-act="testkapat" aria-label="Soruya dön">✕</button></div>
    <div class="benzer-liste">${benzerler(q).map((b, i) => { const d = S.soru[b.id];
      return `<button class="benzer ${d === true ? 'dogru' : d === false ? 'yanlis' : ''}" data-act="benzerac" data-n="${i}"><b>${i + 1}</b><span>Benzer soru ${i + 1}</span><small>${b.bos ? 'Yakında' : d === true ? '✓ Doğru' : d === false ? '✕ Yanlış' : 'Çöz →'}</small></button>`; }).join('')}</div>
    <div class="sag-tuslar"><button class="btn ileri" data-act="testkapat">← Soruya dön</button></div></div>`;
}
function benzerBosCiz(kat) {
  const son = test.i + 1 >= test.sorular.length;
  kat.innerHTML = `<div class="test" style="--renk:${renk(test.ders)}"><div class="test-ust"><b>${esc(test.baslik)}</b><span class="soluk">${test.i + 1} / ${test.sorular.length}</span><button class="kapat" data-act="testkapat" aria-label="Kapat">✕</button></div>
    <div class="benzer-bos"><span>🛠️</span><b>Benzer soru ${test.i + 1}</b><p class="soluk">Bu soru hazırlanıyor. Soru ve çözümü burada olacak.</p></div>
    <div class="sag-tuslar"><button class="btn ileri" data-act="ileri">${son ? 'Listeye dön →' : 'Sonraki benzer →'}</button></div></div>`;
}
const ETIKET = { benzer: '🔁 Benzer soru', video: '🎬 Videodan', kazanim: '📘 Kazanımdan', yusuf: '👤 Yusuf verdi', temel: '🧱 Temel soru' }; // sorunun kaynağı (Yusuf 2026-12-22)
function testCiz() {
  const kat = document.getElementById('katman');
  if (!test) { kat.classList.remove('acik'); kat.innerHTML = ''; document.body.classList.remove('kilitli'); return; }
  document.body.classList.add('kilitli'); kat.classList.add('acik');
  if (test.liste) return videoListeCiz(kat);
  if (test.benzerAcik) return benzerCiz(kat);
  if (test.i < test.sorular.length && test.sorular[test.i].bos) return benzerBosCiz(kat);
  const n = test.sorular.length;
  if (test.i >= n) {
    const oran = Math.round(100 * test.dogru / n);
    kat.innerHTML = `<div class="test" style="--renk:${renk(test.ders)}"><div class="test-ust"><b>${esc(test.baslik)}</b><button class="kapat" data-act="testkapat" aria-label="Kapat">✕</button></div>
      <div class="test-son"><div class="buyuk-sayi">${test.dogru}<span>/${n}</span></div>
        <p>${oran >= 80 ? '🎉 Harika! Bu konu sende.' : oran >= 50 ? '👍 İyi gidiyor. Yanlışlarının videosunu bir daha izle.' : '💪 Bu konuya bir tur daha lazım. Videoyu 1x hızda tekrar izle.'}</p>
        ${test.yanlis.length ? `<p class="soluk">Yanlış: ${test.yanlis.map(i => `${i + 1}. soru`).join(', ')}</p>` : ''}
        <div class="sag-tuslar">${test.tur === 'video' && konuBitti(D.konu[test.konu]) && !S.test[test.konu] ? `<button class="btn ikinci" data-act="testkapat">Kapat</button><button class="btn" data-act="test" data-k="${test.konu}">Konu testine geç · ${konuTesti(D.konu[test.konu]).length} soru</button>` : '<button class="btn" data-act="testkapat">Kapat</button>'}</div></div></div>`;
    return;
  }
  const q = test.sorular[test.i]; const sik = HARF.slice(0, q.s || 5).split('');
  const secildi = test.secim !== null;
  kat.innerHTML = `<div class="test" style="--renk:${renk(test.ders)}">
    <div class="test-ust"><b>${esc(test.baslik)}</b><div class="kalem-arac">${kalemArac()}</div><span class="soluk">${test.i + 1} / ${n}${test.tur === 'video' ? '' : ` · ✓ ${test.dogru}`}</span><button class="kapat" data-act="testkapat" aria-label="Kapat">✕</button></div>
    <div class="cubuk"><i style="width:${100 * test.i / n}%"></i></div>
    <div class="soru-alan"><div class="soru-sol">${ETIKET[q.et] ? `<span class="soru-etiket ${q.et}">${ETIKET[q.et]}</span>` : ''}${q.kb ? `<span class="soru-etiket konu-et">${esc(q.kb)}</span>` : ''}${q.yildiz ? '<span class="soru-etiket yildiz">⭐ Hoca sorabilir</span>' : ''}<div class="soru-resim" id="soruResim"><span class="soluk">Soru yükleniyor…</span></div>${q.k ? `<p class="kaynak">${esc(q.k)}</p>` : ''}<canvas class="cizim"></canvas></div>
      <div class="siklar">${sik.map((h, i) => {
        let c = '';
        if (secildi) { if (h === q.c) c = 'dogru'; else if (h === test.secim) c = 'yanlis'; else c = 'pasif'; }
        return `<button class="sik ${c}" data-act="sik" data-h="${h}" ${secildi ? 'disabled' : ''}>${h}<small>${i + 1}</small></button>`;
      }).join('')}
        ${secildi ? `<p class="sonuc ${test.secim === q.c ? 'iyi' : 'kotu'}">${test.secim === q.c ? '✓ Doğru' : `✕ Doğru cevap ${q.c}`}</p>
        ${cozumTus(q)}${benzerTus(q)}<button class="btn ileri" data-act="ileri">${test.i + 1 < n ? 'Sonraki soru →' : test.tur === 'hoca' || test.tur === 'benzer' || test.tur === 'video' ? 'Listeye dön →' : 'Sonucu gör →'}</button>` : `${cozumTus(q)}${S.soru[q.id] !== undefined ? benzerTus(q) : ''}`}${test.tur === 'video' && !(secildi && test.i + 1 >= n) ? '<button class="btn ikinci" data-act="testkapat">☰ Soru listesi</button>' : ''}</div></div></div>`;
  cizimKur();
  if (q.h) { const r = document.getElementById('soruResim'); r.className = 'bs'; r.innerHTML = q.h; return; } // benzer soru: resim değil yazı
  soruResmi(q).then(u => { const r = document.getElementById('soruResim'); if (r && test && test.sorular[test.i] === q) r.innerHTML = u ? `<img src="${u}" alt="Soru ${test.i + 1}">` : '<span class="soluk">Bu sorunun resmi yok.</span>'; })
    .catch(() => { const r = document.getElementById('soruResim'); if (r) r.innerHTML = '<span class="soluk">Soru resmi açılamadı (internet?).</span>'; });
}
/* ---------- Soru üstüne kalem (Yusuf 2026-12-21): ✏️ aç/kapat, 4 renk, 🧽 silgi (parça siler), 🗑️ hepsini sil; çizim o soruya ait, şık seçince kaybolmaz ---------- */
const KALEM = { acik: false, renk: '#1F1D1A', mod: 'kalem' };
const KALEM_RENK = [['#1F1D1A', 'Siyah'], ['#2563EB', 'Mavi'], ['#DC2626', 'Kırmızı'], ['#16A34A', 'Yeşil']];
const SILGI_KALINLIK = 22;
const kalemArac = () => `<button class="kalem-tus${KALEM.acik && KALEM.mod === 'kalem' ? ' acik' : ''}" data-act="kalem" aria-label="Kalem" title="Kalem">✏️</button>${KALEM.acik
  ? KALEM_RENK.map(([r, ad]) => `<button class="kalem-renk${KALEM.mod === 'kalem' && KALEM.renk === r ? ' secili' : ''}" data-act="kalemrenk" data-r="${r}" style="--r:${r}" aria-label="${ad}" title="${ad}"></button>`).join('')
    + `<button class="kalem-tus${KALEM.mod === 'silgi' ? ' acik' : ''}" data-act="silgi" aria-label="Silgi" title="Silgi: üstünden geçtiğin yeri siler">🧽</button>`
    + '<button class="kalem-tus" data-act="kalemsil" aria-label="Hepsini sil" title="Hepsini sil">🗑️</button>' : ''}`;
function cizimKur() {
  const cv = document.querySelector('.test canvas.cizim'); if (!cv || !test) return;
  const sayfa = cv.parentElement; test.cizim = test.cizim || {};
  const izler = test.cizim[test.i] = test.cizim[test.i] || [];
  const ctx = cv.getContext('2d');
  const kalem = iz => { const sil = iz.r === 'sil'; ctx.globalCompositeOperation = sil ? 'destination-out' : 'source-over';
    ctx.strokeStyle = sil ? '#000' : iz.r; ctx.lineWidth = sil ? SILGI_KALINLIK : 2.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; };
  const boya = () => {
    const r = sayfa.getBoundingClientRect(); const o = window.devicePixelRatio || 1;
    cv.width = Math.round(r.width * o); cv.height = Math.round(r.height * o); ctx.setTransform(o, 0, 0, o, 0, 0);
    for (const iz of izler) { kalem(iz); ctx.beginPath(); iz.p.forEach(([x, y], k) => k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); if (iz.p.length === 1) ctx.lineTo(iz.p[0][0] + .1, iz.p[0][1]); ctx.stroke(); }
  };
  cv._boya = boya; cv._izler = izler;
  new ResizeObserver(boya).observe(sayfa); boya();
  kalemImleci(cv);
  let iz = null;
  const nokta = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointerdown', e => { if (!KALEM.acik) return; e.preventDefault(); cv.setPointerCapture(e.pointerId);
    iz = { r: KALEM.mod === 'silgi' ? 'sil' : KALEM.renk, p: [nokta(e)] }; izler.push(iz); kalem(iz); ctx.beginPath(); ctx.moveTo(...iz.p[0]); ctx.lineTo(iz.p[0][0] + .1, iz.p[0][1]); ctx.stroke(); });
  cv.addEventListener('pointermove', e => { if (!iz) return; e.preventDefault(); const a = iz.p[iz.p.length - 1], b = nokta(e); iz.p.push(b);
    kalem(iz); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); });
  const bitir = () => { iz = null; }; cv.addEventListener('pointerup', bitir); cv.addEventListener('pointercancel', bitir);
}
function kalemImleci(cv) {
  cv.classList.toggle('acik', KALEM.acik); cv.classList.toggle('silgi', KALEM.acik && KALEM.mod === 'silgi');
}
function kalemTus(act, r) {
  if (act === 'kalem') { if (KALEM.acik && KALEM.mod === 'kalem') KALEM.acik = false; else { KALEM.acik = true; KALEM.mod = 'kalem'; } }
  else if (act === 'kalemrenk') { KALEM.renk = r; KALEM.acik = true; KALEM.mod = 'kalem'; }
  else if (act === 'silgi') { KALEM.acik = true; KALEM.mod = KALEM.mod === 'silgi' ? 'kalem' : 'silgi'; }
  const cv = document.querySelector('.test canvas.cizim');
  if (act === 'kalemsil' && cv) { cv._izler.length = 0; cv._boya(); }
  const a = document.querySelector('.test .kalem-arac'); if (a) a.innerHTML = kalemArac();
  if (cv) kalemImleci(cv);
}
function sikSec(h) {
  if (!test || test.liste || test.secim !== null || test.i >= test.sorular.length) return;
  const q = test.sorular[test.i]; if (test.benzerAcik || q.bos) return; test.secim = h;
  const ok = h === q.c; S.soru[q.id] = ok;
  if (ok) test.dogru++; else test.yanlis.push(test.i);
  if (test.tur === 'video') { // hepsi çözülünce "Sorular" kendiliğinden tiklenir
    const { d, y } = soruSay(test.sorular), v = S.video[test.video], t = test.sorular.length;
    if (d + y === t) { S.video[test.video] = { d, t, gun: bugun() }; if (!v) bildir('✅ Bu videonun bütün sorularını çözdün!'); }
  }
  aktifYap(); kaydet(); testCiz();
}
function ileri() {
  if (!test || test.liste || test.benzerAcik || test.i >= test.sorular.length || (test.secim === null && !test.sorular[test.i].bos)) return;
  test.i++; test.secim = null;
  if ((test.tur === 'hoca' || test.tur === 'benzer' || test.tur === 'video') && test.i >= test.sorular.length) return testKapat();
  if (test.i >= test.sorular.length) {
    const g = bugun();
    if (test.tur === 'konu') S.test[test.konu] = { d: test.dogru, t: test.sorular.length, gun: g };
    else if (test.tur === 'deneme') (S.deneme[test.ders] = S.deneme[test.ders] || []).push({ gun: g, konular: test.konular, d: test.dogru, t: test.sorular.length });
    kaydet(); ciz();
  }
  testCiz();
}
function testKapat() {
  if (test && test.tur === 'benzer') { test = test.ust; return testCiz(); } // benzer soru → benzer listesi
  if (test && test.benzerAcik) { test.benzerAcik = false; return testCiz(); } // benzer listesi → soru
  if (test && test.tur === 'video' && !test.liste) { test.liste = true; test.secim = null; return testCiz(); } // videonun sorusu → soru listesi
  test = null; testCiz(); ciz(); } // hocanın sorusundan çıkınca ders sayfasındaki listeye dönülür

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
  kaydet(); ciz();
  const k = D.konu[D.gk[id]];
  if (soruluVideo(id)) { bildir(`✅ Aferin! Şimdi ${videoSorulari(id).length} soru.`); setTimeout(() => videoTestAc(id), 500); }
  else bildir('Aferin! ✅');
  const dn = denemeDurumu(g.ders); if (dn && dn.hazir && !g.ek) setTimeout(() => bildir(`🧪 ${dersAdi(g.ders)} ara denemesi hazır!`), 2600);
}

/* ---------- Ayarlar ---------- */
function ayarlarCiz() { // sadece sınav tarihleri (Yusuf 2026-12-17)
  const tum = [...SAYISAL(), ...SOZEL, 'ing'];
  return `<section class="ders-bas"><div><h1>⚙︎ Ayarlar</h1></div></section>
  <div class="ayar">
    <h3>Sınav tarihleri</h3>
    <div class="grup">${tum.map(id => `<label class="sat"><span>${sinavEmoji(id)} ${esc(sinavAdi(id))}</span><input class="alan" type="date" data-sinav="${id}" value="${sinavTarihi(id)}"></label>`).join('')}</div></div>`;
}

/* ---------- ana çizim ---------- */
function ciz() {
  ustCiz();
  let h;
  if (gorunum === 'yol') h = yolCiz();
  else if (gorunum === 'kartlar') h = kartlarCiz();
  else if (gorunum === 'ayarlar') h = ayarlarCiz();
  else if (D.ders[gorunum]) h = sayisalCiz(gorunum);
  else if (D.sozel[gorunum]) h = sozelCiz(gorunum);
  else { gorunum = 'yol'; h = yolCiz(); }
  if (gorunum === 'kartlar' && secilenDeste !== 'hepsi') h = `<button class="geri" data-act="git" data-g="${secilenDeste}">← ${esc(kisaAd(secilenDeste))}</button>` + h;
  else if (gorunum !== 'yol') h = '<button class="geri" data-act="git" data-g="yol">← Yolum</button>' + h; // sol panel yok (Yusuf 2026-12-16): ana ekrana dönüş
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
  else if (act === 'anlatim') anlatimAc(b.dataset.id);
  else if (act === 'videosoru') videoSoruAc(+b.dataset.n);
  else if (act === 'vtest') videoTestAc(b.dataset.id);
  else if (act === 'sorutik') { const id = b.dataset.id;
    if (S.video[id]) { if (S.video[id].t && !confirm('Soruların sonucu silinsin mi?')) return; delete S.video[id]; }
    else S.video[id] = { d: 0, t: 0, gun: bugun(), elle: true };
    kaydet(); ciz(); }
  else if (act === 'deneme') denemeAc(b.dataset.d);
  else if (act === 'videoac') { videoAcik[b.dataset.k] = !videoAcik[b.dataset.k]; ciz(); }
  else if (act === 'hocasoru') hocaAc(b.dataset.d, +b.dataset.n);
  else if (act === 'konupdf') konuPdf(b.dataset.k, b.dataset.t);
  else if (act === 'pdfyazdir') b.closest('.pdf-kat').yazdir();
  else if (act === 'pdfkapat') pdfKapat();
  else if (act === 'hiz') b.closest('.cozum').hizKur(+b.dataset.h);
  else if (act === 'sik') sikSec(b.dataset.h);
  else if (act === 'kalem' || act === 'kalemrenk' || act === 'silgi' || act === 'kalemsil') kalemTus(act, b.dataset.r);
  else if (act === 'benzer') benzerListe();
  else if (act === 'benzerac') benzerAc(+b.dataset.n);
  else if (act === 'ileri') ileri();
  else if (act === 'cozum') cozumAc();
  else if (act === 'cozumkapat') cozumKapat();
  else if (act === 'testkapat') testKapat();
  else if (act === 'kartsifirla') kartSifirla(b.dataset.d);
  else if (act === 'kartbasla') oturumBaslat(b.dataset.d || 'hepsi', false);
  else if (act === 'pdf') ozetPdf(b.dataset.d);
  else if (act === 'dinle') sesTus(b.dataset.d, +b.dataset.b);
  else if (act === 'sesdur') sesDur();
  else if (act === 'hepsi') oturumBaslat(b.dataset.d || 'hepsi', true);
  else if (act === 'deste') { secilenDeste = b.dataset.d; oturum = null; ciz(); }
  else if (act === 'goster') cevir();
  else if (act === 'cevap') kartCevap(b.dataset.v === '1');
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.sinav) { if (t.value) { S.ayar.sinav[t.dataset.sinav] = t.value; kaydet(); ciz(); bildir('Sınav tarihi kaydedildi'); } }
  else if (t.dataset.act === 'yedekyukle' && t.files[0]) {
    const r = new FileReader();
    r.onload = () => { try { const v = JSON.parse(r.result); if (!v || typeof v !== 'object' || !v.ayar) throw 0;
      delete v.esit; localStorage.setItem(YEREL, JSON.stringify(v)); S = durumYukle(); kaydet(); ciz(); bildir('Yedek yüklendi ✓'); } catch (x) { bildir('Bu dosya Yolum yedeği değil'); } };
    r.readAsText(t.files[0]);
  }
});
// Çözüm videosunda sağ/sol ok = YouTube gibi 5 sn (Yusuf 2026-12-26); tarayıcının kendi sarması çalışmasın diye önce biz yakalarız
const SAR = 5;
document.addEventListener('keydown', e => {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.metaKey || e.ctrlKey || e.altKey) return;
  const v = document.querySelector('.cozum video'); if (!v) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (v.duration) v.currentTime = Math.min(v.duration, Math.max(0, v.currentTime + (e.key === 'ArrowRight' ? SAR : -SAR)));
}, true);
document.addEventListener('keydown', e => {
  if (!D || e.target.tagName === 'INPUT') return;
  if (document.querySelector('.pdf-kat')) { if (e.key === 'Escape') pdfKapat(); return; }
  if (!test && document.querySelector('.cozum')) { if (e.key === 'Escape') cozumKapat(); return; }
  if (test) {
    if (document.querySelector('.cozum')) { if (e.key === 'Escape') cozumKapat(); return; }
    if (e.key === 'Escape') testKapat();
    else if (test.secim === null && !(test.sorular[test.i] || {}).bos) {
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
/* ---------- yedek (Yusuf 2026-12-17) ----------
   Yedeği Mac her gece 03:00'te kendisi alır (~/.claude/yolum-yedek/yedek.py → ~/Projects/yolum-yedek/).
   Sitede tuş yok; ilerleme boşken ana ekranda sadece "Yedekten geri yükle" görünür. */
const bosMu = () => !Object.keys(S.bitti).length && !Object.keys(S.video).length && !Object.keys(S.kart).length && !Object.keys(S.test).length;

let sonGunKayit = null;
setInterval(() => { if (!D || test) return; if (bugun() !== sonGunKayit) { sonGunKayit = bugun(); ciz(); } }, 60000);

function ac(veri) {
  D = veri; sonGunKayit = bugun();
  document.getElementById('kilit').classList.add('gizli');
  document.getElementById('uygulama').classList.remove('gizli');
  ciz(); esitle(true);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  setTimeout(() => sorulariOnbellegeAl().catch(() => {}), 3000);
}
(async function bas() {
  S = durumYukle();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  const v = await kayitliAnahtarlaAc().catch(() => null);
  if (v) return ac(v);
  const el = id => document.getElementById(id);
  const form = el('kilitForm'), hata = el('kilitHata'), eposta = el('eposta'), sifre = el('sifre'), tekrar = el('sifre2');
  const davet = (location.hash.match(/davet=([\w-]+)/) || [])[1] || '';
  let mod = 'sifre';
  function modKur(m) { // sifre: Yusuf · giris: e-posta + şifre · kayit: davetle yeni hesap
    mod = m; const ep = m !== 'sifre', yeni = m === 'kayit';
    el('kilitYazi').textContent = yeni ? 'Hesabını oluştur.' : ep ? 'E-postan ve şifrenle gir.' : 'Devam etmek için şifreni gir.';
    el('epostaSat').hidden = !ep; eposta.type = ep ? 'email' : 'text'; eposta.required = ep; eposta.value = ep ? '' : 'yazili-duvari';
    (yeni ? el('sifre2Sat') : sifre.parentNode).append(form.querySelector('[type=submit]')); // ok tuşu hep son satırda
    el('sifre2Sat').hidden = !yeni; tekrar.required = yeni; tekrar.value = '';
    sifre.placeholder = yeni ? 'Şifre (en az 8 karakter)' : 'Şifre';
    sifre.autocomplete = yeni ? 'new-password' : 'current-password';
    el('kilitGec').textContent = m === 'sifre' ? 'E-posta ile gir' : yeni ? 'Hesabım var, giriş yap' : davet ? 'Hesap oluştur' : 'Sadece şifreyle gir';
    hata.textContent = '';
  }
  el('kilitGec').addEventListener('click', () => { modKur(mod === 'sifre' || mod === 'kayit' ? 'giris' : davet ? 'kayit' : 'sifre'); (mod === 'sifre' ? sifre : eposta).focus(); });
  const eskiTur = localStorage.getItem(MOD_KAYIT);
  modKur(kayitli(ANAHTAR_KAYIT) ? 'sifre' : eskiTur || (davet ? 'kayit' : 'sifre'));
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const m = mod, olmadi = t => { hata.textContent = t; form.classList.remove('salla'); void form.offsetWidth; form.classList.add('salla'); };
    if (m === 'kayit' && sifre.value.length < 8) { olmadi('Şifre en az 8 karakter olsun.'); return sifre.select(); }
    if (m === 'kayit' && sifre.value !== tekrar.value) { olmadi('İki şifre aynı değil.'); return tekrar.select(); }
    hata.textContent = 'Açılıyor…'; const tuslar = form.querySelectorAll('button'); tuslar.forEach(b => b.disabled = true);
    try {
      const hatirla = el('hatirla').checked;
      const v = m === 'sifre' ? await sifreyleAc(sifre.value, hatirla) : await epostaylaAc(eposta.value.trim().toLowerCase(), sifre.value, hatirla, m === 'kayit' ? davet : '');
      if (davet) history.replaceState(null, '', location.pathname);
      ac(v);
    } catch (x) {
      const ag = x instanceof TypeError || x.name === 'TimeoutError' || x.durum >= 500;
      olmadi(ag ? 'İnternet yok ya da dosya açılamadı.' : m === 'sifre' ? 'Şifre yanlış.'
        : m === 'giris' ? 'E-posta ya da şifre yanlış.'
        : x.durum === 409 ? 'Bu e-postanın hesabı var, giriş yap.' : x.durum === 401 || x.durum === 403 ? 'Bu davet kullanılmış. Hesabın varsa giriş yap.' : 'Hesap açılamadı, e-postanı kontrol et.');
      sifre.select();
    } finally { tuslar.forEach(b => b.disabled = false); }
  });
})();
