// Mẫu dấu in lên ảnh: cài đặt và cách vẽ. Cài đặt lưu trên máy, không gửi đi đâu.
const p2 = n => String(n).padStart(2, '0');
const DAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const SIZES = [.7, .85, 1, 1.2, 1.4];
const INKS = { 'Trắng': '#ffffff', 'Vàng': '#ffc233', 'Xanh da trời': '#66d9ff', 'Xanh lá': '#41e860', 'Đỏ': '#ff4b36', 'Tím': '#a35cff' };
const ACCENTS = { 'Vàng': '#ffc233', 'Xanh lá': '#1fcc00', 'Xanh dương': '#1f4bff', 'Đỏ': '#c6281d', 'Cam': '#ee8130', 'Trắng': '#ffffff' };

const store = {
  get(k) { try { return localStorage.getItem('anh-dinh-vi.' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('anh-dinh-vi.' + k, v); return true; } catch { return false; } },
};
const cfg = {
  on: { logo: false, place: false, addr: false, coords: false, alt: false, project: false, item: false, person: false, note: false,
    above: false, slash: false, box: false, strip: true, autosave: true, native: false },
  layout: 'gio',                          // 'gio': giờ to và vạch màu; 'thanh': thanh ngang tên, giờ, logo
  place: '', project: '', item: '', person: '', note: '', custom: [], size: 2, ink: '#ffffff', accent: '#ffc233',
};
const PLAIN = JSON.parse(JSON.stringify(cfg));
try {
  const saved = JSON.parse(store.get('mau'));
  if (saved) Object.assign(cfg, saved, { on: { ...cfg.on, ...saved.on } });
  else {                                  // chuyển nội dung đã gõ ở bản đầu tiên
    cfg.place = store.get('site') || ''; cfg.on.place = !!cfg.place;
    cfg.note = store.get('note') || ''; cfg.on.note = !!cfg.note;
  }
} catch {}
const saveCfg = () => store.set('mau', JSON.stringify(cfg));

let logo = null;
function loadLogo() {
  const src = store.get('logo');
  if (!src) return;
  const img = new Image();
  img.onload = () => { logo = img; };
  img.src = src;
}
loadLogo();

// Nạp phông trước để dấu không bị in bằng phông tạm.
const fontsReady = Promise.all([
  document.fonts.load('500 20px "Dau Gio"', '0123456789:'),
  document.fonts.load('500 20px "Dau Chu"', 'Aăâđêôơưếộữ ĀŁ 0±,'),
]).catch(() => {});
const FACE = '"Dau Chu","Roboto Condensed","Arial Narrow",system-ui,sans-serif';

// box: true là dòng nằm trong khung xám, khi khung được bật.
function stampLines(f, c = cfg) {
  const out = [], add = (on, text, box) => { if (on && text.trim()) out.push({ text: text.trim(), box: box && c.on.box }); };
  const field = (key, label) => add(c.on[key] && c[key].trim(), `${label}: ${c[key].trim()}`, true);
  add(c.on.place, c.place);
  add(c.on.addr, addressFor(f));
  if (c.on.coords) out.push(f
    ? { text: `Tọa độ: ${f.lat.toFixed(6)}, ${f.lng.toFixed(6)} (±${Math.ceil(f.acc)} m)`, box: c.on.box }
    : { text: 'KHÔNG LẤY ĐƯỢC VỊ TRÍ', warn: true, box: c.on.box });
  if (c.on.alt) out.push(f && f.alt != null
    ? { text: `Độ cao: ${Math.round(f.alt)} m` + (f.altAcc ? ` (±${Math.ceil(f.altAcc)} m)` : ''), box: c.on.box }
    : { text: 'Không lấy được độ cao', warn: true, box: c.on.box });
  field('project', 'Dự án'); field('item', 'Hạng mục');
  if (c.layout !== 'thanh') field('person', 'Phụ trách');
  add(c.on.note, c.note, true);
  for (const x of c.custom) add(x.on, x.text, true);
  return out;
}
function wrap(ctx, text, max) {
  const out = []; let line = '';
  for (const word of text.split(' ')) {
    let rest = word;
    const next = line ? line + ' ' + rest : rest;
    if (ctx.measureText(next).width <= max) { line = next; continue; }
    if (line) out.push(line);
    while (ctx.measureText(rest).width > max) {     // từ dài hơn cả dòng
      let n = rest.length;
      while (n > 1 && ctx.measureText(rest.slice(0, n)).width > max) n--;
      out.push(rest.slice(0, n)); rest = rest.slice(n);
    }
    line = rest;
  }
  if (line) out.push(line);
  return out;
}
const timeFont = px => `500 ${px}px "Dau Gio",${FACE}`, textFont = px => `500 ${px}px ${FACE}`;

// Vẽ dấu vào góc dưới trái. mark là logo; ở hình xem trước có thể là ô ghi chữ LOGO.
function drawStamp(ctx, w, h, date, f, c = cfg, mark = logo) {
  const base = Math.min(w, h) / 100, m = 3.2 * base, max = w - 2 * m;
  const pic = c.on.logo && mark ? mark : null, lines = stampLines(f, c);
  const day = c.on.slash ? `${p2(date.getDate())}/${p2(date.getMonth() + 1)}/${date.getFullYear()}`
    : `${p2(date.getDate())} Tháng ${p2(date.getMonth() + 1)}, ${date.getFullYear()}`;
  const s = {
    ctx, w, h, m, max, c, pic, day, base, time: `${p2(date.getHours())}:${p2(date.getMinutes())}`, dow: DAYS[date.getDay()],
    // Không phủ nền tối. Chỉ viền mảnh sát nét chữ để đọc được trên ảnh sáng.
    write(text, x, y, px, color) {
      ctx.fillStyle = color || c.ink; ctx.lineWidth = Math.max(1, px * .1);
      ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
    },
  };
  ctx.save();
  ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,.7)';
  const head = c.layout === 'thanh' ? headBar : headClock;

  // Thu nhỏ dần nếu dấu cao hơn ảnh.
  let u = base * SIZES[c.size], plan;
  for (let i = 0; i < 6; i++) {
    const size = 4.3 * u, step = size * 1.32, pad = 1.6 * u, rows = [];
    ctx.font = textFont(size);
    for (const l of lines) for (const text of wrap(ctx, l.text, l.box ? max - 2 * pad : max - (c.layout === 'thanh' ? 2.4 * u : 0))) rows.push({ ...l, text });
    const open = rows.filter(r => !r.box), boxed = rows.filter(r => r.box), top = head(s, u);
    const logoH = pic && c.on.above && c.layout !== 'thanh' ? 13 * u : 0;
    const total = (logoH ? logoH + 2 * u : 0) + top.height + (open.length ? 1.6 * u + open.length * step : 0)
      + (boxed.length ? 1.8 * u + boxed.length * step + 1.4 * pad : 0);
    plan = { size, step, pad, open, boxed, top, logoH, total };
    if (total <= h - 2 * m) break;
    u *= Math.max(.5, (h - 2 * m) / total * .98);
  }
  const { size, step, pad, open, boxed, top, logoH, total } = plan;
  let y = h - m - total;
  if (logoH) {
    const k = Math.min(logoH / pic.height, 32 * u / pic.width);
    ctx.drawImage(pic, m, y + logoH - pic.height * k, pic.width * k, pic.height * k);
    y += logoH + 2 * u;
  } else if (pic && c.layout !== 'thanh') {
    const k = Math.min(26 * u / pic.width, 18 * u / pic.height);
    ctx.drawImage(pic, m, m, pic.width * k, pic.height * k);
  }
  top.draw(y);
  const from = y + top.height; y = from;
  const x = c.layout === 'thanh' ? m + 2.4 * u : m;
  ctx.font = textFont(size);
  if (open.length) {
    y += 1.6 * u;
    for (const r of open) { s.write(r.text, x, y + size, size, r.warn && '#ffb4a3'); y += step; }
  }
  if (c.layout === 'thanh') { ctx.fillStyle = c.accent; ctx.fillRect(m, from - top.under, .8 * u, y - from + top.under); }
  if (boxed.length) {
    y += 1.8 * u;
    const bw = Math.min(max, Math.max(...boxed.map(r => ctx.measureText(r.text).width)) + 2 * pad + 6 * u), bh = boxed.length * step + 1.4 * pad;
    const g = ctx.createLinearGradient(m, 0, m + bw, 0);
    g.addColorStop(0, 'rgba(120,128,138,.72)'); g.addColorStop(.7, 'rgba(120,128,138,.55)'); g.addColorStop(1, 'rgba(120,128,138,.1)');
    ctx.fillStyle = g; ctx.fillRect(m, y, bw, bh);
    y += .7 * pad;
    for (const r of boxed) { s.write(r.text, m + pad, y + size, size, r.warn && '#ffd9cf'); y += step; }
  }
  ctx.restore();
}

