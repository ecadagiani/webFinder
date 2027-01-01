# Plugins and search engines

[Back to the README](../README.md)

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

In JavaScript, write the same file without the types, as `PluginWebhook.mjs`. In CommonJS, name it `PluginWebhook.js`, start with `const CrawlerPlugin = require('../lib/CrawlerPlugin')` and end with `module.exports = PluginWebhook`, as in [example/Plugin.js](../example/Plugin.js).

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

They extend [`CrawlerPlugin`](../src/lib/CrawlerPlugin.ts), whose types are the reference.

| Hook | When | Returned value |
| --- | --- | --- |
| `onInit()` | The browser and the database are ready. | Ignored. |
| `onStart()` | Before the first page. | Ignored. |
| `onFetchPage(page)` | Before each attempt to load a page, in a new blank tab. `page` is the stored page, not the tab. | Ignored. |
| `match(page, config, url)` | The page is loaded. `page` is the [Puppeteer page](https://pptr.dev/), `config` the whole configuration, `url` the URL of the stored page. | `{ match, matchTags }`: `match` is `true` if the page matches, and `matchTags` is an array of strings to store with it. The page matches if one plugin or one selector says so. A returned `true` is ignored. |
| `onPageIsFetched(pageData)` | The page is read, and nothing is stored yet. Not called for a page that failed or was skipped. `pageData` is the page as the crawler took it, its current try included in `nbTries`, with the new `httpStatus`, `blocked`, `match`, `matchTags`, `language` and `links`. | Ignored. |
| `setNewLink(previousDiscoveredPages)` | Before the choice of the next page. `previousDiscoveredPages` holds the stored pages that the last page links to. It is empty if the last page was not read. | The full URL of the next page, or `null`: see [Rules of `setNewLink`](#rules-of-setnewlink). |
| `onNewLink(newPage)` | The next page is chosen. `newPage` is the stored page, or `null` if there is none left: the hook is then called again once there is one. | Ignored. |
| `onStop()` | The crawler stops, and its browser is still open. The process is killed after `crawlerProcessExitWait`, 2 seconds by default, even if `pluginTimeout` is longer. | Ignored. |

#### Rules of `setNewLink`

- It is not called for the first page if `start` or a stored page is available.
- While no page is left, it is called every 2 seconds, with an empty array: a plugin can feed the crawler with its own URLs.
- A page already crawled is crawled again: the plugin has to remember what it has returned.
- A page that waits for its next try, is given up, or is taken by another crawler, is ignored, and the log says why.
- If several plugins return a URL, only one is used.

#### Objects that the hooks receive

A stored page has the fields listed in [Stored data](data.md#fields-of-pages), and `_id`. Each item of `links` is an object:

| Field           | Content                                              |
| --------------- | ---------------------------------------------------- |
| `href`          | URL of the link, without its fragment.               |
| `domain`        | Host name of this URL.                               |
| `texts`         | Distinct texts of the links to this URL in the page. |
| `interestScore` | Score of the link.                                   |

### Manager plugins

They extend [`ManagerPlugin`](../src/lib/ManagerPlugin.ts), and run in the process of the manager, which they receive in `this.manager`. The value that their hooks return is ignored.

| Hook | When |
| --- | --- |
| `onInit()` | The database is checked, and no crawler is started yet. |
| `onStart()` | The processes of the crawlers are started. |
| `onStartCrawler(id, process)` | A crawler is started or replaced. `id` is its number, from 1, and `process` its Node.js [`ChildProcess`](https://nodejs.org/api/child_process.html). |
| `onCrawlerUpdate(crawler)` | A crawler starts, or changes page or status. `crawler` holds `id`, `process`, `url` (`null` before the first page), `status` and `lastUpdate`, a timestamp in milliseconds. `status` is `initial`, `initialising`, `initialised`, `running`, `waiting` (no page is left), `stopping` or `stopped`. While it waits, a crawler gives the same news every 2 seconds. |

## Search engines

A search engine is a file in JavaScript or TypeScript whose default export is a class, or `module.exports` in CommonJS. Mount it in `/app/src/searchEngines/`: its name without the extension is the value of `searchEngine`. The engines of webFinder are files of [this folder](../src/searchEngines), loaded in the same way. If you run webFinder outside Docker, give the extension `.cjs` to an engine in CommonJS.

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
- webFinder checks when it starts that the class has a `search` method, and checks each result. The exact types are in [`SearchEngine`](../src/lib/SearchEngine.ts).
