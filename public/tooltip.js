export function setupTooltips() {
  const selector = '[data-tooltip], [data-tooltip-source]';
  const bubble = document.createElement('span');
  bubble.className = 'tool-tip';
  bubble.setAttribute('role', 'tooltip');
  bubble.setAttribute('popover', 'manual');
  bubble.hidden = true;
  document.body.append(bubble);
  let waiting;
  let closing;
  let trigger;
  let pinned = false;
  let lastClosed = -Infinity;
  const observer = new MutationObserver(() => {
    if (!trigger || bubble.hidden) return;
    const source = document.getElementById(trigger.dataset.tooltipSource ?? '');
    const content = source?.textContent || trigger.dataset.tooltip || trigger.getAttribute('aria-label');
    if (!content || content === bubble.textContent) return;
    bubble.textContent = content;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bubble.animate([{ opacity: .55 }, { opacity: 1 }], { duration: 125 });
    }
    place();
  });

  function place() {
    if (bubble.hidden || !trigger) return;
    if (!trigger.getClientRects().length) return close();
    const rect = trigger.getBoundingClientRect();
    const { width, height } = bubble.getBoundingClientRect();
    const left = Math.min(Math.max(8, rect.left + (rect.width - width) / 2), window.innerWidth - width - 8);
    const above = rect.top >= height + 14;
    bubble.style.left = `${left}px`;
    bubble.style.top = `${above ? rect.top - height - 7 : rect.bottom + 7}px`;
  }

  function close() {
    clearTimeout(waiting);
    clearTimeout(closing);
    observer.disconnect();
    if (!bubble.hidden) {
      lastClosed = performance.now();
      if (bubble.hidePopover && bubble.matches(':popover-open')) bubble.hidePopover();
      bubble.hidden = true;
    }
    if (trigger?.hasAttribute('data-tooltip-source')) trigger.setAttribute('aria-expanded', 'false');
    trigger = undefined;
    pinned = false;
  }

  function show(next, pin = false) {
    const source = document.getElementById(next.dataset.tooltipSource ?? '');
    const content = source?.textContent || next.dataset.tooltip || next.getAttribute('aria-label');
    if (!content || !next.getClientRects().length) return;
    const warm = !bubble.hidden || performance.now() - lastClosed <= 300;
    close();
    trigger = next;
    pinned = pin;
    if (source) {
      trigger.setAttribute('aria-expanded', 'true');
      observer.observe(source, { childList: true, characterData: true, subtree: true });
    } else observer.observe(trigger, { attributes: true, attributeFilter: ['aria-label'] });
    (next.closest('dialog') ?? document.body).append(bubble);
    bubble.textContent = content;
    bubble.classList.toggle('instant', warm);
    bubble.hidden = false;
    bubble.showPopover?.();
    place();
  }

  function queue(next) {
    if (!next || next === trigger || pinned) return;
    clearTimeout(closing);
    clearTimeout(waiting);
    waiting = setTimeout(() => show(next), !bubble.hidden || performance.now() - lastClosed <= 300 ? 0 : 250);
  }

  function leave() {
    clearTimeout(waiting);
    if (!pinned) closing = setTimeout(close, 130);
  }

  document.addEventListener('pointerover', event => {
    const next = event.target.closest?.(selector);
    if (event.pointerType !== 'touch' && next && !next.contains(event.relatedTarget)) queue(next);
  });
  document.addEventListener('pointerout', event => {
    const next = event.target.closest?.(selector);
    if (next && !next.contains(event.relatedTarget)) leave();
  });
  bubble.addEventListener('pointerenter', () => clearTimeout(closing));
  bubble.addEventListener('pointerleave', leave);
  document.addEventListener('focusin', event => {
    if (trigger && trigger !== event.target) close();
    if (event.target.matches?.(':focus-visible')) queue(event.target.closest(selector));
  });
  document.addEventListener('focusout', event => {
    if (event.target.closest?.(selector)) leave();
  });
  document.addEventListener('pointerdown', event => {
    if (!bubble.contains(event.target) && !event.target.closest?.('[data-tooltip-source]')) close();
  });
  document.addEventListener('click', event => {
    const next = event.target.closest?.('[data-tooltip-source]');
    if (!next) return;
    if (pinned && trigger === next) close();
    else show(next, true);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || bubble.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }, true);
  document.addEventListener('close', event => { if (trigger && event.target.contains(trigger)) close(); }, true);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
}
