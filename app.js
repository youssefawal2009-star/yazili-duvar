/* Yazılı Duvarı — kendi kendine çalışan ders duvarı. Veriler tarayıcıda (localStorage) durur. */
'use strict';

const ANAHTAR = 'yazili-duvar-v1';
const SOZEL = ['edebiyat', 'din', 'inkilap', 'ingilizce'];
const ARALIK = [0, 1, 3, 7, 14];           // kart kutusu → kaç gün sonra tekrar
const TEKRAR_GUN = [1, 3, 7];              // bitirilen konu kaç gün sonra hatırlansın
const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

const VARSAYILAN = {
  sinav: { mat: '2027-01-04', fiz: '2027-01-04', kim: '2027-01-04', bio: '2027-01-04', edebiyat: '2027-01-04', din: '2027-01-04', inkilap: '2027-01-04', ingilizce: '2027-01-04' },
  kap: 200,          // hafta içi evde kaç dakika (4 tur × 50 dk)
  tatilKap: 300,     // tatil günü (hafta içi okul yoksa)
  tatiller: ['2027-01-01'],
  carpan: 1.2,       // video süresi × çarpan = gerçek iş süresi (1,25x izle + soru çöz)
  yeniKartMin: 8     // günde en az kaç yeni kart (her ders için)
};

let D = null;        // veri: {gorev: {...}, sozel: {id: {...}}}
let S = null;        // durum (state)
let sekme = 'bugun';
let oturum = null;   // kart oturumu
let ozetSecili = 'edebiyat';
let secilenDeste = 'hepsi';

/* ---------- tarih yardımcıları ---------- */
const pad = n => String(n).padStart(2, '0');
const anahtar = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const tarih = k => { const [y, m, g] = k.split('-').map(Number); return new Date(y, m - 1, g); };
const bugun = () => anahtar(new Date());
const gunEkle = (k, n) => { const d = tarih(k); d.setDate(d.getDate() + n); return anahtar(d); };
const haftaSonu = k => { const g = tarih(k).getDay(); return g === 0 || g === 6; };
const calismaGunu = k => !haftaSonu(k);
const gunFarki = (a, b) => Math.round((tarih(b) - tarih(a)) / 86400000);
function calismaGunuSay(bas, son) { // bas dahil, son hariç
  let n = 0; for (let k = bas; k < son; k = gunEkle(k, 1)) if (calismaGunu(k)) n++; return n;
}
function sonrakiCalismaGunu(k) { let x = gunEkle(k, 1); while (!calismaGunu(x)) x = gunEkle(x, 1); return x; }
const guzelTarih = k => { const d = tarih(k); return `${d.getDate()} ${AYLAR[d.getMonth()]} ${GUNLER[d.getDay()]}`; };
const kisaTarih = k => { const d = tarih(k); return `${d.getDate()} ${AYLAR[d.getMonth()]}`; };
const kapasite = k => S.ayar.tatiller.includes(k) ? S.ayar.tatilKap : S.ayar.kap;

/* ---------- durum ---------- */
function durumYukle() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(ANAHTAR)); } catch (e) { s = null; }
  s = s || {};
  s.ayar = Object.assign({}, VARSAYILAN, s.ayar || {});
  s.ayar.sinav = Object.assign({}, VARSAYILAN.sinav, (s.ayar && s.ayar.sinav) || {});
  s.bitti = s.bitti || {};       // görevId → bitirildiği gün
  s.plan = s.plan || {};         // gün → [görevId]
  s.ertele = s.ertele || {};     // görevId → en erken gün
  s.tekrar = s.tekrar || [];     // {g: görevId, gun, ok}
  s.kart = s.kart || {};         // kartId → {k: kutu, g: gün}
  s.kartGun = s.kartGun || {};   // gün → {yeni: {ders: n}, n}
  s.aktif = s.aktif || {};       // gün → true
  return s;
}
const kaydet = () => localStorage.setItem(ANAHTAR, JSON.stringify(S));
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function bildir(m) {
  const b = document.getElementById('bildirim'); b.textContent = m; b.classList.add('goster');
  clearTimeout(bildir.t); bildir.t = setTimeout(() => b.classList.remove('goster'), 2200);
}

