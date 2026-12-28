// Đổi tọa độ ra địa chỉ bằng Nominatim của OpenStreetMap. Chỉ chạy khi người dùng bật mục "Tự điền địa chỉ".
// Điều khoản: https://operations.osmfoundation.org/policies/nominatim/ (tối đa 1 lần/giây, lưu lại kết quả,
// ghi nguồn, không gọi định kỳ). Vì vậy app chỉ hỏi lại khi đã đi quá 50 m so với lần trước.
const NOMINATIM = 'https://nominatim.openstreetmap.org/reverse';
const MOVE_M = 50, RETRY_MS = 30000;

let addr = null;          // { text, lat, lng, manual }
let addrError = '', addrTriedAt = 0, addrRun = null;
try { addr = JSON.parse(store.get('dia-chi')); } catch {}

function metres(a, b) {
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos((a.lat + b.lat) / 2 * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371000;
}
// Chỉ dùng địa chỉ khi máy vẫn ở gần nơi đã lấy hoặc đã sửa nó.
function addressFor(f) {
  if (!cfg.on.addr || !addr || !addr.text || !f) return '';
  return metres(addr, f) <= Math.max(MOVE_M, Math.min(f.acc, 100)) ? addr.text : '';
}
function formatAddress(data, f) {
  const a = data.address;
  if (!a) return '';
  const near = metres({ lat: +data.lat, lng: +data.lon }, f) <= 60;
  const street = a.road ? (near && a.house_number ? a.house_number + ' ' : '') + a.road : '';
  const parts = [street, a.quarter || a.suburb || a.village || a.hamlet, a.city_district || a.town, a.city || a.county, a.state];
  return [...new Set(parts.filter(Boolean))].join(', ');
}
function findAddress(f, force) {
  if (addrRun) return addrRun;
  if (!f || addressFor(f) || Date.now() - addrTriedAt < (force ? 1500 : RETRY_MS)) return Promise.resolve();
  if (f.acc > 100) { addrError = 'Vị trí còn yếu nên chưa lấy địa chỉ.'; return Promise.resolve(); }
  addrTriedAt = Date.now();
  addrRun = (async () => {
    try {
      const q = `lat=${f.lat.toFixed(5)}&lon=${f.lng.toFixed(5)}&format=jsonv2&layer=address&accept-language=vi`;
      const r = await fetch(`${NOMINATIM}?${q}`, { signal: AbortSignal.timeout(7000) });
      if (!r.ok) throw new Error(r.status);
      const text = formatAddress(await r.json(), f);
      if (!cfg.on.addr) return;           // đã tắt trong lúc chờ
      if (!text) { addrError = 'Bản đồ không có địa chỉ cho chỗ này.'; return; }
      setAddress(text, f, false);
    } catch { addrError = 'Chưa lấy được địa chỉ. Kiểm tra mạng.'; }
    finally { addrRun = null; }
  })();
  return addrRun;
}
function setAddress(text, f, manual) {
  addr = { text, lat: f.lat, lng: f.lng, manual };
  addrError = '';
  store.set('dia-chi', JSON.stringify(addr));
}
