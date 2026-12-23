import { RECIPES } from './recipes.js';
import { PHOTOS } from './photos.js';
import * as L from './logic.js';
import { state, save, newId, backupText, restore } from './store.js';
import { KINDS, findMeals, getMeal, cautions } from './discover.js';
import { timers, watchTimers, startTimer, stopTimer, clock, keepAwake, allowSleep } from './kitchen.js';

const $ = (selector, root = document) => root.querySelector(selector);
const main = $('#main');
const sheet = $('#sheet');
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Choices that last until the app is closed.
const ui = {
  filters: new Set(),
  search: '',
  scale: new Map(), // recipe id -> amount chosen by hand
  gathered: new Map(), // recipe id -> ingredients ticked off in cooking mode
  kind: KINDS[0],
  found: new Map(), // kind -> { meals, next, error, busy }
  online: new Map(), // meal id -> meal
  awake: false,
};

// ---------- Recipes ----------

const byId = new Map(RECIPES.map((r) => [r.id, r]));

function findRecipe(id) {
  return byId.get(id) ?? ui.online.get(id)
    ?? state.favorites.find((f) => f.id === id)?.meal
    ?? state.diary.find((d) => d.recipeId === id)?.meal;
}

const scaleOf = (r) => (r.online ? 1 : ui.scale.get(r.id) ?? L.scaleFor(r.serves, state.family.members));

function ingredientsOf(r) {
  if (r.online) return r.ing.map((i) => ({ amount: i.measure, name: i.name, note: '' }));
  const scale = scaleOf(r);
  return r.ing.map(([qty, unit, name, , note]) => ({
    amount: L.formatAmount(qty * scale, unit, name),
    name: L.formatName(qty * scale, unit, name),
    note: note ?? '',
  }));
}

const stepsOf = (r) => (r.online ? r.steps.map((text) => ({ text, uses: [], minutes: 0 })) : r.steps.map(([text, uses, minutes]) => ({ text, uses, minutes: minutes ?? 0 })));

const isFavorite = (id) => state.favorites.some((f) => f.id === id);
const timesMade = (id) => state.diary.filter((d) => d.recipeId === id).sort((a, b) => b.date.localeCompare(a.date));

const pad = (n) => String(n).padStart(2, '0');
const dayText = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const readDay = (text) => { const [y, m, d] = text.split('-').map(Number); return new Date(y, m - 1, d); };
const niceDay = (text, options = { weekday: 'short', month: 'short', day: 'numeric' }) => readDay(text).toLocaleDateString('en-US', options);

function suitableRecipes() {
  const recent = new Set(state.diary.filter((d) => Date.now() - readDay(d.date) < 10 * 864e5).map((d) => d.recipeId));
  const fits = L.shuffleFor(dayText(), RECIPES.filter((r) => !L.reasonHidden(r, state.family)));
  return [...fits.filter((r) => !recent.has(r.id)), ...fits.filter((r) => recent.has(r.id))];
}

const visibleRecipes = () => suitableRecipes().filter((r) => [...ui.filters].every((f) => L.hasTag(r, f)) && L.matchesSearch(r, ui.search));

// ---------- Small pieces ----------

const icon = {
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20S3.500 15 3.500 8.900A4.600 4.600 0 0 1 12 6.400a4.600 4.600 0 0 1 8.500 2.500C20.500 15 12 20 12 20Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.500 5 8 12l6.500 7"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
};

const emojiFor = (r) => r.emoji ?? { Chicken: '🍗', Beef: '🍲', Pasta: '🍝', Vegetarian: '🥕', Seafood: '🐟', Pork: '🍖' }[r.kind] ?? '🍽️';

function photo(r, { large = false, lazy = true } = {}) {
  const src = r.online ? r.photo && (large ? r.photo : `${r.photo}/medium`) : PHOTOS[r.id]?.[large ? 'large' : 'small'];
  const picture = src
    ? `<img src="${esc(src)}" alt="" ${lazy ? 'loading="lazy"' : ''} decoding="async" data-emoji="${emojiFor(r)}">`
    : `<span class="stand-in" aria-hidden="true">${emojiFor(r)}</span>`;
  return `<span class="plate">${picture}</span>`;
}

const heart = (r) => `<button class="heart" data-do="favorite" data-id="${esc(r.id)}" aria-pressed="${isFavorite(r.id)}" aria-label="Save ${esc(r.name)} to favorites">${icon.heart}</button>`;

function card(r) {
  const hasBaby = state.family.members.some((m) => m.age < 1);
  const made = timesMade(r.id).length;
  const facts = [
    r.online ? 'From the web' : L.readableTime(r.time),
    !r.online && r.tags.includes('slow') ? 'Slow cooker' : '',
    hasBaby && r.from === 0 ? 'Baby can share' : '',
    made ? `Made ${made}×` : '',
  ].filter(Boolean);
  return `<li class="card"><a href="#/recipe/${encodeURIComponent(r.id)}">${photo(r)}<h3>${esc(r.name)}</h3><p>${facts.join(' · ')}</p></a>${heart(r)}</li>`;
}

