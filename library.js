// Thư viện trong app: ảnh nằm trong IndexedDB trên máy, cho tới khi người dùng xóa.
// Web trên iPhone không ghi thẳng vào app Ảnh được, nên lưu ra ngoài phải qua bảng chia sẻ của máy.
const $ = id => document.getElementById(id);
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let photos = [], picked = new Set(), current = null, dbOpen = null;

function db() {
  return dbOpen ||= new Promise((ok, no) => {
    const r = indexedDB.open('anh-dinh-vi', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result); r.onerror = () => { dbOpen = null; no(r.error); };
  });
}
async function dbDo(mode, work) {
  const tx = (await db()).transaction('photos', mode), r = work(tx.objectStore('photos'));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(r && r.result); tx.onerror = tx.onabort = () => no(tx.error); });
}
async function keepPhoto(p) {
  photos.unshift(p); drawDock();
  try { await dbDo('readwrite', s => s.put(p)); return true; } catch { return false; }
}
async function loadPhotos() {
  try {
    const saved = await dbDo('readonly', s => s.getAll());
    const have = new Set(photos.map(p => p.id));
    photos = photos.concat(saved.filter(p => !have.has(p.id))).sort((a, b) => b.time - a.time);
  } catch {}
  drawDock();
}
async function removePhotos(list) {
  const ids = new Set(list.map(p => p.id));
  try { await dbDo('readwrite', s => { for (const id of ids) s.delete(id); }); } catch { return false; }
  photos = photos.filter(p => !ids.has(p.id)); drawDock();
  return true;
}
function makeThumb(canvas) {
  const c = document.createElement('canvas'), side = Math.min(canvas.width, canvas.height);
  c.width = c.height = 260;
  c.getContext('2d').drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, 260, 260);
  return c.toDataURL('image/jpeg', .75);
}

// Đưa ảnh ra ngoài app. Trả về câu báo kết quả.
async function sendOut(list) {
  const files = list.map(p => new File([p.blob], p.name, { type: 'image/jpeg' }));
  if (isIos && navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); }
    catch (e) {
      return e.name === 'AbortError' ? 'Anh đã đóng bảng lưu. Ảnh vẫn còn trong Thư viện của app.'
        : 'iPhone chưa mở được bảng lưu. Anh bấm nút xanh "chưa lưu" để lưu.';
    }
    await markOut(list);
    return 'Xong. Nếu anh chọn "Lưu hình ảnh" thì ảnh đã nằm trong app Ảnh.';
  }
  for (const f of files) {
    const a = document.createElement('a'), url = URL.createObjectURL(f);
    a.href = url; a.download = f.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  await markOut(list);
  return 'Đang tải ảnh về mục Tải về (Download).';
}
async function markOut(list) {
  for (const p of list) p.out = true;
  drawDock();
  try { await dbDo('readwrite', s => { for (const p of list) if (photos.includes(p)) s.put(p); }); } catch {}
}
const waiting = () => photos.filter(p => !p.out);

function drawDock() {
  const n = waiting().length;
  $('strip').disabled = !n;
  $('strip').textContent = `Lưu ${n} ảnh chưa lưu →`;
  $('libThumb').style.backgroundImage = photos[0] ? `url(${photos[0].thumb})` : '';
  if (!$('library').hidden) drawLibrary();
}
function drawLibrary() {
  picked = new Set([...picked].filter(p => photos.includes(p)));
  $('photos').replaceChildren(...photos.map(p => {
    const cell = document.createElement('div'), open = document.createElement('button'), box = document.createElement('input');
    const when = new Date(p.time).toLocaleString('vi-VN');
    cell.className = 'shot';
    open.style.backgroundImage = `url(${p.thumb})`; open.setAttribute('aria-label', 'Xem ảnh ' + when);
    open.onclick = () => openPhoto(p);
    box.type = 'checkbox'; box.checked = picked.has(p); box.setAttribute('aria-label', 'Chọn ảnh ' + when);
    box.onchange = () => { if (box.checked) picked.add(p); else picked.delete(p); drawActions(); };
    cell.append(open, box);
    if (!p.out) { const tag = document.createElement('span'); tag.textContent = 'Chưa lưu'; cell.append(tag); }
    return cell;
  }));
  drawActions();
}
function drawActions() {
  const n = picked.size;
  $('libSave').disabled = $('libDel').disabled = !n;
  $('libSave').textContent = n ? `Lưu ${n} ảnh` : "Lưu ảnh";
  $('libDel').dispatchEvent(new Event('reset'));
  $('pick').disabled = !waiting().length;
}
// Nút xóa phải bấm hai lần.
function twoTap(button, label, run) {
  let armed = false, timer = null;
  const reset = () => { armed = false; clearTimeout(timer); button.textContent = label; };
  button.addEventListener('reset', reset);
  button.onclick = () => {
    if (armed) { reset(); run(); return; }
    armed = true; button.textContent = 'Bấm lại để xóa'; timer = setTimeout(reset, 4000);
  };
}
function openLibrary() { closeCam(); picked.clear(); $('libMsg').textContent = ''; show('library'); drawLibrary(); }
function openPhoto(p) {
  current = p;
  if ($('photo').src) URL.revokeObjectURL($('photo').src);
  $('photo').src = URL.createObjectURL(p.blob);
  $('photoTime').textContent = new Date(p.time).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
  $('mapRow').hidden = !p.map;
  if (p.map) $('map').href = p.map; else $('map').removeAttribute('href');
  $('photoInfo').textContent = [p.info, (p.blob.size / 1048576).toFixed(1).replace('.', ',') + ' MB'].filter(Boolean).join(', ');
  $('saveMsg').textContent = ''; $('oneDel').dispatchEvent(new Event('reset'));
  show('review');
}

$('lib').onclick = openLibrary;
$('libBack').onclick = () => openCam();
$('strip').onclick = async () => toast(await sendOut(waiting()));
$('pick').onclick = () => { picked = new Set(waiting()); drawLibrary(); };
$('libSave').onclick = async () => { $('libMsg').textContent = await sendOut(photos.filter(p => picked.has(p))); };
twoTap($('libDel'), 'Xóa', async () => {
  const list = [...picked];
  $('libMsg').textContent = await removePhotos(list) ? `Đã xóa ${list.length} ảnh khỏi app.` : 'Không xóa được, anh thử lại.';
});
$('again').onclick = () => { show('library'); drawLibrary(); };
$('save').onclick = async () => { $('saveMsg').textContent = await sendOut([current]); };
twoTap($('oneDel'), 'Xóa', async () => {
  if (await removePhotos([current])) { show('library'); drawLibrary(); $('libMsg').textContent = 'Đã xóa 1 ảnh khỏi app.'; }
  else $('saveMsg').textContent = 'Không xóa được, anh thử lại.';
});
$('copyMap').onclick = async () => {
  try { await navigator.clipboard.writeText($('map').href); $('saveMsg').textContent = 'Đã chép link vị trí. Anh dán vào Zalo hoặc tin nhắn.'; }
  catch { $('saveMsg').textContent = 'Không chép được link. Anh bấm giữ nút Mở Google Maps để chép.'; }
};
$('autosaveLabel').textContent = isIos ? 'Mở bảng lưu ngay sau khi chụp' : 'Tự tải ảnh về ngay sau khi chụp';
loadPhotos();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
