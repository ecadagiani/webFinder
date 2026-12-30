# webFinder

webFinder is a web crawler that looks for the pages you describe. It starts from the URLs you give, follows the most promising links in Chromium, and stores every page it finds in MongoDB, with a mark on those that match.

You describe a matching page with CSS selectors, or with a plugin written in JavaScript that receives the [Puppeteer](https://pptr.dev/) page. webFinder runs in Docker.

## How it works

A manager process starts one or more crawlers. Each crawler is a process with its own Chromium, and loads one page at a time:

1. It loads the page and checks whether it matches.
2. It gives a score to each link of the page, from the URL, the text of the link, and the language of the page.
3. It stores the page and its links in MongoDB.
4. It chooses the next page.

The next page comes from the first of these sources that gives one. No two crawlers take the same page at the same time.

1. The URL returned by the `setNewLink` hook of a plugin.
2. The best link of the page just loaded, if its score is at least `interestMinimumScoreToContinue`.
3. The best page known to the database, if its score is at least `interestMinimumScoreToFetchDb`.
4. A DuckDuckGo search, built from `searchTags`. webFinder does this by itself, and no option turns it off. A search done in the last 15 days, or that failed in the last hour, is skipped.
5. The best page known to the database, whatever its score.

For the sources 2, 3 and 5, the score of the domain is added to the score of the link.

When a crawler starts, it takes its `start` URL. If this page is already crawled, or taken by another crawler, it takes the best page known to the database whatever its score, then uses the list above.

## Quick start

You need Docker with Compose, and a clone of this repository. This command builds the image, then crawls the web from https://react.dev/ until you press Ctrl+C:

```bash
docker compose -f example/compose.yml up --build
```

[example/config.json](example/config.json) is its configuration, and [example/Plugin.js](example/Plugin.js) a plugin that matches the pages built with React.

In another terminal, list the pages that match:

```bash
docker compose -f example/compose.yml exec mongo mongosh mongodb://crawler:password@localhost/webfinder --quiet --eval 'db.pages.find({ match: true }, { url: 1, matchTags: 1 }).toArray()'
```

The database is also published on your machine, at `mongodb://crawler:password@localhost:27018/webfinder`.

If you start the example again, it resumes with the pages left to crawl. To remove its containers and its database:

```bash
docker compose -f example/compose.yml down -v
```

## Crawl with respect

webFinder does not read `robots.txt`: check yourself that the sites accept to be crawled. `timeBetweenTwoFetch` sets the pace of each crawler, not of the whole application: with `nbCrawler` crawlers on the same site, the site receives up to `nbCrawler` times more pages. Raise it for a small site, and exclude the sites you must not visit with `domainWhitelist`.

## Configuration

The configuration is a JSON file, mounted at `/app/config.json` in the container. Only `start` and the connection to MongoDB are required:

```json
{
    "start": "https://example.com/",
    "searchSelectors": [
        { "tag": "video", "selector": "video, iframe[src*='player']" }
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

The configuration is trusted code: `domainScoreFunction` is evaluated as JavaScript. Never build it from an input you do not control.

Your value replaces the default one, with two exceptions:

- `mongo` and `browserOptions` are merged key by key.
- An array that has a `merge...` option is added to the default array. Set this option to `false` to replace the default array.

All durations are in milliseconds.

### Crawl

| Option | Default | Effect |
| --- | --- | --- |
| `start` | `""` | Required. Full URL of the first page, or an array of URLs. With an array, the crawlers take the URLs in turn. Give one URL per crawler: with an empty database, a crawler without a URL of its own starts with a DuckDuckGo search. |
| `nbCrawler` | `1` | Number of crawlers. |
| `loop` | `true` | With `false`, each crawler loads one page, then the application stops, with exit code 0, or 1 if a crawler failed. |
| `timeBetweenTwoFetch` | `1000` | Minimum time between the starts of two pages, for one crawler. |
| `waitForPageLoadTimeout` | `30000` | Maximum time to load a page. |
| `waitForBodyAppear` | `true` | After the load, wait for the `body` element, and at least 500 ms. |
| `timeoutForBodyAppear` | `5000` | Maximum time to wait for the `body` element. |
| `maxErrorFetchPage` | `3` | Number of attempts on a page before it is stored with `error: true`. A page that cannot be reached, such as an unknown host or a refused connection, is not tried again. |
| `maxErrorGetNewLink` | `3` | Number of attempts to choose the next page before the crawler process fails. |
| `loopMaxTimeout` | `240000` | A crawler that changes neither page nor status for this time is stopped, then replaced. Keep it above the time of all the attempts on one page. |
| `crawlerProcessExitWait` | `2000` | Time given to a crawler to stop before it is killed, and time to wait before a stopped crawler is replaced. |

### Matching pages

| Option | Default | Effect |
| --- | --- | --- |
| `searchSelectors` | `[]` | Array of `{ "tag", "selector" }`. A page matches when one of the CSS selectors finds an element. The tags of these selectors are stored in `matchTags`. |

A page also matches when the `match` hook of a plugin says so.

### Links to follow

A link that one of these options refuses is not stored. They do not apply to `start`, nor to the URLs that a plugin returns.

| Option | Default | Effect |
| --- | --- | --- |
| `domainWhitelist` | `["libraryofbabel.info", "theinfinitelibrary.com"]` | Despite its name, the list of the **excluded** domains. Write a domain without subdomain: `example.com` also excludes `docs.example.com`, but `docs.example.com` excludes nothing. |
| `mergeDomainWhitelist` | `true` | Add your list to the default one. |
| `authorizedURIScheme` | `["http", "https", "shttp"]` | Accepted schemes. |
| `mergeAuthorizedURIScheme` | `true` | Add your list to the default one. |
| `authorizedLinksExtensions` | `["html", "html5", "htm", "php", "php3"]` | Accepted file extensions, in lower case. A path without extension is always accepted. |
| `mergeAuthorizedLinksExtensions` | `true` | Add your list to the default one. |
| `maxUrlLength` | `800` | Maximum length of a URL. |
| `crawlInvisibleLink` | `false` | Also follow the links that the page does not display. |

### Score of a link

The score of a link is the sum of the impacts below. It is computed when the link is found for the first time, then kept: a change of these options does not change the score of the pages already stored.

A tag is a string, or an object `{ "tag", "impact" }`. A string takes the default impact of its list. Tags are regular expressions, tested without case, that can match anywhere: `add` also matches `address`. Escape the special characters: `c++` is written `"c\\+\\+"` in JSON. To cancel a default tag, give the same tag with an impact of 0.

| Option | Default | Effect |
| --- | --- | --- |
| `interestTag` | `[]` | Tags to look for in the text of a link. If the page has several links to the same URL, each distinct text counts. |
| `interestTagDefaultImpact` | `1` | Impact of a tag of `interestTag` given as a string. |
| `mergeInterestTag` | `true` | Add your list to the default one. |
| `uninterestingTag` | `[]` | Same as `interestTag`, for the tags to avoid. Give them a negative impact. |
| `uninterestingTagDefaultImpact` | `-1` | Impact of a tag of `uninterestingTag` given as a string. |
| `mergeUninterestTag` | `true` | Add your list to the default one. |
| `interestTagUrl` | `[]` | Tags to look for in the whole URL of a link. |
| `interestTagUrlDefaultImpact` | `2` | Impact of a tag of `interestTagUrl` given as a string. |
| `mergeInterestTagUrl` | `true` | Add your list to the default one. |
| `uninterestingTagUrl` | `[{ "tag": "admin", "impact": -1 }, "cart", "checkout", "favorite", "password", "register", "registration", "sendfriend", "wishlist", "signin", "login", "cgi-bin", "includes", "var", "filter", "limit", "order", "sort", "sessionid", "session_id", "SID", "PHPSESSID", "add"]` | Same as `interestTagUrl`, for the tags to avoid. Give them a negative impact. |
| `uninterestingTagUrlDefaultImpact` | `-2` | Impact of a tag of `uninterestingTagUrl` given as a string. |
| `mergeUninterestTagUrl` | `true` | Add your list to the default one. |
| `interestLanguage` | `[]` | Languages to prefer. They are compared, without case, with the whole `lang` attribute of the page that holds the link: `en` does not match `en-US`. With an empty list, the language does not count. |
| `interestLanguageImpact` | `20` | Impact when the language is in `interestLanguage`. |
| `uninterestLanguageImpact` | `-10` | Impact when it is not. |
| `interestRandRange` | `{ "min": 0, "max": 2 }` | Adds a random integer between `min` and `max`, both included. |

These options use the scores to choose the next page:

| Option | Default | Effect |
| --- | --- | --- |
| `domainScoreFunction` | `"(domain, nbFetch) => nbFetch < 50 ? 0 : Math.floor( (nbFetch-50) * -5 )"` | Source of a JavaScript function that gives the score of a domain from its host name and the number of its pages already crawled. It is called after each page. By default, a domain loses 5 points per page after the 50th. |
| `interestMinimumScoreToContinue` | `0` | Minimum score to follow a link of the page just loaded. |
| `interestMinimumScoreToFetchDb` | `0` | Minimum score to take a page of the database before a DuckDuckGo search. Give a very low value, such as `-1000`, to search only when no page is left. |
| `mongoSampleSize` | `1000` | Number of domains, drawn at random, among which the best page of the database is chosen. |

### Search engine

| Option | Default | Effect |
| --- | --- | --- |
| `searchTags` | `["foo", "bar", "crawler"]` | Words to search. Replace them: the default ones are placeholders. |
| `maxCombinationSearchTags` | `2` | Maximum number of words in one search. The words and their number are drawn at random. |
| `offsetMaxSearchEngine` | `100` | Maximum position of the first result. It is drawn at random, in steps of 10. |
| `searchEngineLanguage` | `"uk-en"` | Region of the results: the `kl` parameter of DuckDuckGo. |

### Browser

| Option | Default | Effect |
| --- | --- | --- |
| `browserLanguage` | `"en-US"` | Value of the `--lang` argument of Chromium. |
| `browserOptions` | `{ "acceptInsecureCerts": true, "headless": true }` | [Options of `puppeteer.launch`](https://pptr.dev/). By default, invalid certificates are accepted. A browser that is not headless needs the `headful` image. |

### Database

The user must exist in the database named by `mongo.database`.

| Option | Default | Effect |
| --- | --- | --- |
| `mongo.host` | `""` | Required. Host name of MongoDB. |
| `mongo.port` | `""` | Required. Port of MongoDB. |
| `mongo.database` | `""` | Required. Name of the database. |
| `mongo.username` | `""` | User. Leave it empty for a database without authentication. |
| `mongo.password` | `""` | Password of the user. |
| `mongo.maxConnectionTry` | `3` | Number of new attempts after a failed connection. |
| `mongo.timeBetweenEachConnectionTry` | `4000` | Time to wait before a new attempt. |

### Plugins, logs and errors

| Option | Default | Effect |
| --- | --- | --- |
| `pluginTimeout` | `3000` | Maximum time of a call to a hook of a plugin. After it, the crawl goes on without the result. |
| `showPluginTimeoutError` | `true` | Log the errors of the hooks, timeouts included. |
| `debug` | `false` | Log more details. |
| `throwError` | `false` | With `true`, the first error ends the crawler process, without another attempt. |

## Plugins

A plugin is a CommonJS file whose name starts with `Plugin`. Mount it in `/app/src/plugins/` for a crawler plugin, or in `/app/src/managerPlugins/` for a manager plugin. The other files of these folders are not loaded, but a plugin can `require` them.

This crawler plugin sends each matching page to a server:

```javascript
const CrawlerPlugin = require('../lib/CrawlerPlugin');

class WebhookPlugin extends CrawlerPlugin {
    async onPageIsFetched({ url, match, matchTags }) {
        if (!match) return;
        await fetch('https://example.com/pages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url, matchTags }),
        });
        this.log(`${url} is sent`);
    }
}

