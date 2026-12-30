// The site crawled by the end-to-end tests: static pages, in one folder per host name, and a few
// generated ones. Each request is logged as its url, for the assertions.
const { readFile } = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');

const NB_PAGES = 20;
const stuckOnce = new Set();

function getPage(title, links = []) {
    const anchors = links.map((link) => `<p><a href="${link}">${link}</a></p>`);
    return `<!doctype html><html lang="en"><title>${title}</title><body>${title}${anchors.join('')}</body></html>`;
}

function sendHtml(response, html) {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(html);
}

const generatedSites = {
    // /1.html to /20.html, each one linked to all the others
    'many.test': (url, response) => {
        const links = Array.from(
            { length: NB_PAGES },
            (_, index) => `/${index + 1}.html`,
        );
        sendHtml(response, getPage(url.pathname, links));
    },
    // each page never answers its first visitor
    'hang.test': (url, response) => {
        if (!stuckOnce.has(url.pathname)) {
            stuckOnce.add(url.pathname);
            return;
        }
        sendHtml(response, getPage(url.pathname));
    },
};

async function sendFile({ hostname, pathname }, response) {
    if (pathname === '/download') {
        response.setHeader('Content-Type', 'application/octet-stream');
        response.setHeader(
            'Content-Disposition',
            'attachment; filename="attachment.bin"',
        );
        response.end('content of the attachment');
        return;
    }
    const file = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
    try {
        sendHtml(
            response,
            await readFile(path.join(__dirname, hostname, file)),
        );
    } catch {
        response.statusCode = 404;
        response.end();
    }
}

http.createServer((request, response) => {
    const url = new URL(request.url, `http://${request.headers.host}`);
    if (['/health', '/favicon.ico'].includes(url.pathname)) {
        response.end();
        return;
    }
    console.log(url.href);
    const answer = generatedSites[url.hostname] ?? sendFile;
    answer(url, response);
}).listen(80);
