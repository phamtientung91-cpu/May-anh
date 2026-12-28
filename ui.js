const $ = id => document.getElementById(id);
const FRESH_MS = 10000;   // vị trí cũ hơn mức này thì lấy lại trước khi in lên ảnh
const MAX_SIDE = 4096;

let stream = null, facing = 'environment', cameraRun = 0;
let zoom = 1, wideId = null, torchOn = false;
let fix = null, gpsError = '', watchId = null, timer = null, asking = false;
let shot = null;          // { blob, name }

// ---------- Vị trí ----------
function setFix(pos) {
  if (Date.now() - pos.timestamp > 60000) return false;   // máy trả lại vị trí cũ
  const { latitude: lat, longitude: lng, accuracy: acc, altitude: alt, altitudeAccuracy: altAcc } = pos.coords;
  fix = { lat, lng, acc, alt, altAcc, at: Date.now() };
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
  if (cfg.on.addr) {
    if (f) findAddress(f).then(showAddress);
    if (f && !addressFor(f)) g.textContent += '. ' + (addrRun ? 'Đang lấy địa chỉ…' : addrError || 'Chờ lấy địa chỉ mới…');
    showAddress();
  }
  drawLive();
}
function showAddress() {
  $('addrBox').hidden = !cfg.on.addr;
  const f = freshFix(), text = addressFor(f);
  if (document.activeElement !== $('addr') && f) $('addr').value = text;
  $('addrMsg').textContent = !f ? 'Đang chờ vị trí…' : text ? '' : addrRun ? 'Đang lấy địa chỉ…' : addrError || 'Chờ lấy địa chỉ mới…';
}
function drawLive() {
  const v = $('video'), c = $('live'), box = $('view'), fr = $('frame').style;
  const vw = v.videoWidth || 3, vh = v.videoHeight || 4, editing = !$('sheet').hidden;
  // Bình thường hiện trọn khung hình; khi chỉnh mẫu thì hiện phần dưới, nơi có dấu.
  const s = editing ? box.clientWidth / vw : Math.min(box.clientWidth / vw, box.clientHeight / vh);
  const w = vw * s, h = vh * s;
  fr.width = w + 'px'; fr.height = h + 'px';
  fr.left = (box.clientWidth - w) / 2 + 'px';
  fr.top = (editing ? box.clientHeight - h : (box.clientHeight - h) / 2) + 'px';
  v.style.transform = `scale(${Math.max(1, zoom)})`;
  const k = 1280 / Math.max(vw, vh);
  c.width = Math.round(vw * k); c.height = Math.round(vh * k);
  drawStamp(c.getContext('2d'), c.width, c.height, new Date(), freshFix());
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
      video: { ...(zoom < 1 && wideId ? { deviceId: { exact: wideId } } : { facingMode: { ideal: facing } }),
        width: { ideal: 4032 }, height: { ideal: 3024 } } });
    if (run !== cameraRun) { s.getTracks().forEach(t => t.stop()); return; }
    stream = s;
    $('video').srcObject = s;
    await $('video').play();
    if (run !== cameraRun) return;
    store.set('da-mo', '1');
    await setUpControls(run);
    drawLive();
  } catch (e) {
    if (run !== cameraRun) return;
    $('noCam').textContent = e.name === 'NotAllowedError'
      ? 'Chưa được cấp quyền camera. Cấp quyền trong cài đặt trình duyệt, hoặc bấm nút tròn để chụp bằng camera của máy.'
      : 'Không mở được camera trong app. Bấm nút tròn để chụp bằng camera của máy.';
    $('noCam').hidden = false;
  }
}
// Chỉ hiện nút mà camera của máy thật sự hỗ trợ.
async function setUpControls(run) {
  const track = stream.getVideoTracks()[0];
  torchOn = false; $('torch').setAttribute('aria-pressed', 'false');
  $('torch').hidden = !(track.getCapabilities && track.getCapabilities().torch);
  let cams = [];
  try { cams = await navigator.mediaDevices.enumerateDevices(); } catch {}
  if (run !== cameraRun) return;
  const wide = cams.find(d => d.kind === 'videoinput' && /ultra|siêu rộng|cực rộng/i.test(d.label) && !/front|trước/i.test(d.label));
  wideId = facing === 'environment' && wide ? wide.deviceId : null;
  $('zoom').replaceChildren(...[2, 1, ...(wideId ? [.5] : [])].map(z => {
    const b = document.createElement('button');
    b.textContent = z + 'x'; b.setAttribute('aria-pressed', String(z === zoom));
    b.onclick = () => {
      const lens = (z < 1) !== (zoom < 1);
      zoom = z;
      for (const o of $('zoom').children) o.setAttribute('aria-pressed', String(o === b));
      if (lens) startCamera(); else drawLive();
    };
    return b;
  }));
}
$('torch').onclick = async () => {
  try {
    await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !torchOn }] });
    torchOn = !torchOn; $('torch').setAttribute('aria-pressed', String(torchOn));
  } catch { $('torch').hidden = true; }
};
$('grid').onclick = () => {
  const on = $('lines').hidden;
  $('lines').hidden = !on; $('grid').setAttribute('aria-pressed', String(on)); store.set('luoi', on ? '1' : '');
};
async function openCam() {
  show('cam');
  startGps(); tick();
  clearInterval(timer); timer = setInterval(tick, 1000);
  await startCamera();
}
function closeCam() { clearInterval(timer); stopCamera(); stopGps(); }

