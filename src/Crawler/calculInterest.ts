import type { Config, Tag } from '../types.ts';
import { getRndInteger } from '../lib/tools.ts';

function calculTagsArrayScore(tagsArray: Tag[], text: string) {
    return tagsArray.reduce((totalScore, { tag, impact }) => {
        const reg = new RegExp(tag, 'i');
        if (reg.test(text)) return totalScore + impact;
        return totalScore;
    }, 0);
}

type ScoreConfig = Pick<
    Config,
    | 'interestLanguage'
    | 'interestLanguageImpact'
    | 'uninterestLanguageImpact'
    | 'interestTag'
    | 'uninterestingTag'
    | 'interestTagUrl'
    | 'uninterestingTagUrl'
    | 'interestRandRange'
>;

export function calculInterestScore(
    url: string,
    domain: string,
    linkTexts: string[],
    pageLanguage: string | null | undefined,
    config: ScoreConfig,
) {
    const {
        interestLanguage,
        interestLanguageImpact,
        uninterestLanguageImpact,
        interestTag,
        uninterestingTag,
        interestTagUrl,
        uninterestingTagUrl,
        interestRandRange,
    } = config;
    let score = 0;

    // language
    if (interestLanguage.length > 0) {
        const isInteresting = interestLanguage.some(
            (language) =>
                language.toLowerCase() === pageLanguage?.toLowerCase(),
        );
        score += isInteresting
            ? interestLanguageImpact
            : uninterestLanguageImpact;
    }

    // interestUrl
    score += calculTagsArrayScore(interestTagUrl, url);
    score += calculTagsArrayScore(uninterestingTagUrl, url);

    // interest
    linkTexts.forEach((text) => {
        score += calculTagsArrayScore(interestTag, text);
        score += calculTagsArrayScore(uninterestingTag, text);
    });

    // rand
    if (interestRandRange) {
        const { min, max } = interestRandRange;
        score += getRndInteger(min, max); // add some random
    }

    return score;
}
