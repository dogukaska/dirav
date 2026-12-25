export function pageOf(rows, requested) {
  const size = 10;
  const count = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(count, Math.max(1, requested));
  return { page, count, rows: rows.slice((page - 1) * size, page * size) };
}

export function setupPager(id, listId, render) {
  const top = document.getElementById(id);
  const bottom = top.cloneNode(false);
  bottom.removeAttribute('id');
  document.getElementById(listId).after(bottom);
  let page = 1;
  let lastCount = 0;
  let lastPage = 0;

  function go(target) {
    if (target === page) return;
    page = target;
    render();
    top.querySelector('[aria-current]')?.focus({ preventScroll: true });
    if (top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start' });
  }

  function control(label, target, description, disabled = false) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'quiet';
    node.textContent = label;
    node.addEventListener('click', () => go(target));
    node.setAttribute('aria-controls', listId);
    node.setAttribute('aria-label', description);
    node.disabled = disabled;
    if (target === page) node.setAttribute('aria-current', 'page');
    return node;
  }

  return {
    reset() { page = 1; },
    visible(rows) {
      const result = pageOf(rows, page);
      const { count } = result;
      page = result.page;
      if (lastPage === page && lastCount === count) return result.rows;
      lastPage = page;
      lastCount = count;
      // Keep the current page in a fixed-width window on narrow screens.
      const first = Math.max(1, Math.min(page - 2, count - 4));
      for (const nav of [top, bottom]) {
        nav.hidden = count <= 1;
        if (nav.hidden) continue;
        const controls = [control('‹', page - 1, 'Önceki sayfa', page === 1)];
        for (let n = first; n <= Math.min(first + 4, count); n++) {
          controls.push(control(String(n), n, n + '. sayfa, toplam ' + count));
        }
        controls.push(control('›', page + 1, 'Sonraki sayfa', page === count));
        nav.replaceChildren(...controls);
      }
      return result.rows;
    },
  };
}
