# Configuration

[Back to the README](../README.md)

The configuration is a JSON file, mounted at `/app/config.json` in the container: [example/config.json](../example/config.json) in the example. Only `start` and the connection to MongoDB are required:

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

The options to know first:

- `start`: where the crawl begins.
- `searchSelectors`: what a matching page contains.
- `interestTag` and `interestTagUrl`: the words that make a link worth following.
- `excludedHosts`: the sites that you must not visit.
- `nbCrawler`: how many crawlers work at the same time.
- `searchEngine`: where to find new pages when the links are not enough.

webFinder stops at start, with a message that names the option, when a value would break the crawl or have no effect: for example an invalid regular expression in a tag, a duration written as a string, or an option that does not exist. It does not report a misspelled name inside another option, such as `browserOptions` or a tag, except in `mongo`.

In the options and in the database, a domain is a host name: `example.com` and `www.example.com` are two domains.

The configuration is trusted code: `domainScoreFunction` is evaluated as JavaScript. Never build it from an input you do not control.

Your value replaces the default one, with two exceptions:

- `mongo`, `browserOptions` and `interestRandRange` are merged key by key.
- An array that has a `merge...` option is added to the default array. Set this option to `false` to replace the default array.

All durations are numbers, in milliseconds. 0 is refused, except for `timeBetweenTwoFetch`, `timeBetweenTwoFetchPerDomain`, `crawlerProcessExitWait` and `mongo.timeBetweenEachConnectionTry`.

## Crawl

