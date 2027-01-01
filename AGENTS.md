# webFinder

Configurable web crawler. From start URLs, it follows the links with the best score in Chromium, and marks in MongoDB the pages that match CSS selectors or a plugin.

[README.md](README.md) presents the project, the choice of the next page, and the known limits. `docs/` is the reference: [configuration.md](docs/configuration.md) for the options, [plugins.md](docs/plugins.md) for the hooks and the search engines, [data.md](docs/data.md) for the stored fields and the log, [run.md](docs/run.md) for the image. Read the section of what you change, and update it in the same change.

## Checks

- After every change: `npm run typecheck`, `npm run lint`, `npm run format:check` (`npm run format` repairs it), and `npm test`. One file: `node --test test/unit/<file>.test.ts`.
- After a change in `src/mongo/`: `npm run test:integration` too. It starts its own MongoDB container.
- After any change in `src/`, a default option included, and after a change to the dependencies or the Docker files: `npm run test:e2e`. It builds the image and crawls a local site.

`.github/workflows/ci.yml` runs all of them on each pull request, and `main` requires its jobs by name: a renamed job blocks every merge until the ruleset "Protect main" of GitHub has the new name.

No test and no check loads a third-party site. Do not start `example/` or `npm run docker:dev` to check a change: they crawl the real web.

## Invariants and pitfalls

- Each crawler is a separate process, with its own Chromium and its own instance of the plugins. What crawlers share goes through MongoDB.
- MongoDB is also the queue. A crawler claims a page with an atomic update (`#claim` in `src/mongo/PageQueue.ts`) before it loads it. A new way to choose a page must go through this claim, or two crawlers load the same page.
- `#claim` counts a try before the page is loaded, so that a page which kills its crawler ends up given up. Each crawled page then gets one outcome, written only by `saveCrawledPage`, `saveSkippedPage`, or `saveFailedPage` of `src/mongo/PageStore.ts`.
- A condition given to `#claim` must keep the limits of `getTriableCondition` on `nbTries` and `retryDate`, or a failing page is loaded in a loop. Only the searches have their own rule.
- A claim must outlive the crawler that holds it. If a crawler can wait longer between a claim and its next message to the manager, count it in `src/mongo/getClaimDuration.ts`.
- A crawler takes its turn on a domain with `reserveLoad`, which is atomic, just before each request for a page. A new way to load a page must do the same, or the site receives more than `timeBetweenTwoFetchPerDomain` allows.
- A new way to load a page must also ask `isAllowed` of `src/Crawler/RobotsTxt.ts` before the request, and again at the end of a redirection, as `#skipRefusedUrl` does in `src/Crawler/PageFetcher.ts`.
- `renewTab` of `src/Crawler/BrowserSession.ts` gives a new tab to each attempt on a page, and closes all the others. Put a listener or a setting that every page needs in `#openTab`, and do not keep `browser.page` from one page to the next: the scripts of a page could otherwise act on the next one.
- The parts of a crawler receive a `CrawlerContext`, and do not know the class `Crawler`. A failure once its `stopSignal` is aborted is the effect of the stop: do not store it on the page.
- A callback of `page.evaluate` runs in the browser: it only sees its parameters, and ESLint only accepts `document` in the files that `eslint.config.js` lists.
- A crawled page is hostile input: its scripts can throw any value, with any text. Pass what you catch through `src/lib/getErrorText.ts` before you log or store it, as the failure of a page does.
- With `searchEngine`, the crawler queries this engine by itself when no stored page scores high enough. A local start URL is not enough to keep a test off the web: run it on a Docker network with `internal: true`, as `test/e2e/compose.yml` does.
- Links to private hosts are refused, except to the hosts of `start`: a test site on `localhost`, or on a name without a dot, needs `crawlPrivateHosts`.
- Scores include a random number, 0 to 2 by default. In a test that expects a score or an order, set `min` and `max` of `interestRandRange` to 0.
- The parameters and the result of a hook are documented in places to change together with the call in `src/Crawler/` or `src/Manager.ts`: `src/lib/CrawlerPlugin.ts`, `src/plugins/dev.PluginTest.mts`, `example/Plugin.js`, and `docs/plugins.md`. For a manager hook: `src/lib/ManagerPlugin.ts`, `src/managerPlugins/dev.PluginManagerTest.mts`, and `docs/plugins.md`.
- A new option needs a row in `docs/configuration.md`, which `npm test` checks, and a rule in `src/lib/checkConfig.ts` if a wrong value would break the crawl without naming it.
- Node.js runs the TypeScript files as they are, and only erases the types. Write the extension in every import, import a type with `import type`, and use no syntax that needs a compilation, such as `enum`. `npm run typecheck` refuses the rest, and no test checks the types.
- Import lodash whole (`import lodash from 'lodash'`), then take its functions: Node.js does not find its named exports.
- Users write plugins and search engines in CommonJS or ES modules, in JavaScript or TypeScript. The image has no `package.json` at its root, and those of `src/plugins/` and `src/managerPlugins/` are empty, so Node.js guesses the format of each file from its syntax. `src/lib/CrawlerPlugin.js` and `src/lib/ManagerPlugin.js` only exist for `require('../lib/CrawlerPlugin')`: keep them.
- ESLint reads TypeScript through `eslint.typescriptParser.js`, which erases the types. Its rules see no type, and `typescript-eslint` is left out because its versions bring a vulnerable `minimatch`: check that this has changed before you add it.
- The arguments of `src/lib/getLaunchOptions.ts` hide that the browser is automated, and must stay consistent with each other: a value that another one contradicts is worse than the truth. Do not replace them with `page.setUserAgent`, which removes the client hints, nor with scripts that redefine `navigator`. Do not go further than what `docs/configuration.md` lists: no way around a CAPTCHA, no false hardware.
- `puppeteer-core` downloads no browser. It launches the one of `browserOptions.executablePath`, or else of `PUPPETEER_EXECUTABLE_PATH`, which the image sets to Debian's Chromium.
- `.npmrc` sets `ignore-scripts`, which also skips the `pre*` and `post*` scripts of `package.json`, and `min-release-age=7`, which hides the versions published less than 7 days ago.

## Limits

- Do not commit a `config.json` of your own: it holds the password of a database. The ones of `example/` and `test/e2e/` only hold the password of a throwaway container.
- The files of `.claude/`, `.cursor/` and `.github/` that Git does not track are generated: edit their source in the maintainer's `agent-config` repository, not the files here. `AGENTS.md` is written by hand.
