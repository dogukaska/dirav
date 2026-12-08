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
  let queued = false;
  let authBusy = false;
  let signup = false;

  function status(message) {
    find('account-status').textContent = message;
  }

  function renderAuth() {
    find('account-login-tab').setAttribute('aria-pressed', String(!signup));
    find('account-signup-tab').setAttribute('aria-pressed', String(signup));
    const password = find('account-password');
    password.autocomplete = signup ? 'new-password' : 'current-password';
    password.minLength = signup ? 12 : 1;
    find('account-signup-guide').hidden = !signup;
    find('account-submit').textContent = signup ? 'Üye ol' : 'Giriş yap';
    find('account-submit').disabled = authBusy;
    find('account-sign-out').disabled = authBusy;
    find('account-login-tab').disabled = authBusy;
    find('account-signup-tab').disabled = authBusy;
  }

  function renderSession() {
    find('account-form-panel').hidden = Boolean(user);
    find('account-panel').hidden = !user;
    find('account-email-address').textContent = user?.email ?? '';
    renderAuth();
  }

  async function updateGuestOffer() {
    if (!user) return;
    const id = user.id;
    let offer = false;
    try {
      const [guest, saved] = await Promise.all([ledger(null, guestKey), ledger(null, accountKey(id))]);
      if (guest.transactions.length || guest.deleted?.length) {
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
      find('storage-caption').textContent = 'Kayıtlar bu cihazda. Eşitleme bekliyor.';
      return;
    }
    const id = user.id;
    const controller = syncing = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    queued = false;
    find('account-sync-now').disabled = true;
    status('Kayıtlar eşitleniyor…');
    try {
      await syncLedger({ client, userId: id, key: accountKey(id), signal: controller.signal, onLocal: localSaved });
      if (syncing === controller) {
        status('Kayıtların hesaba eşitlendi.');
        find('storage-caption').textContent = 'Kayıtlar bu cihazda ve hesabında saklanır';
      }
    } catch (error) {
      if (syncing !== controller) return;
      status(error instanceof CloudUnavailable || error instanceof CloudConflict
        ? error.message + ' Bu cihazdaki kayıtların korunuyor.'
        : 'Eşitleme tamamlanamadı. Bu cihazdaki kayıtların korunuyor.');
      find('storage-caption').textContent = 'Kayıtlar bu cihazda. Eşitleme bekliyor.';
    } finally {
      clearTimeout(timeout);
      if (syncing === controller) {
        syncing = undefined;
        find('account-sync-now').disabled = false;
        if (queued) sync();
      }
    }
  }

  function requestSync(key = user && accountKey(user.id), changed = false) {
    if (!user || key !== accountKey(user.id)) return;
    if (changed) find('storage-caption').textContent = 'Kayıtlar bu cihazda. Eşitleme bekliyor.';
    queued = true;
    sync();
  }

  function applySession(session) {
    const previous = user;
    user = session?.user ?? null;
    if (previous?.id !== user?.id) {
      const oldSync = syncing;
      syncing = undefined;
      oldSync?.abort();
      queued = false;
      find('account-sync-now').disabled = false;
      find('account-copy-local').hidden = true;
      find('storage-caption').textContent = user ? 'Kayıtlar bu cihazda. Eşitleme bekliyor.' : 'Kayıtların bu tarayıcıda saklanır';
      onScope(user ? accountKey(user.id) : guestKey);
      if (user) {
        updateGuestOffer();
        requestSync();
      } else status('');
    }
    renderSession();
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
    status('');
    renderAuth();
  }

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
    status(signup ? 'Üyelik oluşturuluyor…' : 'Giriş yapılıyor…');
    const email = find('account-email').value.trim();
    const password = find('account-password').value;
    try {
      const connected = await start();
      const result = signup
        ? await connected.auth.signUp({ email, password, options: { emailRedirectTo: new URL('./', location.href).href } })
        : await connected.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      applySession(result.data.session);
      if (!result.data.session) status('Hesabını açmak için e-postandaki doğrulama bağlantısını kullan.');
      find('account-password').value = '';
      showPassword(false);
    } catch {
      status(signup ? 'Üyelik açılamadı. E-posta adresini ve parolanı kontrol et.'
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
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      applySession(null);
    } catch { status('Oturum kapatılamadı. Tekrar dene.'); }
    finally {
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
      const data = await ledger(current => mergeLocal(current, guest), key);
      localSaved(key, data);
      requestSync(key, true);
    } catch (error) {
      if (user && key === accountKey(user.id)) status(error.message || 'Bu tarayıcıdaki kayıtlar aktarılamadı.');
    } finally { button.disabled = false; }
  });

  find('account-sync-now').addEventListener('click', () => requestSync());
  window.addEventListener('online', () => requestSync());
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
