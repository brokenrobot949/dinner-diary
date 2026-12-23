// The rules behind the app: portions, amounts, filters, and age notes.
// Nothing in here touches the page, so it can all be tested with `node --test`.

export const ALLERGENS = [
  { id: 'dairy', label: 'Dairy' },
  { id: 'egg', label: 'Egg' },
  { id: 'wheat', label: 'Wheat or gluten' },
  { id: 'soy', label: 'Soy' },
  { id: 'peanut', label: 'Peanut' },
  { id: 'nuts', label: 'Tree nuts' },
  { id: 'fish', label: 'Fish' },
  { id: 'shellfish', label: 'Shellfish' },
  { id: 'sesame', label: 'Sesame' },
];

export const allergenLabel = (id) => ALLERGENS.find((a) => a.id === id)?.label ?? id;

// Words that reveal an allergen in an ingredient list.
const ALLERGEN_WORDS = {
  dairy: /\b(milk|butter|buttermilk|cheese|cheddar|mozzarella|parmesan|parmigiano|ricotta|feta|gruy[eè]re|mascarpone|paneer|halloumi|cream|cr[eè]me|yogh?urt|ghee|custard|condensed milk|curds?|tortellini|ravioli)\b/i,
  egg: /\b(eggs?|egg yolks?|mayonnaise|mayo|meringue|egg noodles|tortellini|ravioli|gnocchi|wonton wrappers?|hawaiian rolls?)\b/i,
  wheat: /\b(flour|wheat|bread|breadcrumbs?|panko|pasta|spaghetti|macaroni|noodles?|lasagne?|fettuccine|linguine|penne|farfalle|rigatoni|vermicelli|couscous|bulgur|semolina|barley|rye|buns?|rolls?|baguettes?|pitt?a|naan|filo|phyllo|pastry|crackers?|biscuits?|soy sauce|seitan|tortellini|ravioli|gnocchi|wonton wrappers?|cornflakes|bagels?|fish (sticks|fingers)|pizza dough|dough|orzo|udon|ramen|cream of (mushroom|chicken))\b/i,
  soy: /\b(soy|soya|tofu|edamame|miso|tempeh|teriyaki|hoisin|hawaiian rolls?|cream of (mushroom|chicken)|refrigerated biscuits)\b/i,
  peanut: /\b(peanuts?|groundnuts?|satay)\b/i,
  nuts: /\b(almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|macadamias?|brazil nuts?|pine nuts?|chestnuts?|praline|marzipan|mixed nuts|nuts)\b/i,
  fish: /\b(fish|salmon|tuna|cod|haddock|tilapia|mackerel|anchov(y|ies)|sardines?|trout|halibut|monkfish|sea bass|snapper|herring|pilchards?|saltfish|kipper|worcestershire)\b/i,
  shellfish: /\b(shellfish|shrimps?|prawns?|crabs?|lobsters?|clams?|mussels?|oysters?|scallops?|squid|calamari|octopus|crayfish|crawfish)\b/i,
  sesame: /\b(sesame|tahini|hummus|halva)\b/i,
};

// These contain an allergen word but not the allergen.
const FALSE_FRIENDS = /\b(coconut (milk|cream|butter)|cream of tartar|peanut butter|almond (milk|butter)|cocoa butter|cashew butter|(corn|rice|coconut|almond|chickpea|gram) ?flour|corn tortillas?|rice noodles?|rice vermicelli|butter ?beans?|butternut|water chestnuts?|egg ?plants?|oyster mushrooms?|rice paper)\b/gi;
const FALSE_FRIEND_KEEPS = { peanut: /\bpeanut butter\b/i, nuts: /\b(almond|cashew)\b/i };

/** Which allergens can be spotted in these ingredient names. */
export function findAllergens(names) {
  const raw = names.join(' ; ');
  const text = raw.replace(FALSE_FRIENDS, ' ');
  return ALLERGENS.map((a) => a.id).filter(
    (id) => ALLERGEN_WORDS[id].test(text) || FALSE_FRIEND_KEEPS[id]?.test(raw),
  );
}

// ---------- Family ----------

/** Ages are whole years. 0 means under 1, and 18 means grown-up. */
export const ageLabel = (age) => (age === 0 ? 'Under 1' : age >= 18 ? 'Grown-up' : `Age ${age}`);

