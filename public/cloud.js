import { recordDueSubscriptions } from './spending-model.js';
import { projectUrl, publishableKey } from './cloud-config.js';
import { ledger, mergeBackup, newLedger, validateBackup } from './model.js';

const table = 'dirav_ledgers';
const sessionKey = 'sb-' + new URL(projectUrl).hostname.split('.')[0] + '-auth-token';
let clientPromise;

export function storedSession() {
  try { return Boolean(localStorage.getItem(sessionKey)); } catch { return false; }
}

export function connect() {
  clientPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('./vendor/supabase.js', import.meta.url);
    script.onload = () => {
      try {
        resolve(window.supabase.createClient(projectUrl, publishableKey, {
          auth: { flowType: 'pkce', storageKey: sessionKey },
        }));
      } catch (error) { reject(error); }
    };
    script.onerror = () => reject(new Error('Hesap bağlantısı açılamadı.'));
    document.head.append(script);
  }).catch(error => {
    clientPromise = undefined;
    throw error;
  });
  return clientPromise;
}

export class CloudUnavailable extends Error {}
export class CloudConflict extends Error {}

function checked(result) {
  if (['42P01', 'PGRST205', '42501'].includes(result.error?.code)) {
    throw new CloudUnavailable('Bulut depolaması henüz hazır değil.');
  }
  if (result.error) throw result.error;
  return result.data;
}

export function sameLedger(left, right) {
  if (left === right) return true;
  function serialized(value) {
    const data = validateBackup(value);
    data.watched.sort();
    data.deleted?.sort();
    return JSON.stringify(data);
  }
  return serialized(left) === serialized(right);
}

export function mergeLocal(current, incoming) {
  let merged;
  try { merged = recordDueSubscriptions(mergeBackup(current, incoming)); }
  catch (error) { throw new CloudConflict(error.message); }
  return sameLedger(current, merged) ? current : merged;
}

export async function syncLedger({ client, userId, key, signal, onLocal, onConflict }) {
  for (let attempt = 0; attempt < 4; attempt++) {
    signal.throwIfAborted();
    const remote = checked(await client.from(table).select('revision,ledger')
      .eq('user_id', userId).abortSignal(signal).maybeSingle());
    signal.throwIfAborted();

    const incoming = remote ? validateBackup(remote.ledger) : newLedger();
    let changed = false;
    const local = await ledger(current => {
      signal.throwIfAborted();
      let merged;
      try { merged = mergeLocal(current, incoming); }
      catch (error) { if (error instanceof CloudConflict) onConflict?.({ local: current, remote: incoming, message: error.message }); throw error; }
      changed = merged !== current;
      return merged;
    }, key);
    if (changed) onLocal(key, local);
    signal.throwIfAborted();
    if (sameLedger(local, incoming)) return;

    const revision = crypto.randomUUID();
    if (remote) {
      const saved = checked(await client.from(table).update({ revision, ledger: local })
        .eq('user_id', userId).eq('revision', remote.revision).select('revision')
        .abortSignal(signal).maybeSingle());
      if (saved) return;
    } else {
      const saved = await client.from(table).insert({ user_id: userId, revision, ledger: local }).abortSignal(signal);
      if (saved.error?.code === '23505') continue;
      checked(saved);
      return;
    }
  }
  throw new CloudConflict('Bulut kopyası değişti. Tekrar eşitlemeyi dene.');
}