/* ---------- veri: şifreli dosyayı aç ---------- */
// İçerik sunucuda şifreli durur (AES-GCM 256). Anahtar şifreden üretilir (PBKDF2-SHA256).
// Şifre yanlışsa kilit açılmaz; içerik GitHub'da okunamaz.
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
async function coz(anahtar, p) {
  const duz = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(p.iv) }, anahtar, b64(p.ct));
  return JSON.parse(new TextDecoder().decode(duz));
}
function veriHazirla(ham) {
  const gorev = ham.gorev; const sozel = {};
  SOZEL.forEach(id => { const x = ham[id]; x.kartlar.forEach((c, i) => c.id = `${x.id}-${i}`); sozel[x.id] = x; });
  const gh = {};
  gorev.dersler.forEach(d => d.gorevler.forEach(g => { g.ders = d.id; gh[g.id] = g; }));
  return { gorev, sozel, gh, ders: Object.fromEntries(gorev.dersler.map(d => [d.id, d])) };
}
async function kayitliAnahtarlaAc() {
  const k = localStorage.getItem(ANAHTAR_KAYIT) || sessionStorage.getItem(ANAHTAR_KAYIT);
  if (!k) return null;
  try {
    const anahtar = await crypto.subtle.importKey('raw', b64(k), 'AES-GCM', true, ['decrypt']);
    return veriHazirla(await coz(anahtar, await paketAl()));
  } catch (e) { localStorage.removeItem(ANAHTAR_KAYIT); sessionStorage.removeItem(ANAHTAR_KAYIT); return null; }
}
async function sifreyleAc(sifre, hatirla) {
  const p = await paketAl();
  const anahtar = await anahtarUret(sifre, p);
  const veri = veriHazirla(await coz(anahtar, p)); // yanlış şifrede burada hata fırlar
  const ham = b64yaz(await crypto.subtle.exportKey('raw', anahtar));
  (hatirla ? localStorage : sessionStorage).setItem(ANAHTAR_KAYIT, ham);
  return veri;
}
function kilitle() { localStorage.removeItem(ANAHTAR_KAYIT); sessionStorage.removeItem(ANAHTAR_KAYIT); location.reload(); }

const yt = g => `https://www.youtube.com/watch?v=${g.v}${g.t ? `&t=${g.t}s` : ''}`;
const is = g => Math.round(g.d * S.ayar.carpan);
const dersAdi = id => (D.ders[id] || D.sozel[id] || {}).ad || id;
const dersEmoji = id => (D.ders[id] || D.sozel[id] || {}).emoji || '';

/* ---------- planlayıcı ---------- */
function kuyruk(dersId, gun, haric) {
  const ders = D.ders[dersId];
  const uygun = g => !S.bitti[g.id] && !(haric && haric.has(g.id)) && !(S.ertele[g.id] && S.ertele[g.id] > gun);
  const ana = ders.gorevler.filter(g => !g.ek && uygun(g));
  const anaKalan = ders.gorevler.filter(g => !g.ek && !S.bitti[g.id]).length;
  if (ana.length) return ana;
  if (anaKalan > 0) return []; // ana görev var ama ertelenmiş
  return ders.gorevler.filter(g => g.ek && uygun(g));
}
function baski(dersId, gun, alinan) {
  const kalanGun = calismaGunuSay(gun, S.ayar.sinav[dersId]);
  if (kalanGun <= 0) return null;
  const kalan = D.ders[dersId].gorevler.filter(g => !g.ek && !S.bitti[g.id]).reduce((t, g) => t + is(g), 0);
  return { kalanGun, deger: (kalan - alinan) / kalanGun, kalan };
}
function planKur(gun, mevcut) {
  const secilen = mevcut ? [...mevcut] : [];
  const haric = new Set(Object.keys(S.bitti).concat(secilen));
  let kullanilan = secilen.reduce((t, id) => t + (S.bitti[id] ? 0 : is(D.gh[id])), 0);
  const alinan = {}; secilen.forEach(id => { const g = D.gh[id]; alinan[g.ders] = (alinan[g.ders] || 0) + is(g); });
  const kap = kapasite(gun);
  const engel = new Set();
  for (let tur = 0; tur < 40 && kullanilan < kap - 10; tur++) {
    let en = null;
    for (const d of D.gorev.dersler) {
      if (engel.has(d.id)) continue;
      const b = baski(d.id, gun, alinan[d.id] || 0); if (!b) continue;
      const q = kuyruk(d.id, gun, haric); if (!q.length) continue;
      const deger = q[0].ek ? -1 : b.deger;
      if (!en || deger > en.deger) en = { d: d.id, g: q[0], deger };
    }
    if (!en) break;
    if (kullanilan > 0 && kullanilan + is(en.g) > kap + 20) { engel.add(en.d); continue; }
    secilen.push(en.g.id); haric.add(en.g.id); kullanilan += is(en.g);
    alinan[en.d] = (alinan[en.d] || 0) + is(en.g);
  }
  return secilen;
}
function bugununPlani() {
  const g = bugun();
  if (!calismaGunu(g)) return [];
  if (!S.plan[g]) { S.plan[g] = planKur(g); kaydet(); }
  return S.plan[g];
}
function birGorevDaha() {
  const g = bugun(); const p = S.plan[g] || [];
  const haric = new Set(Object.keys(S.bitti).concat(p));
  let en = null;
  for (const d of D.gorev.dersler) {
    const b = baski(d.id, g, 0); if (!b) continue;
    const q = kuyruk(d.id, g, haric); if (!q.length) continue;
    const deger = q[0].ek ? -1 : b.deger;
    if (!en || deger > en.deger) en = { g: q[0], deger };
  }
  if (!en) return bildir('Eklenecek görev kalmadı 🎉');
  p.push(en.g.id); S.plan[g] = p; kaydet(); ciz(); bildir('Bir görev eklendi');
}

