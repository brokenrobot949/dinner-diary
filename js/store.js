// Everything the family saves lives in this browser only. Nothing is sent anywhere.

const KEY = 'dinner-diary:v1';

const empty = () => ({
  family: { members: [], allergies: [], avoid: [] },
  favorites: [], // [{ id, at, meal? }]  meal holds a full copy of a recipe saved from Discover
  diary: [], // [{ id, recipeId, name, date, votes: { memberId: 'up' | 'down' }, note, meal? }]
  shopping: [], // [{ id, name, qty, unit, aisle, done, from: [] }]
});

const list = (value) => (Array.isArray(value) ? value : []);
const text = (value, max = 500) => String(value ?? '').slice(0, max);

/** Keep only what the app understands, so a damaged or edited backup cannot break it. */
export function clean(data) {
  const out = empty();
  const family = data?.family ?? {};
  out.family.members = list(family.members)
    .filter((m) => m && Number.isFinite(Number(m.age)))
    .map((m) => ({ id: text(m.id, 40) || newId(), name: text(m.name, 30), age: Math.min(18, Math.max(0, Math.floor(Number(m.age)))) }));
  out.family.allergies = list(family.allergies).map((a) => text(a, 20));
  out.family.avoid = list(family.avoid).map((a) => text(a, 40)).filter(Boolean);
  out.favorites = list(data?.favorites).filter((f) => f?.id);
  out.diary = list(data?.diary)
    .filter((d) => d?.recipeId && /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .map((d) => ({ ...d, id: text(d.id, 40) || newId(), name: text(d.name, 200), note: text(d.note, 1000), votes: d.votes && typeof d.votes === 'object' ? d.votes : {} }));
  out.shopping = list(data?.shopping)
    .filter((s) => s?.name)
    .map((s) => ({
      id: text(s.id, 40) || newId(), name: text(s.name, 200), unit: text(s.unit, 20), aisle: text(s.aisle, 20) || 'other',
      qty: Number.isFinite(s.qty) ? s.qty : null, done: Boolean(s.done), from: list(s.from).map((f) => text(f, 200)),
    }));
  return out;
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function load() {
  try {
    return clean(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return empty();
  }
}

export const state = load();

/** Returns false when the browser refuses to save, such as when storage is full. */
export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export const backupText = () => JSON.stringify({ app: 'dinner-diary', savedAt: new Date().toISOString(), ...state }, null, 2);

/** Replace everything with a backup. Throws when the file is not one of ours. */
export function restore(fileText) {
  const data = JSON.parse(fileText);
  if (data?.app !== 'dinner-diary') throw new Error('not a Dinner Diary backup');
  Object.assign(state, clean(data));
  return save();
}
