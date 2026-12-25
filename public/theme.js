(() => {
  const key = 'dirav-theme';
  const choices = ['light', 'dark', 'system'];
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  // Restore only a plain launch. Keep explicit links and the back stack intact.
  try {
    if (!location.hash && localStorage.getItem('dirav-area') === 'spending') {
      history.replaceState(history.state, '', '#harcamalar');
    }
  } catch {}
  if (location.hash === '#harcamalar') {
    root.dataset.area = 'spending';
    document.title = 'Dirav — Harcamalarım';
  }

  let theme = 'system';
  try {
    const saved = localStorage.getItem(key);
    if (choices.includes(saved)) theme = saved;
  } catch {}

  function apply() {
    const dark = theme === 'dark' || (theme === 'system' && system.matches);
    root.dataset.scheme = dark ? 'dark' : 'light';
    document.querySelector('meta[name="theme-color"]').content = dark ? '#111b17' : '#f8f9f5';
    for (const button of document.querySelectorAll('[data-theme-choice]')) {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
    }
    window.dispatchEvent(new Event('dirav-themechange'));
  }

  apply();
  document.addEventListener('DOMContentLoaded', apply, { once: true });
  system.addEventListener('change', apply);
  document.addEventListener('click', event => {
    const choice = event.target.closest('[data-theme-choice]')?.dataset.themeChoice;
    if (!choices.includes(choice)) return;
    theme = choice;
    try { localStorage.setItem(key, theme); } catch {}
    apply();
  });
})();