/* ---------- işaretleme ---------- */
function aktifYap() { S.aktif[bugun()] = true; }
function gorevDegistir(id) {
  const g = D.gh[id];
  if (S.bitti[id]) {
    delete S.bitti[id];
    S.tekrar = S.tekrar.filter(t => t.g !== id);
  } else {
    S.bitti[id] = bugun(); aktifYap();
    if (!g.prova) TEKRAR_GUN.forEach(n => S.tekrar.push({ g: id, gun: gunEkle(bugun(), n), ok: false }));
    bildir('Aferin! ✅ Tekrarları ben hatırlatacağım.');
  }
  kaydet(); ciz();
}
function yarinaAt(id) {
  const g = bugun();
  S.plan[g] = (S.plan[g] || []).filter(x => x !== id);
  S.ertele[id] = sonrakiCalismaGunu(g);
  kaydet(); ciz(); bildir('Yarına atıldı ↪️');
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

/* ---------- kartlar ---------- */
function tumKartlar(ders) {
  const ids = ders && ders !== 'hepsi' ? [ders] : SOZEL;
  return ids.flatMap(id => D.sozel[id].kartlar.map(c => Object.assign({ ders: id }, c)));
}
function yeniKota(ders) {
  const gorulmemis = D.sozel[ders].kartlar.filter(c => !S.kart[c.id]).length;
  const kalanGun = Math.max(1, calismaGunuSay(bugun(), S.ayar.sinav[ders]));
  const kota = Math.max(S.ayar.yeniKartMin, Math.ceil(gorulmemis / kalanGun));
  const bugunAlinan = ((S.kartGun[bugun()] || {}).yeni || {})[ders] || 0;
  return Math.max(0, Math.min(gorulmemis, kota - bugunAlinan));
}
function kartDurumu(ders) {
  const g = bugun(); const ks = tumKartlar(ders);
  const vadeli = ks.filter(c => S.kart[c.id] && S.kart[c.id].g <= g);
  const ids = ders && ders !== 'hepsi' ? [ders] : SOZEL;
  const yeni = ids.reduce((t, id) => t + yeniKota(id), 0);
  return { vadeli: vadeli.length, yeni, toplam: ks.length };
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
    const yeniler = []; // dersleri karıştır: edebiyat, din, inkılap, İngilizce, edebiyat, ...
    for (let i = 0; gruplar.some(g => i < g.length); i++) gruplar.forEach(g => { if (g[i]) yeniler.push(g[i]); });
    sira = vadeli.concat(yeniler);
  }
  if (!sira.length) { bildir('Bugünlük kart yok 🎉'); return; }
  oturum = { ders, sira, i: 0, goster: false, dogru: 0, yanlis: 0, tekrarEdildi: new Set() };
  sekme = 'kartlar'; ciz();
}
function kartCevap(bildi) {
  const c = oturum.sira[oturum.i]; const g = bugun(); const ilk = !S.kart[c.id];
  if (ilk) {
    S.kartGun[g] = S.kartGun[g] || { yeni: {}, n: 0 };
    S.kartGun[g].yeni[c.ders] = (S.kartGun[g].yeni[c.ders] || 0) + 1;
  }
  const eski = S.kart[c.id] ? S.kart[c.id].k : 0;
  let k;
  if (bildi) { k = ilk ? 2 : Math.min(eski + 1, 4); oturum.dogru++; }
  else {
    k = 1; oturum.yanlis++;
    if (!oturum.tekrarEdildi.has(c.id)) { oturum.tekrarEdildi.add(c.id); oturum.sira.push(c); }
  }
  S.kart[c.id] = { k, g: gunEkle(g, ARALIK[k]) };
  S.kartGun[g] = S.kartGun[g] || { yeni: {}, n: 0 }; S.kartGun[g].n++;
  aktifYap(); kaydet();
  oturum.i++; oturum.goster = false; ciz();
}

/* =================== GÖRÜNÜM (Apple düzeni) =================== */
const rv = id => `var(--r-${id})`;
const TIK = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const OYNAT = '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>';
const saat = dk => (Math.round(dk / 6) / 10).toLocaleString('tr-TR');
const SAYFA = { bugun: 'Bugün', kartlar: 'Kartlar', ozetler: 'Özetler', harita: 'Yol Haritası', ayarlar: 'Ayarlar' };

/* etkinlik halkaları: her halka bir ders; kalınlık 14, aralık 3 (viewBox 200) */
function halkalar(ogeler, boy, kalin = 14, ara = 3) {
  const h = ogeler.map((o, i) => {
    const r = 100 - kalin / 2 - i * (kalin + ara); const C = 2 * Math.PI * r;
    const oran = Math.max(0, Math.min(1, o.oran));
    return `<circle class="iz" cx="100" cy="100" r="${r}" stroke="${o.renk}" stroke-width="${kalin}"/>
      ${oran > 0 ? `<circle class="ilerle" cx="100" cy="100" r="${r}" stroke="${o.renk}" stroke-width="${kalin}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - oran)}" transform="rotate(-90 100 100)"/>` : ''}`;
  }).join('');
  return `<svg class="${boy}" viewBox="0 0 200 200" aria-hidden="true">${h}</svg>`;
}
function dersIlerleme(id) {
  const ana = D.ders[id].gorevler.filter(x => !x.ek);
  const biten = ana.filter(x => S.bitti[x.id]).length;
  return { biten, toplam: ana.length, oran: biten / ana.length };
}

