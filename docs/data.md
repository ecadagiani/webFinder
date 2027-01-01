# Stored data and log

[Back to the README](../README.md)

The result of a crawl is the `pages` collection of MongoDB. It holds the URL and the state of each page, not its text or its HTML. webFinder has no other export: to send the matching pages elsewhere, write a [plugin](plugins.md) with `onPageIsFetched`.

## Useful queries

These commands query the database of the [example](../README.md#quick-start). To list the pages that match:

```bash
docker compose -f example/compose.yml exec mongo mongosh mongodb://crawler:password@localhost/webfinder --quiet --eval 'db.pages.find({ match: true }, { _id: 0, url: 1, matchTags: 1 }).toArray()'
```

To list the domains that block the crawler:

```bash
docker compose -f example/compose.yml exec mongo mongosh mongodb://crawler:password@localhost/webfinder --quiet --eval 'db.pages.aggregate([{ $match: { blocked: true } }, { $sortByCount: "$domain" }]).toArray()'
```

To give new tries to the pages given up, for example after a long outage:

```bash
docker compose -f example/compose.yml exec mongo mongosh mongodb://crawler:password@localhost/webfinder --quiet --eval 'db.pages.updateMany({ fetched: false, error: true, nbTries: 5 }, { $set: { nbTries: 0, retryDate: null } })'
```

To crawl the skipped pages again, for example after a change of `respectRobotsTxt`, run this command, then restart webFinder, which keeps each `robots.txt` in memory for a day. The files to download and the redirections to a refused host are also tried again, and skipped again:

```bash
docker compose -f example/compose.yml exec mongo mongosh mongodb://crawler:password@localhost/webfinder --quiet --eval 'db.pages.updateMany({ fetched: true, fetchDate: null }, { $set: { fetched: false } })'
```

## Fields of `pages`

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

### State of a page

| State | Fields |
| --- | --- |
| To crawl | `fetched: false`, `error: false` |
| Read | `fetched: true`, with a `fetchDate` |
| Skipped: a file to download, an answer without content, a redirection to a refused host, or a page that `robots.txt` refuses | `fetched: true`, `fetchDate: null` |
| Failed, waiting for a new try | `fetched: false`, `error: true`, `nbTries` from 1 to 4 |
| Given up | `fetched: false`, `error: true`, `nbTries: 5` |

A page that answers 404, or any other 4xx status except 429, is read like any other: filter on `httpStatus` to tell it apart. This also holds for most pages with `blocked: true`, whose content is the refusal of the site: add `blocked: false` to your filter if your selectors could match it. webFinder does not try to get around a refusal, such as a CAPTCHA, and does not detect the sites that send theirs with the status 200.

## Fields of `domains`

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

## Fields of `searches`

One document per page of results.

| Field | Content |
| --- | --- |
| `engine`, `text`, `page` | Name of the engine, words of the search, and number of the page of results, from 1. Unique together. |
| `searchedAt` | Date of the search, `null` if it failed. |
| `nbResults` | Number of results, before the filters. |
| `errorDate`, `errorMessage` | Last failure of the engine for this search. |
| `createdAt`, `updatedAt` | Dates of the first and of the last write of the search. |

## Start again

A restart with the same database resumes the crawl with the pages left. To crawl again from the start, empty the `pages`, `domains` and `searches` collections.

## What the log says

| Message | Meaning |
| --- | --- |
| `page failed (try 1/5), next try after ...` | The page could not be loaded. The message gives the reason. |
| `page failed (try 5/5), given up` | The page is not tried again. |
| `page skipped: ...` | The link leads to a file to download, to an answer without content, to a refused host, or to a page that the `robots.txt` of the site refuses. If `start` is refused, nothing is crawled. |
| `links to private hosts refused (option crawlPrivateHosts): ...` | Set this option to `true` if you want to follow them. |
| `url of a plugin ignored: ...` | The URL returned by `setNewLink` is not loaded: its page waits for its next try, has no try left, or is taken by another crawler. |
| `there is no page to crawl` | No page is left, or those left are waiting for a new try. The crawler looks for one again every 2 seconds. On a small site, this is the end of the crawl: stop webFinder. At the first run, it often means that `start` failed: correct the cause, then empty the database, or wait for the next try. |