// Giờ to | ngày, thứ. Thu nhỏ nếu rộng hơn ảnh.
function headClock(s, u) {
  const { ctx, c, m } = s;
  let k = u, tw;
  const measure = () => {
    ctx.font = timeFont(13 * k); tw = ctx.measureText(s.time).width;
    ctx.font = textFont(4.6 * k);
    return tw + 5.6 * k + Math.max(ctx.measureText(s.day).width, ctx.measureText(s.dow).width);
  };
  const full = measure();
  if (full > s.max) { k *= s.max / full; measure(); }
  const height = 11 * k;
  return { height, under: 0, draw(top) {
    ctx.font = timeFont(13 * k);
    s.write(s.time, m, top + (height + ctx.measureText('0').actualBoundingBoxAscent) / 2, 7 * k);
    ctx.font = textFont(4.6 * k);
    const x = m + tw + 5.6 * k;
    s.write(s.day, x, top + 4.2 * k, 4.6 * k); s.write(s.dow, x, top + 10.2 * k, 4.6 * k);
    ctx.fillStyle = c.accent; ctx.fillRect(m + tw + 2.5 * k, top, .8 * k, height);
  } };
}

// Thanh trắng: ô màu ghi tên | giờ | logo. Bên dưới là thứ, ngày.
function headBar(s, u) {
  const { ctx, c, m, pic } = s, name = c.on.person ? c.person.trim() : '';
  let k = u, nw, tw, lw, bw;
  const measure = () => {
    ctx.font = textFont(4.8 * k); nw = name ? ctx.measureText(name).width + 3 * k : 0;
    ctx.font = timeFont(7.6 * k); tw = ctx.measureText(s.time).width;
    lw = pic ? Math.min(20 * k, pic.width * 8.4 * k / pic.height) + 2.4 * k : 0;
    return bw = .8 * k + nw + 2 * k + tw + 2 * k + lw;
  };
  const full = measure();
  if (full > s.max) { k *= s.max / full; measure(); }
  const bar = 10 * k, size = 4.6 * u, height = bar + 1.6 * u + size * 1.3;
  return { height, under: size * 1.3, draw(top) {
    ctx.fillStyle = '#fff'; ctx.fillRect(m, top, bw, bar);
    const mid = top + bar / 2;
    let x = m + .8 * k;
    if (name) {
      ctx.fillStyle = c.accent; ctx.fillRect(x, top + .8 * k, nw, bar - 1.6 * k);
      ctx.font = textFont(4.8 * k);
      ctx.fillStyle = ['#1f4bff', '#c6281d'].includes(c.accent) ? '#fff' : '#161200';
      ctx.fillText(name, x + 1.5 * k, mid + 1.7 * k);
      x += nw;
    }
    x += 2 * k;
    ctx.font = timeFont(7.6 * k); ctx.fillStyle = '#0c2d6b';
    ctx.fillText(s.time, x, mid + ctx.measureText('0').actualBoundingBoxAscent / 2);
    x += tw + 2 * k;
    if (pic) {
      const q = Math.min((lw - 2.4 * k) / pic.width, 8.4 * k / pic.height);
      ctx.drawImage(pic, x + (lw - pic.width * q) / 2, mid - pic.height * q / 2, pic.width * q, pic.height * q);
    }
    ctx.font = textFont(size);
    s.write(`${s.dow}, ${s.day}`, m + 2.4 * u, top + bar + 1.6 * u + size, size);
  } };
}