/* ---------- üst çubuk ---------- */
function enYakinSinav() {
  const g = bugun(); let en = null;
  for (const [d, t] of Object.entries(S.ayar.sinav)) { const f = gunFarki(g, t); if (f >= 0 && (!en || f < en.f)) en = { d, f, t }; }
  return en;
}
function ustCiz() {
  const y = enYakinSinav(); const s = seri();
  document.getElementById('ustBilgi').innerHTML = `
    <span class="cip ${s >= 3 ? 'sicak' : ''}">🔥 <span class="rakam">${s}</span> gün seri</span>
    ${y ? `<span class="cip">${y.f === 0 ? '📝 Bugün sınav' : `⏳ Sınava <span class="rakam">${y.f}</span> gün`}</span>` : ''}`;
  const i = Object.keys(SAYFA).indexOf(sekme);
  document.querySelector('#sekmeler i').style.setProperty('--i', i);
  document.querySelectorAll('#sekmeler button').forEach(b => b.classList.toggle('aktif', b.dataset.s === sekme));
}
function sayfaBas(baslik, sag = '') {
  const g = bugun();
  const tur = calismaGunu(g) ? (S.ayar.tatiller.includes(g) ? 'Tatil · tam gün' : 'Okul günü') : 'İş günü';
  return `<div class="sayfa-bas"><div><p class="ust-not">${guzelTarih(g)} · ${tur}</p><h1 class="t-buyuk">${baslik}</h1></div>${sag}</div>`;
}

