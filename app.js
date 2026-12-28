const $ = id => document.getElementById(id);
const FRESH_MS = 10000;   // vị trí cũ hơn mức này thì lấy lại trước khi in lên ảnh
const MAX_SIDE = 4096;

let stream = null, facing = 'environment', cameraRun = 0;
let fix = null, gpsError = '', watchId = null, timer = null, asking = false;
let shot = null;          // { blob, name }

// ---------- Vị trí ----------
function setFix(pos) {
  if (Date.now() - pos.timestamp > 60000) return false;   // máy trả lại vị trí cũ
  const { latitude: lat, longitude: lng, accuracy: acc } = pos.coords;
  fix = { lat, lng, acc, at: Date.now() };
  gpsError = '';
  return true;
}
function setGpsError(e) {
  gpsError = e.code === 1
    ? 'Chưa được cấp quyền vị trí. Bật quyền trong cài đặt trình duyệt.'
    : 'Chưa bắt được vị trí. Kiểm tra GPS đã bật, ra chỗ thoáng.';
  if (e.code === 1) fix = null;
}
const freshFix = () => fix && Date.now() - fix.at <= FRESH_MS ? fix : null;

function askFix(timeout) {
  return new Promise(done => {
    if (!navigator.geolocation) return done(null);
    navigator.geolocation.getCurrentPosition(
      p => done(setFix(p) ? fix : null),
      e => { setGpsError(e); done(null); },
      { enableHighAccuracy: true, maximumAge: 0, timeout });
  });
}
function startGps() {
  if (!navigator.geolocation) { gpsError = 'Trình duyệt này không hỗ trợ định vị.'; return; }
  if (watchId === null) watchId = navigator.geolocation.watchPosition(setFix, setGpsError,
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function stopGps() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

// ---------- Dấu in lên ảnh ----------
const p2 = n => String(n).padStart(2, '0');
const DAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];

function stampLines(date, f) {
  const off = -date.getTimezoneOffset(), a = Math.abs(off);
  const zone = `GMT${off < 0 ? '-' : '+'}${Math.floor(a / 60)}${a % 60 ? ':' + p2(a % 60) : ''}`;
  const lines = [
    { big: true, text: `${p2(date.getDate())}/${p2(date.getMonth() + 1)}/${date.getFullYear()}  ${p2(date.getHours())}:${p2(date.getMinutes())}:${p2(date.getSeconds())}` },
    { text: `${DAYS[date.getDay()]}, ${zone}` },
    f ? { text: `Tọa độ: ${f.lat.toFixed(6)}, ${f.lng.toFixed(6)} (±${Math.ceil(f.acc)} m)` }
      : { text: 'KHÔNG LẤY ĐƯỢC VỊ TRÍ', warn: true },
  ];
  const site = $('site').value.trim(), note = $('note').value.trim();
  if (site) lines.push({ text: site });
  if (note) lines.push({ text: note });
  return lines;
}
function wrap(ctx, text, max) {
  const out = []; let line = '';
  for (const word of text.split(/ (?! )/)) {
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
  const u = Math.min(w, h) / 100, pad = 2.5 * u, rows = [];
  for (const l of stampLines(date, f)) {
    const size = (l.big ? 5.4 : 3.5) * u;
    const font = `${l.big || l.warn ? 700 : 500} ${size}px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif`;
    ctx.font = font;
    for (const text of wrap(ctx, l.text, w - 4 * pad)) rows.push({ text, font, size, warn: l.warn, w: ctx.measureText(text).width });
  }
  const boxW = Math.max(...rows.map(r => r.w)) + 2 * pad;
  const boxH = rows.reduce((s, r) => s + r.size * 1.35, 0) + 1.6 * pad;
  ctx.fillStyle = 'rgba(0,0,0,.62)';
  ctx.fillRect(pad, h - pad - boxH, boxW, boxH);
  ctx.textBaseline = 'middle';
  let y = h - pad - boxH + .8 * pad;
  for (const r of rows) {
    ctx.font = r.font;
    ctx.fillStyle = r.warn ? '#ffb4a3' : '#fff';
    ctx.fillText(r.text, 2 * pad, y + r.size * .675);
    y += r.size * 1.35;
  }
}

// ---------- Màn hình camera ----------
function show(id) { for (const s of ['start', 'cam', 'review']) $(s).hidden = s !== id; }

function tick() {
  const g = $('gps'), f = freshFix();
  if (f) {
    g.className = f.acc <= 30 ? 'ok' : 'weak';
    g.textContent = f.acc <= 30 ? `Đã có vị trí, sai số ±${Math.ceil(f.acc)} m`
      : `Vị trí còn yếu, sai số ±${Math.ceil(f.acc)} m. Chờ thêm hoặc ra chỗ thoáng.`;
  } else {
    g.className = ''; g.textContent = gpsError || 'Đang tìm vị trí…';
    if (!asking) { asking = true; askFix(15000).then(() => { asking = false; }); }
  }
  const v = $('video'), c = $('live');
  if (!v.videoWidth) { c.width = c.width; return; }
  const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
  c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  drawStamp(c.getContext('2d'), c.width, c.height, new Date(), f);
}
function stopCamera() {
  cameraRun++;
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; $('video').srcObject = null;
}
async function startCamera() {
  stopCamera();
  const run = cameraRun;
  $('noCam').hidden = true;
  try {
    if (!navigator.mediaDevices) throw new Error('unsupported');
    const s = await navigator.mediaDevices.getUserMedia({ audio: false,
      video: { facingMode: { ideal: facing }, width: { ideal: 4096 }, height: { ideal: 3072 } } });
    if (run !== cameraRun) { s.getTracks().forEach(t => t.stop()); return; }
    stream = s;
    $('video').srcObject = s;
    await $('video').play();
  } catch (e) {
    if (run !== cameraRun) return;
    $('noCam').textContent = e.name === 'NotAllowedError'
      ? 'Chưa được cấp quyền camera. Cấp quyền trong cài đặt trình duyệt, hoặc bấm nút tròn để chụp bằng camera của máy.'
      : 'Không mở được camera trong app. Bấm nút tròn để chụp bằng camera của máy.';
    $('noCam').hidden = false;
  }
}
async function openCam() {
  show('cam');
  startGps(); tick();
  clearInterval(timer); timer = setInterval(tick, 1000);
  await startCamera();
}
function closeCam() { clearInterval(timer); stopCamera(); stopGps(); }

// ---------- Chụp ----------
async function finish(canvas, date) {
  $('busy').hidden = false;
  try {
    const f = freshFix() || await askFix(8000);
    drawStamp(canvas.getContext('2d'), canvas.width, canvas.height, date, f);
    const raw = await new Promise(r => canvas.toBlob(r, 'image/jpeg', .92));
    if (!raw) throw new Error('jpeg');
    const name = `anh_${date.getFullYear()}${p2(date.getMonth() + 1)}${p2(date.getDate())}_${p2(date.getHours())}${p2(date.getMinutes())}${p2(date.getSeconds())}.jpg`;
    shot = { blob: addExif(raw, { date, fix: f }), name };
    if ($('photo').src) URL.revokeObjectURL($('photo').src);
    $('photo').src = URL.createObjectURL(shot.blob);
    $('saveMsg').textContent = f ? '' : 'Ảnh này không có vị trí. Nếu cần tọa độ, hãy bật GPS rồi chụp lại.';
    $('share').hidden = isIos || !canShare();
    if (isIos && canShare()) $('save').textContent = 'Lưu hoặc gửi ảnh';
    closeCam(); show('review');
  } catch (e) {
    $('gps').className = ''; $('gps').textContent = 'Không tạo được ảnh, anh chụp lại giúp.';
  } finally { $('busy').hidden = true; }
}
function toCanvas(src, w, h) {
  const k = Math.min(1, MAX_SIDE / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}
$('shoot').onclick = () => {
  if (!$('busy').hidden) return;
  const v = $('video');
  if (stream && v.videoWidth) finish(toCanvas(v, v.videoWidth, v.videoHeight), new Date());
  else $('file').click();
};
$('file').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  // Chỉ nhận ảnh vừa chụp, để không in giờ và vị trí hiện tại lên ảnh cũ.
  if (Math.abs(Date.now() - file.lastModified) > 120000) {
    $('noCam').textContent = 'Ảnh này không phải vừa chụp nên app không in vị trí hiện tại lên. Anh bấm nút tròn và chụp ảnh mới.';
    $('noCam').hidden = false; return;
  }
  const img = new Image(), url = URL.createObjectURL(file);
  try {
    img.src = url; await img.decode();
    await finish(toCanvas(img, img.naturalWidth, img.naturalHeight), new Date(file.lastModified));
  } catch { $('noCam').textContent = 'Không đọc được ảnh này.'; $('noCam').hidden = false; }
  finally { URL.revokeObjectURL(url); }
};

// ---------- Lưu ----------
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const shotFile = () => new File([shot.blob], shot.name, { type: 'image/jpeg' });
const canShare = () => !!(navigator.canShare && navigator.canShare({ files: [shotFile()] }));
async function shareShot(doneText) {
  try { await navigator.share({ files: [shotFile()] }); $('saveMsg').textContent = doneText; }
  catch (e) { $('saveMsg').textContent = e.name === 'AbortError' ? 'Đã đóng bảng chia sẻ. Nếu chưa lưu thì ảnh chưa có trong máy.' : 'Không mở được bảng chia sẻ.'; }
}
$('save').onclick = () => {
  if (isIos && canShare()) return shareShot('Nếu anh đã chọn "Lưu hình ảnh" thì ảnh nằm trong app Ảnh.');
  const a = document.createElement('a'), url = URL.createObjectURL(shot.blob);
  a.href = url; a.download = shot.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  $('saveMsg').textContent = `Đang tải ${shot.name} về mục Tải về (Download).`;
};
$('share').onclick = () => shareShot('Đã chuyển ảnh sang ứng dụng anh chọn.');
$('again').onclick = () => { shot = null; openCam(); };
$('back').onclick = () => { closeCam(); show('start'); };
$('flip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; startCamera(); };

// ---------- Khởi động ----------
$('install').hidden = !isIos || navigator.standalone === true;
for (const id of ['site', 'note']) {
  try { $(id).value = localStorage.getItem('anh-dinh-vi.' + id) || ''; } catch {}
  $(id).oninput = () => { try { localStorage.setItem('anh-dinh-vi.' + id, $(id).value); } catch {} };
}
$('open').onclick = () => {
  if (!isSecureContext) { $('startMsg').textContent = 'Trang phải mở bằng địa chỉ https thì mới dùng được camera và vị trí.'; return; }
  openCam();
};
document.addEventListener('visibilitychange', () => {
  if ($('cam').hidden) return;
  if (document.hidden) closeCam(); else openCam();
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
