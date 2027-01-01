import lodash from 'lodash';
import type { Page as BrowserPage } from 'puppeteer-core';

import { getHostFilter } from '../lib/hosts.ts';
import { getUrlParts, normalizeUrl } from '../lib/tools.ts';
import type { Config, Link, ScoredLink } from '../types.ts';
import { getInterestScore } from './getInterestScore.ts';

const { compact, groupBy, uniq } = lodash;

/** A link as it is in a page */
export interface RawLink {
    href: string;
    texts: string[];
    invisible?: boolean;
}

/**
 * Read the links of the page that a tab shows
 */
export async function readLinks(page: BrowserPage): Promise<RawLink[]> {
    return page.evaluate(() =>
        Array.from(document.querySelectorAll('a'))
            // the href of a link in SVG is an object
            .filter(({ href }) => typeof href === 'string' && href !== '')
            .map((anchor) => ({
                href: anchor.href,
                texts: [anchor.textContent],
                invisible: !anchor.checkVisibility({
                    visibilityProperty: true,
                }),
            })),
    );
}

/**
 * Keep the links that can be crawled, once per page
 */
export function selectLinks(
    rawLinks: RawLink[],
    config: Pick<
        Config,
        | 'crawlInvisibleLink'
        | 'authorizedLinksExtensions'
        | 'maxUrlLength'
        | 'authorizedURIScheme'
        | 'excludedHosts'
        | 'crawlPrivateHosts'
        | 'start'
    >,
): Link[] {
    const { crawlInvisibleLink, maxUrlLength, authorizedURIScheme } = config;
    const isHostAccepted = getHostFilter(config);
    const extensions = config.authorizedLinksExtensions.map((extension) =>
        extension.toLowerCase(),
    );

    const links = rawLinks.flatMap(({ href: rawHref, texts, invisible }) => {
        const urlParts = getUrlParts(rawHref);
        // without hostname, the page would have no domain
        if (!urlParts?.hostname) return [];
        const { hostname, extension, uriScheme } = urlParts;
        const href = normalizeUrl(rawHref);

        const isSelected =
            href.length <= maxUrlLength &&
            (crawlInvisibleLink || !invisible) &&
            isHostAccepted(hostname) &&
            authorizedURIScheme.includes(uriScheme) &&
            (!extension || extensions.includes(extension));
        return isSelected ? [{ href, domain: hostname, texts }] : [];
    });

    return Object.values(groupBy(links, 'href')).map((sameLinks) => ({
        ...sameLinks[0],
        texts: uniq(
            sameLinks
                .flatMap(({ texts }) => texts)
                .filter((text) => text.trim() !== ''),
        ),
    }));
}

/**
 * @param pageLanguage - language of the page that holds the links
 */
export function scoreLinks(
    links: Link[],
    pageLanguage: string | null,
    config: Config,
): ScoredLink[] {
    return links.map((link) => ({
        ...link,
        interestScore: getInterestScore(link, pageLanguage, config),
    }));
}

/**
 * Private hosts linked by a page, for the logs: the option that refuses them is not obvious to the user
 */
export function getRefusedPrivateHosts(
    rawLinks: Pick<RawLink, 'href'>[],
    {
        crawlPrivateHosts,
        start,
        authorizedURIScheme,
        maxUrlLength,
    }: Pick<
        Config,
        'crawlPrivateHosts' | 'start' | 'authorizedURIScheme' | 'maxUrlLength'
    >,
) {
    const isHostAccepted = getHostFilter({
        excludedHosts: [],
        crawlPrivateHosts,
        start,
    });
    const hosts = rawLinks
        .filter(({ href }) => href.length <= maxUrlLength)
        .map(({ href }) => getUrlParts(href))
        // the others are refused for another reason: whatsapp://send has no host
        .filter((parts) => authorizedURIScheme.includes(parts?.uriScheme ?? ''))
        .map((parts) => parts?.hostname);
    return uniq(compact(hosts)).filter((host) => !isHostAccepted(host));
}
