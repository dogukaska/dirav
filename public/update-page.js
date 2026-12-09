async function update() {
  if (!('serviceWorker' in navigator)) {
    location.replace('./');
    return;
  }

  const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
  await registration.update();
  const pending = registration.installing ?? registration.waiting ?? registration.active;
  if (!pending) throw new Error('Güncelleme bulunamadı.');

  await new Promise((resolve, reject) => {
    function check() {
      if (pending.state !== 'activated' && pending.state !== 'redundant') return;
      pending.removeEventListener('statechange', check);
      if (pending.state === 'activated') resolve();
      else reject(new Error('Güncelleme kurulamadı.'));
    }
    pending.addEventListener('statechange', check);
    check();
  });
  location.replace('./');
}

update().catch(() => {
  document.getElementById('update-status').textContent = 'Güncelleme tamamlanamadı. Bağlantını kontrol edip sayfayı yenile.';
});
