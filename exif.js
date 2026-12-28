// Ghi ngày giờ và GPS vào phần EXIF của ảnh JPEG.
function addExif(jpeg, { date, fix }) {
  const p2 = n => String(n).padStart(2, '0');
  const ascii = s => [2, s.length + 1, [...s].map(c => c.charCodeAt(0)).concat(0)];
  const rats = list => [5, list.length, list.flatMap(([n, d]) => [...u32(n), ...u32(d)])];
  const u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255];
  const u16 = n => [n >> 8 & 255, n & 255];
  const dms = v => {
    let s = Math.round(Math.abs(v) * 3600 * 10000);
    const d = Math.floor(s / 36000000); s -= d * 36000000;
    const m = Math.floor(s / 600000); s -= m * 600000;
    return rats([[d, 1], [m, 1], [s, 10000]]);
  };
  // Mỗi mục: [mã, [kiểu, số lượng, các byte]]
  const ifd = (entries, start) => {
    let dataAt = start + 2 + entries.length * 12 + 4;
    const head = [...u16(entries.length)], data = [];
    for (const [tag, [type, count, bytes]] of entries) {
      head.push(...u16(tag), ...u16(type), ...u32(count));
      if (bytes.length <= 4) head.push(...bytes, ...Array(4 - bytes.length).fill(0));
      else {
        head.push(...u32(dataAt));
        const even = bytes.length % 2 ? [...bytes, 0] : bytes;
        data.push(...even); dataAt += even.length;
      }
    }
    return [...head, 0, 0, 0, 0, ...data];
  };

  const local = `${date.getFullYear()}:${p2(date.getMonth() + 1)}:${p2(date.getDate())} ` +
    `${p2(date.getHours())}:${p2(date.getMinutes())}:${p2(date.getSeconds())}`;
  const off = -date.getTimezoneOffset(), a = Math.abs(off);
  const zone = `${off < 0 ? '-' : '+'}${p2(Math.floor(a / 60))}:${p2(a % 60)}`;

  const exif = [[0x9000, [7, 4, [48, 50, 51, 50]]], [0x9003, ascii(local)], [0x9011, ascii(zone)]];
  const gps = fix && [
    [0, [1, 4, [2, 3, 0, 0]]],
    [1, ascii(fix.lat < 0 ? 'S' : 'N')], [2, dms(fix.lat)],
    [3, ascii(fix.lng < 0 ? 'W' : 'E')], [4, dms(fix.lng)],
    ...(fix.alt == null ? [] : [[5, [1, 1, [fix.alt < 0 ? 1 : 0]]], [6, rats([[Math.round(Math.abs(fix.alt) * 100), 100]])]]),
    [0x12, ascii('WGS-84')],
    [0x1F, rats([[Math.round(fix.acc * 100), 100]])],
  ];
  const root = (e, g) => {
    const list = [[0x0132, ascii(local)], [0x8769, [4, 1, u32(e)]]];
    if (gps) list.push([0x8825, [4, 1, u32(g)]]);
    return ifd(list, 8);
  };
  const eAt = 8 + root(0, 0).length, eBytes = ifd(exif, eAt), gAt = eAt + eBytes.length;
  const tiff = [0x4D, 0x4D, 0, 42, 0, 0, 0, 8, ...root(eAt, gAt), ...eBytes, ...(gps ? ifd(gps, gAt) : [])];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const app1 = new Uint8Array([0xFF, 0xE1, ...u16(body.length + 2), ...body]);
  return new Blob([jpeg.slice(0, 2), app1, jpeg.slice(2)], { type: 'image/jpeg' });
}