/* ---------- Bugün ---------- */
function sinavUyarilari() {
  const g = bugun(); let h = '';
  for (const [d, t] of Object.entries(S.ayar.sinav)) {
    const f = gunFarki(g, t);
    if (f === 0) h += `<div class="serit" style="--renk:${rv(d)}"><div class="ikon" style="--renk:${rv(d)}">📝</div><div><div class="t-bas">Bugün ${esc(dersAdi(d))} sınavı</div><div class="t-alt soluk">Sakin ol, bildiğin sorudan başla. Başarılar.</div></div></div>`;
    else if (f > 0 && f <= 2) {
      let ek = '';
      if (D.ders[d]) {
        const p = D.ders[d].gorevler.find(x => x.prova && !x.ek);
        if (p) ek = `<a class="btn kucuk" target="_blank" href="${yt(p)}">Yazılı provası videosu</a>`;
      } else if (D.sozel[d]) {
        ek = `<button class="btn kucuk" data-act="hepsi" data-d="${d}">Bütün kartlar bir tur</button>` +
          D.sozel[d].videolar.map(v => `<a class="btn kucuk ikinci" target="_blank" href="${esc(v.url)}">${esc(v.baslik.split('—')[0].trim())}</a>`).join('');
      }
      h += `<div class="serit" style="--renk:${rv(d)}"><div class="ikon" style="--renk:${rv(d)}">🌙</div><div><div class="t-bas">${esc(dersAdi(d))} sınavına ${f} gün</div><div class="t-alt soluk">Özet ve tekrar zamanı.</div><div class="btnlar">${ek}</div></div></div>`;
    }
  }
  return h;
}
function gorevSatiri(id, dugmeler) {
  const g = D.gh[id]; const b = !!S.bitti[id];
  return `<div class="satir ${b ? 'bitti' : ''}" style="--renk:${rv(g.ders)}">
    <button class="tik ${b ? 'on' : ''}" data-act="gorev" data-id="${id}" aria-label="Bitti">${TIK}</button>
    <div class="govde"><a class="baslik" href="${yt(g)}" target="_blank">${esc(g.b)}</a>
      <div class="alt"><span class="nokta"></span>${esc(dersAdi(g.ders))} · <span class="rakam">${g.d}</span> dk video · ~<span class="rakam">${is(g)}</span> dk
        ${g.prova ? '<span class="rozet prova">Prova</span>' : ''}${g.ek ? '<span class="rozet">Ek</span>' : ''}</div></div>
    ${dugmeler && !b ? `<button class="btn sade kucuk" data-act="yarin" data-id="${id}">Yarına at</button>` : ''}</div>`;
}
function gunDuzeni() {
  const sat = [['06:00', 'Uyan · kahvaltı ve öğle yemeği'], ['06:30', 'Spor ya da 45 dk tekrar'], ['08:00', 'Okul · teneffüste kartlar'], ['16:30', 'Evde 1. ve 2. tur'], ['18:20', 'Akşam yemeği'], ['19:00', 'Evde 3. ve 4. tur'], ['20:50', 'Yarına hazırlık'], ['22:00', 'Uyku']];
  const n = new Date(); const dk = n.getHours() * 60 + n.getMinutes();
  let aktif = -1; sat.forEach((s, i) => { const [h, m] = s[0].split(':').map(Number); if (dk >= h * 60 + m) aktif = i; });
  return `<div class="zaman">${sat.map((s, i) => { const c = i === aktif ? 'simdi' : i < aktif ? 'gecti' : ''; return `<div class="s">${s[0]}</div><div class="c ${c}"></div><div class="y ${c}">${s[1]}</div>`; }).join('')}</div>`;
}
function bugunCiz() {
  const g = bugun(); const plan = bugununPlani();
  const kd = kartDurumu('hepsi');
  const tekrarlar = S.tekrar.filter(t => !t.ok && t.gun <= g && S.bitti[t.g]);
  const halka = D.gorev.dersler.map(d => ({ renk: rv(d.id), oran: dersIlerleme(d.id).oran }));
  let sol;
  if (!calismaGunu(g)) {
    sol = `<div class="kart"><div class="ikon buyuk" style="--renk:var(--turuncu)">💼</div><h2 class="t-2" style="margin-top:16px">Bugün iş günü</h2>
      <p class="t-alt soluk" style="margin:8px 0 24px">Hafta sonu görev yok. İstersen yolda 10 dakika kart çalışabilirsin.</p>
      <button class="btn" data-act="kartbasla">Kartlara bak</button></div>`;
  } else {
    const toplamDk = plan.reduce((t, id) => t + is(D.gh[id]), 0);
    const biten = plan.filter(id => S.bitti[id]).length;
    sol = `<div class="kart liste">
      <div class="kart-bas"><div><h2 class="t-2">Evde</h2><p class="t-dip soluk">${plan.length} görev · ~${saat(toplamDk)} saat · videoyu 1,25x izle, soruda durdur, önce sen çöz</p></div>
        <div class="t-bas rakam" style="color:var(--mavi)">${biten}/${plan.length}</div></div>
      <div style="padding:0 16px 8px"><div class="cubuk"><i style="width:${plan.length ? 100 * biten / plan.length : 0}%"></i></div></div>
      ${plan.length ? plan.map(id => gorevSatiri(id, true)).join('') : '<div class="bos">Bugün için görev kalmadı.</div>'}
      ${biten === plan.length && plan.length ? '<div class="bos">🎉 Bugünün görevleri bitti. Vaktin varsa bir tane daha ekle.</div>' : ''}
      <div style="padding:8px 8px 4px"><button class="btn sade" data-act="birdaha">＋ Bir görev daha</button></div></div>`;
  }
  const sag = `
    <div class="kart halka-kart">${halkalar(halka, 'halkalar')}
      <div class="lejant">${D.gorev.dersler.map(d => { const p = dersIlerleme(d.id); return `<div style="--renk:${rv(d.id)}"><span class="nokta"></span><span>${esc(d.ad)}</span><b>%${Math.round(100 * p.oran)}</b></div>`; }).join('')}</div></div>
    <div class="kart"><div class="kart-bas" style="padding:0"><h2 class="t-3">Okulda</h2><span class="t-dip soluk">günde 1 saat</span></div>
      <div class="istat"><div><div class="sayi" style="color:var(--turuncu)">${kd.vadeli}</div><div class="t-dip">tekrar kartı</div></div>
        <div><div class="sayi" style="color:var(--mavi)">${kd.yeni}</div><div class="t-dip">yeni kart</div></div></div>
      <button class="btn" style="width:100%" data-act="kartbasla">Kartlara başla</button></div>
    <div class="kart liste"><div class="kart-bas"><h2 class="t-3">Hatırlama</h2><span class="t-dip soluk">5 dakika</span></div>
      ${tekrarlar.length ? tekrarlar.slice(0, 6).map(t => `<div class="satir" style="--renk:${rv(D.gh[t.g].ders)}"><button class="tik" data-act="tekrar" data-id="${t.g}" data-gun="${t.gun}">${TIK}</button>
        <div class="govde"><span class="baslik">${esc(D.gh[t.g].b)}</span><div class="alt">Kitaba bakmadan 3 madde yaz, sonra kontrol et</div></div></div>`).join('')
      : '<div class="bos">Bugün hatırlanacak konu yok.</div>'}</div>
    <div class="kart"><h2 class="t-3" style="margin-bottom:12px">Günün düzeni</h2>${gunDuzeni()}</div>`;
  return sayfaBas('Bugün') + sinavUyarilari() + `<div class="izgara"><div class="sutun">${sol}</div><div class="sutun">${sag}</div></div>`;
}