// ---------- Mẫu có sẵn ----------
// Chỉ đổi kiểu trình bày và bật các dòng cần có. Nội dung đã gõ, địa chỉ và tọa độ giữ như đang chọn.
const STYLES = [
  { name: 'Giờ lớn', layout: 'gio', accent: '#ffc233', on: { logo: false, above: false, slash: false, box: false } },
  { name: 'Logo trên giờ', layout: 'gio', accent: '#1f4bff', on: { logo: true, above: true, slash: false, box: false } },
  { name: 'Khung dự án', layout: 'gio', accent: '#ffffff', on: { logo: true, above: true, slash: true, box: true, place: true, project: true, item: true, person: true } },
  { name: 'Thanh tên và giờ', layout: 'thanh', accent: '#ffc233', on: { logo: true, above: false, slash: true, box: true, person: true } },
  { name: 'Ngày dạng số', layout: 'gio', accent: '#ffffff', on: { logo: false, above: false, slash: true, box: false } },
];
const SAMPLE = { place: 'Địa điểm chụp', project: 'Tên dự án', item: 'Tên hạng mục', person: 'Người phụ trách' };
function withStyle(st) { return { ...cfg, layout: st.layout, accent: st.accent, ink: '#ffffff', on: { ...cfg.on, ...st.on } }; }
function drawSample(canvas, st) {
  const c = withStyle(st);
  c.size = 4; c.custom = []; Object.assign(c.on, { note: false, addr: false, coords: false, alt: false, place: true });
  for (const k in SAMPLE) c[k] = SAMPLE[k];
  let mark = logo;
  if (!mark) {
    mark = document.createElement('canvas'); mark.width = 150; mark.height = 70;
    const x = mark.getContext('2d');
    x.fillStyle = '#e8ecee'; x.fillRect(0, 0, 150, 70); x.fillStyle = '#4a555b'; x.textAlign = 'center'; x.font = textFont(38); x.fillText('LOGO', 75, 48);
  }
  canvas.width = 460; canvas.height = 440;
  const x = canvas.getContext('2d');
  x.fillStyle = '#7f858f'; x.fillRect(0, 0, 460, 440);
  drawStamp(x, 460, 440, new Date(), null, c, mark);
}
