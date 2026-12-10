import { assets, maxUnits, scale, validDate } from './model.js';

export const purposeCategories = {
  car: 'Araba', travel: 'Tatil', home: 'Ev', education: 'Eğitim', emergency: 'Acil durum', other: 'Diğer',
};

const validId = id => typeof id === 'string' && /^[\da-f-]{36}$/i.test(id);
const validTime = value => Number.isSafeInteger(value) && value >= 0 && value <= 8_640_000_000_000_000;
const invalid = () => new Error('Amaçlı hedef bilgisi geçersiz.');

export function readPurposes(goals = [], moves = []) {
  if (!Array.isArray(goals) || !Array.isArray(moves)) throw invalid();
  const ids = new Set();
  const purposeGoals = goals.map(row => {
    const { id, name, category, currency, units, updatedAt, closedAt, date } = row ?? {};
    if (!validId(id) || ids.has(id) || typeof name !== 'string' || !name.trim() || name.length > 70
        || !Object.hasOwn(purposeCategories, category) || !['TRY', 'USD'].includes(currency)
        || !Number.isSafeInteger(units) || units <= 0 || units > maxUnits || units % (scale / 100)
        || (date !== undefined && !validDate(date)) || !validTime(updatedAt) || (closedAt !== undefined && (!validTime(closedAt) || closedAt > updatedAt))) throw invalid();
    ids.add(id);
    return { id, name, category, currency, units, updatedAt, ...(date ? { date } : {}), ...(closedAt !== undefined ? { closedAt } : {}) };
  });
  const moveIds = new Set();
  const purposeMoves = moves.map(row => {
    const { id, from, to, code, units, at } = row ?? {};
    if (!validId(id) || moveIds.has(id) || !assets.has(code) || !validTime(at)
        || (from !== '' && !ids.has(from)) || (to !== '' && !ids.has(to)) || from === to
        || !Number.isSafeInteger(units) || units <= 0) throw invalid();
    moveIds.add(id);
    return { id, from, to, code, units, at };
  });
  return {
    ...(purposeGoals.length ? { purposeGoals: purposeGoals.sort((a, b) => a.id.localeCompare(b.id)) } : {}),
    ...(purposeMoves.length ? { purposeMoves: purposeMoves.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)) } : {}),
  };
}

export function mergePurposes(left, right) {
  const goals = new Map();
  for (const row of [...(left.purposeGoals ?? []), ...(right.purposeGoals ?? [])]) {
    const previous = goals.get(row.id);
    if (!previous) {
      goals.set(row.id, row);
      continue;
    }
    const latest = row.updatedAt > previous.updatedAt
      || (row.updatedAt === previous.updatedAt && JSON.stringify({ ...row, closedAt: undefined })
        > JSON.stringify({ ...previous, closedAt: undefined })) ? row : previous;
    const closedAt = Math.min(row.closedAt ?? Infinity, previous.closedAt ?? Infinity);
    goals.set(row.id, closedAt === Infinity ? latest : { ...latest, closedAt });
  }
  const moves = new Map();
  for (const row of [...(left.purposeMoves ?? []), ...(right.purposeMoves ?? [])]) {
    const previous = moves.get(row.id);
    if (previous && JSON.stringify(row) !== JSON.stringify(previous)) throw invalid();
    moves.set(row.id, row);
  }
  return readPurposes([...goals.values()], [...moves.values()]);
}

export function purposeTime(ledger) {
  let time = Date.now() - 1;
  for (const row of ledger.transactions) time = Math.max(time, row.at);
  for (const row of ledger.purposeMoves ?? []) time = Math.max(time, row.at);
  for (const row of ledger.purposeGoals ?? []) time = Math.max(time, row.updatedAt);
  if (!validTime(time + 1)) throw invalid();
  return time + 1;
}