/* ---------- Kartlar ---------- */
function depoCubugu(id) {
  const ks = D.sozel[id].kartlar; const say = [0, 0, 0, 0, 0]; let yeni = 0;
  ks.forEach(c => { const x = S.kart[c.id]; if (!x) yeni++; else say[x.k]++; });
  const par = [['var(--kirmizi)', say[1], 'zor'], ['var(--turuncu)', say[2], 'orta'], ['var(--sari)', say[3], 'iyi'], ['var(--yesil)', say[4], 'ezber']];
  return `<div class="depo">${par.map(p => p[1] ? `<i style="width:${100 * p[1] / ks.length}%;background:${p[0]}"></i>` : '').join('')}</div>
    <div class="depo-lejant">${par.map(p => `<span style="--c:${p[0]}">${p[2]} ${p[1]}</span>`).join('')}<span style="--c:var(--dolgu2)">görülmedi ${yeni}</span></div>`;
}
function kartlarCiz() {
  const secim = (oturum && oturum.ders) || secilenDeste;
  const sec = `<div class="deste">${['hepsi', ...SOZEL].map(d => `<button class="${d === secim ? 'secili' : ''}" data-act="deste" data-d="${d}">${d === 'hepsi' ? 'Hepsi' : dersEmoji(d) + ' ' + esc(dersAdi(d))}</button>`).join('')}</div>`;
  let govde;
  if (oturum && oturum.i < oturum.sira.length) {
    const c = oturum.sira[oturum.i];
    govde = `<div class="sayac"><span class="rakam">${oturum.i + 1} / ${oturum.sira.length}</span><div class="cubuk"><i style="width:${100 * oturum.i / oturum.sira.length}%"></i></div><span class="rakam">✓ ${oturum.dogru} · ✕ ${oturum.yanlis}</span></div>
      <div class="sahne"><div class="flash ${oturum.goster ? 'cevrik' : ''}" data-act="goster" style="--renk:${rv(c.ders)}">
        <div class="yuz"><div class="ders">${esc(dersAdi(c.ders))}</div><div class="soru">${esc(c.q)}</div><div class="ipucu">Çevirmek için tıkla ya da boşluk tuşu</div></div>
        <div class="yuz arka"><div class="ders">Cevap</div><div class="cvp">${esc(c.a)}</div></div></div></div>
      <div class="cevap-btn" id="cevapBtn" ${oturum.goster ? '' : 'style="visibility:hidden"'}>
        <button class="btn kirmizi" data-act="cevap" data-v="0">Bilemedim <span class="tus">1</span></button>
        <button class="btn yesil" data-act="cevap" data-v="1">Bildim <span class="tus">2</span></button></div>
      <p class="not">Önce cevabı içinden söyle, sonra çevir. Kendine karşı dürüst ol.</p>`;
  } else if (oturum) {
    govde = `<div class="kart tebrik"><div class="sayi">🎉</div><h2 class="t-1" style="margin:16px 0 8px">Oturum bitti</h2>
      <p class="t-alt soluk">✓ ${oturum.dogru} bildin · ✕ ${oturum.yanlis} bilemedin. Bilemediklerin yarın yine gelecek.</p>
      <div class="btnlar" style="justify-content:center;margin-top:24px"><button class="btn ikinci" data-act="kartbasla" data-d="${secim}">Tekrar bak</button></div></div>`;
  } else {
    const kd = kartDurumu(secim);
    govde = `<div class="izgara"><div class="kart"><h2 class="t-2">Bugünün destesi</h2>
        <div class="istat"><div><div class="sayi" style="color:var(--turuncu)">${kd.vadeli}</div><div class="t-dip">tekrar</div></div><div><div class="sayi" style="color:var(--mavi)">${kd.yeni}</div><div class="t-dip">yeni</div></div></div>
        <p class="t-dip soluk" style="margin-bottom:24px">Bildiğin kart 3–14 gün sonra, bilemediğin yarın yine gelir. Destede toplam ${kd.toplam} kart.</p>
        <div class="btnlar"><button class="btn" data-act="kartbasla" data-d="${secim}">Başla</button><button class="btn ikinci" data-act="hepsi" data-d="${secim}">Bütün desteyi bir tur</button></div></div>
      <div class="kart liste">${SOZEL.map(id => `<div class="satir" style="--renk:${rv(id)};display:block;padding:12px 16px">
        <div style="display:flex;gap:12px;align-items:center"><div class="ikon" style="--renk:${rv(id)}">${dersEmoji(id)}</div><div class="govde"><span class="baslik">${esc(dersAdi(id))}</span><div class="alt">Sınav ${kisaTarih(S.ayar.sinav[id])} · ${D.sozel[id].kartlar.length} kart</div></div></div>
        ${depoCubugu(id)}</div>`).join('')}</div></div>`;
  }
  return sayfaBas('Kartlar') + sec + govde;
}

/* ---------- Özetler ---------- */
function maddeYaz(m) { // "TEMA: ..." → başı kalın
  const i = m.indexOf(':');
  if (i > 0 && i < 48) return `<b>${esc(m.slice(0, i))}:</b>${esc(m.slice(i + 1))}`;
  return esc(m);
}
function ozetlerCiz() {
  const o = D.sozel[ozetSecili];
  const yan = `<aside class="yan">${SOZEL.map(d => `<button class="ders-sec ${d === ozetSecili ? 'secili' : ''}" data-act="ozet" data-d="${d}"><span class="ikon" style="--renk:${rv(d)}">${dersEmoji(d)}</span>${esc(dersAdi(d))}</button>
      ${d === ozetSecili ? `<nav class="icindekiler" style="--renk:${rv(d)}">${o.ozet.map((b, i) => `<button data-act="git" data-i="${i}">${esc(b.h.replace(/^\d+[.)]\s*/, ''))}</button>`).join('')}</nav>` : ''}`).join('')}</aside>`;
  const metin = `<article class="metin" style="--renk:${rv(ozetSecili)}"><div class="ic">
      <p class="ust-not" style="color:${rv(ozetSecili)}">${o.ozet.length} bölüm · ${o.kartlar.length} kart</p>
      <h1 class="t-buyuk" style="margin:0">${esc(o.ad)}</h1>
      <p class="giris">${esc(o.kapsam)}</p>
      <div class="videolar">${o.videolar.map(v => `<a class="vkart" target="_blank" href="${esc(v.url)}"><span class="oynat">${OYNAT}</span><span>${esc(v.baslik)}</span></a>`).join('')}</div>
      ${o.ozet.map((b, i) => `<h2 id="b-${i}"><span class="no">${String(i + 1).padStart(2, '0')}</span>${esc(b.h.replace(/^\d+[.)]\s*/, ''))}</h2><ul>${b.m.map(m => `<li>${maddeYaz(m)}</li>`).join('')}</ul>`).join('')}
      <div class="btnlar" style="margin-top:48px"><button class="btn" data-act="kartbasla" data-d="${ozetSecili}">Bu dersin kartlarına geç</button></div>
    </div></article>`;
  return sayfaBas('Özetler') + `<div class="okuma">${yan}${metin}</div>`;
}