export function portionFor(age) {
  if (age < 1) return 0.25;
  if (age < 4) return 0.4;
  if (age < 9) return 0.6;
  if (age < 13) return 0.8;
  return 1;
}

export const familyPortions = (members) =>
  Math.round(members.reduce((sum, m) => sum + portionFor(m.age), 0) * 100) / 100;

export function stageFor(age) {
  if (age < 1) return 'baby';
  if (age < 4) return 'toddler';
  if (age < 9) return 'kid';
  return null;
}

/** Notes for this family's children, or for every age when no family is set up. */
export function ageNotes(kids, members) {
  const stages = [
    ['baby', 'Under 1'],
    ['toddler', 'Ages 1 to 3'],
    ['kid', 'Ages 4 to 8'],
  ];
  return stages
    .filter(([stage]) => kids?.[stage])
    .map(([stage, label]) => {
      const who = members.filter((m) => stageFor(m.age) === stage);
      return { stage, label, who, text: kids[stage] };
    })
    .filter((note) => members.length === 0 || note.who.length > 0)
    .map(({ stage, label, who, text }) => ({
      stage,
      title: who.length ? who.map((m) => m.name || ageLabel(m.age)).join(' and ') : label,
      label,
      text,
    }));
}

// ---------- Amounts ----------

/** How much of the recipe to make, to the nearest quarter and never too little. */
export function scaleFor(serves, members) {
  if (!members.length) return 1;
  const exact = familyPortions(members) / serves;
  return Math.max(0.5, Math.ceil((exact - 0.05) * 4) / 4);
}

const FRACTIONS = [
  [0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, ''],
];

function pretty(value) {
  let whole = Math.floor(value + 1e-9);
  const rest = value - whole;
  let best = FRACTIONS[0];
  for (const f of FRACTIONS) if (Math.abs(f[0] - rest) < Math.abs(best[0] - rest)) best = f;
  if (best[0] === 1) whole += 1;
  return `${whole || ''}${best[1]}` || '0';
}

const nearest = (value, step) => Math.round(value / step) * step;
const UNIT_PLURALS = { cup: 'cups', can: 'cans', jar: 'jars', bag: 'bags', clove: 'cloves', slice: 'slices', stalk: 'stalks', leaf: 'leaves', head: 'heads' };
// Things you cannot sensibly buy or use half of.
const WHOLE_THINGS = /\b(eggs?|buns?|rolls?|tortillas?|drumsticks|wrappers)\b/i;
const WHOLE_UNITS = new Set(['slice', 'leaf', 'clove', 'stalk']);

/** Round to something a person can measure. Returns [number, unit], or a phrase for tiny amounts. */
function measure(qty, unit, name) {
  if (unit === 'cup' && qty < 0.24) return measure(qty * 16, 'tbsp', name);
  if (unit === 'tbsp' && qty < 0.95) return measure(qty * 3, 'tsp', name);
  if (WHOLE_UNITS.has(unit) || (unit === '' && WHOLE_THINGS.test(name))) return [Math.max(1, Math.ceil(qty - 0.05)), unit];
  if (unit === '' || ['can', 'jar', 'bag', 'head'].includes(unit)) return [Math.max(0.5, nearest(qty, 0.5)), unit];
  if (unit === 'oz') return [Math.max(1, Math.round(qty)), unit];
  if (unit === 'lb') return [Math.max(0.25, nearest(qty, 0.25)), unit];
  if (unit === 'tbsp') return [nearest(qty, 0.5), unit];
  if (unit === 'tsp') return qty < 0.19 ? ['a pinch of', ''] : [Math.max(0.25, nearest(qty, 0.25)), unit];
  // Cups: snap to the nearest measuring cup, so 1⅛ reads as "1 cup".
  const whole = Math.floor(qty);
  const part = FRACTIONS.reduce((best, [f]) => (Math.abs(f - (qty - whole)) < Math.abs(best - (qty - whole)) ? f : best), 0);
  return [whole + part, unit];
}

export function formatAmount(qty, unit = '', name = '') {
  if (qty == null) return '';
  const [n, u] = measure(qty, unit, name);
  if (typeof n === 'string') return n;
  const label = n > 1 && UNIT_PLURALS[u] ? UNIT_PLURALS[u] : u;
  return label ? `${pretty(n)} ${label}` : pretty(n);
}