const cards = (items) => `<ul class="cards">${items.map(card).join('')}</ul>`;

const empty = (title, text, action = '') => `<div class="empty"><h2>${title}</h2><p>${text}</p>${action}</div>`;

let toastTimer;
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 3200);
}

function keep() {
  if (!save()) toast('This browser would not save that. Its storage may be full or turned off.');
  updateCount();
}

function updateCount() {
  const left = state.shopping.filter((s) => !s.done).length;
  $('#shop-count').hidden = !left;
  $('#shop-count').textContent = left;
}

const andList = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

function familySummary() {
  const { members } = state.family;
  const adults = members.filter((m) => m.age >= 18).length;
  const kids = members.filter((m) => m.age < 18).map((m) => m.age).sort((a, b) => a - b);
  return andList([
    adults ? `${adults} grown-up${adults > 1 ? 's' : ''}` : '',
    kids.length ? `${kids.length} kid${kids.length > 1 ? 's' : ''} (${kids.map((a) => (a === 0 ? 'under 1' : a)).join(', ')})` : '',
  ].filter(Boolean));
}

// ---------- Dinners ----------

const sourceSwitch = (current) => `<div class="switch" role="group" aria-label="Where ideas come from">
  <a href="#/" ${current === 'picks' ? 'aria-current="true"' : ''}>Our picks</a>
  <a href="#/discover" ${current === 'web' ? 'aria-current="true"' : ''}>Discover more</a></div>`;

const cloth = () => `<header class="cloth"><h1>Dinner Diary</h1></header>`;

function browseView() {
  const { members } = state.family;
  const welcome = members.length
    ? `<p class="for-whom">Dinners for ${familySummary()}. <a href="#/family">Change</a></p>`
    : `<a class="welcome" href="#/family"><strong>Who's at your table?</strong><span>Add your family's ages and any allergies, and dinners will be picked and sized to match.</span></a>`;
  return `${cloth()}
  ${sourceSwitch('picks')}
  ${welcome}
  <button class="big surprise" data-do="surprise">Surprise me</button>
  <div class="finder">
    <input type="search" id="search" value="${esc(ui.search)}" placeholder="Search dinners or ingredients" aria-label="Search dinners or ingredients" autocomplete="off">
    <div class="chips" role="group" aria-label="Filters">${L.FILTERS.map((f) => `<button data-do="filter" data-id="${f.id}" aria-pressed="${ui.filters.has(f.id)}">${f.label}</button>`).join('')}</div>
  </div>
  <div id="results">${browseResults()}</div>`;
}

function browseResults() {
  const items = visibleRecipes();
  const hidden = RECIPES.length - suitableRecipes().length;
  const note = hidden ? `<p class="fine">${hidden} ${hidden === 1 ? 'dinner is' : 'dinners are'} hidden because of ages, allergies, or foods you skip. <a href="#/family">Review</a></p>` : '';
  if (!items.length) {
    return empty('Nothing matches that', 'Try fewer filters or a different word.', '<button data-do="clear-filters">Clear search and filters</button>') + note;
  }
  return cards(items) + note;
}

function discoverView() {
  const found = ui.found.get(ui.kind);
  let body;
  if (!found || (found.busy && !found.meals.length)) body = '<p class="loading">Looking for dinners…</p>';
  else {
    body = found.meals.length ? cards(found.meals) : '';
    if (found.error) body += empty('The recipe site did not answer', 'Check your internet connection, then try again.', '<button data-do="more">Try again</button>');
    else if (found.busy) body += '<p class="loading">Looking for more…</p>';
    else if (found.next != null) body += '<button class="big quiet" data-do="more">Show more</button>';
    else if (!found.meals.length) body = empty('Nothing here suits your family', 'Try another kind of dinner.');
  }
  return `${cloth()}
  ${sourceSwitch('web')}
  <div class="chips" role="group" aria-label="Kind of dinner">${KINDS.map((k) => `<button data-do="kind" data-id="${k}" aria-pressed="${k === ui.kind}">${k}</button>`).join('')}</div>
  <p class="fine">Extra ideas from the free recipe site <a href="https://www.themealdb.com" target="_blank" rel="noopener">TheMealDB</a>. They don't list servings, times, or ages. We leave out long recipes and any with your allergens in the ingredient list, but please read each one yourself.</p>
  ${body}`;
}

async function loadMore() {
  const kind = ui.kind;
  const found = ui.found.get(kind) ?? { meals: [], next: 0 };
  if (found.busy || found.next == null) return;
  ui.found.set(kind, found);
  found.busy = true;
  found.error = false;
  if (route().view === 'discover') draw();
  try {
    const result = await findMeals(kind, state.family, found.next);
    // A family change clears the results, so ignore an answer for the old family.
    if (ui.found.get(kind) !== found) return;
    result.meals.forEach((m) => ui.online.set(m.id, m));
    found.meals.push(...result.meals);
    found.next = result.next;
  } catch {
    found.error = true;
  }
  found.busy = false;
  if (route().view === 'discover' && ui.kind === kind) draw();
}

