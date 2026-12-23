import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logic.js';
import { RECIPES } from '../js/recipes.js';
import { PHOTOS } from '../js/photos.js';
import { toMeal, suitsFamily } from '../js/discover.js';

const people = (...ages) => ages.map((age, i) => ({ id: `p${i}`, name: '', age }));
const family = (over = {}) => ({ members: [], allergies: [], avoid: [], ...over });

test('every recipe is complete and well formed', () => {
  const ids = new Set();
  const aisles = new Set(L.AISLES.map(([id]) => id));
  for (const r of RECIPES) {
    assert.ok(!ids.has(r.id), `${r.id} is repeated`);
    ids.add(r.id);
    assert.ok(r.name && r.blurb && r.emoji && r.main && r.side, r.id);
    assert.ok(r.time >= r.hands && r.serves >= 2, r.id);
    assert.match(r.source.url, /^https:\/\//);
    for (const stage of ['baby', 'toddler', 'kid']) assert.ok(r.kids[stage], `${r.id} needs a ${stage} note`);
    for (const [qty, unit, name, aisle] of r.ing) {
      assert.ok(qty > 0 && typeof unit === 'string' && name, `${r.id}: ${name}`);
      assert.ok(aisles.has(aisle), `${r.id}: ${name} has aisle ${aisle}`);
    }
    for (const tag of r.tags) assert.ok(L.FILTERS.some((f) => f.id === tag), `${r.id}: ${tag}`);
  }
});

test('every ingredient is used in a step, and steps point at real ingredients', () => {
  for (const r of RECIPES) {
    const used = new Set(r.steps.flatMap((s) => s[1]));
    r.ing.forEach((i, n) => assert.ok(used.has(n), `${r.id}: "${i[2]}" is never used`));
    for (const n of used) assert.ok(r.ing[n], `${r.id}: step uses missing ingredient ${n}`);
  }
});

test('steps never state an ingredient amount, which would be wrong after scaling', () => {
  for (const r of RECIPES) for (const [text] of r.steps) assert.doesNotMatch(text, /\d\s*(cups?|tbsp|tsp|lbs?|pounds?|ounces?|oz)\b/i, `${r.id}: ${text}`);
});

test('allergen labels cover everything found in the ingredients', () => {
  for (const r of RECIPES) {
    for (const a of L.findAllergens(r.ing.map((i) => i[2]))) assert.ok(r.allergens.includes(a), `${r.id} is missing ${a}`);
    for (const a of r.allergens) assert.ok(L.ALLERGENS.some((x) => x.id === a), `${r.id}: unknown ${a}`);
  }
});

test('meat recipes give a safe temperature, and meatless ones contain no meat', () => {
  const need = { 'ground beef': 160, 'ground chicken': 165, 'ground turkey': 165, 'chicken breast': 165, 'chicken thighs': 165, drumsticks: 165, salmon: 145, tilapia: 145 };
  for (const r of RECIPES) {
    const names = r.ing.map((i) => i[2]).join(';');
    const steps = r.steps.map((s) => s[0]).join(' ');
    for (const [food, temp] of Object.entries(need)) if (names.includes(food)) assert.ok(steps.includes(`${temp}°F`) || /no pink is left/.test(steps), `${r.id}: ${food}`);
    if (r.tags.includes('meatless')) assert.ok(!r.ing.some((i) => i[3] === 'meat' || /chicken|beef broth|bacon/.test(i[2])), r.id);
  }
});

test('anything with honey is off limits for babies', () => {
  for (const r of RECIPES) if (r.ing.some((i) => /honey/i.test(i[2]))) {
    assert.ok(r.from >= 1, r.id);
    assert.match(r.kids.baby, /honey is unsafe/);
  }
});

test('dinners marked for ages 2 to 6 really suit a two-year-old', () => {
  const little = RECIPES.filter((r) => L.hasTag(r, 'little'));
  for (const r of little) assert.equal(L.reasonHidden(r, family({ members: people(18, 2) })), null, r.id);
  // Round, firm foods must come with cutting advice.
  for (const r of RECIPES) for (const [, , name, , note = ''] of r.ing) if (/grapes|cherry tomatoes|hot dogs/.test(name)) assert.match(`${note} ${r.kids.toddler}`, /quarter|halve|chop/i, `${r.id}: ${name}`);
});

test('ingredient allergen words are recognised without false alarms', () => {
  assert.deepEqual(L.findAllergens(['coconut milk', 'butternut squash', 'corn tortillas', 'eggplant']), []);
  assert.deepEqual(L.findAllergens(['peanut butter']), ['peanut']);
  assert.deepEqual(L.findAllergens(['almond milk']), ['nuts']);
  assert.deepEqual(L.findAllergens(['Soy Sauce']), ['wheat', 'soy']);
  assert.deepEqual(L.findAllergens(['King Prawns', 'Tahini']), ['shellfish', 'sesame']);
  assert.deepEqual(L.findAllergens(['Rice Vermicelli', 'coconut cream']), []);
  assert.deepEqual(L.findAllergens(['mini bagels']), ['wheat']);
  assert.deepEqual(L.findAllergens(['frozen fish sticks']), ['wheat', 'fish']);
});

test('portions follow age', () => {
  assert.equal(L.familyPortions(people(18, 18, 2, 5)), 3);
  assert.equal(L.scaleFor(4, people(18, 18, 2, 5)), 0.75);
  assert.equal(L.scaleFor(4, []), 1);
  assert.equal(L.scaleFor(4, people(18)), 0.5);
  assert.equal(L.scaleFor(4, people(18, 18, 18, 18, 14, 14)), 1.5);
});

test('amounts come out measurable', () => {
  const cases = [
    [[0.25 * 0.5, 'cup', 'milk'], '2 tbsp'], [[0.5, 'tbsp', 'oil'], '1½ tsp'], [[1.5, 'cup', 'rice'], '1½ cups'],
    [[0.67, 'cup', 'crumbs'], '⅔ cup'], [[0.75, '', 'egg'], '1'], [[7.5, '', 'small flour tortillas'], '8'],
    [[1.125, 'lb', 'beef'], '1¼ lb'], [[0.75, 'can', 'beans'], '1 can'], [[1.5, 'can', 'beans'], '1½ cans'],
    [[0.125, 'tsp', 'salt'], 'a pinch of'], [[2.25, 'clove', 'garlic'], '3 cloves'], [[null, '', 'x'], ''], [[1.98, 'cup', 'x'], '2 cups'], [[1.125, 'cup', 'peas'], '1 cup'], [[0.95, 'cup', 'x'], '1 cup'],
  ];
  for (const [args, want] of cases) assert.equal(L.formatAmount(...args), want, JSON.stringify(args));
});

test('food names match their amounts', () => {
  const cases = [
    [[2, '', 'onion'], 'onions'], [[0.5, '', 'bell peppers'], 'bell pepper'], [[1, '', 'sweet potatoes'], 'sweet potato'],
    [[2, '', 'tomato'], 'tomatoes'], [[2, '', 'avocado'], 'avocados'], [[1, '', 'eggs'], 'egg'], [[2, 'cup', 'carrot'], 'carrot'],
    [[1, '', 'medium flour tortillas'], 'medium flour tortilla'], [[1, '', 'potatoes'], 'potato'],
  ];
  for (const [args, want] of cases) assert.equal(L.formatName(...args), want);
});

test('no amount in any recipe reads oddly at any size', () => {
  for (const r of RECIPES) for (let s = 0.5; s <= 4; s += 0.25) for (const [q, u, n] of r.ing) {
    const text = L.formatAmount(q * s, u, n);
    assert.match(text, /^(a pinch of|\d*[¼⅓½⅔¾]?( [a-z]+)?)$/, `${r.id} ${n} ×${s}: ${text}`);
    assert.ok(text && !text.startsWith('0'), `${r.id} ${n} ×${s}: ${text}`);
    assert.doesNotMatch(text, /^(1|[¼⅓½⅔¾]) (cups|cans|cloves|slices|stalks|leaves|heads|jars|bags)$/, `${r.id} ${n} ×${s}: ${text}`);
  }
});

test('the family filter hides allergens, skipped foods, and dinners too old for the youngest', () => {
  const get = (id) => RECIPES.find((r) => r.id === id);
  assert.equal(L.reasonHidden(get('butter-chicken'), family({ allergies: ['dairy'] })), 'allergy');
  assert.equal(L.reasonHidden(get('butter-chicken'), family({ avoid: ['Peas'] })), 'avoid');
  assert.equal(L.reasonHidden(get('fish-sticks'), family({ avoid: ['fish'] })), 'avoid');
  assert.equal(L.reasonHidden(get('salmon-bites'), family({ avoid: ['fish'] })), 'avoid');
  assert.equal(L.reasonHidden(get('butternut-mac'), family({ avoid: ['nut'] })), null);
  assert.equal(L.reasonHidden(get('sheet-pan-nachos'), family({ members: people(18, 2) })), 'age');
  assert.equal(L.reasonHidden(get('sheet-pan-nachos'), family({ members: people(18, 6) })), null);
  assert.equal(L.reasonHidden(get('chicken-fajitas'), family({ members: people(18, 0) })), null);
  for (const a of L.ALLERGENS) for (const r of RECIPES) if (r.allergens.includes(a.id)) assert.equal(L.reasonHidden(r, family({ allergies: [a.id] })), 'allergy');
});

test('skipped foods match plurals', () => {
  assert.ok(L.mentions(['cherry tomatoes'], 'tomato'));
  assert.ok(L.mentions(['1 tomato'], 'Tomatoes'));
  assert.ok(L.mentions(['blueberry jam', 'berry'], 'berries'));
  assert.ok(L.mentions(['cream of mushroom soup'], 'mushrooms'));
  assert.ok(!L.mentions(['coconut milk'], 'nuts'));
  assert.ok(!L.mentions(['x'], '  '));
  assert.ok(!L.mentions(['x'], '('));
});

test('age notes name the right children', () => {
  const kids = { baby: 'b', toddler: 't', kid: 'k' };
  assert.deepEqual(L.ageNotes(kids, []).map((n) => n.title), ['Under 1', 'Ages 1 to 3', 'Ages 4 to 8']);
  const notes = L.ageNotes(kids, [{ name: 'Sam', age: 2 }, { name: '', age: 3 }, { name: 'Pat', age: 18 }]);
  assert.deepEqual(notes.map((n) => [n.title, n.text]), [['Sam and Age 3', 't']]);
});

test('shopping list combines the same food and leaves bought items alone', () => {
  let n = 0;
  const id = () => `i${n++}`;
  const one = L.mergeShopping([], [{ name: 'carrots', qty: 2, unit: '', aisle: 'produce', from: 'Soup' }], id);
  const two = L.mergeShopping(one, [{ name: 'carrot', qty: 1, unit: '', aisle: 'produce', from: 'Roast' }], id);
  assert.equal(two.length, 1);
  assert.equal(two[0].qty, 3);
  assert.deepEqual(two[0].from, ['Soup', 'Roast']);
  assert.equal(one[0].qty, 2);
  two[0].done = true;
  assert.equal(L.mergeShopping(two, [{ name: 'carrots', qty: 1, unit: '', aisle: 'produce', from: 'X' }], id).length, 2);
});

test('the daily order is steady today and different tomorrow', () => {
  const ids = RECIPES.map((r) => r.id);
  assert.deepEqual(L.shuffleFor('2026-12-23', ids), L.shuffleFor('2026-12-23', ids));
  assert.notDeepEqual(L.shuffleFor('2026-12-23', ids), L.shuffleFor('2026-12-24', ids));
  assert.deepEqual([...L.shuffleFor('x', ids)].sort(), [...ids].sort());
});

test('every filter finds something, and photos are credited', () => {
  for (const f of L.FILTERS) assert.ok(RECIPES.filter((r) => L.hasTag(r, f.id)).length >= 4, f.id);
  for (const [id, p] of Object.entries(PHOTOS)) {
    assert.ok(RECIPES.some((r) => r.id === id), id);
    assert.ok(/^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(p.small) && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(p.large) && p.page.startsWith('https://commons.wikimedia.org/') && p.license, id);
  }
});

test('web recipes are reshaped and screened', () => {
  const raw = (over) => toMeal({ idMeal: '1', strMeal: 'Test Stew', strCategory: 'Beef', strInstructions: 'STEP 1\r\nBrown the beef.\r\n2. Simmer it.\r\n', strIngredient1: 'Beef', strMeasure1: '1 lb', strIngredient2: '', ...over });
  assert.deepEqual(raw().steps, ['Brown the beef.', 'Simmer it.']);
  assert.ok(suitsFamily(raw(), family()));
  assert.ok(!suitsFamily(raw({ strIngredient2: 'Red Wine' }), family()));
  assert.ok(suitsFamily(raw({ strIngredient2: 'Red Wine Vinegar' }), family()));
  assert.ok(!suitsFamily(raw({ strIngredient2: 'Red Chilli' }), family({ members: people(18, 4) })));
  assert.ok(suitsFamily(raw({ strIngredient2: 'Red Chilli' }), family({ members: people(18, 15) })));
  assert.ok(!suitsFamily(raw({ strIngredient2: 'Double Cream' }), family({ allergies: ['dairy'] })));
  assert.equal(raw({ strSource: 'javascript:alert(1)' }).source, null);
});