// ---------- Chụp ----------
async function finish(canvas, date) {
  $('busy').textContent = 'Đang lấy vị trí…'; $('busy').hidden = false;
  try {
    const f = freshFix() || await askFix(8000);
    if (cfg.on.addr && f && !addressFor(f)) { $('busy').textContent = 'Đang lấy địa chỉ…'; await findAddress(f, true); }
    await fontsReady;
    drawStamp(canvas.getContext('2d'), canvas.width, canvas.height, date, f);
    const raw = await new Promise(r => canvas.toBlob(r, 'image/jpeg', .92));
    if (!raw) throw new Error('jpeg');
    const name = `anh_${date.getFullYear()}${p2(date.getMonth() + 1)}${p2(date.getDate())}_${p2(date.getHours())}${p2(date.getMinutes())}${p2(date.getSeconds())}.jpg`;
    shot = { blob: addExif(raw, { date, fix: cfg.on.strip ? null : f }), name };
    if ($('photo').src) URL.revokeObjectURL($('photo').src);
    $('photo').src = URL.createObjectURL(shot.blob);
    $('saveMsg').textContent = f ? (cfg.on.addr && !addressFor(f) ? 'Ảnh này không có địa chỉ. ' + addrError : '') : 'Ảnh này không có vị trí. Nếu cần tọa độ, hãy bật GPS rồi chụp lại.';
    // Tọa độ chỉ sang Google khi người dùng tự bấm.
    $('mapRow').hidden = !f;
    if (f) $('map').href = `https://www.google.com/maps/search/?api=1&query=${f.lat.toFixed(6)}%2C${f.lng.toFixed(6)}`;
    $('share').hidden = isIos || !canShare();
    if (isIos && canShare()) $('save').textContent = 'Lưu hoặc gửi ảnh';
    closeCam(); show('review');
  } catch (e) {
    $('gps').className = ''; $('gps').textContent = 'Không tạo được ảnh, anh chụp lại giúp.';
  } finally { $('busy').hidden = true; }
}
function toCanvas(src, w, h, z = 1) {
  const sw = w / z, sh = h / z, sx = (w - sw) / 2, sy = (h - sh) / 2;
  w = sw; h = sh;
  const k = Math.min(1, MAX_SIDE / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}
$('shoot').onclick = () => {
  if (!$('busy').hidden) return;
  const v = $('video');
  if (stream && v.videoWidth) finish(toCanvas(v, v.videoWidth, v.videoHeight, Math.max(1, zoom)), new Date());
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
$('copyMap').onclick = async () => {
  try { await navigator.clipboard.writeText($('map').href); $('saveMsg').textContent = 'Đã chép link vị trí. Anh dán vào Zalo hoặc tin nhắn.'; }
  catch { $('saveMsg').textContent = 'Không chép được link. Anh bấm giữ nút Mở Google Maps để chép.'; }
};
$('again').onclick = () => { shot = null; openCam(); };
$('flip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; zoom = 1; startCamera(); };

// ---------- Chỉnh mẫu ----------
function changed() {
  $('sheetMsg').textContent = saveCfg() ? '' : 'Máy không cho lưu cài đặt, lần sau mở app sẽ mất.';
  drawLive();
}
function editMode(on) {
  $('sheet').hidden = !on; $('cam').classList.toggle('editing', on); drawLive();
}
$('edit').onclick = () => editMode(true);
$('done').onclick = () => editMode(false);

for (const key of ['logo', 'place', 'addr', 'coords', 'alt', 'note', 'strip']) {
  const box = $('on-' + key);
  box.checked = cfg.on[key];
  box.onchange = () => {
    cfg.on[key] = box.checked; changed();
    if (key === 'addr') { addrTriedAt = 0; tick(); showAddress(); }
    if (key === 'logo' && box.checked && !store.get('logo')) $('logoFile').click();
  };
}
for (const key of ['place', 'note']) {
  $(key).value = cfg[key];
  $(key).oninput = () => {
    cfg[key] = $(key).value;
    cfg.on[key] = $('on-' + key).checked = !!cfg[key].trim();
    changed();
  };
}
$('addr').oninput = () => {
  const f = freshFix();
  if (f) { setAddress($('addr').value.trim(), f, true); drawLive(); }
  else $('addrMsg').textContent = 'Chưa có vị trí nên chưa lưu được phần sửa.';
};
showAddress();
function drawCustom() {
  $('custom').replaceChildren(...cfg.custom.map((c, i) => {
    const row = document.createElement('div'), on = document.createElement('input'), text = document.createElement('input'), del = document.createElement('button');
    row.className = 'row';
    on.type = 'checkbox'; on.checked = c.on; on.setAttribute('aria-label', 'In dòng tùy chỉnh ' + (i + 1));
    on.onchange = () => { c.on = on.checked; changed(); };
    text.type = 'text'; text.maxLength = 120; text.value = c.text; text.placeholder = 'Ví dụ: Hạng mục: Móng M1';
    text.setAttribute('aria-label', 'Nội dung dòng tùy chỉnh ' + (i + 1));
    text.oninput = () => { c.text = text.value; changed(); };
    del.textContent = 'Xóa'; del.onclick = () => { cfg.custom.splice(i, 1); drawCustom(); changed(); };
    row.append(on, text, del);
    return row;
  }));
  $('addLine').hidden = cfg.custom.length >= 5;
}
drawCustom();
$('addLine').onclick = () => {
  cfg.custom.push({ on: true, text: '' }); drawCustom(); changed();
  $('custom').lastChild.querySelector('[type=text]').focus();
};
$('size').value = cfg.size;
$('size').oninput = () => { cfg.size = +$('size').value; changed(); };
for (const [id, list] of [['ink', INKS], ['accent', ACCENTS]]) {
  $(id).replaceChildren(...Object.entries(list).map(([name, color]) => {
    const r = document.createElement('input');
    r.type = 'radio'; r.name = id; r.setAttribute('aria-label', name); r.style.setProperty('--c', color);
    r.checked = cfg[id] === color;
    r.onchange = () => { cfg[id] = color; changed(); };
    return r;
  }));
}
function showLogo() {
  const src = store.get('logo');
  $('logoImg').hidden = !src;
  if (src) $('logoImg').src = src;
}
showLogo();
$('pickLogo').onclick = () => $('logoFile').click();
$('logoFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  const img = new Image(), url = URL.createObjectURL(file);
  try {
    img.src = url; await img.decode();
    const k = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const src = c.toDataURL('image/png'), small = new Image();
    small.src = src; await small.decode();
    logo = small; cfg.on.logo = $('on-logo').checked = true;
    const kept = store.set('logo', src);
    changed(); showLogo();
    if (!kept) $('sheetMsg').textContent = 'Logo dùng được lần này nhưng máy không cho lưu lại.';
  } catch { $('sheetMsg').textContent = 'Không đọc được ảnh logo này.'; }
  finally { URL.revokeObjectURL(url); }
};
addEventListener('resize', () => { if (!$('cam').hidden) drawLive(); });

// ---------- Khởi động ----------
$('install').hidden = !isIos || navigator.standalone === true;
$('open').onclick = () => {
  if (!isSecureContext) { $('startMsg').textContent = 'Trang phải mở bằng địa chỉ https thì mới dùng được camera và vị trí.'; return; }
  openCam();
};
document.addEventListener('visibilitychange', () => {
  if ($('cam').hidden) return;
  if (document.hidden) closeCam(); else openCam();
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
if (store.get('luoi')) $('grid').click();
fontsReady.then(() => { if (!$('cam').hidden) drawLive(); });
if (store.get('da-mo') && isSecureContext) addEventListener('load', openCam);   // lần sau vào thẳng camera