/** Match a counted food to its amount: "2 onions" but "½ onion". */
export function formatName(qty, unit, name) {
  if (qty == null || unit !== '') return name;
  const [n] = measure(qty, unit, name);
  const [, food, rest] = name.match(/^([^,(]+)(.*)$/);
  if (n > 1 && !/s$/i.test(food)) return `${food}${/[^aeiou]o$/i.test(food) && !/avocado$/i.test(food) ? 'es' : 's'}${rest}`;
  if (n <= 1 && /[^s]s$/i.test(food)) return `${food.replace(/(tomato|potato)es$/i, '$1').replace(/([^s])s$/i, '$1')}${rest}`;
  return name;
}

// ---------- Finding dinners ----------

const stem = (word) =>
  word.toLowerCase().trim().replace(/ies$/, 'y').replace(/(o|sh|ch|x|ss)es$/, '$1').replace(/([^s])s$/, '$1');

/** True when an avoided food shows up in any of these words. */
export function mentions(texts, avoided) {
  const s = stem(avoided);
  if (!s) return false;
  const safe = s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const ending = s.endsWith('y') ? `(?:${safe}|${safe.slice(0, -1)}ies)` : `${safe}(?:s|es)?`;
  const pattern = new RegExp(`(^|[^a-z])${ending}([^a-z]|$)`, 'i');
  return texts.some((t) => pattern.test(t));
}

export const FILTERS = [
  { id: 'little', label: 'Best for ages 2 to 6' },
  { id: 'quick', label: '30 minutes or less' },
  { id: 'onepan', label: 'One pan' },
  { id: 'slow', label: 'Slow cooker' },
  { id: 'few', label: 'Few ingredients' },
  { id: 'hidden', label: 'Hidden veggies' },
  { id: 'meatless', label: 'Meatless' },
];

export function hasTag(recipe, tag) {
  if (tag === 'quick') return recipe.time <= 30;
  if (tag === 'few') return recipe.ing.filter((i) => i[3] !== 'home').length <= 6;
  return recipe.tags.includes(tag);
}

/** Why this family would not be shown a recipe, or null when it suits them. */
export function reasonHidden(recipe, family) {
  const allergy = recipe.allergens.find((a) => family.allergies.includes(a));
  if (allergy) return 'allergy';
  const words = [recipe.name, recipe.main, ...recipe.ing.map((i) => i[2])];
  if (family.avoid.some((food) => mentions(words, food))) return 'avoid';
  // Babies eat a little set aside, so they get a note instead of hiding dinner from everyone.
  const youngest = Math.min(...family.members.map((m) => m.age).filter((a) => a >= 1), 99);
  if (youngest < recipe.from) return 'age';
  return null;
}

export function matchesSearch(recipe, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [recipe.name, recipe.main, recipe.blurb, ...recipe.ing.map((i) => i[2])].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w) || hay.includes(stem(w)));
}

/** Same order all day, new order tomorrow. */
export function shuffleFor(seedText, items) {
  let seed = 2166136261;
  for (const ch of seedText) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---------- Shopping list ----------

export const AISLES = [
  ['produce', 'Fruit and veggies'],
  ['meat', 'Meat and fish'],
  ['dairy', 'Fridge and dairy'],
  ['bread', 'Bread'],
  ['frozen', 'Freezer'],
  ['pantry', 'Pantry'],
  ['other', 'Everything else'],
  ['home', 'Check at home first'],
];

const shoppingKey = (item) => `${stem(item.name)}|${item.unit}`;

/** Add items to a list, combining anything that is already waiting to be bought. */
export function mergeShopping(list, items, newId) {
  const out = list.map((item) => ({ ...item, from: [...item.from] }));
  for (const item of items) {
    const match = item.qty != null && out.find((o) => !o.done && o.qty != null && shoppingKey(o) === shoppingKey(item));
    if (match) {
      match.qty += item.qty;
      if (item.from && !match.from.includes(item.from)) match.from.push(item.from);
    } else {
      out.push({ id: newId(), done: false, ...item, from: item.from ? [item.from] : [] });
    }
  }
  return out;
}

export function readableTime(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h >= 3) return `${Math.round(minutes / 60)} hrs`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}