| Option | Default | Effect |
| --- | --- | --- |
| `start` | `""` | Required. Full URL of the first page, or an array with one URL per crawler: see [Several crawlers](#several-crawlers). |
| `nbCrawler` | `1` | Number of crawlers. |
| `loop` | `true` | With `false`, each crawler loads one page, then the application stops: see [One page per crawler](#one-page-per-crawler). |
| `timeBetweenTwoFetch` | `1000` | Minimum time between the starts of two pages, for one crawler. |
| `timeBetweenTwoFetchPerDomain` | `1000` | Minimum time between two pages of the same domain, for all the crawlers together. `0` for no limit. See [Pace](#pace). |
| `waitForPageLoadTimeout` | `30000` | Maximum time to load a page. |
| `waitForBodyAppear` | `true` | After the load, wait for the content (a `body`, `frameset` or `svg` element), and at least 500 ms. |
| `timeoutForBodyAppear` | `5000` | Maximum time to wait for the content. |
| `maxErrorFetchPage` | `3` | Number of attempts in a row on a page: see [Attempts and tries](#attempts-and-tries). |
| `maxErrorGetNewLink` | `3` | Number of attempts to choose the next page before the crawler process fails. |
| `loopMaxTimeout` | `240000` | A crawler that spends more than this time on a page is stopped, then replaced. `timeBetweenTwoFetch` and the longest waits for a domain are added to it. Keep it above the time of all the attempts on one page. |
| `crawlerProcessExitWait` | `2000` | Time given to a crawler to stop before it is killed, and time to wait before a stopped crawler is replaced. |

### Several crawlers

With an array in `start`, crawler number N takes the Nth URL. More URLs than `nbCrawler` are refused at start. With fewer URLs than crawlers, a crawler whose URL is taken starts with a search or, without search, waits until the others have found links.

### One page per crawler

With `loop: false`, the exit code of the application is 0, or 1 if a crawler failed or found no page to crawl. A page that cannot be loaded is not a failure of the crawler: read its `error` field.

### Pace

A crawler that has chosen a page waits for the turn of its domain, even if another domain is free. New attempts count in `timeBetweenTwoFetchPerDomain`. The images and scripts of a page, and the end of a redirection to another domain, do not.

### Attempts and tries

After a timeout, a script error, or a crash of the browser, the crawler loads the page again at once, up to `maxErrorFetchPage` attempts. After the last one, the page has failed one of its 5 tries, and waits for the next: see [When a page fails](../README.md#when-a-page-fails). A network error, or an HTTP status 429 or 5xx, fails the try at the first attempt.

## Matching pages

| Option | Default | Effect |
| --- | --- | --- |
| `searchSelectors` | `[]` | Array of `{ "tag", "selector" }`. A page matches when one of the CSS selectors finds an element. The tags of these selectors are stored in `matchTags`. With an invalid selector, the crawlers fail at start with a message that names it, and the manager starts them again without end: read the log. |

A page also matches when the `match` hook of a plugin says so.

## Links to follow

A link that one of these options refuses is not stored. They do not apply to `start`, nor to the URLs that a plugin returns. After a change, a page already stored can still be crawled, except on a domain that `excludedHosts` now excludes.

The hosts are also checked at the end of a redirection: a page that leads to a refused host is not read, but its request has been sent.

| Option | Default | Effect |
| --- | --- | --- |
| `excludedHosts` | `["libraryofbabel.info", "theinfinitelibrary.com"]` | Hosts to exclude. An entry also excludes its subdomains: `example.com` excludes `docs.example.com`, and `docs.example.com` does not exclude `example.com`. Write only the host: `https://example.com` and `*.example.com` are refused at start. |
| `mergeExcludedHosts` | `true` | Add your list to the default one. |
| `authorizedURIScheme` | `["http", "https", "shttp"]` | Accepted schemes, in lower case and without colon. |
| `mergeAuthorizedURIScheme` | `true` | Add your list to the default one. |
| `authorizedLinksExtensions` | `["html", "html5", "htm", "php", "php3"]` | Accepted file extensions, without their dot, compared without case: see below. |
| `mergeAuthorizedLinksExtensions` | `true` | Add your list to the default one. |
| `maxUrlLength` | `800` | Maximum length of a URL. |
| `maxLinksPerPage` | `5000` | Maximum number of links stored per page, at most 10000. The log says so when a page has more: the first ones are kept. |
| `crawlInvisibleLink` | `false` | Also follow the links that the page does not display. |
| `crawlPrivateHosts` | `false` | Also follow the links to a private host: a local address, a name without a dot such as `localhost`, or a name in `.localhost`, `.local`, `.internal` or `.home.arpa`. The hosts of `start` are always accepted. |

The extension of a link is what follows the last dot of its path, so `/wiki/Node.js` is refused by default. A path without extension, or that ends with a number such as `/v1.2`, is always accepted.

### robots.txt

This option applies to every page, `start` and the URLs of the plugins included:

| Option | Default | Effect |
| --- | --- | --- |
| `respectRobotsTxt` | `true` | Skip the pages that the [`robots.txt`](https://www.rfc-editor.org/rfc/rfc9309.html) of their site refuses, and those that lead to such a page. |

- The rules for `webfinder` are used if there are some, or else those for `*`.
- Each crawler reads the file before its first page on a site, then again after a day. This request does not count in `timeBetweenTwoFetchPerDomain`.
- When the server does not answer, or answers 429 or 5xx, the pages of the site have failed and are tried again later. The file is read again after an hour.
- Any other 4xx status means that there is no `robots.txt`: everything is allowed.

A refused page is skipped for good, even if the option or the `robots.txt` changes. To crawl it again, see [Useful queries](data.md#useful-queries).

## Score of a link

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

To choose the next page, webFinder adds the score of its domain to the score of its link. The minimum scores below apply to this sum:

| Option | Default | Effect |
| --- | --- | --- |
| `domainScoreFunction` | `"(domain, nbFetch) => nbFetch < 50 ? 0 : Math.floor( (nbFetch-50) * -5 )"` | Source of a JavaScript function that gives the score of a domain, from its host name and the number of pages read in it. By default, a domain loses 5 points per page after the 50th, without limit. |
| `interestMinimumScoreToContinue` | `0` | Minimum score to follow a link of the page just loaded. `null` for no minimum. |
| `interestMinimumScoreToFetchDb` | `0` | Minimum score to take a page of the database before a search. With `0`, the crawl of a single site starts to search soon after its 50th page, because the score of the domain falls. With `null`, it searches only when no page is left. Without effect when the search is off. |
| `mongoSampleSize` | `1000` | Number of domains, drawn at random, among which the best page of the database is chosen. |

During the hour after a failure, the failures of a domain since its last page read are added to the number that `domainScoreFunction` receives, so that a dead domain loses its priority.

## Search engine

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

A search draws words at random from `searchTags`, and takes the page of results that follows the last one asked for in the last 15 days, up to `maxSearchPage`. It stops at the first page without result. The crawlers share this state.

**Maximum number of requests in 15 days** = combinations of words × `maxSearchPage`. With the default options, 5 words make 15 combinations, thus 75 requests. A search that failed is not counted, and is done again.

The results are filtered and scored like the links of a page: the title is the text of the link, and the language is the first one of `interestLanguage`. When an engine fails, the error is logged, and no crawler uses it for 10 minutes.

| Option | Default | Effect |
| --- | --- | --- |
| `searchEngine` | `null` | Name of the engine: one of the table above, or [yours](plugins.md#search-engines). `null` turns the search off. |
| `searchEngineOptions` | `{}` | Options of this engine. |
| `searchTags` | `[]` | Words to search. An item can hold several words. |
| `maxCombinationSearchTags` | `2` | Maximum number of items of `searchTags` in one search. |
| `maxSearchPage` | `5` | Maximum number of pages of results for the same words. `brave` has at most 10. |
| `searchTimeout` | `10000` | Maximum time of a search. |

## Browser

| Option | Default | Effect |
| --- | --- | --- |
| `browserMaxPages` | `1000` | Number of pages, new tries included, after which a crawler replaces its browser, which frees the memory that Chromium keeps. The cookies are kept, but not the other data of the sites, such as `localStorage`. `null` keeps the same browser. |
| `browserLanguage` | `"en-US"` | Language asked to the sites, in the `Accept-Language` header and `navigator.languages`. The language alone is added to a regional one: `fr-FR` asks for `fr-FR,fr`. |
| `browserOptions` | `{ "acceptInsecureCerts": true, "headless": true }` | [Options of `puppeteer.launch`](https://pptr.dev/). By default, invalid certificates are accepted. A browser that is not headless needs the `headful` image. `executablePath` wins over the variable `PUPPETEER_EXECUTABLE_PATH`. |

Many sites refuse a browser that says it is automated, even for a public page. By default, webFinder removes these signs:

- The user agent says `Chrome`, not `HeadlessChrome`. The rest is true: the system, and the version of Chromium.
- `navigator.webdriver` is `false`.
- The window and the screen measure 1920x1080. Without this, Chromium reports a screen of 800x600, and a window smaller than its page.

It stops there: a site that looks closer can still recognize a crawler, for example from its pace, its time zone or its graphics card. A plugin that changes the user agent of a tab with `page.setUserAgent` can make it easier to recognize: without `userAgentMetadata`, Chromium stops sending its client hints.

What you give in `browserOptions` wins. To tell the sites who you are:

```json
{
    "browserOptions": {
        "args": ["--user-agent=MyCrawler/1.0 (+https://example.com/crawler)"]
    }
}
```

## Database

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

## Plugins, logs and errors

| Option | Default | Effect |
| --- | --- | --- |
| `pluginTimeout` | `3000` | Maximum time of a call to a hook of a plugin. After it, the crawl goes on without the result. |
| `showPluginTimeoutError` | `true` | Log the hooks that exceed `pluginTimeout`. The other errors of the hooks are always logged. |
| `debug` | `false` | Log more details. |
| `throwError` | `false` | To debug, with `loop` set to `false`. With `true`, the first error ends the crawler process. With `loop`, the manager then starts another one, which can take the same page again. |