module.exports = WebhookPlugin;
```

- Every hook is optional, and can be `async`.
- Every crawler has its own instance of each crawler plugin, in its own process: they share no memory.
- An error in a plugin does not stop the crawl. A plugin that fails to load is left out.
- `this.log(...texts)` writes to the log, with the date and the number of the crawler.
- A plugin can use [`lodash`](https://lodash.com/docs) and the native `fetch`.

### Crawler plugins

They extend [`CrawlerPlugin`](src/lib/CrawlerPlugin.js).

| Hook | When | Returned value |
| --- | --- | --- |
| `onInit()` | The browser and the database are ready. | Ignored. |
| `onStart()` | Before the first page. | Ignored. |
| `onFetchPage(page)` | Before each attempt to load a page. `page` is the stored page. | Ignored. |
| `match(page, config, url)` | The page is loaded. `page` is the [Puppeteer page](https://pptr.dev/), `config` the whole configuration, `url` the URL of the stored page. | `{ match, matchTags }`: `match` is `true` if the page matches, and `matchTags` is an array of strings to store with it. The page matches if one plugin or one selector says so. A returned `true` is ignored. |
| `onPageIsFetched(pageData)` | The links have their scores, and nothing is stored yet. `pageData` is the stored page as it was before, with the new `match`, `matchTags`, `language` and `links`. | Ignored. |
| `setNewLink(previousDiscoveredPages)` | Before the choice of the next page. `previousDiscoveredPages` holds the stored pages that the last page links to. It is empty if the last page could not be loaded. | The full URL of the next page, or `null`. A page already crawled is crawled again: the plugin has to remember what it has returned. If several plugins return a URL, only one is used. |
| `onNewLink(newPage)` | The next page is chosen. `newPage` is the stored page, or `null` if there is none left. | Ignored. |
| `onStop()` | The crawler stops, and its browser is still open. The process is killed after `crawlerProcessExitWait`. | Ignored. |

A stored page has the fields listed in [Stored data](#stored-data), and `_id`. Each item of `links` is an object:

| Field           | Content                                              |
| --------------- | ---------------------------------------------------- |
| `href`          | URL of the link, without its fragment.               |
| `domain`        | Host name of this URL.                               |
| `texts`         | Distinct texts of the links to this URL in the page. |
| `interestScore` | Score of the link.                                   |

### Manager plugins

They extend [`ManagerPlugin`](src/lib/ManagerPlugin.js), and run in the process of the manager. The value that their hooks return is ignored.

| Hook | When |
| --- | --- |
| `onInit()` | The processes of the crawlers are started. |
| `onStart()` | After `onInit`. |
| `onStartCrawler(id, process)` | A crawler is started or replaced. `id` is its number, from 1, and `process` its Node.js [`ChildProcess`](https://nodejs.org/api/child_process.html). |
| `onCrawlerUpdate(crawler)` | A crawler changes page or status. `crawler` holds `id`, `process`, `url`, `status` and `lastUpdate`, a timestamp in milliseconds. `status` is `initial`, `initialising`, `initialised`, `running`, `stopping` or `stopped`. |

## Stored data

The result of a crawl is the `pages` collection. Filter it with `{ match: true }`, as in the [quick start](#quick-start). webFinder has no other export: to send the matching pages elsewhere, write a plugin with `onPageIsFetched`.

Fields of `pages`:

| Field | Content |
| --- | --- |
| `url` | URL of the link, unique. After a redirection, it is still the URL of the link. The fragment is removed, unless it starts with `#/` or `#!`. |
| `domain` | Host name of the URL, subdomain included. |
| `match` | `true` if the page matches. |
| `matchTags` | Tags of the selectors and of the plugins that matched. |
| `language` | `lang` attribute of the page. |
| `fetched` | `true` once the page is crawled. |
| `fetchDate` | Date of the crawl. |
| `fetchInterest` | Score of the link, without the score of its domain. |
| `claimedAt` | Date when a crawler took the page, `null` once it is done with it. |
| `error` | `true` if all the attempts failed. The page is not tried again. |
| `errorMessage` | Last error. |
| `createdAt`, `updatedAt` | Date when the page was found, and date of its last crawl. |