export function purposeBalances(ledger, shortages) {
  const free = new Map();
  const pockets = new Map((ledger.purposeGoals ?? []).map(goal => [goal.id, new Map()]));
  if (!pockets.size) {
    for (const row of ledger.transactions) free.set(row.code, (free.get(row.code) ?? 0) + (row.mode === 'add' ? row.units : -row.units));
    return { free, pockets };
  }
  const ordered = [...pockets].sort(([a], [b]) => a.localeCompare(b));
  const closed = new Set();
  let previousAt = 0;
  const events = ledger.transactions.map(row => {
    // Preserve the balance order of legacy backups with dates out of order.
    previousAt = Math.max(previousAt, row.at);
    return { at: previousAt, kind: 0, row };
  });
  for (const row of ledger.purposeMoves ?? []) events.push({ at: row.at, kind: 1, row });
  for (const row of ledger.purposeGoals) {
    if (row.closedAt !== undefined) events.push({ at: row.closedAt, kind: 2, row });
  }
  events.sort((a, b) => a.at - b.at || a.kind - b.kind || (a.kind ? a.row.id.localeCompare(b.row.id) : 0));

  const pocket = id => closed.has(id) ? free : pockets.get(id) ?? free;
  const get = (map, code) => map.get(code) ?? 0;
  function adjust(map, code, units) {
    const next = get(map, code) + units;
    if (next) map.set(code, next);
    else map.delete(code);
  }
  function take(map, code, wanted) {
    const used = Math.min(get(map, code), wanted);
    adjust(map, code, -used);
    return used;
  }

  for (const { kind, row } of events) {
    if (kind === 2) {
      for (const [code, units] of pockets.get(row.id)) adjust(free, code, units);
      pockets.get(row.id).clear();
      closed.add(row.id);
      continue;
    }
    const { code, units } = row;
    if (kind === 1) {
      if (closed.has(row.from)) {
        shortages?.set('move:' + row.id, row.units);
        continue;
      }
      const from = pocket(row.from);
      const to = pocket(row.to);
      if (from !== to) {
        const moved = take(from, code, units);
        if (moved < units) shortages?.set('move:' + row.id, units - moved);
        adjust(to, code, moved);
      }
      continue;
    }
    const selected = pocket(row.goalId);
    if (row.mode === 'add') {
      adjust(selected, code, units);
      continue;
    }
    let remaining = units - take(selected, code, units);
    if (remaining) shortages?.set('withdrawal:' + row.id, remaining);
    if (selected !== free) remaining -= take(free, code, remaining);
    // Historical edits and concurrent devices can consume previously reserved units.
    // Reconcile in a fixed order so all devices retain the same reservations.
    for (const [, reserve] of ordered) {
      if (!remaining) break;
      remaining -= take(reserve, code, remaining);
    }
  }
  return { free, pockets };
}

export function assertPurposeReservations(before, after) {
  const previous = new Map();
  const updated = new Map();
  purposeBalances(before, previous);
  purposeBalances(after, updated);
  for (const [key, shortage] of updated) {
    if (shortage > (previous.get(key) ?? 0)) {
      throw new Error('Bu değişiklik seçilen birikimde veya sonraki işlemler için yeterli miktar bırakmıyor.');
    }
  }
}

export function assertPurposeTransaction(ledger, entry) {
  const { free, pockets } = purposeBalances(ledger);
  if (entry.goalId && !ledger.purposeGoals?.some(goal => goal.id === entry.goalId && goal.closedAt === undefined)) {
    throw new Error('Bu hedef artık açık değil.');
  }
  if (entry.mode !== 'subtract') return;
  const available = (entry.goalId ? pockets.get(entry.goalId) : free).get(entry.code) ?? 0;
  if (entry.units > available) throw new Error(entry.goalId ? 'Bu hedefe ayrılan miktar yetersiz.'
    : 'Serbest miktar yetersiz. Hedeften harcayabilir veya hedefteki tutarı serbest bırakabilirsin.');
}

export function movePurposeUnits(ledger, from, to, code, units) {
  const active = new Set((ledger.purposeGoals ?? []).filter(goal => goal.closedAt === undefined).map(goal => goal.id));
  if (from === to || (from && !active.has(from)) || (to && !active.has(to)) || !assets.has(code)
      || !Number.isSafeInteger(units) || units <= 0) throw invalid();
  const { free, pockets } = purposeBalances(ledger);
  const available = (from ? pockets.get(from) : free).get(code) ?? 0;
  if (units > available) throw new Error('Aktarılabilecek miktar yetersiz.');
  const row = { id: crypto.randomUUID(), from, to, code, units, at: purposeTime(ledger) };
  return { ...ledger, purposeMoves: [...(ledger.purposeMoves ?? []), row] };
}
