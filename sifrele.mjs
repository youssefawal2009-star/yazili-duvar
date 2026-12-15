// İçeriği şifreler: kaynak/*.json  →  veri.json (AES-GCM 256, anahtar PBKDF2-SHA256 ile şifreden)
// Kullanım: node sifrele.mjs   (şifre SIFRE.txt'den okunur; SIFRE.txt ve kaynak/ GitHub'a gitmez)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const yol = f => new URL(f, import.meta.url);
const sifre = readFileSync(yol('./SIFRE.txt'), 'utf8').trim();
const oku = f => JSON.parse(readFileSync(yol(`./kaynak/${f}.json`), 'utf8'));
const veri = { gorev: oku('gorevler') };
for (const d of ['edebiyat', 'din', 'inkilap', 'ingilizce']) veri[d] = oku(d);
const b64 = u => Buffer.from(u).toString('base64');
const IT = 600000;
// tuz sabit kalsın: kayıtlı anahtarlar içerik güncellenince de çalışsın (şifre değişirse yeni tuz)
let tuz = crypto.getRandomValues(new Uint8Array(16));
if (existsSync(yol('./veri.json')) && !process.argv.includes('--yeni-tuz')) tuz = Buffer.from(JSON.parse(readFileSync(yol('./veri.json'), 'utf8')).salt, 'base64');
const ham = await crypto.subtle.importKey('raw', new TextEncoder().encode(sifre), 'PBKDF2', false, ['deriveKey']);
const anahtar = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: tuz, iterations: IT, hash: 'SHA-256' }, ham, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
const iv = crypto.getRandomValues(new Uint8Array(12));
const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, anahtar, new TextEncoder().encode(JSON.stringify(veri)));
writeFileSync(yol('./veri.json'), JSON.stringify({ v: 1, it: IT, salt: b64(tuz), iv: b64(iv), ct: b64(new Uint8Array(ct)) }));
console.log('veri.json hazır:', Math.round(ct.byteLength / 1024), 'KB şifreli');