A page with `fetched: true` and no `fetchDate` was not read. For example, its host is unknown, its connection was refused, or it is a file to download. The HTTP status is not checked: a page that answers 404 is stored like any other.

Fields of `domains`:

| Field | Content |
| --- | --- |
| `domain` | Host name, unique. |
| `nbFetch` | Number of pages crawled, or that failed after all the attempts. |
| `score` | Last result of `domainScoreFunction`. |
| `createdAt`, `updatedAt` | Dates of the first and of the last write of the domain. |

A restart with the same database resumes the crawl with the pages left. To crawl again from the start, empty both collections.

## Run the image without Compose

Build the image:

```bash
docker build --tag webfinder .
```

Write `config.json` at the root of the repository, where Git ignores it. Then run the image on a network where it can reach MongoDB. Here, `example_default` is the network of the example, whose MongoDB is called `mongo`:

```bash
docker compose -f example/compose.yml up --detach mongo
docker run --rm --init \
    --cap-drop ALL \
    --security-opt no-new-privileges:true \
    --security-opt seccomp=docker/chromium-seccomp.json \
    --network example_default \
    --volume "$PWD/config.json:/app/config.json:ro" \
    webfinder
```

Keep these options:

- `seccomp=docker/chromium-seccomp.json` allows the system calls that the sandbox of Chromium needs. Without it, Chromium does not start, and the log says `Target closed`.
- `--init` removes the Chromium processes that have ended.
- `--cap-drop ALL` and `no-new-privileges` take away privileges that webFinder does not need.