/* ---------- Yol Haritası ---------- */
function haritaCiz() {
  const g = bugun(); let gereken = 0;
  const kartlar = D.gorev.dersler.map(d => {
    const p = dersIlerleme(d.id);
    const kalanDk = d.gorevler.filter(x => !x.ek && !S.bitti[x.id]).reduce((t, x) => t + is(x), 0);
    const kalanGun = calismaGunuSay(g, S.ayar.sinav[d.id]);
    if (kalanGun > 0) gereken += kalanDk / kalanGun;
    return `<div class="kart liste" style="--renk:${rv(d.id)}">
      <div class="kart-bas"><div style="display:flex;gap:12px;align-items:center"><div class="ikon buyuk" style="--renk:${rv(d.id)}">${d.emoji}</div>
        <div><h2 class="t-3">${esc(d.ad)}</h2><p class="t-dip soluk">${esc(d.hoca)} · sınav ${kisaTarih(S.ayar.sinav[d.id])} · ${kalanGun} iş günü${kalanGun > 0 ? ` · günde ~${Math.round(kalanDk / kalanGun)} dk` : ''}</p></div></div>
        <div style="display:flex;align-items:center;gap:8px"><span class="t-bas rakam" style="color:${rv(d.id)}">${p.biten}/${p.toplam}</span>${halkalar([{ renk: rv(d.id), oran: p.oran }], 'mini-halka', 28)}</div></div>
      <p class="t-dip soluk" style="padding:0 16px 8px">${esc(d.ipucu)}</p>
      ${d.gorevler.map(x => gorevSatiri(x.id, false)).join('')}</div>`;
  }).join('');
  const kap = S.ayar.kap; const yetisiyor = gereken <= kap + 5;
  const durum = `<div class="serit" style="--renk:${yetisiyor ? 'var(--yesil)' : 'var(--kirmizi)'}"><div class="ikon" style="--renk:${yetisiyor ? 'var(--yesil)' : 'var(--kirmizi)'}">${yetisiyor ? '✓' : '!'}</div>
    <div><div class="t-bas">${yetisiyor ? 'Plan yetişiyor' : 'Plan yetişmiyor'}</div><div class="t-alt soluk">Günde ~${Math.round(gereken)} dk gerekiyor, planın ${kap} dk.${yetisiyor ? '' : ' Ayarlar’dan süreyi artır ya da ek olmayan görevlere odaklan.'}</div></div></div>`;
  return sayfaBas('Yol Haritası') + durum + `<div class="sutun">${kartlar}</div>`;
}

/* ---------- Ayarlar ---------- */
function ayarlarCiz() {
  const a = S.ayar; const tum = [...D.gorev.dersler.map(d => d.id), ...SOZEL];
  return sayfaBas('Ayarlar') + `<div class="ayar">
    <h3 class="bolum-adi">Sınav tarihleri</h3>
    <div class="grup">${tum.map(id => `<div class="sat"><label><span class="ikon" style="--renk:${rv(id)}">${dersEmoji(id)}</span>${esc(dersAdi(id))}</label><input class="alan" type="date" data-sinav="${id}" value="${a.sinav[id]}"></div>`).join('')}</div>
    <p class="grup-not">Okul tarihleri açıklayınca buradan değiştir. Plan kendini otomatik ayarlar.</p>
    <h3 class="bolum-adi">Süreler</h3>
    <div class="grup">
      <div class="sat"><label>Hafta içi evde (dakika)</label><input class="alan" type="number" min="50" step="10" data-ayar="kap" value="${a.kap}"></div>
      <div class="sat"><label>Tatil günü (dakika)</label><input class="alan" type="number" min="50" step="10" data-ayar="tatilKap" value="${a.tatilKap}"></div>
      <div class="sat"><label>Günde en az yeni kart (ders başı)</label><input class="alan" type="number" min="1" step="1" data-ayar="yeniKartMin" value="${a.yeniKartMin}"></div>
      <div class="sat"><span>Bugünün planı</span><button class="btn sade kucuk" data-act="yenidenplan">Yeniden kur</button></div></div>
    <p class="grup-not">4 tur × 50 dk = 200 dk. Tatil günü 6 tur.</p>
    <h3 class="bolum-adi">Yedek ve güvenlik</h3>
    <div class="grup">
      <div class="sat"><span>İlerlemeyi indir</span><button class="btn sade kucuk" data-act="yedekal">Yedek indir</button></div>
      <div class="sat"><span>Yedekten geri yükle</span><label class="btn sade kucuk">Dosya seç<input type="file" accept=".json" data-act="yedekyukle" hidden></label></div>
      <div class="sat"><span>Bu cihazda kilitle</span><button class="btn sade kucuk" data-act="kilitle">Kilitle</button></div>
      <div class="sat"><span style="color:var(--kirmizi)">Bütün ilerlemeyi sil</span><button class="btn sade kucuk" style="color:var(--kirmizi)" data-act="sifirla">Sıfırla</button></div></div>
    <p class="grup-not">İlerlemen sadece bu tarayıcıda saklanır; kimse göremez. Arada bir yedek al.</p></div>`;
}

