import { CloudConflict, CloudUnavailable, connect, mergeLocal, storedSession, syncLedger } from './cloud.js';
import { ledger } from './model.js';

const find = id => document.getElementById(id);
const guestKey = 'main';
const accountKey = id => 'account:' + id;

export function setupAccount({ onScope, onLocal }) {
  let user;
  let client;
  let starting;
  let syncing;
  let retryTimer, retryDelay=2000;
  let conflict;
  let queued = false;
  let authBusy = false;
  let signup = false;
  const control = find('user-control');
  const toggle = find('user-toggle');
  const menu = find('user-menu');
  if (document.documentElement.dataset.market === 'direct') {
    import('/hesap/portrait.js?v=1').then(({ bindPortraits }) => bindPortraits(control.querySelectorAll('[data-dc-portrait]'))).catch(() => {});
  }
  const authDialog = find('account-dialog');
  const compact = window.matchMedia('(max-width: 639px)');
  const grip = menu.querySelector('.user-grip');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let exitAnimation;
  let dragStart;
  let dragged = false;
  let search = '';
  let searchTime = 0;

  const items = () => [...menu.querySelectorAll('.user-action, #main-currency, [data-theme-choice][aria-pressed="true"]')]
    .filter(item => !item.closest('[hidden]') && !item.disabled);

  function closeMenu(returnFocus) {
    exitAnimation = undefined;
    delete menu.dataset.closing;
    resetDrag();
    menu.close();
    toggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) toggle.focus({ preventScroll: true });
  }

  function showMenu(open, returnFocus = false, animate = true) {
    if (open && exitAnimation) {
      exitAnimation = undefined;
      delete menu.dataset.closing;
      resetDrag();
    }
    if (open === menu.open) return;
    if (open) {
      search = '';
      if (compact.matches) menu.showModal();
      else menu.show();
      toggle.setAttribute('aria-expanded', 'true');
      items()[0]?.focus({ preventScroll: true });
      return;
    }
    if (animate && exitAnimation) return;
    if (!animate || !compact.matches || reducedMotion.matches || !menu.getAnimations) {
      closeMenu(returnFocus);
      return;
    }
    menu.dataset.closing = '';
    const animation = menu.getAnimations().find(item => item.animationName === 'user-sheet-out');
    if (!animation) {
      closeMenu(returnFocus);
      return;
    }
    exitAnimation = animation;
    const finish = () => { if (exitAnimation === animation) closeMenu(returnFocus); };
    animation.finished.then(finish, finish);
  }

  toggle.addEventListener('click', () => showMenu(!menu.open));
  toggle.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    showMenu(true);
    const actions = items();
    actions[event.key === 'ArrowDown' ? 0 : actions.length - 1]?.focus();
  });
  menu.addEventListener('click', event => {
    if (event.target.closest('[data-close-user-menu]')) showMenu(false, true, false);
  });
  menu.addEventListener('cancel', event => {
    event.preventDefault();
    showMenu(false, true);
  });
  compact.addEventListener('change', () => showMenu(false, true, false));
  control.addEventListener('focusout', event => {
    if (!compact.matches && event.relatedTarget && !control.contains(event.relatedTarget)) showMenu(false);
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.open) return;
    if (!compact.matches) {
      if (!control.contains(event.target)) showMenu(false);
      return;
    }
    const { left, right, top, bottom } = menu.getBoundingClientRect();
    if (event.target === menu && (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)) {
      showMenu(false, true);
    }
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      showMenu(false, true);
      return;
    }
    if (event.target.id === 'main-currency') return;
    const actions = items();
    const index = actions.indexOf(document.activeElement);
    const themeTarget = event.target.closest('[data-theme-choice]');
    if (themeTarget && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      const options = [...menu.querySelectorAll('[data-theme-choice]')];
      const step = event.key === 'ArrowRight' ? 1 : -1;
      const next = options[(options.indexOf(themeTarget) + step + options.length) % options.length];
      event.preventDefault();
      next.focus();
      next.click();
      return;
    }
    let next;
    if (event.key === 'ArrowDown') next = actions[(index + 1) % actions.length];
    else if (event.key === 'ArrowUp') next = actions[index <= 0 ? actions.length - 1 : index - 1];
    else if (event.key === 'Home') next = actions[0];
    else if (event.key === 'End') next = actions.at(-1);
    else if (event.key.length === 1 && event.key.trim() && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const letter = event.key.toLocaleLowerCase('tr');
      search = performance.now() - searchTime < 500 ? search + letter : letter;
      searchTime = performance.now();
      next = [...actions.slice(index + 1), ...actions.slice(0, index + 1)]
        .find(item => (item.getAttribute('aria-label') ?? item.textContent).trim().toLocaleLowerCase('tr').startsWith(search));
    }
    if (next) {
      event.preventDefault();
      next.focus();
    }
  });
  function resetDrag() {
    dragStart = undefined;
    delete menu.dataset.dragging;
    menu.style.removeProperty('--sheet-drag');
  }

  grip.addEventListener('click', event => {
    if (!event.detail || !dragged) showMenu(false, true);
  });
  grip.addEventListener('pointerdown', event => {
    dragged = false;
    if (event.pointerType === 'mouse') return;
    dragStart = event.clientY;
    menu.dataset.dragging = '';
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener('pointermove', event => {
    if (dragStart === undefined || reducedMotion.matches) return;
    menu.style.setProperty('--sheet-drag', `${Math.max(0, event.clientY - dragStart)}px`);
  });
  grip.addEventListener('pointerup', event => {
    if (dragStart === undefined) return;
    const distance = event.clientY - dragStart;
    dragged = Math.abs(distance) > 8;
    dragStart = undefined;
    if (distance > 55) showMenu(false, true);
    else resetDrag();
  });
  grip.addEventListener('pointercancel', resetDrag);

  function status(message) {
    find('account-status').textContent = message;
  }

  function authStatus(message) {
    find('account-auth-status').textContent = message;
  }

  function renderAuth() {
    find('account-login-tab').setAttribute('aria-pressed', String(!signup));
    find('account-signup-tab').setAttribute('aria-pressed', String(signup));
    const password = find('account-password');
    password.autocomplete = signup ? 'new-password' : 'current-password';
    password.minLength = signup ? 12 : 1;
    find('account-signup-guide').hidden = !signup;
    const action = signup ? 'Üye ol' : 'Giriş yap';
    find('account-dialog-title').textContent = action;
    find('account-submit').textContent = action;
    find('account-submit').disabled = authBusy;
    find('account-sign-out').disabled = authBusy;
    find('account-login-tab').disabled = authBusy;
    find('account-signup-tab').disabled = authBusy;
  }

  function renderSession() {
    find('account-menu-guest').hidden = Boolean(user);
    find('account-panel').hidden = !user;
    find('account-exit').hidden = !user;
    const name = user?.user_metadata?.display_name || user?.user_metadata?.full_name || user?.user_metadata?.name;
    find('account-display-name').textContent = typeof name === 'string' && name.trim() ? name.trim() : user ? 'Hesabım' : 'Hesap';
    const email = find('account-email-address');
    email.hidden = !user?.email;
    email.textContent = user?.email ?? '';
    renderAuth();
  }

  async function updateGuestOffer() {
    if (!user) return;
    const id = user.id;
    let offer = false;
    try {
      const [guest, saved] = await Promise.all([ledger(null, guestKey), ledger(null, accountKey(id))]);
      if (guest.transactions.length || guest.deleted?.length || guest.goal?.units || guest.purposeGoals?.length
          || guest.expenses?.length || guest.subscriptions?.length || guest.spendingBudgets?.length) {
        try { offer = mergeLocal(saved, guest) !== saved; }
        catch { offer = true; }
      }
    } catch {}
    if (user?.id === id) find('account-copy-local').hidden = !offer;
  }

  function localSaved(key, data) {
    if (user && key === accountKey(user.id)) {
      onLocal(key, data);
      updateGuestOffer();
    }
  }

  async function sync() {
    if (!user || !client || syncing) return;
    if (!navigator.onLine) {
      status('Çevrimdışı. Kayıtlar bu cihazda saklanıyor.');
      return;
    }
    clearTimeout(retryTimer);
    const id = user.id;
    const controller = syncing = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    queued = false;
    status('Kayıtlar eşitleniyor…');
    try {
      await syncLedger({ client, userId: id, key: accountKey(id), signal: controller.signal, onLocal: localSaved, onConflict: value => {
        if (syncing !== controller) return;
        conflict = value;
        find('account-conflict').hidden = false;
      } });
      retryDelay=2000;
      if (syncing === controller && !queued) {
        conflict = undefined;
        find('account-conflict').hidden = true;
        if (find('sync-conflict-dialog').open) find('sync-conflict-dialog').close();
        status('Son eşitleme: ' + new Intl.DateTimeFormat('tr-TR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Istanbul' }).format(new Date()));
      }
    } catch (error) {
      if (syncing !== controller) return;
      if(!(error instanceof CloudUnavailable)&&!(error instanceof CloudConflict)&&navigator.onLine){
        clearTimeout(retryTimer);retryTimer=setTimeout(()=>{if(user?.id===id)requestSync();},retryDelay);retryDelay=Math.min(60000,retryDelay*2);
      }
      status(error instanceof CloudUnavailable || error instanceof CloudConflict
        ? error.message + ' Bu cihazdaki kayıtların korunuyor.'
        : 'Eşitleme tamamlanamadı. Bu cihazdaki kayıtların korunuyor.');
    } finally {
      clearTimeout(timeout);
      if (syncing === controller) {
        syncing = undefined;
        if (queued) sync();
      }
    }
  }

  function requestSync(key = user && accountKey(user.id), changed = false) {
    if (!user || key !== accountKey(user.id)) return;
    if (changed) status('Kayıtlar eşitleme bekliyor…');
    queued = true;
    sync();
  }

  function applySession(session) {
    const previous = user;
    user = session?.user ?? null;
    if (previous?.id !== user?.id) {
      clearTimeout(retryTimer);retryDelay=2000;
      const oldSync = syncing;
      syncing = undefined;
      oldSync?.abort();
      queued = false;
      conflict = undefined;
      if (find('sync-conflict-dialog').open) find('sync-conflict-dialog').close();
      find('account-conflict').hidden = true;
      find('account-copy-local').hidden = true;
      onScope(user ? accountKey(user.id) : guestKey);
      if (user) {
        updateGuestOffer();
        requestSync();
      } else status('Kayıtlar bu cihazda saklanır.');
    }
    renderSession();
    if (user && authDialog.open) {
      authDialog.close();
      showMenu(true, true);
    } else if (previous && !user) {
      showMenu(false, true);
    }
  }

  function start() {
    starting ??= connect().then(connected => {
      client = connected;
      client.auth.onAuthStateChange((event, session) => {
        setTimeout(() => {
          if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'TOKEN_REFRESHED') {
            applySession(session);
          }
        }, 0);
      });
      return client;
    }).catch(error => {
      starting = undefined;
      throw error;
    });
    return starting;
  }

  function showPassword(visible) {
    find('account-password').type = visible ? 'text' : 'password';
    find('account-toggle-password').setAttribute('aria-pressed', String(visible));
    find('account-toggle-password').textContent = visible ? 'Gizle' : 'Göster';
  }

  function selectTab(nextSignup) {
    if (authBusy) return;
    signup = nextSignup;
    find('account-password').value = '';
    showPassword(false);
    authStatus('');
    renderAuth();
  }

  function openAuth(nextSignup) {
    if (user || authBusy) return;
    showMenu(false, true, false);
    selectTab(nextSignup);
    authDialog.showModal();
    find('account-email').focus();
  }

  authDialog.addEventListener('close', () => {
    find('account-password').value = '';
    showPassword(false);
  });
  find('account-menu-login').addEventListener('click', () => openAuth(false));
  find('account-menu-signup').addEventListener('click', () => openAuth(true));
  find('account-login-tab').addEventListener('click', () => selectTab(false));
  find('account-signup-tab').addEventListener('click', () => selectTab(true));
  find('account-toggle-password').addEventListener('click', () => {
    showPassword(find('account-password').type === 'password');
  });

  find('account-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (authBusy) return;
    authBusy = true;
    renderAuth();
    authStatus(signup ? 'Üyelik oluşturuluyor…' : 'Giriş yapılıyor…');
    const email = find('account-email').value.trim();
    const password = find('account-password').value;
    try {
      const connected = await start();
      const result = signup
        ? await connected.auth.signUp({ email, password, options: { emailRedirectTo: new URL('./', location.href).href } })
        : await connected.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      applySession(result.data.session);
      if (!result.data.session) authStatus('Hesabını açmak için e-postandaki doğrulama bağlantısını kullan.');
      find('account-password').value = '';
      showPassword(false);
    } catch {
      authStatus(signup ? 'Üyelik açılamadı. E-posta adresini ve parolanı kontrol et.'
        : 'Giriş yapılamadı. Bağlantını, e-posta adresini ve parolanı kontrol et.');
    } finally {
      authBusy = false;
      renderAuth();
    }
  });

  find('account-sign-out').addEventListener('click', async () => {
    if (!user || authBusy) return;
    authBusy = true;
    renderAuth();
    const button = find('account-sign-out');
    button.setAttribute('aria-busy', 'true');
    find('account-sign-out-label').textContent = 'Çıkış yapılıyor…';
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      applySession(null);
    } catch { status('Oturum kapatılamadı. Tekrar dene.'); }
    finally {
      button.removeAttribute('aria-busy');
      find('account-sign-out-label').textContent = 'Çıkış yap';
      authBusy = false;
      renderAuth();
    }
  });

  find('account-copy-local').addEventListener('click', async () => {
    if (!user) return;
    const button = find('account-copy-local');
    const key = accountKey(user.id);
    button.disabled = true;
    try {
      const guest = await ledger(null, guestKey);
      if (!user || key !== accountKey(user.id)) return;
      const data = await ledger(current => mergeLocal(current, {
        ...guest, goal: current.goal || !guest.goal?.units ? undefined : guest.goal,
      }), key);
      localSaved(key, data);
      requestSync(key, true);
    } catch (error) {
      if (user && key === accountKey(user.id)) status(error.message || 'Bu tarayıcıdaki kayıtlar aktarılamadı.');
    } finally { button.disabled = false; }
  });

  find('sync-now').addEventListener('click', () => requestSync());
  find('account-conflict').addEventListener('click', () => {
    if (!conflict) return;
    find('conflict-note').textContent = conflict.message + ' Kayıtlar değiştirilmedi. İki kopyayı indirip karşılaştırabilirsin.';
    const rows=[];
    for(const field of ['transactions','expenses','subscriptions','spendingBudgets','purposeGoals']){
      const a=new Map((conflict.local[field]??[]).map(r=>[r.id,r])),b=new Map((conflict.remote[field]??[]).map(r=>[r.id,r]));
      for(const id of new Set([...a.keys(),...b.keys()])){
        if(JSON.stringify(a.get(id))!==JSON.stringify(b.get(id)))rows.push({field,id,local:a.get(id),remote:b.get(id)});
      }
    }
    find('conflict-records').replaceChildren(...rows.slice(0,100).map(row=>{
      const detail=document.createElement('details'),title=document.createElement('summary'),pre=document.createElement('pre');
      title.textContent=row.field+' · '+row.id.slice(0,8);pre.textContent='Cihaz: '+JSON.stringify(row.local??null,null,2)+'\n\nHesap: '+JSON.stringify(row.remote??null,null,2);
      detail.append(title,pre);return detail;
    }));
    find('sync-conflict-dialog').showModal();
  });
  find('sync-conflict-dialog').addEventListener('close',()=>find('conflict-records').replaceChildren());
  for (const side of ['local','remote']) find('conflict-' + side).addEventListener('click', () => {
    if (!conflict) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(conflict[side], null, 2)], {type:'application/json'}));
    const link = document.createElement('a'); link.href = url; link.download = 'dirav-' + side + '.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  find('reload-page').addEventListener('click', () => window.location.reload());
  window.addEventListener('online', () => requestSync());
  window.addEventListener('offline', () => { if (user) status('Çevrimdışı. Kayıtlar bu cihazda saklanıyor.'); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) requestSync(); });
  window.addEventListener('storage', () => {
    if (!starting && storedSession()) start().catch(() => {});
  });
  setInterval(() => { if (!document.hidden && navigator.onLine) requestSync(); }, 45_000);

  renderSession();
  const callback = new URL(location.href);
  if (storedSession() || callback.searchParams.has('code')) {
    start().catch(() => status('Hesap bağlantısı açılamadı.'));
  }
  return { requestSync };
}
