const FRESH_MS = 10000;   // vị trí cũ hơn mức này thì lấy lại trước khi in lên ảnh

let stream = null, facing = 'environment', cameraRun = 0;
let torchOn = false;
let fix = null, gpsError = '', watchId = null, timer = null, asking = false;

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
function show(id) { for (const s of ['start', 'cam', 'library', 'review']) $(s).hidden = s !== id; }

function tick() {
  const g = $('gps'), f = freshFix();
  if (f) {
    g.className = f.acc <= 30 ? 'ok' : 'weak';
    g.textContent = f.acc <= 30 ? `Vị trí ±${Math.ceil(f.acc)} m`
      : `Vị trí yếu, ±${Math.ceil(f.acc)} m`;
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
  const vw = v.videoWidth || 3, vh = v.videoHeight || 4, editing = $('cam').classList.contains('editing');
  // Bình thường hiện trọn khung hình; khi chỉnh mẫu thì hiện phần dưới, nơi có dấu.
  const s = editing ? box.clientWidth / vw : Math.min(box.clientWidth / vw, box.clientHeight / vh);
  const w = vw * s, h = vh * s;
  fr.width = w + 'px'; fr.height = h + 'px';
  fr.left = (box.clientWidth - w) / 2 + 'px';
  fr.top = (editing ? box.clientHeight - h : (box.clientHeight - h) / 2) + 'px';
  v.style.transform = `scale(${cropNow()})`;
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
  setUpZoom(track);
}
$('torch').onclick = async () => {
  try {
    await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !torchOn }] });
    torchOn = !torchOn; $('torch').setAttribute('aria-pressed', String(torchOn));
    applyZoom();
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
async function finish(shoot, date) {
  $('busy').textContent = 'Đang chụp, giữ yên máy…'; $('busy').hidden = false;
  try {
    const got = await shoot(), canvas = got.canvas;
    date = got.date || date;
    $('busy').textContent = 'Đang lấy vị trí…';
    const f = freshFix() || await askFix(8000);
    if (cfg.on.addr && f && !addressFor(f)) { $('busy').textContent = 'Đang lấy địa chỉ…'; await findAddress(f, true); }
    await fontsReady;
    drawStamp(canvas.getContext('2d'), canvas.width, canvas.height, date, f);
    const raw = await new Promise(r => canvas.toBlob(r, 'image/jpeg', .95));
    if (!raw) throw new Error('jpeg');
    const photo = {
      id: `${date.getTime()}-${Math.random().toString(36).slice(2, 7)}`, time: date.getTime(), out: false,
      name: `anh_${date.getFullYear()}${p2(date.getMonth() + 1)}${p2(date.getDate())}_${p2(date.getHours())}${p2(date.getMinutes())}${p2(date.getSeconds())}.jpg`,
      blob: addExif(raw, { date, fix: cfg.on.strip ? null : f }), thumb: makeThumb(canvas),
      info: `${canvas.width} × ${canvas.height}, từ ${got.via}`,
      map: f ? `https://www.google.com/maps/search/?api=1&query=${f.lat.toFixed(6)}%2C${f.lng.toFixed(6)}` : '',
    };
    const missing = !f ? 'Ảnh này không có vị trí. ' : cfg.on.addr && !addressFor(f) ? 'Ảnh này không có địa chỉ. ' : '';
    // Mở bảng lưu trước: iPhone chỉ cho mở ngay sau cú bấm chụp. Ảnh đồng thời được cất vào Thư viện của app.
    const saving = cfg.on.autosave ? sendOut([photo]) : null;
    const kept = await keepPhoto(photo);
    toast(missing + (kept ? 'Đã chụp, ảnh nằm trong Thư viện của app.' : 'Máy không cho app giữ ảnh. Anh lưu ảnh ra ngay, đóng app là mất.'));
    if (saving) saving.then(text => { if (text) toast(missing + text); });
  } catch (e) {
    toast('Không tạo được ảnh, anh chụp lại giúp.');
  } finally {
    $('busy').hidden = true;
    if (stream && stream.getVideoTracks()[0].readyState === 'ended') startCamera();
    else if (stream) $('video').play().catch(() => {});
  }
}
let toastTimer = null;
function toast(text) {
  $('toast').textContent = text; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
}
// Mở camera gốc của máy, app đóng dấu sau khi chụp.
function openNative() { stopCamera(); $('file').click(); }
$('shoot').onclick = () => {
  if (!$('busy').hidden) return;
  const v = $('video');
  if (cfg.on.native || !stream || !v.videoWidth) return openNative();
  finish(() => shootInApp(v), new Date());
};
$('file').addEventListener('cancel', () => { if (!$('cam').hidden) startCamera(); });
$('file').onchange = async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  // Chỉ nhận ảnh vừa chụp, để không in giờ và vị trí hiện tại lên ảnh cũ.
  const now = Date.now(), inside = await shotTime(file).catch(() => null);
  if (now - file.lastModified > 120000 || (inside && Math.abs(now - inside) > 600000)) {
    toast('Ảnh này không phải vừa chụp nên app không đóng dấu. Anh chụp ảnh mới.');
  } else {
    await finish(async () => {
      const img = new Image(), url = URL.createObjectURL(file);
      try {
        img.src = url; await img.decode();
        return { canvas: cut(img, img.naturalWidth, img.naturalHeight, img.naturalWidth / img.naturalHeight, 1), via: 'camera của máy' };
      } finally { URL.revokeObjectURL(url); }
    }, inside || new Date(file.lastModified));
  }
  if (!$('cam').hidden && !stream) startCamera();
};
$('flip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; zoom = 1; startCamera(); };

// ---------- Chỉnh mẫu ----------
const TEXTS = ['place', 'project', 'item', 'person', 'note'];
function changed() {
  $('sheetMsg').textContent = saveCfg() ? '' : 'Máy không cho lưu cài đặt, lần sau mở app sẽ mất.';
  drawLive();
}
function editMode(id) {
  for (const s of ['sheet', 'tplSheet']) $(s).hidden = s !== id;
  $('cam').classList.toggle('editing', !!id); drawLive();
}
$('edit').onclick = () => { editMode('sheet'); $('rows').scrollTop = 0; };
$('where').onclick = () => { editMode('sheet'); $('on-place').closest('.row').scrollIntoView(); };
$('done').onclick = $('tplDone').onclick = () => editMode(null);

for (const key of Object.keys(cfg.on)) {
  const box = $('on-' + key);
  box.onchange = () => {
    cfg.on[key] = box.checked; changed();
    if (key === 'addr') { addrTriedAt = 0; tick(); showAddress(); }
    if (key === 'logo' && box.checked && !store.get('logo')) $('logoFile').click();
  };
}
for (const key of TEXTS) {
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
$('addLine').onclick = () => {
  cfg.custom.push({ on: true, text: '' }); drawCustom(); changed();
  $('custom').lastChild.querySelector('[type=text]').focus();
};
$('size').oninput = () => { cfg.size = +$('size').value; changed(); };
for (const [id, list] of [['ink', INKS], ['accent', ACCENTS]]) {
  $(id).replaceChildren(...Object.entries(list).map(([name, color]) => {
    const r = document.createElement('input');
    r.type = 'radio'; r.name = id; r.setAttribute('aria-label', name); r.style.setProperty('--c', color);
    r.value = color;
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

function fillSheet() {
  for (const key of Object.keys(cfg.on)) $('on-' + key).checked = cfg.on[key];
  for (const key of [...TEXTS, 'size']) $(key).value = cfg[key];
  for (const id of ['ink', 'accent']) for (const r of $(id).children) r.checked = r.value === cfg[id];
  drawCustom(); showAddress();
}
fillSheet();

// ---------- Bản mẫu ----------
let templates = [];
try { templates = JSON.parse(store.get('ban-mau')) || []; } catch {}
function drawStyles() {
  $('styles').replaceChildren(...STYLES.map(st => {
    const b = document.createElement('button'), c = document.createElement('canvas'), t = document.createElement('span');
    drawSample(c, st); t.textContent = st.name; b.append(c, t);
    b.onclick = () => {
      Object.assign(cfg, withStyle(st)); fillSheet(); changed();
      const need = [];
      if (cfg.on.logo && !store.get('logo')) need.push('chọn logo');
      for (const [k, label] of [['place', 'địa điểm'], ['project', 'dự án'], ['item', 'hạng mục'], ['person', 'người phụ trách']])
        if (st.on[k] && !cfg[k].trim()) need.push('điền ' + label);
      $('tplMsg').textContent = `Đang dùng mẫu "${st.name}".` + (need.length ? ` Anh bấm biểu tượng cây bút để ${need.join(', ')}. Ô để trống thì không in.` : '');
    };
    return b;
  }));
}
function drawTemplates() {
  $('tplList').replaceChildren(...templates.map((t, i) => {
    const row = document.createElement('div'), use = document.createElement('button'), del = document.createElement('button');
    row.className = 'row'; use.className = 'use'; use.textContent = t.name;
    use.onclick = () => {
      // Giữ nguyên lựa chọn riêng tư và cách lưu của máy, chỉ đổi phần in lên ảnh.
      const { strip, autosave, native } = cfg.on, copy = JSON.parse(JSON.stringify(t.cfg));
      Object.assign(cfg, JSON.parse(JSON.stringify(PLAIN)), copy, { on: { ...PLAIN.on, ...copy.on, strip, autosave, native } });
      fillSheet(); changed(); $('tplMsg').textContent = `Đang dùng mẫu "${t.name}".`;
    };
    del.textContent = 'Xóa';
    twoTap(del, 'Xóa', () => { templates.splice(i, 1); store.set('ban-mau', JSON.stringify(templates)); drawTemplates(); });
    row.append(use, del); return row;
  }));
}
$('tpl').onclick = () => { drawStyles(); drawTemplates(); $('tplMsg').textContent = ''; editMode('tplSheet'); };
$('tplAdd').onclick = () => {
  const name = $('tplName').value.trim();
  if (!name) { $('tplMsg').textContent = 'Anh gõ tên mẫu trước.'; return; }
  const old = templates.findIndex(t => t.name === name), t = { name, cfg: JSON.parse(JSON.stringify(cfg)) };
  if (old < 0) templates.push(t); else templates[old] = t;
  $('tplMsg').textContent = store.set('ban-mau', JSON.stringify(templates)) ? `Đã lưu mẫu "${name}".` : 'Máy không cho lưu mẫu.';
  $('tplName').value = ''; drawTemplates();
};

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
