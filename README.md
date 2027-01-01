# webFinder

webFinder is a web crawler that looks for the pages you describe. It starts from the URLs you give, follows the most promising links in Chromium, and stores every page it finds in MongoDB, with a mark on those that match.

You describe a matching page with CSS selectors, or with a plugin written in JavaScript or TypeScript that receives the [Puppeteer](https://pptr.dev/) page. webFinder runs in Docker.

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

## How it works

A manager process starts one or more crawlers. Each crawler is a process with its own Chromium, and loads one page at a time:

1. It loads the page and checks whether it matches.
2. It gives a score to each link of the page, from the URL, the text of the link, and the language of the page.
3. It stores the page and its links in MongoDB.
4. It chooses the next page.

The next page comes from the first of these sources that gives one:

1. The URL returned by the `setNewLink` hook of a plugin.
2. The best link of the page just loaded, if its score is at least `interestMinimumScoreToContinue`.
3. The best page known to the database, if its score is at least `interestMinimumScoreToFetchDb`.
4. The best result of a [search engine](#search-engine), if its score is at least `interestMinimumScoreToContinue`. The search is off by default.
5. The best page known to the database, whatever its score.

For the sources 2 to 5, the score of the domain is added to the score of the link. Two crawlers never load the same page at the same time.

When a crawler starts, it takes its `start` URL. If this page is already crawled, waiting for a new try, or taken by another crawler, it takes the best page known to the database whatever its score, then uses the list above.

A page that cannot be loaded, because of an unknown host, a refused connection, a timeout, or an HTTP status 429 or 5xx, is tried again after 1 hour, then 4, 16 and 64 hours. It is given up when its 5th try fails.

## Crawl with respect

By default, webFinder follows the `robots.txt` of each site: see `respectRobotsTxt`. It does not say that it is a crawler, and reads neither `Crawl-delay` nor the `robots` tags of the pages: check yourself that the sites accept to be crawled. By default, all the crawlers together load at most one page per second of the same site: raise `timeBetweenTwoFetchPerDomain` for a small site, and exclude the sites you must not visit with `excludedHosts`.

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

webFinder stops at start, with a message that names the option, when a value would break the crawl or have no effect: for example an invalid regular expression in a tag, a duration written as a string, or an option that does not exist.

The configuration is trusted code: `domainScoreFunction` is evaluated as JavaScript. Never build it from an input you do not control.

Your value replaces the default one, with two exceptions:

- `mongo`, `browserOptions` and `interestRandRange` are merged key by key.
- An array that has a `merge...` option is added to the default array. Set this option to `false` to replace the default array.

All durations are numbers, in milliseconds. 0 is refused, except for `timeBetweenTwoFetch`, `timeBetweenTwoFetchPerDomain`, `crawlerProcessExitWait` and `mongo.timeBetweenEachConnectionTry`.

### Crawl

| Option | Default | Effect |
| --- | --- | --- |
| `start` | `""` | Required. Full URL of the first page, or an array of URLs. Give one URL per crawler: crawler number N takes the Nth URL, and more URLs than `nbCrawler` are refused at start. If there are fewer URLs than crawlers, a crawler whose URL is taken starts with a search, or, without search, waits until the others have found links. |
| `nbCrawler` | `1` | Number of crawlers. |
| `loop` | `true` | With `false`, each crawler loads one page, and chooses no other. The application then stops, with exit code 0, or 1 if a crawler failed or found no page to crawl. A page that cannot be loaded is not a failure of the crawler: read its `error` field. |
| `timeBetweenTwoFetch` | `1000` | Minimum time between the starts of two pages, for one crawler. |
| `timeBetweenTwoFetchPerDomain` | `1000` | Minimum time between two pages of the same domain, for all the crawlers together, new attempts included. A crawler that has chosen a page waits for its turn, even if another domain is free. A domain is a host name: `example.com` and `www.example.com` are two of them. The images and scripts of a page, and the end of a redirection to another domain, do not count. `0` for no limit. |
| `waitForPageLoadTimeout` | `30000` | Maximum time to load a page. |
| `waitForBodyAppear` | `true` | After the load, wait for the content (a `body`, `frameset` or `svg` element), and at least 500 ms. |
| `timeoutForBodyAppear` | `5000` | Maximum time to wait for the content. |
| `maxErrorFetchPage` | `3` | Number of attempts in a row on a page, for a timeout, a script error, or a crash of the browser. After the last one, the page has failed one of its 5 tries. A network error or an HTTP status 429 or 5xx fails the try at the first attempt. |
| `maxErrorGetNewLink` | `3` | Number of attempts to choose the next page before the crawler process fails. |
| `loopMaxTimeout` | `240000` | A crawler that spends more than this time on a page is stopped, then replaced. Keep it above the time of all the attempts on one page. |
| `crawlerProcessExitWait` | `2000` | Time given to a crawler to stop before it is killed, and time to wait before a stopped crawler is replaced. |

### Matching pages

| Option | Default | Effect |
| --- | --- | --- |
| `searchSelectors` | `[]` | Array of `{ "tag", "selector" }`. A page matches when one of the CSS selectors finds an element. The tags of these selectors are stored in `matchTags`. With an invalid selector, the crawlers fail at start with a message that names it, and the manager starts them again without end: read the log. |

A page also matches when the `match` hook of a plugin says so.

### Links to follow

A link that one of these options refuses is not stored. They do not apply to `start`, nor to the URLs that a plugin returns. After a change, a page already stored can still be crawled, except on a domain that `excludedHosts` now excludes.

The hosts are also checked at the end of a redirection: a page that leads to a refused host is not read, but its request has been sent.

| Option | Default | Effect |
| --- | --- | --- |
| `excludedHosts` | `["libraryofbabel.info", "theinfinitelibrary.com"]` | Hosts to exclude. An entry also excludes its subdomains: `example.com` excludes `docs.example.com`, and `docs.example.com` does not exclude `example.com`. Write only the host: `https://example.com` and `*.example.com` are refused at start. |
| `mergeExcludedHosts` | `true` | Add your list to the default one. |
| `authorizedURIScheme` | `["http", "https", "shttp"]` | Accepted schemes, in lower case and without colon. |
| `mergeAuthorizedURIScheme` | `true` | Add your list to the default one. |
| `authorizedLinksExtensions` | `["html", "html5", "htm", "php", "php3"]` | Accepted file extensions, without their dot, compared without case. The extension is what follows the last dot of the path, so `/wiki/Node.js` is refused by default. A path without extension, or that ends with a number such as `/v1.2`, is always accepted. |
| `mergeAuthorizedLinksExtensions` | `true` | Add your list to the default one. |
| `maxUrlLength` | `800` | Maximum length of a URL. |
| `maxLinksPerPage` | `5000` | Maximum number of links stored per page, at most 10000. The log says so when a page has more: the first ones are kept. |
| `crawlInvisibleLink` | `false` | Also follow the links that the page does not display. |
| `crawlPrivateHosts` | `false` | Also follow the links to a private host: a local address, a name without a dot such as `localhost`, or a name in `.localhost`, `.local`, `.internal` or `.home.arpa`. The hosts of `start` are always accepted. |

One more option applies to every page, `start` and the URLs of the plugins included:

| Option | Default | Effect |
| --- | --- | --- |
| `respectRobotsTxt` | `true` | Skip the pages that the [`robots.txt`](https://www.rfc-editor.org/rfc/rfc9309.html) of their site refuses, and those that lead to such a page. The rules for `webfinder` are used if there are some, or else those for `*`. When the server has an error, or does not answer, its pages have failed and are tried again later. Without `robots.txt`, everything is allowed. |

Each crawler reads the `robots.txt` of a site before its first page there, then again after a day, or after an hour if it could not read it. This request does not count in `timeBetweenTwoFetchPerDomain`.

A refused page is skipped for good, even if the option or the `robots.txt` changes. To crawl the skipped pages again, set `fetched` to `false` on the documents of `pages` with `fetched: true, fetchDate: null`.

### Score of a link

The score of a link is the sum of the impacts below. It is computed when the link is found for the first time, then kept: a change of these options does not change the score of the pages already stored.

A tag is a string, or an object `{ "tag", "impact" }`. A string takes the default impact of its list. Tags are regular expressions, tested without case, that can match anywhere: `add` also matches `address`, and `"\\badd\\b"` only the whole word. Escape the special characters: `c++` is written `"c\\+\\+"` in JSON. To cancel a default tag, give the same tag with an impact of 0.

| Option | Default | Effect |
| --- | --- | --- |
| `interestTag` | `[]` | Tags to look for in the text of a link. If the page has several links to the same URL, each distinct text counts. |
| `interestTagDefaultImpact` | `1` | Impact of a tag of `interestTag` given as a string. |
| `mergeInterestTag` | `true` | Add your list to the default one. |
| `uninterestingTag` | `[]` | Same as `interestTag`, for the tags to avoid. Give them a negative impact. |
| `uninterestingTagDefaultImpact` | `-1` | Impact of a tag of `uninterestingTag` given as a string. |
| `mergeUninterestingTag` | `true` | Add your list to the default one. |
| `interestTagUrl` | `[]` | Tags to look for in the whole URL of a link. |
| `interestTagUrlDefaultImpact` | `2` | Impact of a tag of `interestTagUrl` given as a string. |
| `mergeInterestTagUrl` | `true` | Add your list to the default one. |
| `uninterestingTagUrl` | `[{ "tag": "admin", "impact": -1 }, "cart", "checkout", "favorite", "password", "register", "registration", "sendfriend", "wishlist", "signin", "login", "cgi-bin", "includes", "\\bvar\\b", "filter", "limit", "order", "sort", "sessionid", "session_id", "\\bSID\\b", "PHPSESSID", "\\badd\\b"]` | Same as `interestTagUrl`, for the tags to avoid. Give them a negative impact. |
| `uninterestingTagUrlDefaultImpact` | `-2` | Impact of a tag of `uninterestingTagUrl` given as a string. |
| `mergeUninterestingTagUrl` | `true` | Add your list to the default one. |
| `interestLanguage` | `[]` | Languages to prefer. They are compared, without case, with the whole `lang` attribute of the page that holds the link: `en` does not match `en-US`. With an empty list, the language does not count. |
| `interestLanguageImpact` | `20` | Impact when the language is in `interestLanguage`. |
| `uninterestLanguageImpact` | `-10` | Impact when it is not. |
| `interestRandRange` | `{ "min": 0, "max": 2 }` | Adds a random integer between `min` and `max`, both included. A missing one keeps its default value, so `{ "min": 5 }` alone is refused at start. With `null`, nothing is added. |

These options use the scores to choose the next page:

| Option | Default | Effect |
| --- | --- | --- |
| `domainScoreFunction` | `"(domain, nbFetch) => nbFetch < 50 ? 0 : Math.floor( (nbFetch-50) * -5 )"` | Source of a JavaScript function that gives the score of a domain. It receives the host name, and the number of pages read in it. During the hour after a failure, the failures since the last page read are added to this number, so that a dead domain loses its priority. By default, a domain loses 5 points per page after the 50th, without limit. |
| `interestMinimumScoreToContinue` | `0` | Minimum score to follow a link of the page just loaded. `null` for no minimum. |
| `interestMinimumScoreToFetchDb` | `0` | Minimum score to take a page of the database before a search. With `0`, the crawl of a single site starts to search soon after its 50th page, because the score of the domain falls. With `null`, it searches only when no page is left. Without effect when the search is off. |
| `mongoSampleSize` | `1000` | Number of domains, drawn at random, among which the best page of the database is chosen. |

### Search engine

The search is off by default. To turn it on, name an engine in `searchEngine`, give it its options, and give words in `searchTags`:

```json
{
    "searchEngine": "searxng",
    "searchEngineOptions": { "url": "http://searxng:8080/" },
    "searchTags": ["open source", "web crawler"]
}
```

| Engine | Options | What to know |
| --- | --- | --- |
| `searxng` | `url` (required), `language` (`"all"`), `categories` (`"general"`) | Your own instance of [SearXNG](https://docs.searxng.org/), free and without key. Add `json` to `search.formats` in its `settings.yml`: without it, the log says `HTTP status 403`. |
| `brave` | `apiKey` (required), `country` (`"ALL"`), `language` (`"en"`) | The [API of Brave Search](https://api-dashboard.search.brave.com/). Each page of 20 results is a paid request: see below how to limit them. |
| `marginalia` | `apiKey` (`"public"`) | The [API of Marginalia](https://about.marginalia-search.com/article/api/), an index of small sites. The shared key `public` often answers `HTTP status 429`, and the free keys are for a non-commercial use. |

A search draws words at random from `searchTags`, and takes the page of results that follows the last one asked for in the last 15 days, up to `maxSearchPage`. It stops at the first page without result. The crawlers share this state, so the number of requests in 15 days is at most the number of possible combinations of words, multiplied by `maxSearchPage`: 15 combinations for 5 words with the default options, thus 75 requests. A search that failed is not counted, and is done again.

The results are filtered and scored like the links of a page: the title is the text of the link, and the language is the first one of `interestLanguage`. When an engine fails, the error is logged, and no crawler uses it for 10 minutes.

| Option | Default | Effect |
| --- | --- | --- |
| `searchEngine` | `null` | Name of the engine: one of the table above, or [yours](#search-engines). `null` turns the search off. |
| `searchEngineOptions` | `{}` | Options of this engine. |
| `searchTags` | `[]` | Words to search. An item can hold several words. |
| `maxCombinationSearchTags` | `2` | Maximum number of items of `searchTags` in one search. |
| `maxSearchPage` | `5` | Maximum number of pages of results for the same words. `brave` has at most 10. |
| `searchTimeout` | `10000` | Maximum time of a search. |

### Browser

| Option | Default | Effect |
| --- | --- | --- |
| `browserMaxPages` | `1000` | Number of pages, new tries included, after which a crawler replaces its browser, which frees the memory that Chromium keeps. The cookies are kept, but not the other data of the sites, such as `localStorage`. `null` keeps the same browser. |
| `browserLanguage` | `"en-US"` | Language asked to the sites, in the `Accept-Language` header and `navigator.languages`. The language alone is added to a regional one: `fr-FR` asks for `fr-FR,fr`. |
| `browserOptions` | `{ "acceptInsecureCerts": true, "headless": true }` | [Options of `puppeteer.launch`](https://pptr.dev/). By default, invalid certificates are accepted. A browser that is not headless needs the `headful` image. `executablePath` wins over the variable `PUPPETEER_EXECUTABLE_PATH`. |

Many sites refuse a browser that says it is automated, even for a public page. By default, webFinder removes these signs:

- The user agent says `Chrome`, not `HeadlessChrome`. The rest is true: the system, and the version of Chromium.
- `navigator.webdriver` is `false`.
- The window and the screen measure 1920x1080, instead of 800x600 with a window smaller than its page.

It stops there: a site that looks closer can still recognize a crawler, for example from its pace, its time zone or its graphics card. A plugin that changes the user agent of a tab with `page.setUserAgent` can make it easier to recognize: without `userAgentMetadata`, Chromium stops sending its client hints.

What you give in `browserOptions` wins. To tell the sites who you are:

```json
{
    "browserOptions": {
        "args": ["--user-agent=MyCrawler/1.0 (+https://example.com/crawler)"]
    }
}
```

### Database

The user must exist in the database named by `mongo.database`. webFinder connects with `mongodb://`, without option: no `mongodb+srv`, TLS, or `authSource`.

| Option | Default | Effect |
| --- | --- | --- |
| `mongo.host` | `""` | Required. Host name of MongoDB. |
| `mongo.port` | `""` | Required. Port of MongoDB. |
| `mongo.database` | `""` | Required. Name of the database. |
| `mongo.username` | `""` | User. Leave it empty for a database without authentication. |
| `mongo.password` | `""` | Password of the user. |
| `mongo.maxConnectionTry` | `3` | Number of attempts to connect. |
| `mongo.timeBetweenEachConnectionTry` | `4000` | Time to wait before a new attempt. |

### Plugins, logs and errors

| Option | Default | Effect |
| --- | --- | --- |
| `pluginTimeout` | `3000` | Maximum time of a call to a hook of a plugin. After it, the crawl goes on without the result. |
| `showPluginTimeoutError` | `true` | Log the hooks that exceed `pluginTimeout`. The other errors of the hooks are always logged. |
| `debug` | `false` | Log more details. |
| `throwError` | `false` | To debug, with `loop` set to `false`. With `true`, the first error ends the crawler process. With `loop`, the manager then starts another one, which can take the same page again. |

## Plugins

A plugin is a file whose name starts with `Plugin`, in JavaScript or TypeScript, and whose default export is a class. Mount it in `/app/src/plugins/` for a crawler plugin, or in `/app/src/managerPlugins/` for a manager plugin. The other files of these folders are not loaded, but a plugin can import them.

This crawler plugin, saved as `PluginWebhook.mts`, sends each matching page to a server:

```typescript
import { CrawlerPlugin } from '../lib/CrawlerPlugin.ts';
import type { FetchedPage } from '../types.ts';

export default class PluginWebhook extends CrawlerPlugin {
    async onPageIsFetched({ url, match, matchTags }: FetchedPage) {
        if (!match) return;
        await fetch('https://example.com/pages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url, matchTags }),
        });
        this.log(`${url} is sent`);
    }
}
```

In JavaScript, write the same file without the types, as `PluginWebhook.mjs`. In CommonJS, name it `PluginWebhook.js`, start with `const CrawlerPlugin = require('../lib/CrawlerPlugin')` and end with `module.exports = PluginWebhook`, as in [example/Plugin.js](example/Plugin.js).

- Node.js runs TypeScript by erasing the types: it does not check them, and refuses what is more than a type, such as `enum` or a parameter property. Import a type with `import type`, and write the extension of the imported files. To check the types, put the plugin in `src/plugins/` or `src/managerPlugins/`, and run `npm run typecheck`.
- Every hook is optional, and can be `async`.
- Every crawler has its own instance of each crawler plugin, in its own process: they share no memory.
- An error thrown by a hook, or by the promise it returns, is logged and does not stop the crawl. Any other error, for example in a timer or in a promise without `await`, ends the process: the crawler, or the whole application for a manager plugin.
- A plugin that fails to load is logged and left out.
- `this.log(...texts)` writes to the log, with the date, and the number of the crawler for a crawler plugin.
- Each page is loaded in a new tab, and every other tab is closed before, including those that a plugin has opened. Cookies are kept.
- The constructor of a crawler plugin receives the crawler, and keeps it in `this.crawler`. `this.crawler.page` is the Puppeteer page of the current tab. Set up the tab (user agent, headers, viewport, request interception) in `onFetchPage`: what `onInit` or `onStart` set on it is lost before the first page.
- A plugin can use [`lodash`](https://lodash.com/docs) and the native `fetch`.

### Crawler plugins

They extend [`CrawlerPlugin`](src/lib/CrawlerPlugin.ts), whose types are the reference.

| Hook | When | Returned value |
| --- | --- | --- |
| `onInit()` | The browser and the database are ready. | Ignored. |
| `onStart()` | Before the first page. | Ignored. |
| `onFetchPage(page)` | Before each attempt to load a page, in a new blank tab. `page` is the stored page, not the tab. | Ignored. |
| `match(page, config, url)` | The page is loaded. `page` is the [Puppeteer page](https://pptr.dev/), `config` the whole configuration, `url` the URL of the stored page. | `{ match, matchTags }`: `match` is `true` if the page matches, and `matchTags` is an array of strings to store with it. The page matches if one plugin or one selector says so. A returned `true` is ignored. |
| `onPageIsFetched(pageData)` | The page is read, and nothing is stored yet. Not called for a page that failed or was skipped. `pageData` is the page as the crawler took it, its current try included in `nbTries`, with the new `httpStatus`, `blocked`, `match`, `matchTags`, `language` and `links`. | Ignored. |
| `setNewLink(previousDiscoveredPages)` | Before the choice of the next page, but not for the first one if `start` or a stored page is available. `previousDiscoveredPages` holds the stored pages that the last page links to. It is empty if the last page was not read. | The full URL of the next page, or `null`. A page already crawled is crawled again: the plugin has to remember what it has returned. A page that waits for its next try, is given up, or is taken by another crawler, is ignored, and the log says why. If several plugins return a URL, only one is used. |
| `onNewLink(newPage)` | The next page is chosen. `newPage` is the stored page, or `null` if there is none left: the hook is then called again once there is one. | Ignored. |
| `onStop()` | The crawler stops, and its browser is still open. The process is killed after `crawlerProcessExitWait`, 2 seconds by default, even if `pluginTimeout` is longer. | Ignored. |

A stored page has the fields listed in [Stored data](#stored-data), and `_id`. Each item of `links` is an object:

| Field           | Content                                              |
| --------------- | ---------------------------------------------------- |
| `href`          | URL of the link, without its fragment.               |
| `domain`        | Host name of this URL.                               |
| `texts`         | Distinct texts of the links to this URL in the page. |
| `interestScore` | Score of the link.                                   |

### Manager plugins

They extend [`ManagerPlugin`](src/lib/ManagerPlugin.ts), and run in the process of the manager. The value that their hooks return is ignored.

| Hook | When |
| --- | --- |
| `onInit()` | The database is checked, and no crawler is started yet. |
| `onStart()` | The processes of the crawlers are started. |
| `onStartCrawler(id, process)` | A crawler is started or replaced. `id` is its number, from 1, and `process` its Node.js [`ChildProcess`](https://nodejs.org/api/child_process.html). |
| `onCrawlerUpdate(crawler)` | A crawler starts, or changes page or status. `crawler` holds `id`, `process`, `url` (`null` before the first page), `status` and `lastUpdate`, a timestamp in milliseconds. `status` is `initial`, `initialising`, `initialised`, `running`, `waiting` (no page is left), `stopping` or `stopped`. While it waits, a crawler gives the same news every 2 seconds. |

## Search engines

A search engine is a file in JavaScript or TypeScript whose default export is a class, or `module.exports` in CommonJS. Mount it in `/app/src/searchEngines/`: its name without the extension is the value of `searchEngine`. The engines of webFinder are files of [this folder](src/searchEngines), loaded in the same way. If you run webFinder outside Docker, give the extension `.cjs` to an engine in CommonJS.

This one, saved as `wikipedia.js`, searches in Wikipedia:

```javascript
export default class Wikipedia {
    constructor({ language = 'en' }) {
        this.host = `https://${language}.wikipedia.org`;
    }

    async search({ text, page }, signal) {
        if (page > 1) return []; // this API gives one page
        const url = new URL('/w/rest.php/v1/search/page', this.host);
        url.searchParams.set('q', text);
        const response = await fetch(url, { signal });
        if (!response.ok) throw new Error(`HTTP status ${response.status}`);
        const { pages } = await response.json();
        return pages.map(({ key, title }) => ({
            url: `${this.host}/wiki/${encodeURIComponent(key)}`,
            title,
        }));
    }
}
```

- The constructor receives `searchEngineOptions`. Throw an error if an option is wrong: webFinder then stops at start, with its message.
- `search({ text, page }, signal)` returns an array of `{ url, title }`, the best result first. `title` is optional. `page` starts at 1. An empty array means that there is no result left for this text.
- `signal` is an [`AbortSignal`](https://nodejs.org/api/globals.html#class-abortsignal), to give to `fetch`: it stops a search that lasts more than `searchTimeout`.
- Throw an error when the engine refuses or cannot answer. Its message is logged and stored: never put a key in it.
- webFinder checks when it starts that the class has a `search` method, and checks each result. The exact types are in [`SearchEngine`](src/lib/SearchEngine.ts).

## Stored data

The result of a crawl is the `pages` collection. Filter it with `{ match: true }`, as in the [quick start](#quick-start). webFinder has no other export: to send the matching pages elsewhere, write a plugin with `onPageIsFetched`.

Fields of `pages`:

| Field | Content |
| --- | --- |
| `url` | URL of the link, unique. After a redirection, it is still the URL of the link. The fragment is removed, unless it starts with `#/` or `#!`. |
| `domain` | Host name of the URL, subdomain included. |
| `match` | `true` if the page matched the last time it was read. |
| `matchTags` | Tags of the selectors and of the plugins that matched. |
| `language` | `lang` attribute of the page. |
| `fetched` | `true` once the page is crawled, or skipped. |
| `fetchDate` | Date when the page was read, `null` if it was not. |
| `fetchInterest` | Score of the link, without the score of its domain. `0` for `start`, or a URL given by a plugin. |
| `claimedAt` | Date when a crawler took the page, `null` once it is done with it. |
| `error` | `true` if the last try failed. |
| `errorMessage` | Last error, at most 500 characters. `null` after a success. |
| `httpStatus` | HTTP status of the last try, `null` if the server did not answer, if the page was skipped, or if `robots.txt` could not be read. |
| `blocked` | `true` if the last answer refuses the crawler: status 403, 429 or 999, or a check page of Cloudflare. |
| `nbTries` | Number of tries since the last success. The page is given up at 5. |
| `retryDate` | A failed page is not tried again before this date. |
| `createdAt`, `updatedAt` | Date when the page was found, and date of its last crawl. |

How to read the state of a page:

| State | Fields |
| --- | --- |
| To crawl | `fetched: false`, `error: false` |
| Read | `fetched: true`, with a `fetchDate` |
| Skipped: a file to download, a redirection to a refused host, or a page that `robots.txt` refuses | `fetched: true`, `fetchDate: null` |
| Failed, waiting for a new try | `fetched: false`, `error: true`, `nbTries` from 1 to 4 |
| Given up | `fetched: false`, `error: true`, `nbTries: 5` |

A page that answers 404, or any other 4xx status except 429, is read like any other: filter on `httpStatus` to tell it apart. This also holds for most pages with `blocked: true`, whose content is the refusal of the site: add `blocked: false` to your filter if your selectors could match it. webFinder does not try to get around a refusal, such as a CAPTCHA, and does not detect the sites that send theirs with the status 200.

To list the domains that block the crawler:

```bash
docker compose -f example/compose.yml exec mongo mongosh mongodb://crawler:password@localhost/webfinder --quiet --eval 'db.pages.aggregate([{ $match: { blocked: true } }, { $sortByCount: "$domain" }]).toArray()'
```

To give new tries to the pages given up, for example after a long outage:

```bash
docker compose -f example/compose.yml exec mongo mongosh mongodb://crawler:password@localhost/webfinder --quiet --eval 'db.pages.updateMany({ fetched: false, error: true, nbTries: 5 }, { $set: { nbTries: 0, retryDate: null } })'
```

Fields of `domains`:

| Field | Content |
| --- | --- |
| `domain` | Host name, unique. |
| `nbFetch` | Number of pages read. |
| `nbError` | Number of failures since the last page read. |
| `score` | Result of `domainScoreFunction` for `nbFetch`. |
| `errorScore` | Result of `domainScoreFunction` for `nbFetch + nbError`. It replaces `score` during the hour after `errorDate`. |
| `errorDate` | Date of the last failure. |
| `lastLoadDate` | Date of the last load of a page, or of the next one if a crawler waits for its turn. |
| `createdAt`, `updatedAt` | Dates of the first and of the last write of the domain. |

Fields of `searches`, one document per page of results:

| Field | Content |
| --- | --- |
| `engine`, `text`, `page` | Name of the engine, words of the search, and number of the page of results, from 1. Unique together. |
| `searchedAt` | Date of the search, `null` if it failed. |
| `nbResults` | Number of results, before the filters. |
| `errorDate`, `errorMessage` | Last failure of the engine for this search. |
| `createdAt`, `updatedAt` | Dates of the first and of the last write of the search. |

A restart with the same database resumes the crawl with the pages left. To crawl again from the start, empty these collections.

## What the log says

| Message | Meaning |
| --- | --- |
| `page failed (try 1/5), next try after ...` | The page could not be loaded. The message gives the reason. |
| `page failed (try 5/5), given up` | The page is not tried again. |
| `page skipped: ...` | The link leads to a file to download, to a refused host, or to a page that the `robots.txt` of the site refuses. If `start` is refused, nothing is crawled. |
| `links to private hosts refused (option crawlPrivateHosts): ...` | Set this option to `true` if you want to follow them. |
| `url of a plugin ignored: ...` | The URL returned by `setNewLink` is not loaded: its page waits for its next try, has no try left, or is taken by another crawler. |
| `there is no page to crawl` | No page is left, or those left are waiting for a new try. The crawler looks for one again every 2 seconds. On a small site, this is the end of the crawl: stop webFinder. At the first run, it often means that `start` failed: correct the cause, then empty the database, or wait for the next try. |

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

You need Node.js 24.12 or later, npm 11.10 or later, and Docker. Install the dependencies with `npm ci`.

The code is in TypeScript, and Node.js runs it as it is: there is nothing to build.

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

- With `loop`, webFinder never ends by itself. When no page is left, its crawlers look for one every 2 seconds.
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
- The headless image takes about 1.1 GB on disk.

## License

[MIT](LICENSE)

## Author

Eden Cadagiani
