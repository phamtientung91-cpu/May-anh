// Chụp ảnh tĩnh và thu phóng.
// Mức zoom hiển thị = zoom của camera (nếu máy hỗ trợ) x phần cắt thêm trong app.
const MAX_SIDE = 4096;
let zoom = 1, wideId = null, track = null, photoSize = null;
let base = 1, nativeRange = null, zoomBusy = false;
const bases = {};

const onWide = () => zoom < 1;
const lensBase = () => onWide() && wideId ? .5 : 1;            // ống kính siêu rộng bắt đầu từ 0.5x
const nativeNow = () => nativeRange ? (track.getSettings().zoom || base) / base : 1;
const cropNow = () => Math.max(1, zoom / lensBase() / nativeNow());
const maxZoom = () => nativeRange ? Math.min(10, Math.max(5, nativeRange[1])) : 5;

function setUpZoom(t) {
  track = t; nativeRange = null; base = 1; photoSize = null;
  const caps = t.getCapabilities ? t.getCapabilities() : {}, now = t.getSettings();
  if (caps.zoom && caps.zoom.max > caps.zoom.min) {
    // Mức zoom lúc mở ống kính này lần đầu là 1x; mở lại thì dùng đúng mốc đó.
    const id = now.deviceId || facing;
    base = bases[id] ||= now.zoom || 1;
    nativeRange = [caps.zoom.min / base, caps.zoom.max / base];
  }
  if (window.ImageCapture && ImageCapture.prototype.takePhoto) {
    photoSize = {};
    new ImageCapture(t).getPhotoCapabilities().then(c => {
      if (track === t && c.imageWidth && c.imageHeight && c.imageWidth.max)
        photoSize = { imageWidth: Math.min(c.imageWidth.max, 4032), imageHeight: Math.min(c.imageHeight.max, 4032) };
    }).catch(() => {});
  }
  applyZoom();
}
async function applyZoom() {
  drawLive(); drawZoom();
  if (!nativeRange || zoomBusy) return;
  zoomBusy = true;
  const t = track, want = zoom;
  const target = Math.min(nativeRange[1], Math.max(Math.max(1, nativeRange[0]), want / lensBase())) * base;
  try { await t.applyConstraints({ advanced: [{ zoom: target, ...(torchOn ? { torch: true } : {}) }] }); }
  catch { if (t === track) nativeRange = null; }               // không được thì cắt trong app
  zoomBusy = false;
  drawLive();
  if (t === track && want !== zoom) applyZoom();
}
function setZoom(z, done) {
  const wasWide = onWide(), low = wideId ? .5 : 1;
  z = Math.min(maxZoom(), Math.max(low, z));
  if (!done) z = wasWide ? Math.min(z, .99) : Math.max(z, 1);  // chỉ đổi ống kính khi thả tay
  zoom = Math.round(z * 100) / 100;
  if (onWide() !== wasWide) startCamera(); else applyZoom();
}
function drawZoom() {
  const list = wideId ? [2, 1, .5] : [2, 1];
  if ($('zoom').children.length !== list.length) $('zoom').replaceChildren(...list.map(z => {
    const b = document.createElement('button');
    b.dataset.z = z; b.onclick = () => setZoom(z, true);
    return b;
  }));
  const active = zoom < 1 ? .5 : zoom < 2 ? 1 : 2;
  for (const b of $('zoom').children) {
    const z = +b.dataset.z, on = z === active, shown = on ? Math.round(zoom * 10) / 10 : z;
    b.textContent = on ? shown + 'x' : String(z);
    b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', shown + 'x');
  }
}

// Chụm hai ngón trên khung ngắm. Chặn trình duyệt phóng to cả trang.
let pinch = null;
const gap = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
$('view').addEventListener('touchstart', e => {
  if (e.touches.length !== 2) return;
  e.preventDefault(); pinch = { gap: Math.max(1, gap(e.touches)), zoom, want: zoom };
}, { passive: false });
$('view').addEventListener('touchmove', e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault(); pinch.want = pinch.zoom * gap(e.touches) / pinch.gap; setZoom(pinch.want, false);
}, { passive: false });
for (const type of ['touchend', 'touchcancel']) $('view').addEventListener(type, () => {
  if (!pinch) return;
  let z = pinch.want; pinch = null;
  if (z > .9 && z < 1) z = 1;
  else if (z <= .9 && wideId && !onWide()) z = Math.max(.5, z);
  setZoom(z, true);
});
for (const type of ['gesturestart', 'gesturechange']) $('cam').addEventListener(type, e => e.preventDefault());

// ---------- Lấy ảnh ----------
// Cắt giữa ảnh theo đúng tỉ lệ khung ngắm rồi theo mức zoom.
function cut(src, w, h, ratio, z) {
  let cw = w, ch = h;
  if (w / h > ratio) cw = h * ratio; else ch = w / ratio;
  cw /= z; ch /= z;
  const k = Math.min(1, MAX_SIDE / Math.max(cw, ch)), c = document.createElement('canvas');
  c.width = Math.round(cw * k); c.height = Math.round(ch * k);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, c.width, c.height);
  return c;
}
const tiny = (src, w, h, ratio, z) => {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  c.getContext('2d').drawImage(cut(src, w, h, ratio, z), 0, 0, 32, 32);
  const d = c.getContext('2d').getImageData(0, 0, 32, 32).data, g = [];
  for (let i = 0; i < d.length; i += 4) g.push(d[i] + d[i + 1] + d[i + 2]);
  const mean = g.reduce((a, b) => a + b) / g.length;
  return g.map(v => v - mean);
};
const differ = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0);

async function takeStill(v) {
  if (!photoSize) return null;
  const limit = ms => new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms));
  const ic = new ImageCapture(track), native = nativeNow(), crop = cropNow(), ratio = v.videoWidth / v.videoHeight;
  let url = '';
  try {
    const before = native > 1.05 ? tiny(v, v.videoWidth, v.videoHeight, ratio, 1) : null;
    let blob;
    try { blob = await Promise.race([ic.takePhoto(photoSize), limit(5000)]); }
    catch (e) { if (e.message === 'timeout') throw e; blob = await Promise.race([ic.takePhoto(), limit(4000)]); }
    const img = new Image();
    img.src = url = URL.createObjectURL(blob); await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight;
    if ((w > h) !== (ratio > 1) || w * h < v.videoWidth * v.videoHeight * .8) return null;   // không hơn khung hình video
    let z = crop;
    // Có máy trả ảnh chưa áp zoom của camera: so với khung ngắm để cắt cho đúng.
    if (before && differ(tiny(img, w, h, ratio, native), before) < differ(tiny(img, w, h, ratio, 1), before)) z *= native;
    return cut(img, w, h, ratio, z);
  } catch { return null; }
  finally { if (url) URL.revokeObjectURL(url); }
}
async function shootInApp(v) {
  const still = await takeStill(v);
  if (still) return { canvas: still, via: 'ảnh chụp' };
  return { canvas: cut(v, v.videoWidth, v.videoHeight, v.videoWidth / v.videoHeight, cropNow()), via: 'khung hình video', date: new Date() };
}

// Giờ chụp ghi trong ảnh của camera máy, nếu có.
async function shotTime(file) {
  const text = new TextDecoder('latin1').decode(await file.slice(0, 131072).arrayBuffer());
  const m = [...text.matchAll(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/g)].pop();
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number), t = new Date(y, mo - 1, d, h, mi, s);
  return isNaN(t) ? null : t;
}
