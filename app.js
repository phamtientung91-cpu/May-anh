// Chỉ dành cho máy đã cài bản 1: trang cũ còn lưu trong máy vẫn gọi tệp này.
// Tệp lấy trang mới về thay trang cũ rồi mở lại. Bản hiện tại dùng ui.js.
(async () => {
  if (sessionStorage.getItem('nang-cap')) return;
  sessionStorage.setItem('nang-cap', '1');
  try {
    const fresh = await fetch('./', { cache: 'reload' });
    if (!fresh.ok) return;
    const cache = await caches.open('anh-dinh-vi-1');
    for (const url of new Set([location.href.split('#')[0], new URL('./', location.href).href])) await cache.put(url, fresh.clone());
    location.reload();
  } catch {}
})();