// ---------- One recipe ----------

function notesBlock(r) {
  if (r.online) {
    const notes = cautions(r);
    return `<section class="notes"><h2>Before you serve little ones</h2><p>This recipe comes from the web and has no age advice. Cut food small for kids under 4, and leave salt out of anything for a baby.</p>${notes.length ? `<ul>${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : ''}</section>`;
  }
  const notes = L.ageNotes(r.kids, state.family.members);
  if (!notes.length) return '';
  return `<section class="notes"><h2>${state.family.members.length ? 'For your kids' : 'By age'}</h2><dl>${notes.map((n) => `<div><dt>${esc(n.title)}</dt><dd>${esc(n.text)}</dd></div>`).join('')}</dl></section>`;
}

function amountBlock(r) {
  if (r.online) return '<p class="fine">Amounts are as written on the original recipe, which does not say how many it serves.</p>';
  const scale = scaleOf(r);
  const portions = Math.round(r.serves * scale * 2) / 2;
  const sized = state.family.members.length && !ui.scale.has(r.id);
  const tip = scale >= 1.75 ? 'For this much, use a second pan and allow extra cooking time.' : scale <= 0.5 ? 'For a small batch, start checking a few minutes early.' : '';
  return `<div class="amount"><button data-do="scale" data-id="${r.id}" data-by="-0.25" aria-label="Make less" ${scale <= 0.5 ? 'disabled' : ''}>−</button>
    <p><strong>Makes ${portions} grown-up portions</strong><span>${sized ? 'Sized for your family' : scale === 1 ? 'The recipe as written' : `${scale}× the recipe`}</span></p>
    <button data-do="scale" data-id="${r.id}" data-by="0.25" aria-label="Make more" ${scale >= 4 ? 'disabled' : ''}>+</button></div>${tip ? `<p class="fine">${tip}</p>` : ''}`;
}

const ingredientText = (i) => `${i.amount ? `<b>${esc(i.amount)}</b> ` : ''}${esc(i.name)}${i.note ? `<i>, ${esc(i.note)}</i>` : ''}`;

function votesText(votes) {
  const named = Object.entries(votes).map(([id, v]) => {
    const m = state.family.members.find((x) => x.id === id);
    return `<span class="vote">${v === 'up' ? '👍' : '👎'} ${esc(id === 'all' ? 'Everyone' : m ? m.name || L.ageLabel(m.age) : 'Family')}</span>`;
  });
  return named.length ? `<p class="votes">${named.join('')}</p>` : '';
}

function recipeView(r) {
  const made = timesMade(r.id);
  const credit = PHOTOS[r.id];
  const contains = andList(r.allergens.map((a) => L.allergenLabel(a).toLowerCase()));
  const facts = r.online
    ? [r.kind, `${r.ing.length} ingredients`, contains ? `We spotted ${contains}` : 'No common allergens spotted']
    : [`${L.readableTime(r.time)} total`, `${r.hands} min hands-on`, contains ? `Contains ${contains}` : 'No common allergens listed'];
  const blocked = r.allergens.filter((a) => state.family.allergies.includes(a));
  return `<article class="recipe">
    <div class="hero">${photo(r, { large: true, lazy: false })}<button class="round" data-do="back" aria-label="Back">${icon.back}</button>${heart(r)}</div>
    <h1>${esc(r.name)}</h1>
    ${r.blurb ? `<p class="blurb">${esc(r.blurb)}</p>` : ''}
    <ul class="facts">${facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
    ${blocked.length ? `<p class="alert">Contains ${andList(blocked.map((a) => L.allergenLabel(a).toLowerCase()))}, which is on your allergy list.</p>` : ''}
    ${notesBlock(r)}
    <section><h2>Ingredients</h2>${amountBlock(r)}
      <ul class="ingredients">${ingredientsOf(r).map((i) => `<li>${ingredientText(i)}</li>`).join('')}</ul>
      <button class="big quiet" data-do="shop" data-id="${esc(r.id)}">Add to shopping list</button></section>
    <section><h2>Directions</h2><ol class="steps">${stepsOf(r).map((s) => `<li>${esc(s.text)}${s.minutes ? ` <b>${L.readableTime(s.minutes)}</b>` : ''}</li>`).join('')}</ol>
      ${r.side ? `<p class="side"><b>Easy side:</b> ${esc(r.side)}</p>` : ''}</section>
    <section><h2>Your diary</h2>
      ${made.length ? `<ul class="history">${made.map((d) => `<li><b>${niceDay(d.date, { month: 'long', day: 'numeric', year: 'numeric' })}</b>${votesText(d.votes)}${d.note ? `<p>${esc(d.note)}</p>` : ''}</li>`).join('')}</ul>` : '<p>You have not made this one yet.</p>'}
      <button class="big quiet" data-do="made" data-id="${esc(r.id)}">We made this</button></section>
    <footer class="fine">
      ${r.online ? `<p>Recipe and photo from <a href="${esc(r.page)}" target="_blank" rel="noopener">TheMealDB</a>.${r.source ? ` <a href="${esc(r.source)}" target="_blank" rel="noopener">Original recipe</a>.` : ''}${r.video ? ` <a href="${esc(r.video)}" target="_blank" rel="noopener">Watch a video</a>.` : ''}</p>`
        : `<p>Idea from <a href="${esc(r.source.url)}" target="_blank" rel="noopener">${esc(r.source.site)}</a>. The amounts and directions here are our own simple version.</p>
      ${credit ? `<p>Photo of a similar dish by ${esc(credit.by || 'an unnamed photographer')}, <a href="${esc(credit.page)}" target="_blank" rel="noopener">Wikimedia Commons</a>, ${esc(credit.license)}.</p>` : ''}`}
      <p>Brands differ, so check labels for allergens.</p></footer>
    <div class="cook-bar"><a class="big" href="#/cook/${encodeURIComponent(r.id)}/0">Start cooking</a></div>
  </article>`;
}

// ---------- Cooking mode ----------

function readyAt(minutes) {
  return new Date(Date.now() + minutes * 60000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function timerBlock(r, at, minutes) {
  if (!minutes) return '';
  // Phones stop web page timers when locked, so long waits get a clock time instead.
  if (minutes > 60) return `<p class="ready">Start it now and it will be ready around <b>${readyAt(minutes)}</b>. Set a phone alarm for this one.</p>`;
  const key = `${r.id}/${at}`;
  return timers.has(key)
    ? `<p class="countdown" data-timer="${esc(key)}"></p><button class="timer" data-do="stop-timer" data-key="${esc(key)}">Stop timer</button>`
    : `<button class="timer" data-do="start-timer" data-id="${esc(r.id)}" data-at="${at}">Start ${minutes} min timer</button>`;
}

function cookView(r, at) {
  const steps = stepsOf(r);
  const last = steps.length + 1;
  const ing = ingredientsOf(r);
  const gathered = ui.gathered.get(r.id) ?? new Set();
  const tick = (n) => `<li><button data-do="gather" data-id="${esc(r.id)}" data-n="${n}" aria-pressed="${gathered.has(n)}">${ingredientText(ing[n])}</button></li>`;
  let label;
  let body;
  if (at === 0) {
    label = 'Get ready';
    body = `<h1>Gather everything</h1><ul class="gather all">${ing.map((_, n) => tick(n)).join('')}</ul>`;
  } else if (at === last) {
    label = 'Time to eat';
    body = `<h1>Dinner's ready!</h1>${notesBlock(r)}${r.side ? `<p class="side"><b>Easy side:</b> ${esc(r.side)}</p>` : ''}<button class="big" data-do="made" data-id="${esc(r.id)}">We made this</button>`;
  } else {
    const step = steps[at - 1];
    label = `Step ${at} of ${steps.length}`;
    body = `<p class="step ${step.text.length > 190 ? 'long' : ''}">${esc(step.text)}</p>${timerBlock(r, at, step.minutes)}${step.uses.length ? `<ul class="gather">${step.uses.map(tick).join('')}</ul>` : ''}`;
  }
  return `<div class="cook">
    <header><button class="round" data-do="leave-cook" data-id="${esc(r.id)}" aria-label="Leave cooking mode">${icon.close}</button>
      <div><b>${esc(r.name)}</b><span>${label}</span></div></header>
    <div class="progress" aria-hidden="true">${Array.from({ length: last + 1 }, (_, n) => `<i class="${n <= at ? 'on' : ''}"></i>`).join('')}</div>
    <div class="cook-body">${body}</div>
    <p class="awake" id="awake">${ui.awake ? 'Your screen will stay on.' : ''}</p>
    <footer><button data-do="step" data-to="${at - 1}" ${at === 0 ? 'disabled' : ''}>Back</button>
      ${at === last ? `<button class="next" data-do="leave-cook" data-id="${esc(r.id)}">Finish</button>` : `<button class="next" data-do="step" data-to="${at + 1}">${at === 0 ? 'Start' : at === last - 1 ? 'Done' : 'Next'}</button>`}</footer>
  </div>`;
}

function drawTimers() {
  const cooking = route().view === 'cook';
  const here = cooking ? `${route().id}/${route().at}` : '';
  $('#timers').innerHTML = [...timers.values()].filter((t) => t.rang || t.key !== here).map((t) => {
    const left = t.endsAt - Date.now();
    return `<button class="${t.rang ? 'rang' : ''}" data-do="stop-timer" data-key="${esc(t.key)}"><b>${t.rang ? 'Time is up' : clock(left)}</b> ${esc(t.label)}<span>${t.rang ? 'OK' : 'Stop'}</span></button>`;
  }).join('');
  document.querySelectorAll('[data-timer]').forEach((el) => {
    const t = timers.get(el.dataset.timer);
    if (t) el.textContent = t.rang ? 'Time is up!' : clock(t.endsAt - Date.now());
  });
}
watchTimers(drawTimers);

// ---------- Favorites, diary, shopping, family ----------

function favoritesView() {
  const items = [...state.favorites].sort((a, b) => b.at - a.at).map((f) => findRecipe(f.id)).filter(Boolean);
  return `<h1 class="page">Favorites</h1>${items.length ? cards(items) : empty('No favorites yet', 'Tap the heart on any dinner your family loves and it will be waiting here.', '<a class="button" href="#/">Browse dinners</a>')}`;
}

function diaryView() {
  const entries = [...state.diary].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  if (!entries.length) {
    return `<h1 class="page">Diary</h1>${empty('Your first page is blank', 'After dinner, open the recipe and tap "We made this" to note who liked it.', '<a class="button" href="#/">Find a dinner</a>')}`;
  }
  let month = '';
  const rows = entries.map((d) => {
    const thisMonth = niceDay(d.date, { month: 'long', year: 'numeric' });
    const heading = thisMonth !== month ? `<h2>${thisMonth}</h2>` : '';
    month = thisMonth;
    const name = findRecipe(d.recipeId) ? `<a href="#/recipe/${encodeURIComponent(d.recipeId)}">${esc(d.name)}</a>` : esc(d.name);
    return `${heading}<article class="entry"><time datetime="${d.date}">${niceDay(d.date)}</time><h3>${name}</h3>${votesText(d.votes)}${d.note ? `<p>${esc(d.note)}</p>` : ''}
      <div class="row"><button class="link" data-do="edit-entry" data-id="${esc(d.id)}">Edit</button><button class="link" data-do="delete-entry" data-id="${esc(d.id)}">Delete</button></div></article>`;
  });
  return `<h1 class="page">Diary</h1><div class="paper">${rows.join('')}</div>`;
}

function shoppingView() {
  const add = `<form class="inline" data-form="add-item"><input name="name" placeholder="Add something else" aria-label="Add something else" maxlength="100" required autocomplete="off"><button>Add</button></form>`;
  if (!state.shopping.length) return `<h1 class="page">Shopping list</h1>${add}${empty('Your list is empty', 'Open a dinner and tap "Add to shopping list". Amounts will match your family.')}`;
  const groups = L.AISLES.map(([id, label]) => {
    const items = state.shopping.filter((s) => s.aisle === id);
    if (!items.length) return '';
    return `<section><h2>${label}</h2><ul class="shopping">${items.map((s) => `<li><button data-do="bought" data-id="${esc(s.id)}" aria-pressed="${s.done}"><span><b>${esc(L.formatAmount(s.qty, s.unit, s.name))}</b> ${esc(L.formatName(s.qty, s.unit, s.name))}</span>${s.from.length ? `<small>${esc(s.from.join(', '))}</small>` : ''}</button></li>`).join('')}</ul></section>`;
  });
  const done = state.shopping.some((s) => s.done);
  return `<h1 class="page">Shopping list</h1>${add}${groups.join('')}
    <div class="row">${done ? '<button data-do="clear-bought">Remove checked items</button>' : ''}<button data-do="clear-list">Clear the whole list</button></div>`;
}

const ageOptions = (chosen) => Array.from({ length: 19 }, (_, a) => `<option value="${a}" ${a === chosen ? 'selected' : ''}>${L.ageLabel(a)}</option>`).join('');

function familyView() {
  const { members, allergies, avoid } = state.family;
  return `<h1 class="page">Family</h1>
  <section><h2>Who's eating</h2>
    ${members.length ? `<ul class="members">${members.map((m) => `<li>
      <input value="${esc(m.name)}" data-change="name" data-id="${esc(m.id)}" placeholder="Name" aria-label="Name" maxlength="30" autocomplete="off">
      <select data-change="age" data-id="${esc(m.id)}" aria-label="Age of ${esc(m.name || 'this person')}">${ageOptions(m.age)}</select>
      <button class="remove" data-do="remove-member" data-id="${esc(m.id)}" aria-label="Remove ${esc(m.name || 'this person')}">${icon.close}</button></li>`).join('')}</ul>
      <p class="fine">Amounts are sized for ${L.familyPortions(members)} grown-up portions, because younger kids count as part of one.</p>` : '<p>Add each person, including yourself. Names are optional.</p>'}
    <form class="inline" data-form="add-member"><input name="name" placeholder="Name" aria-label="New person's name" maxlength="30" autocomplete="off"><select name="age" aria-label="New person's age">${ageOptions(18)}</select><button>Add</button></form></section>
  <section><h2>Allergies</h2><p>Dinners with these will be hidden.</p>
    <div class="chips wrap">${L.ALLERGENS.map((a) => `<button data-do="allergy" data-id="${a.id}" aria-pressed="${allergies.includes(a.id)}">${a.label}</button>`).join('')}</div>
    <p class="fine">This is a helper, not a guarantee. Always read labels and recipes yourself.</p></section>
  <section><h2>Foods we skip</h2><p>Type one your family won't eat, such as mushrooms or pork.</p>
    ${avoid.length ? `<div class="chips wrap">${avoid.map((f) => `<button data-do="remove-avoid" data-id="${esc(f)}" aria-pressed="true" aria-label="Remove ${esc(f)}">${esc(f)} ×</button>`).join('')}</div>` : ''}
    <form class="inline" data-form="add-avoid"><input name="food" placeholder="Food to skip" aria-label="Food to skip" maxlength="40" required autocomplete="off"><button>Add</button></form></section>
  <section><h2>Keep your diary safe</h2><p>Everything you enter stays in this browser on this device. Save a backup now and then in case the browser's data is cleared.</p>
    <div class="row"><button data-do="backup">Save a backup</button><label class="button">Open a backup<input type="file" data-change="restore" accept="application/json,.json" hidden></label></div></section>
  <footer class="fine"><p>Age notes follow general choking and food safety advice from the <a href="https://www.cdc.gov/infant-toddler-nutrition/foods-and-drinks/choking-hazards.html" target="_blank" rel="noopener">CDC</a>. Ask your child's doctor about anything specific, especially for babies.</p></footer>`;
}

// ---------- Pop-up sheets ----------

function openSheet(html) {
  sheet.innerHTML = html;
  if (!sheet.open) sheet.showModal();
}

function surprise(notThis) {
  const pool = visibleRecipes();
  if (!pool.length) return toast('No dinners match those filters.');
  const others = pool.filter((r) => r.id !== notThis);
  const r = (others.length ? others : pool)[Math.floor(Math.random() * (others.length || pool.length))];
  openSheet(`<div class="pick">${photo(r, { lazy: false })}<p>How about</p><h2>${esc(r.name)}?</h2><p>${esc(r.blurb)} ${L.readableTime(r.time)}.</p>
    <a class="big" href="#/recipe/${r.id}">Let's make it</a><button class="big quiet" data-do="surprise" data-id="${r.id}">Pick another</button><button class="link" data-do="close-sheet">Never mind</button></div>`);
}

function madeSheet(recipeId, entry) {
  const name = entry?.name ?? findRecipe(recipeId).name;
  const voters = state.family.members.length ? state.family.members.map((m) => [m.id, m.name || L.ageLabel(m.age)]) : [['all', 'Everyone']];
  openSheet(`<form data-form="made" data-id="${esc(recipeId)}" ${entry ? `data-entry="${esc(entry.id)}"` : ''}>
    <h2>${esc(name)}</h2>
    <label>When<input type="date" name="date" value="${entry?.date ?? dayText()}" max="${dayText()}" required></label>
    <fieldset><legend>Who liked it?</legend>${voters.map(([id, who]) => `<div class="voter"><span>${esc(who)}</span>${['up', 'down'].map((v) => `<button type="button" data-do="vote" data-id="${esc(id)}" data-v="${v}" aria-pressed="${entry?.votes[id] === v}" aria-label="${esc(who)}: ${v === 'up' ? 'liked it' : 'did not like it'}">${v === 'up' ? '👍' : '👎'}</button>`).join('')}</div>`).join('')}</fieldset>
    <label>Notes for next time<textarea name="note" rows="3" maxlength="1000" placeholder="Less garlic. Double the sauce.">${esc(entry?.note)}</textarea></label>
    <button class="big">Save to diary</button><button type="button" class="link" data-do="close-sheet">Cancel</button></form>`);
}

// ---------- What buttons do ----------

const actions = {
  favorite({ id }) {
    const r = findRecipe(id);
    if (isFavorite(id)) state.favorites = state.favorites.filter((f) => f.id !== id);
    else state.favorites.push({ id, at: Date.now(), ...(r.online && { meal: r }) });
    // A web recipe taken out of favorites should stay openable until the app closes.
    if (r.online) ui.online.set(id, r);
    keep();
    document.querySelectorAll('.heart').forEach((b) => { if (b.dataset.id === id) b.setAttribute('aria-pressed', isFavorite(id)); });
    toast(isFavorite(id) ? 'Saved to favorites' : 'Removed from favorites');
  },
  filter({ id }, el) {
    if (!ui.filters.delete(id)) ui.filters.add(id);
    el.setAttribute('aria-pressed', ui.filters.has(id));
    $('#results').innerHTML = browseResults();
  },
  'clear-filters'() { ui.filters.clear(); ui.search = ''; draw(); },
  surprise: ({ id }) => surprise(id),
  'close-sheet': () => sheet.close(),
  kind({ id }) { ui.kind = id; draw(); if (!ui.found.has(id)) loadMore(); },
  more: () => loadMore(),
  back() { if (moves > 0) history.back(); else location.hash = '#/'; },
  scale({ id, by }) {
    const r = findRecipe(id);
    ui.scale.set(id, Math.min(4, Math.max(0.5, scaleOf(r) + Number(by))));
    redrawInPlace(`[data-do="scale"][data-by="${by}"]`);
  },
  shop({ id }) {
    const r = findRecipe(id);
    const items = r.online
      ? r.ing.map((i) => ({ name: [i.measure, i.name].filter(Boolean).join(' '), qty: null, unit: '', aisle: 'other', from: r.name }))
      : r.ing.map(([qty, unit, name, aisle]) => ({ name, qty: qty * scaleOf(r), unit, aisle, from: r.name }));
    state.shopping = L.mergeShopping(state.shopping, items, newId);
    keep();
    toast(`Added ${items.length} items to your shopping list`);
  },
  made: ({ id }) => madeSheet(id),
  vote(_, el) {
    const on = el.getAttribute('aria-pressed') === 'true';
    el.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    el.setAttribute('aria-pressed', String(!on));
  },
  'edit-entry'({ id }) { const d = state.diary.find((x) => x.id === id); madeSheet(d.recipeId, d); },
  'delete-entry'({ id }) {
    const d = state.diary.find((x) => x.id === id);
    if (!confirm(`Delete ${d.name} on ${niceDay(d.date)} from your diary?`)) return;
    state.diary = state.diary.filter((x) => x.id !== id);
    keep();
    draw();
  },
  step({ to }) { location.replace(`#/cook/${encodeURIComponent(route().id)}/${to}`); },
  'leave-cook'({ id }) { if (moves > 0) history.back(); else location.replace(`#/recipe/${encodeURIComponent(id)}`); },
  gather({ id, n }, el) {
    const set = ui.gathered.get(id) ?? new Set();
    ui.gathered.set(id, set);
    if (!set.delete(Number(n))) set.add(Number(n));
    el.setAttribute('aria-pressed', set.has(Number(n)));
  },
  'start-timer'({ id, at }) {
    const r = findRecipe(id);
    startTimer(`${id}/${at}`, `${r.name}, step ${at}`, stepsOf(r)[at - 1].minutes);
    redrawInPlace('[data-do="stop-timer"]');
    drawTimers();
  },
  'stop-timer'({ key }) { stopTimer(key); if (route().view === 'cook') redrawInPlace('[data-do="start-timer"]'); },
  bought({ id }, el) {
    const item = state.shopping.find((s) => s.id === id);
    item.done = !item.done;
    keep();
    redrawInPlace(`[data-do="bought"][data-id="${CSS.escape(el.dataset.id)}"]`);
  },
  'clear-bought'() { state.shopping = state.shopping.filter((s) => !s.done); keep(); draw(); },
  'clear-list'() { if (confirm('Clear everything on your shopping list?')) { state.shopping = []; keep(); draw(); } },
  'remove-member'({ id }) { state.family.members = state.family.members.filter((m) => m.id !== id); familyChanged(); },
  allergy({ id }) {
    const list = state.family.allergies;
    state.family.allergies = list.includes(id) ? list.filter((a) => a !== id) : [...list, id];
    familyChanged(`[data-do="allergy"][data-id="${id}"]`);
  },
  'remove-avoid'({ id }) { state.family.avoid = state.family.avoid.filter((f) => f !== id); familyChanged(); },
  backup() {
    const url = URL.createObjectURL(new Blob([backupText()], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `dinner-diary-${dayText()}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  },
};

function familyChanged(focus) {
  ui.found.clear(); // Web results were picked for the old settings.
  ui.scale.clear();
  keep();
  redrawInPlace(focus);
}

const forms = {
  'add-member'(form) {
    state.family.members.push({ id: newId(), name: form.name.value.trim(), age: Number(form.age.value) });
    familyChanged('[data-form="add-member"] input');
    navigator.storage?.persist?.();
  },
  'add-avoid'(form) {
    const food = form.food.value.trim();
    if (food && !state.family.avoid.some((f) => f.toLowerCase() === food.toLowerCase())) state.family.avoid.push(food);
    familyChanged('[data-form="add-avoid"] input');
  },
  'add-item'(form) {
    const name = form.name.value.trim();
    if (!name) return;
    state.shopping.push({ id: newId(), name, qty: null, unit: '', aisle: 'other', done: false, from: [] });
    keep();
    redrawInPlace('[data-form="add-item"] input');
  },
  made(form) {
    const votes = {};
    form.querySelectorAll('[data-do="vote"][aria-pressed="true"]').forEach((b) => { votes[b.dataset.id] = b.dataset.v; });
    const entry = { date: form.date.value, votes, note: form.note.value.trim() };
    const old = state.diary.find((d) => d.id === form.dataset.entry);
    if (old) Object.assign(old, entry);
    else {
      const r = findRecipe(form.dataset.id);
      state.diary.push({ id: newId(), recipeId: r.id, name: r.name, ...entry, ...(r.online && { meal: r }) });
    }
    keep();
    sheet.close();
    toast('Saved to your diary');
    if (route().view !== 'cook') redrawInPlace();
  },
};

document.addEventListener('click', (event) => {
  if (event.target === sheet) return sheet.close(); // Tapped outside the sheet.
  const link = event.target.closest('a[href^="#/"]');
  if (link && sheet.open) sheet.close();
  const el = event.target.closest('[data-do]');
  if (el) actions[el.dataset.do](el.dataset, el);
});

document.addEventListener('submit', (event) => {
  const handler = forms[event.target.dataset.form];
  if (!handler) return;
  event.preventDefault();
  handler(event.target);
});

document.addEventListener('input', (event) => {
  if (event.target.id !== 'search') return;
  ui.search = event.target.value;
  $('#results').innerHTML = browseResults();
});

document.addEventListener('change', async (event) => {
  const { change, id } = event.target.dataset;
  if (change === 'name') {
    state.family.members.find((m) => m.id === id).name = event.target.value.trim();
    keep();
  } else if (change === 'age') {
    state.family.members.find((m) => m.id === id).age = Number(event.target.value);
    familyChanged(`[data-change="age"][data-id="${CSS.escape(id)}"]`);
  } else if (change === 'restore') {
    const file = event.target.files[0];
    if (!file) return;
    const hasData = state.favorites.length || state.diary.length || state.family.members.length;
    if (hasData && !confirm('Replace what is on this device with the backup?')) return draw();
    try {
      restore(await file.text());
      familyChanged();
      toast('Backup opened');
    } catch {
      draw();
      toast('That file is not a Dinner Diary backup.');
    }
  }
});

// Swap a photo that will not load for a simple picture.
document.addEventListener('error', (event) => {
  const img = event.target;
  if (img.tagName !== 'IMG' || !img.dataset.emoji) return;
  const tile = Object.assign(document.createElement('span'), { className: 'stand-in', textContent: img.dataset.emoji });
  tile.setAttribute('aria-hidden', 'true');
  img.replaceWith(tile);
}, true);

// ---------- Moving between screens ----------

function route() {
  const [view = '', id = '', at = '0'] = location.hash.replace(/^#\/?/, '').split('/');
  return { view: view || 'dinners', id: decodeURIComponent(id), at: Math.max(0, Number.parseInt(at, 10) || 0) };
}

const views = {
  dinners: browseView, discover: discoverView, favorites: favoritesView, diary: diaryView, shopping: shoppingView, family: familyView,
};
const titles = { discover: 'Discover', favorites: 'Favorites', diary: 'Diary', shopping: 'Shopping list', family: 'Family' };

function draw() {
  const { view, id, at } = route();
  document.title = 'Dinner Diary';
  const cooking = view === 'cook';
  document.body.classList.toggle('cooking', cooking);
  if (view === 'recipe' || cooking) {
    const r = findRecipe(id);
    if (r) {
      main.innerHTML = cooking ? cookView(r, Math.min(at, stepsOf(r).length + 1)) : recipeView(r);
      document.title = `${r.name} | Dinner Diary`;
    } else if (id.startsWith('web-')) {
      main.innerHTML = '<p class="loading">Opening the recipe…</p>';
      getMeal(id).then((meal) => {
        if (!meal) throw new Error('not found');
        ui.online.set(id, meal);
        if (route().id === id) draw();
      }).catch(() => {
        if (route().id === id) main.innerHTML = empty('That recipe would not open', 'Check your internet connection, then try again.', '<a class="button" href="#/discover">Back to Discover</a>');
      });
    } else main.innerHTML = empty('That dinner is not here', 'It may have been renamed or removed.', '<a class="button" href="#/">Browse dinners</a>');
  } else {
    main.innerHTML = (views[view] ?? browseView)();
    if (titles[view]) document.title = `${titles[view]} | Dinner Diary`;
  }
  const tab = { discover: 'dinners', recipe: 'dinners' }[view] ?? view;
  document.querySelectorAll('[data-tab]').forEach((a) => { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  drawTimers();
}

/** Redraw without losing the reader's place, and put focus back where it was. */
function redrawInPlace(focusOn) {
  const y = scrollY;
  draw();
  scrollTo(0, y);
  if (focusOn) $(focusOn, main)?.focus({ preventScroll: true });
}

let moves = 0;
let previous = route();
const places = new Map(); // screen -> how far down it was scrolled
history.scrollRestoration = 'manual';

async function screenAwake(cooking) {
  if (!cooking) {
    allowSleep();
    ui.awake = false;
    return;
  }
  ui.awake = await keepAwake();
  const note = $('#awake');
  if (note) note.textContent = ui.awake ? 'Your screen will stay on.' : 'This browser may let your screen turn off.';
}

addEventListener('hashchange', () => {
  const now = route();
  places.set(`${previous.view}/${previous.id}`, scrollY);
  if (sheet.open) sheet.close();
  const stepping = now.view === 'cook' && previous.view === 'cook';
  if (!stepping) moves += 1;
  draw();
  const returning = ['recipe', 'cook'].includes(previous.view) && now.view !== 'cook';
  scrollTo(0, returning ? places.get(`${now.view}/${now.id}`) ?? 0 : 0);
  main.focus({ preventScroll: true });
  if (now.view === 'discover' && !ui.found.has(ui.kind)) loadMore();
  if (!stepping) screenAwake(now.view === 'cook');
  previous = now;
});

draw();
updateCount();
if (previous.view === 'discover') loadMore();
if (previous.view === 'cook') screenAwake(true);