To mount a plugin, add `--volume "$PWD/Plugin.js:/app/src/plugins/Plugin.js:ro"`.

For a browser that is not headless, for example for a plugin that needs its developer tools, build the `headful` target and set `browserOptions.headless` to `false`. This image runs a virtual screen:

```bash
docker build --target headful --tag webfinder:headful .
```

## Development

You need Node.js 24 or later, and Docker. Install the dependencies with `npm ci`.

| Command | Effect |
| --- | --- |
| `npm run lint` | Checks the code with ESLint. |
| `npm run format` | Formats the files with Prettier. `npm run format:check` only checks them. |
| `npm test` | Runs the unit tests. |
| `npm run test:integration` | Runs the tests of the database code against a temporary MongoDB container. |
| `npm run test:e2e` | Builds the image, and crawls a local site without access to the internet. |
| `npm run docker:dev` | Runs the application with `dev.config.json`, and restarts it when a file of `src/` changes. It crawls the web from https://react.dev/. |
| `npm run docker:dev:build` | Builds the development image again, after a change of the dependencies. |
| `npm run docker:dev:down` | Removes the development containers and their database. |

`docker:dev` loads two plugins that you can edit to try the hooks: `src/plugins/dev.PluginTest.js` and `src/managerPlugins/dev.PluginManagerTest.js`.

