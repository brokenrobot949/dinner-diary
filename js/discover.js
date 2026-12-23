// Extra dinner ideas from TheMealDB, a free online recipe database.
// These recipes come without servings, times, or ages, so the app says so and does not scale them.

import { findAllergens, mentions } from './logic.js';

const API = 'https://www.themealdb.com/api/json/v1/1/';

export const KINDS = ['Chicken', 'Beef', 'Pasta', 'Vegetarian', 'Seafood', 'Pork'];

const MAX_INGREDIENTS = 12;
const ALCOHOL = /\b(wine|beer|brandy|rum|vodka|whisk(e)?y|sherry|stout|ale|cognac|vermouth|sake|marsala|bourbon|tequila|cider)\b/i;
const HOT = /\b(chill?i(es|s)?|chile|jalape[nñ]os?|scotch bonnet|habanero|cayenne|sriracha|gochujang|harissa|hot sauce|thai (red|green) curry paste|red pepper flakes|tabasco|vindaloo)\b/i;

const lists = new Map();

async function getJson(path) {
  const response = await fetch(API + path, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`TheMealDB answered ${response.status}`);
  return response.json();
}

const webLink = (value) => (/^https?:\/\//i.test(value ?? '') ? value : null);

/** Reshape a TheMealDB meal into something the app can show. */
export function toMeal(raw) {
  const ing = [];
  for (let i = 1; i <= 20; i++) {
    const name = raw[`strIngredient${i}`]?.trim();
    if (name) ing.push({ name, measure: raw[`strMeasure${i}`]?.trim() ?? '' });
  }
  const steps = (raw.strInstructions ?? '')
    .split(/\r?\n+/)
    .map((s) => s.replace(/^\s*(step\s*\d+\s*[:.)-]?|\d+\s*[.)]|[•▢*-])\s*/i, '').trim())
    .filter((s) => s.length > 2 && !/^(directions|instructions|method|for the .{0,30}):?$/i.test(s));
  // Some recipes arrive as one long paragraph. Split those into readable steps.
  const split = steps.length > 1 ? steps : (steps[0] ?? '').match(/(?:[^.!?]+[.!?]+\s*){1,2}/g)?.map((s) => s.trim()) ?? steps;
  const names = ing.map((i) => i.name);
  return {
    id: `web-${raw.idMeal}`,
    online: true,
    name: raw.strMeal?.trim() ?? 'Dinner',
    kind: raw.strCategory ?? '',
    photo: webLink(raw.strMealThumb),
    ing,
    steps: split,
    allergens: findAllergens([raw.strMeal ?? '', ...names]),
    spicy: HOT.test(names.join(' ; ')),
    source: webLink(raw.strSource),
    video: webLink(raw.strYoutube),
    page: `https://www.themealdb.com/meal/${encodeURIComponent(raw.idMeal)}`,
  };
}

/** Simple enough, no alcohol, not spicy for young kids, and free of this family's allergens and dislikes. */
export function suitsFamily(meal, family) {
  const names = [meal.name, ...meal.ing.map((i) => i.name)];
  if (!meal.steps.length || meal.ing.length > MAX_INGREDIENTS) return false;
  if (meal.allergens.some((a) => family.allergies.includes(a))) return false;
  if (family.avoid.some((food) => mentions([...names, meal.kind], food))) return false;
  const hasKids = !family.members.length || family.members.some((m) => m.age < 13);
  const text = names.join(' ; ').replace(/\b(wine|cider|sherry) vinegar\b/gi, 'vinegar');
  return !(hasKids && (meal.spicy || ALCOHOL.test(text)));
}

/** Notes for a baby or toddler, based only on the ingredient list. */
export function cautions(meal) {
  const text = meal.ing.map((i) => i.name).join(' ; ');
  const notes = [];
  if (/\bhoney\b/i.test(text)) notes.push('Contains honey, which is not safe for babies under 1, even cooked.');
  if (/\b(sausages?|hot ?dogs?|frankfurters?|chorizo)\b/i.test(text)) notes.push('For kids under 4, cut sausage lengthwise into quarters, then into small pieces.');
  if (/\b(grapes|cherry tomatoes|olives)\b/i.test(text)) notes.push('For kids under 4, quarter small round foods lengthwise.');
  if (/\b(almonds|cashews|walnuts|pecans|pistachios|hazelnuts|peanuts|nuts)\b/i.test(text)) notes.push('Whole nuts are a choking risk for kids under 4.');
  if (/\b(fish|salmon|cod|haddock|tuna|mackerel|trout|tilapia)\b/i.test(text)) notes.push('Check fish carefully for bones.');
  return notes;
}

async function idsFor(kind) {
  if (!lists.has(kind)) {
    const data = await getJson(`filter.php?c=${encodeURIComponent(kind)}`);
    const ids = (data.meals ?? []).map((m) => m.idMeal);
    lists.set(kind, ids.sort(() => Math.random() - 0.5));
  }
  return lists.get(kind);
}

/** Look through a kind of dinner a few at a time until there is a screenful that suits the family. */
export async function findMeals(kind, family, start = 0, wanted = 6) {
  const ids = await idsFor(kind);
  const found = [];
  let at = start;
  while (at < ids.length && found.length < wanted) {
    const batch = ids.slice(at, at + 8);
    at += batch.length;
    const meals = await Promise.all(batch.map((id) => getJson(`lookup.php?i=${encodeURIComponent(id)}`)));
    for (const { meals: m } of meals) {
      if (!m?.[0]) continue;
      const meal = toMeal(m[0]);
      if (suitsFamily(meal, family)) found.push(meal);
    }
  }
  return { meals: found, next: at < ids.length ? at : null };
}

export async function getMeal(id) {
  const data = await getJson(`lookup.php?i=${encodeURIComponent(id.replace(/^web-/, ''))}`);
  return data.meals?.[0] ? toMeal(data.meals[0]) : null;
}
