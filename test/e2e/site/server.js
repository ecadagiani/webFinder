// The site crawled by the end-to-end tests: static pages, in one folder per host name, and a few
// generated ones. Each request is logged as a line of JSON, for the assertions.
const { readFile } = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');

const { NB_PAGES } = require('./manyTest');

const nbIgnored = {};

function getPage(title, links = []) {
    const anchors = links.map((link) => `<p><a href="${link}">${link}</a></p>`);
    return `<!doctype html><html lang="en"><title>${title}</title><body>${title}${anchors.join('')}</body></html>`;
}

function send(response, content, { status = 200, headers = {} } = {}) {
    response.writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8',
        ...headers,
    });
    response.end(content);
}

function sendManyTest(url, response) {
    const links = Array.from(
        { length: NB_PAGES },
        (_, index) => `/${index + 1}.html`,
    );
    send(response, getPage(url.pathname, links));
}

/**
 * Pages that never answer their first requests: two for /stuck-twice.html, one for the others
 */
function sendHangTest(url, response) {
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
function sendSlowPage(response) {
    const page =
        '<!doctype html><html lang="en"><body><p id="slow">Slow</p></body></html>';
    setTimeout(() => send(response, page), 1200);
}

const generatedSites = {
    'many.test': sendManyTest,
    'hang.test': sendHangTest,
};

const generatedPages = {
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
    // a document without body
    'http://odd.test/drawing': (response) =>
        send(
            response,
            '<svg xmlns="http://www.w3.org/2000/svg"><circle r="9" /></svg>',
            { headers: { 'Content-Type': 'image/svg+xml' } },
        ),
};

async function sendFile({ hostname, pathname }, response) {
    const file = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
    let content;
    try {
        content = await readFile(path.join(__dirname, hostname, file));
    } catch {
        send(response, '', { status: 404 });
        return;
    }
    send(response, content);
}

http.createServer(({ url: requestPath, headers }, response) => {
    const url = new URL(requestPath, `http://${headers.host}`);
    if (['/health', '/favicon.ico'].includes(url.pathname)) {
        response.end();
        return;
    }
    console.log(
        JSON.stringify({
            time: Date.now(),
            url: url.href,
            language: headers['accept-language'],
            cookie: headers.cookie,
        }),
    );
    if (generatedPages[url.href]) generatedPages[url.href](response);
    else (generatedSites[url.hostname] ?? sendFile)(url, response);
}).listen(80);