/* ---------- ana çizim ---------- */
function ciz() {
  ustCiz();
  document.getElementById('icerik').innerHTML = ({ bugun: bugunCiz, kartlar: kartlarCiz, ozetler: ozetlerCiz, harita: haritaCiz, ayarlar: ayarlarCiz })[sekme]();
}
function cevir() { // kartı yerinde çevir (animasyon kaybolmasın diye yeniden çizmeden)
  if (!oturum || oturum.goster) return;
  oturum.goster = true;
  const f = document.querySelector('.flash'); if (f) f.classList.add('cevrik');
  const b = document.getElementById('cevapBtn'); if (b) b.style.visibility = '';
}

/* ---------- olaylar ---------- */
document.addEventListener('click', e => {
  const s = e.target.closest('#sekmeler button');
  if (s) { sekme = s.dataset.s; if (sekme !== 'kartlar' && oturum && oturum.i >= oturum.sira.length) oturum = null; ciz(); window.scrollTo(0, 0); return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'gorev') gorevDegistir(b.dataset.id);
  else if (act === 'yarin') yarinaAt(b.dataset.id);
  else if (act === 'birdaha') birGorevDaha();
  else if (act === 'tekrar') { const t = S.tekrar.find(x => x.g === b.dataset.id && x.gun === b.dataset.gun); if (t) { t.ok = true; aktifYap(); kaydet(); ciz(); bildir('Tekrar tamam'); } }
  else if (act === 'kartbasla') oturumBaslat(b.dataset.d || 'hepsi', false);
  else if (act === 'hepsi') oturumBaslat(b.dataset.d || 'hepsi', true);
  else if (act === 'deste') { secilenDeste = b.dataset.d; oturum = null; ciz(); }
  else if (act === 'goster') cevir();
  else if (act === 'cevap') kartCevap(b.dataset.v === '1');
  else if (act === 'ozet') { ozetSecili = b.dataset.d; ciz(); window.scrollTo(0, 0); }
  else if (act === 'git') { const h = document.getElementById('b-' + b.dataset.i); if (h) h.scrollIntoView({ behavior: 'smooth' }); }
  else if (act === 'yenidenplan') { const g = bugun(); S.plan[g] = planKur(g, (S.plan[g] || []).filter(id => S.bitti[id])); kaydet(); sekme = 'bugun'; ciz(); bildir('Plan yeniden kuruldu'); }
  else if (act === 'yedekal') yedekAl();
  else if (act === 'kilitle') kilitle();
  else if (act === 'sifirla') { if (confirm('Bütün ilerleme silinecek. Emin misin?')) { localStorage.removeItem(ANAHTAR); S = durumYukle(); ciz(); } }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.sinav) { S.ayar.sinav[t.dataset.sinav] = t.value; yenidenKurBugun(); kaydet(); ciz(); bildir('Sınav tarihi kaydedildi'); }
  else if (t.dataset.ayar) { S.ayar[t.dataset.ayar] = Number(t.value); yenidenKurBugun(); kaydet(); ciz(); bildir('Kaydedildi'); }
  else if (t.dataset.act === 'yedekyukle' && t.files[0]) {
    const r = new FileReader();
    r.onload = () => { try { localStorage.setItem(ANAHTAR, JSON.stringify(JSON.parse(r.result))); S = durumYukle(); ciz(); bildir('Yedek yüklendi'); } catch (x) { bildir('Dosya okunamadı'); } };
    r.readAsText(t.files[0]);
  }
});
document.addEventListener('keydown', e => {
  if (!D || sekme !== 'kartlar' || !oturum || oturum.i >= oturum.sira.length) return;
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); cevir(); }
  else if (oturum.goster && (e.key === '1' || e.key === 'ArrowLeft')) kartCevap(false);
  else if (oturum.goster && (e.key === '2' || e.key === 'ArrowRight')) kartCevap(true);
});
function yenidenKurBugun() { const g = bugun(); if (S.plan[g]) S.plan[g] = planKur(g, S.plan[g].filter(id => S.bitti[id])); }
function yedekAl() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }));
  a.download = `yazili-duvari-yedek-${bugun()}.json`; a.click();
}

let sonGun = null;
setInterval(() => { if (!D) return; if (bugun() !== sonGun) { sonGun = bugun(); ciz(); } else if (sekme === 'bugun') ustCiz(); }, 60000);

function ac(veri) {
  D = veri; sonGun = bugun();
  document.getElementById('kilit').classList.add('gizli');
  document.getElementById('ust').classList.remove('gizli');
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
