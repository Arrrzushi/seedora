# Seedora

See what your app is standing on. Seedora draws a lockfile as a living root system, finds the thin roots, and splits a monthly budget between the people behind them.

![The plant is your app. The roots are the real packages beneath it.](docs/hero.jpg)

## What it does

- **Reads your lockfile.** Drop in a package-lock.json (v1, v2 or v3), pnpm-lock.yaml (v5, v6 or v9), yarn.lock (classic or berry), or a plain package.json. Workspaces count as part of your app.
- **Draws what is underneath.** Your app is the plant. Each package is a root, and each stratum of soil is one more step away from your app. Scroll to go down. Point at a root to follow it back up and see why it is there.
- **Shows who holds it up.** Roots swell with how much of the tree rests on them. They dry out and pinch when few people can publish them or nothing has been released in years.
- **Splits a budget.** Set a monthly amount and the funded roots turn green, from the deepest one up to the plant. You get the amounts, the reasons and the links to each funding page, as a CSV or a markdown summary.

Seedora never moves money. It gives you the list, and you pay each person where they ask to be paid.

![Following one package back to the app](docs/route.jpg)

![A budget reaching the roots](docs/funding.jpg)

## How the drawing works

The drawing is made from the file, and the same file always grows the same roots.

1. A parser turns the lockfile into one graph, whichever package manager wrote it. The tests install one project with every lockfile format and check that they all give the same tree.
2. A breadth first walk gives each package its distance from the app and its shortest way there. Every package that depends on it, directly or not, is counted as load.
3. `src/roots/layout.ts` gives each package a place in the stratum that matches its distance, then grows a strand to it from its parent. A package with many children forks first. Branch widths follow the rule real branches follow, where a limb is as wide as everything it feeds.
4. The strands become one triangle mesh, drawn with WebGL 2. Growth, the pinching of dry roots and the climb of the green all happen in the shader, so a tree of 1,500 packages moves as easily as one of 30. Laying out 1,465 packages takes about 35 ms on a laptop.
5. Browsers without WebGL 2 get the same roots in plainer paint on a 2D canvas.

## How the split works

- **Load** is the part of the tree that stops working without a package.
- **Fragility** joins three public signs from npm: how few accounts can publish it (50%), how long since its last release (35%), and how few downloads it gets (15%). A sign npm gives no answer for is left out, not guessed.
- **Weight** is the square root of load, times fragility squared. Packages that share a funding page are added together, so one person with forty packages gets one payment.
- **The split** pays the heaviest first. Nobody gets less than the minimum or more than the limit, and the whole cents always add up to the budget.

The page explains each number in plain words, next to the number.

These signs have limits. One publisher is not proof of trouble, and a quiet package may simply be finished. Treat the result as a list of people to look up.

## Privacy

Your file is read in the browser and never uploaded. If you press **Ask npm**, the package names are sent to registry.npmjs.org and api.npmjs.org. The page says so first, and you can skip it. Answers are kept in IndexedDB on your device for three days. There is no account, no tracking and no server.

The tree you see first is this site's own lockfile. Its npm facts were saved when the sample was built, and the page shows that date.

## Run it

You need Node 22.18 or later. Nothing needs a key.

```bash
npm install
npm run dev
```

Other commands:

- `npm run build` checks the types and writes the site to `dist`
- `npm test` runs the tests for the parsers, the graph, the drawing, the npm lookup and the split
- `npm run lint` runs the linter
- `npm run samples` refreshes the saved samples from the npm registry. Run it after changing dependencies. A test fails if you forget.

## Project structure

- `src/engine` reads lockfiles, builds the graph, scores fragility, splits the budget and writes the exports. It is plain TypeScript with no browser code.
- `src/registry` asks npm, politely: a few requests at a time, with retries, waits and a cache
- `src/roots` lays out and draws the roots, the plant and the soil
- `src/ui` holds the page, and the controller that ties scrolling to the camera
- `src/samples` holds the two saved lockfiles: this site today, and its 2025 version
- `scripts` makes the samples
- `tests` holds the tests, with real lockfiles from each package manager

## Licence

MIT. See [LICENSE](LICENSE). The typefaces Winky Rough and Hanken Grotesk are under the SIL Open Font License, with their licence texts in `src/fonts`.
