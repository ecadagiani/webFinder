// The site crawled by the end-to-end tests: static pages, in one folder per host name, and a few
// generated ones. Each request is logged as a line of JSON, for the assertions.
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import type { OutgoingHttpHeaders, ServerResponse } from 'node:http';
import path from 'node:path';

import { NB_PAGES } from './manyTest.ts';

const nbIgnored: Record<string, number> = {};

function getPage(title: string, links: string[] = []) {
    const anchors = links.map((link) => `<p><a href="${link}">${link}</a></p>`);
    return `<!doctype html><html lang="en"><title>${title}</title><body>${title}${anchors.join('')}</body></html>`;
}

function send(
    response: ServerResponse,
    content: string | Buffer,
    {
        status = 200,
        headers = {},
    }: { status?: number; headers?: OutgoingHttpHeaders } = {},
) {
    response.writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8',
        ...headers,
    });
    response.end(content);
}

function sendManyTest(url: URL, response: ServerResponse) {
    const links = Array.from(
        { length: NB_PAGES },
        (_, index) => `/${index + 1}.html`,
    );
    // the cookie tells whether the crawler still looks like the same visitor
    send(response, getPage(url.pathname, links), {
        headers: url.pathname === '/' ? { 'Set-Cookie': 'visitor=1' } : {},
    });
}

/**
 * Pages that never answer their first requests: two for /stuck-twice.html, one for the others
 */
function sendHangTest(url: URL, response: ServerResponse) {
    if (url.pathname === '/') {
        // the cookie tells which requests come from the same browser
        send(response, getPage('Hang', ['/stuck-twice.html']), {
            headers: { 'Set-Cookie': 'browser=first' },
        });
        return;
    }
    const nbToIgnore = url.pathname === '/stuck-twice.html' ? 2 : 1;
    nbIgnored[url.pathname] ??= 0;
    if (nbIgnored[url.pathname] < nbToIgnore) {
        nbIgnored[url.pathname] += 1;
        return;
    }
    send(response, getPage(url.pathname));
}

/**
 * A page that the browser is still waiting for when the previous one tries to navigate
 */
function sendSlowPage(response: ServerResponse) {
    const page =
        '<!doctype html><html lang="en"><body><p id="slow">Slow</p></body></html>';
    setTimeout(() => send(response, page), 1200);
}

/**
 * An instance of SearXNG: one result on the first page, none on the next ones
 */
function sendSearchTest(url: URL, response: ServerResponse) {
    if (url.pathname === '/') {
        send(response, getPage('Page without link'));
        return;
    }
    const results = [{ url: 'http://beta.test/about.html', title: 'About' }];
    send(
        response,
        JSON.stringify({
            results: url.searchParams.get('pageno') === '1' ? results : [],
            unresponsive_engines: [],
        }),
        { headers: { 'Content-Type': 'application/json' } },
    );
}

const generatedSites: Record<
    string,
    (url: URL, response: ServerResponse) => void
> = {
    'many.test': sendManyTest,
    'hang.test': sendHangTest,
    'search.test': sendSearchTest,
};

const generatedPages: Record<string, (response: ServerResponse) => void> = {
    'http://alpha.test/download': (response) =>
        send(response, 'content of the attachment', {
            headers: {
                'Content-Type': 'application/octet-stream',
                'Content-Disposition': 'attachment; filename="attachment.bin"',
            },
        }),
    'http://odd.test/moved': (response) =>
        send(response, '', {
            status: 302,
            headers: { Location: 'http://excluded.test/' },
        }),
    'http://odd.test/moved-busy': (response) =>
        send(response, '', {
            status: 302,
            headers: { Location: 'http://excluded.test/busy' },
        }),
    'http://excluded.test/busy': (response) =>
        send(response, '', { status: 503 }),
    'http://odd.test/no-content': (response) =>
        send(response, '', { status: 204 }),
    'http://odd.test/slow-after-refresh': sendSlowPage,
    'http://odd.test/slow-after-return': sendSlowPage,
    'http://odd.test/busy': (response) =>
        send(response, getPage('Busy'), { status: 503 }),
    'http://odd.test/gone': (response) =>
        send(response, getPage('Gone'), { status: 410 }),
    'http://odd.test/forbidden': (response) =>
        send(response, getPage('Forbidden'), { status: 403 }),
    // as Cloudflare does: https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/
    'http://odd.test/challenge': (response) =>
        send(response, getPage('Just a moment...'), {
            status: 503,
            headers: { 'cf-mitigated': 'challenge' },
        }),
    // a document without body
    'http://odd.test/drawing': (response) =>
        send(
            response,
            '<svg xmlns="http://www.w3.org/2000/svg"><circle r="9" /></svg>',
            { headers: { 'Content-Type': 'image/svg+xml' } },
        ),
};

async function sendFile({ hostname, pathname }: URL, response: ServerResponse) {
    const file = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
    let content;
    try {
        content = await readFile(
            path.join(import.meta.dirname, hostname, file),
        );
    } catch {
        send(response, '', { status: 404 });
        return;
    }
    send(response, content);
}

function sendRobotsTxt(url: URL, response: ServerResponse) {
    if (url.hostname === 'busy-robots.test')
        send(response, '', { status: 503 });
    else if (url.hostname === 'moved-robots.test')
        send(response, '', {
            status: 302,
            headers: { Location: 'http://robots.test/robots.txt' },
        });
    else sendFile(url, response);
}

http.createServer(({ url: requestPath, headers }, response) => {
    const url = new URL(requestPath!, `http://${headers.host}`);
    if (['/health', '/favicon.ico'].includes(url.pathname)) {
        response.end();
        return;
    }
    // not in the requests of the assertions, which are about pages
    if (url.pathname === '/robots.txt') {
        sendRobotsTxt(url, response);
        return;
    }
    console.log(
        JSON.stringify({
            time: Date.now(),
            url: url.href,
            language: headers['accept-language'],
            userAgent: headers['user-agent'],
            cookie: headers.cookie,
        }),
    );
    if (generatedPages[url.href]) generatedPages[url.href](response);
    else (generatedSites[url.hostname] ?? sendFile)(url, response);
}).listen(80);
