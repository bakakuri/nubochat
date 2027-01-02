'use strict';
// ატვირთული ფოტო/ვიდეოდან გადაღების ადგილის (GPS) წაშლა. ფაილის ზომა და აგებულება არ იცვლება:
// ციფრები და GPS ჩანაწერი ნულდება, დანარჩენს არ ვეხებით.
const fs = require('node:fs');

const CHUNK = 1 << 20;
const KEEP = 128; // ნაწილების საზღვარზე გაყოფილი ჩანაწერისთვის
const EXIF_LOOK = 128 * 1024;
const SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8]; // TIFF ტიპების ზომები

// TIFF (EXIF) ბლოკში GPS ცხრილს ასუფთავებს; აბრუნებს true-ს, თუ რამე შეიცვალა.
function wipeGps(t) {
  const order = t.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') return false;
  const le = order === 'II';
  const u16 = (at) => (le ? t.readUInt16LE(at) : t.readUInt16BE(at));
  const u32 = (at) => (le ? t.readUInt32LE(at) : t.readUInt32BE(at));
  const fits = (at, n) => at >= 0 && at + n <= t.length;
  if (!fits(0, 8) || u16(2) !== 42) return false;
  const first = u32(4);
  if (!fits(first, 2)) return false;
  let changed = false;
  for (let i = 0, n = u16(first); i < n && fits(first + 2 + i * 12, 12); i++) {
    const entry = first + 2 + i * 12;
    if (u16(entry) !== 0x8825) continue; // GPSInfo
    const gps = u32(entry + 8);
    if (!fits(gps, 2)) continue;
    const count = u16(gps);
    for (let j = 0; j < count && fits(gps + 2 + j * 12, 12); j++) {
      const e = gps + 2 + j * 12;
      const size = (SIZES[u16(e + 2)] || 0) * u32(e + 4);
      if (size > 4 && fits(u32(e + 8), size)) t.fill(0, u32(e + 8), u32(e + 8) + size);
      t.fill(0, e, e + 12);
      changed = true;
    }
    t.fill(0, gps, gps + 2);
  }
  return changed;
}

async function scrubPlace(file) {
  const fd = await fs.promises.open(file, 'r+');
  try {
    const head = Buffer.alloc(12);
    await fd.read(head, 0, 12, 0);
    const jpeg = head[0] === 0xff && head[1] === 0xd8;
    const media = head.toString('latin1', 4, 8) === 'ftyp'; // mp4, mov, 3gp, heic
    if (!jpeg && !media) return;
    const buffer = Buffer.alloc(CHUNK);
    const exif = Buffer.alloc(EXIF_LOOK);
    const blank = async (text, at) => { await fd.write(Buffer.from(text.replace(/\d/g, '0'), 'latin1'), 0, text.length, at); };
    for (let at = 0; ;) {
      const { bytesRead } = await fd.read(buffer, 0, CHUNK, at);
      const text = buffer.toString('latin1', 0, bytesRead);
      // ვიდეო: „+41.7151+044.8271/“ · XMP: exif:GPSLatitude="41,42.9N"
      for (const m of text.matchAll(/[+-]\d\d\.\d{2,8}[+-]\d{3}\.\d{2,8}|GPS(?:Dest)?(?:Latitude|Longitude|Altitude)(?:="|>)[\d.,/+-]{1,40}/g)) await blank(m[0], at + m.index);
      for (let hit = text.indexOf('Exif\0\0'); hit !== -1; hit = text.indexOf('Exif\0\0', hit + 6)) {
        const { bytesRead: length } = await fd.read(exif, 0, EXIF_LOOK, at + hit + 6);
        const block = exif.subarray(0, length);
        if (wipeGps(block)) await fd.write(block, 0, block.length, at + hit + 6);
      }
      if (bytesRead < CHUNK) break;
      at += bytesRead - KEEP;
    }
  } finally { await fd.close(); }
}

module.exports = { scrubPlace };
