# webFinder

[![CI](https://github.com/ecadagiani/web-finder/actions/workflows/ci.yml/badge.svg)](https://github.com/ecadagiani/web-finder/actions/workflows/ci.yml)

**A web crawler that looks for the pages you describe.** Give it a start URL and a way to recognize a page: a CSS selector, or a few lines of JavaScript. webFinder opens pages in Chromium, follows the links with the best score first, records every page it finds in MongoDB, and marks those that match.

For example, it can look for the sites built with React, or for the pages that hold a video player.

- **It sees what a browser sees.** Chromium runs the scripts of each page, and your selectors are tested about half a second after the load.
- **It chooses where to go.** Each link gets a score from its text, its URL and the language of the page. You choose the words and their weight.
- **You can extend it.** Plugins in JavaScript or TypeScript receive the [Puppeteer](https://pptr.dev/) page, and can decide what matches, what to do with a match, and which page comes next.
- **Several crawlers can share the work.** Each one is a process with its own Chromium. Two crawlers never load the same page at the same time.
- **It survives failures.** A crawl resumes after a stop, a failed page is tried again later, and a crawler that crashes or hangs is replaced.
- **It limits itself.** By default, it follows `robots.txt` and loads at most one page per second from each host.

webFinder finds pages, it does not copy them: it stores the URL and the state of each page, not its text or its HTML. It has no interface: you read the results in MongoDB, or send them elsewhere with a plugin. It is written in TypeScript for Node.js, with Puppeteer and MongoDB.

## Quick start

You need Git, and Docker Engine 25 or later with Compose. The first start builds an image with Chromium and downloads MongoDB: count 2 to 3 GB of disk.

```bash
git clone https://github.com/ecadagiani/web-finder.git
cd web-finder
docker compose -f example/compose.yml up --build
```

This example crawls the real web from https://react.dev/, and looks for the pages built with React. It runs until you press Ctrl+C. The log shows each page that it loads, and each match:

```text
[date] Crawler 1: https://react.dev/
[date] Crawler 1 - Plugin: https://react.dev/ uses React
```

While it runs, list the matching pages from another terminal:

```bash
docker compose -f example/compose.yml exec mongo mongosh mongodb://crawler:password@localhost/webfinder --quiet --eval 'db.pages.find({ match: true }, { _id: 0, url: 1, matchTags: 1 }).toArray()'
```

```text
[ { url: 'https://react.dev/', matchTags: [ 'react' ] } ]
```

You can also open the database with any MongoDB client, at `mongodb://crawler:password@localhost:27018/webfinder`.

Start the example again, and it resumes where it stopped. To remove its containers and its database:

```bash
docker compose -f example/compose.yml down -v
```

### Look for something else

1. In [example/config.json](example/config.json), put your own URL in `start`, and describe your pages with `searchSelectors`. `interestTag` holds the words that make a link interesting, and their weight. This one looks for video players:

    ```json
    {
        "start": "https://example.com/",
        "searchSelectors": [
            { "tag": "video", "selector": "video, iframe[src*='player']" }
        ],
        "interestTag": [
            { "tag": "video", "impact": 5 },
            { "tag": "watch", "impact": 5 }
        ],
        "mongo": {
            "host": "mongo",
            "port": "27017",
            "database": "webfinder",
            "username": "crawler",
            "password": "password"
        }
    }
    ```

2. In [example/compose.yml](example/compose.yml), remove the line that mounts `Plugin.js`. Otherwise, the pages built with React still match. This plugin also writes the matches in the log: without it, list them with the `mongosh` command above.
3. Remove the old database with the `down -v` command above, then start again. With the old database, the crawl would resume with the old links and their old scores.

When a selector is not enough, write a plugin: [example/Plugin.js](example/Plugin.js) is a complete one.

## Documentation

| I want to | Read |
| --- | --- |
| set the start, the matches, the scores, the pace, the search or the browser | [Configuration](docs/configuration.md) |
| write a plugin, or add a search engine | [Plugins and search engines](docs/plugins.md) |
| query the results, understand the state of a page or a message of the log | [Stored data and log](docs/data.md) |
| run the image without Compose, or with a visible browser | [Run the image](docs/run.md) |
| change the code | [Development](#development) |

## How it works

```mermaid
flowchart LR
    start(["start URL"]) --> load["Load the page<br/>in Chromium"]
    load --> match["Test the selectors<br/>and the plugins"]
    match --> score["Score<br/>each link"]
    score --> store[("MongoDB:<br/>page, links, scores")]
    store --> choose["Choose the page<br/>with the best score"]
    choose --> load
```

A manager process starts the crawlers, and replaces one that crashes or hangs. Each crawler repeats this loop, one page at a time. They share the pages, the links and the scores through MongoDB.

### The score of a link

The score is a sum. To choose a page, webFinder adds the score of its host, which the options call its domain. Here are three made-up links, with the configuration of the example, after one page read on `react.dev`:

| Link | Text | URL | Host | Score |
| --- | --- | --- | --- | --- |
| "React Conf", to `https://conf.react.dev/` | +5 (`react`) | +2 (`react`) | 0 | 7 |
| "Learn React", to `https://react.dev/learn` | +5 (`react`) | +2 (`react`) | -1 (1 page read) | 6 |
| "Log in", to `https://example.com/login` | 0 | -2 (`login`) | 0 | -2 |

- The table leaves out a random integer from 0 to 2, added to each link (`interestRandRange`) so that a crawl does not always take the same path.
- The language of the page counts too, if you set `interestLanguage`.
- The score of a host falls as its pages are read, so the crawl moves to other sites. `domainScoreFunction` sets this. By default, it starts after 50 pages.
- By default, a page whose score is below 0 is a last resort: see [The next page](#the-next-page).

### The next page

The next page comes from the first of these sources that gives one:

1. The URL returned by the `setNewLink` hook of a plugin.
2. The best link of the page just loaded, if its score is at least `interestMinimumScoreToContinue` (0 by default).
3. The best page known to the database, if its score is at least `interestMinimumScoreToFetchDb` (0 by default).
4. The best result of a [search engine](docs/configuration.md#search-engine), if its score is at least `interestMinimumScoreToContinue`. The search is off by default.
5. The best page known to the database, whatever its score.

For the sources 3 and 5, webFinder compares the pages of up to 1000 hosts, drawn at random (`mongoSampleSize`).

When a crawler starts, it takes its `start` URL. If this page is already crawled, waiting for a new try, or taken by another crawler, it takes the best page known to the database whatever its score, then uses the list above.

When no page is left, webFinder does not end, unless `loop` is `false`: it logs `there is no page to crawl`, and looks for one every 2 seconds. Stop it with Ctrl+C.

### When a page fails

After an unknown host, a refused connection, a timeout, or an HTTP status 429 or 5xx, the page is tried again 1 hour later, then 4, 16 and 64 hours later. It is given up when its 5th try fails.

## Before you crawl a site

By default, webFinder:

- follows the `robots.txt` of each site (`respectRobotsTxt`), with the rules for `webfinder` if there are some, or else those for `*`;
- loads at most one page per second from the same host, all the crawlers together (`timeBetweenTwoFetchPerDomain`);
- accepts the refusal of a site: it does not try to get around a CAPTCHA, for example.

But it does not say that it is a crawler, and it hides the signs of an automated browser, because many sites refuse one even for a public page. You can [give it your own user agent](docs/configuration.md#browser). It reads neither `Crawl-delay` nor the `robots` tags of the pages.

So check yourself that a site accepts to be crawled, slow down for a small site, and list the sites that you must not visit in `excludedHosts`.

## Under the hood

- **The queue is in MongoDB.** A crawler claims a page with one atomic update before it loads it: see [PageQueue.ts](src/mongo/PageQueue.ts).
- **Chromium keeps its sandbox in Docker.** The container of webFinder has no Linux capability, only a [seccomp profile](docker/chromium-seccomp.json) that allows what the sandbox needs.
- **There is no build step.** Node.js runs the TypeScript files as they are.
- **The tests crawl no real site.** The end-to-end tests build the image, and crawl a local site on a Docker network without internet access.

## Development

You need Node.js 24.12 or later, npm 11.10 or later, and Docker. Install the dependencies with `npm ci`.

| Command | Effect |
| --- | --- |
| `npm run typecheck` | Checks the types with TypeScript. |
| `npm run lint` | Checks the code with ESLint. |
| `npm run format` | Formats the files with Prettier. `npm run format:check` only checks them. |
| `npm test` | Runs the unit tests. |
| `npm run test:integration` | Runs the tests of the database code against a temporary MongoDB container. |
| `npm run test:e2e` | Builds the image, and crawls a local site without access to the internet. |
| `npm run docker:dev` | Runs the application with `dev.config.json`, and restarts it when a file of `src/` changes. It crawls the web from https://react.dev/. |
| `npm run docker:dev:build` | Builds the development image again, after a change of the dependencies. |
| `npm run docker:dev:down` | Removes the development containers and their database. |

GitHub runs the types, ESLint, Prettier and the three kinds of tests on each pull request, and `main` only accepts one that passes them all.

`docker:dev` and `example/` publish the same port, so they cannot run together. `docker:dev` loads two plugins that you can edit to try the hooks: `src/plugins/dev.PluginTest.mts` and `src/managerPlugins/dev.PluginManagerTest.mts`.

You can also run webFinder outside Docker, with `config.json` at the root of the repository, a MongoDB, and a Chrome or Chromium whose path is in `PUPPETEER_EXECUTABLE_PATH`:

```bash
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium npm start
```

| Path | Content |
| --- | --- |
| `src/app.ts`, `src/Manager.ts` | Entry point, and the manager that starts and watches the crawlers. |
| `src/startCrawler.ts` | Entry point of a crawler process. |
| `src/Crawler/Crawler.ts` | The loop of a crawler. It uses `PageFetcher.ts` to load and read a page, `PageChooser.ts` and `WebSearch.ts` to choose the next one, and `BrowserSession.ts` to drive Chromium. |
| `src/mongo/Database.ts` | What the crawlers share: `PageStore.ts`, `DomainStore.ts`, `SearchStore.ts`, and `PageQueue.ts`, which gives each page to a single crawler. |
| `src/lib/` | Configuration, base classes of the plugins, tools. |
| `src/searchEngines/` | Search engines. |
| `src/types.ts` | Types of the options, and of the stored data. |
| `src/constants/defaultConfig.json` | Default configuration. |
| `docker/` | seccomp profile of Chromium, and virtual screen of the `headful` and `dev` images. |
| `test/` | Unit, integration and end-to-end tests. |

## Known limits

- Only the `<a>` links of the main document are read, not those of iframes, shadow DOM or SVG. The selectors do not look in iframes and shadow DOM either.
- The selectors are tested once, about 500 ms after the load. For content that comes later, write a plugin whose `match` waits for it, within `pluginTimeout`.
- A page is given up about 85 hours after its first failure, even if the cause was an outage on your side.
- A page that hangs its crawler is tried again at once, up to 5 times, about 4 minutes each with the default `loopMaxTimeout`.
- A site can lower the priority of another one for an hour, with many bad links to it.
- A crawler that was killed keeps its page for about 4 minutes with the default options: `loopMaxTimeout`, `pluginTimeout`, `crawlerProcessExitWait`, twice `timeBetweenTwoFetch`, `timeBetweenTwoFetchPerDomain` for each crawler and each attempt of `maxErrorFetchPage`, and 1 second. It also leaves its Chromium profile, a few megabytes, in the `/tmp` of the container.
- A private host is recognized by its name only: a public name that leads to a private address is crawled. `crawlPrivateHosts` covers the pages, not what they load: a page can make the browser send requests to a private host, with an image or a script for example. Run webFinder on a network where this does no harm.
- A page that sends the browser elsewhere with a script is read where the browser is about 500 ms after the load, and stored under its own URL.
- With more domains than `mongoSampleSize`, a choice of the next page looks at a part of them, and can miss the best page or find none.
- A database filled by an older version of webFinder is not supported: drop its `pages` and `domains` collections first.
- The headless image takes about 1.1 GB once unpacked.

## License

[MIT](LICENSE)

## Author

Eden Cadagiani
