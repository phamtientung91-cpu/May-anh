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
  on: { logo: false, place: false, addr: false, coords: false, alt: false, note: false, strip: true, autosave: true },
  place: '', note: '', custom: [], size: 2, ink: '#ffffff', accent: '#ffc233',
};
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

function stampLines(f) {
  const out = [], add = (on, text) => { if (on && text.trim()) out.push({ text: text.trim() }); };
  add(cfg.on.place, cfg.place);
  add(true, addressFor(f));
  if (cfg.on.coords) out.push(f
    ? { text: `Tọa độ: ${f.lat.toFixed(6)}, ${f.lng.toFixed(6)} (±${Math.ceil(f.acc)} m)` }
    : { text: 'KHÔNG LẤY ĐƯỢC VỊ TRÍ', warn: true });
  if (cfg.on.alt) out.push(f && f.alt != null
    ? { text: `Độ cao: ${Math.round(f.alt)} m` + (f.altAcc ? ` (±${Math.ceil(f.altAcc)} m)` : '') }
    : { text: 'Không lấy được độ cao', warn: true });
  add(cfg.on.note, cfg.note);
  for (const c of cfg.custom) add(c.on, c.text);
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
function drawStamp(ctx, w, h, date, f) {
  const base = Math.min(w, h) / 100, u = base * SIZES[cfg.size], m = 3.2 * base, max = w - 2 * m;
  const time = `${p2(date.getHours())}:${p2(date.getMinutes())}`;
  const day = `${p2(date.getDate())} Tháng ${p2(date.getMonth() + 1)}, ${date.getFullYear()}`;
  const timeFont = s => `500 ${s}px "Dau Gio",${FACE}`, textFont = s => `500 ${s}px ${FACE}`;
  ctx.save();
  ctx.textBaseline = 'alphabetic';

  // Cụm giờ | ngày, thứ. Thu nhỏ nếu rộng hơn ảnh.
  let k = u, tw, dw;
  const measure = () => {
    ctx.font = timeFont(13 * k); tw = ctx.measureText(time).width;
    ctx.font = textFont(4.6 * k); dw = Math.max(ctx.measureText(day).width, ctx.measureText(DAYS[date.getDay()]).width);
    return tw + 5.6 * k + dw;
  };
  const full = measure();
  if (full > max) { k *= max / full; measure(); }
  const headH = 11 * k;

  const size = 4.3 * u, step = size * 1.32, rows = [];
  ctx.font = textFont(size);
  for (const l of stampLines(f)) for (const text of wrap(ctx, l.text, max)) rows.push({ text, warn: l.warn });
  const top = h - m - headH - (rows.length ? 1.6 * u + rows.length * step : 0);

  // Nền tối dần để chữ đọc được trên ảnh sáng.
  const from = Math.max(0, top - 8 * base), g = ctx.createLinearGradient(0, from, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.35, 'rgba(0,0,0,.4)'); g.addColorStop(1, 'rgba(0,0,0,.6)');
  ctx.fillStyle = g; ctx.fillRect(0, from, w, h - from);

  ctx.shadowColor = 'rgba(0,0,0,.75)'; ctx.shadowBlur = .9 * base; ctx.shadowOffsetY = .25 * base;
  ctx.fillStyle = cfg.ink;
  ctx.font = timeFont(13 * k);
  const box = ctx.measureText('0'), capH = box.actualBoundingBoxAscent;
  ctx.fillText(time, m, top + headH / 2 + capH / 2);
  ctx.font = textFont(4.6 * k);
  const x = m + tw + 5.6 * k;
  ctx.fillText(day, x, top + 4.2 * k);
  ctx.fillText(DAYS[date.getDay()], x, top + 10.2 * k);
  ctx.fillStyle = cfg.accent;
  ctx.fillRect(m + tw + 2.5 * k, top, .8 * k, headH);

  ctx.font = textFont(size);
  let y = top + headH + 1.6 * u + size;
  for (const r of rows) { ctx.fillStyle = r.warn ? '#ffb4a3' : cfg.ink; ctx.fillText(r.text, m, y); y += step; }

  if (cfg.on.logo && logo) {
    const s = Math.min(26 * u / logo.naturalWidth, 18 * u / logo.naturalHeight);
    ctx.shadowColor = 'transparent';
    ctx.drawImage(logo, m, m, logo.naturalWidth * s, logo.naturalHeight * s);
  }
  ctx.restore();
}
