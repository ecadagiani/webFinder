import lodash from 'lodash';
import { getRndInteger } from '../lib/tools.ts';
import type { Config, Link, Tag } from '../types.ts';

const { sumBy } = lodash;

function getTagsScore(tags: Tag[], text: string) {
    const foundTags = tags.filter(({ tag }) => new RegExp(tag, 'i').test(text));
    return sumBy(foundTags, 'impact');
}

function getLanguageScore(
    pageLanguage: string | null,
    {
        interestLanguage,
        interestLanguageImpact,
        uninterestLanguageImpact,
    }: Pick<
        Config,
        | 'interestLanguage'
        | 'interestLanguageImpact'
        | 'uninterestLanguageImpact'
    >,
) {
    if (interestLanguage.length === 0) return 0;
    const isInteresting = interestLanguage.some(
        (language) => language.toLowerCase() === pageLanguage?.toLowerCase(),
    );
    return isInteresting ? interestLanguageImpact : uninterestLanguageImpact;
}

/**
 * Score of a link, without the one of its domain, which changes during the crawl
 * @param pageLanguage - language of the page that holds the link
 */
export function getInterestScore(
    { href, texts }: Pick<Link, 'href' | 'texts'>,
    pageLanguage: string | null,
    config: Pick<
        Config,
        | 'interestLanguage'
        | 'interestLanguageImpact'
        | 'uninterestLanguageImpact'
        | 'interestTag'
        | 'uninterestingTag'
        | 'interestTagUrl'
        | 'uninterestingTagUrl'
        | 'interestRandRange'
    >,
) {
    const { interestRandRange } = config;
    const urlTags = [...config.interestTagUrl, ...config.uninterestingTagUrl];
    const textTags = [...config.interestTag, ...config.uninterestingTag];

    const randomScore = interestRandRange
        ? getRndInteger(interestRandRange.min, interestRandRange.max)
        : 0;
    return (
        getLanguageScore(pageLanguage, config) +
        getTagsScore(urlTags, href) +
        sumBy(texts, (text) => getTagsScore(textTags, text)) +
        randomScore
    );
}