You can also run webFinder outside Docker, with `config.json` at the root of the repository, a MongoDB, and a Chrome or Chromium whose path is in `PUPPETEER_EXECUTABLE_PATH`:

```bash
PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium npm start
```

| Path | Content |
| --- | --- |
| `src/app.js`, `src/Manager.js` | Entry point, and the manager that starts and watches the crawlers. |
| `src/startCrawler.js`, `src/Crawler/` | Entry point of a crawler process, and the crawl itself. |
| `src/mongo/` | Schemas, and choice of the next page in the database. |
| `src/lib/` | Configuration, base classes of the plugins, tools. |
| `src/constants/defaultConfig.json` | Default configuration. |
| `docker/` | seccomp profile of Chromium, and virtual screen of the `headful` and `dev` images. |
| `test/` | Unit, integration and end-to-end tests. |

## Known limits

- DuckDuckGo answers a headless Chromium with a CAPTCHA, so its searches give no link. webFinder does not try to get around it. In practice, give enough start URLs, or a plugin with `setNewLink`.
- When no page is left, a crawler exits, then starts again, until it finds one.
- With more domains than `mongoSampleSize`, a choice of the next page looks at a part of them, and can miss the best page or find none.
- `domainWhitelist` only knows the two-part suffixes that start with `co` or `com`, such as `co.uk` or `com.au`: `example.org.uk` excludes nothing.
- A crawler killed before it could stop leaves its Chromium profile, a few megabytes, in the `/tmp` of the container.
- A database filled by an older version of webFinder is not supported: drop its `pages` and `domains` collections first.
- The headless image takes about 1.1 GB on disk.

## License

[MIT](LICENSE)

## Author

Eden Cadagiani
