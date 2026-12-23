# Dinner Diary

Simple, kid-friendly dinner ideas, sized for your family. It runs in a phone or computer browser.

**Open the app:** https://brokenrobot949.github.io/dinner-diary/

## What it does

- **Dinners:** 70 easy recipes with short directions, notes by age, a filter for ages 2 to 6, and a link to where each idea came from.
- **Family filter:** ages set the amounts, and allergies or skipped foods hide recipes.
- **Discover more:** extra ideas from [TheMealDB](https://www.themealdb.com), a free recipe database.
- **Cooking mode:** one big step at a time, with timers and a screen that stays on where the browser allows it.
- **Favorites, Diary, and Shopping list:** save what you love, log who liked it, and shop from scaled amounts.

Everything a family enters is saved only in their own browser. Use **Family > Save a backup** to keep a copy.

## Changing it

There is no build step. Edit the files and push to `main`, and GitHub Pages updates the site.

| File | What is in it |
| --- | --- |
| `js/recipes.js` | The recipes. Copy one to add another. |
| `js/logic.js` | Portions, amounts, filters, and the shopping list |
| `js/discover.js` | Recipes from TheMealDB |
| `js/kitchen.js` | Timers and keeping the screen on |
| `js/store.js` | Saving, backing up, and restoring |
| `js/photos.js` | Photo links and credits |
| `js/app.js` | The screens |

Run the tests with `npm test` (needs [Node.js](https://nodejs.org)). To try the app locally, run `python -m http.server` in this folder and open http://localhost:8000.

## Credits

Recipe directions are original, inspired by the sites linked on each recipe. Photos show similar dishes from Wikimedia Commons, credited on each recipe page. Safety notes follow general CDC and USDA advice and do not replace reading labels or asking a doctor.
