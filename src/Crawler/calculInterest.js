const { getRndInteger } = require('../lib/tools');

function calculTagsArrayScore(tagsArray, text) {
    return tagsArray.reduce((totalScore, { tag, impact }) => {
        const reg = new RegExp(tag, 'i');
        if (reg.test(text)) return totalScore + impact;
        return totalScore;
    }, 0);
}

function calculInterestScore(url, domain, linkTexts, pageLanguage, config) {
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
    const { min, max } = interestRandRange || {};
    if (typeof min === 'number' && typeof max === 'number') {
        score += getRndInteger(min, max); // add some random
    }

    return score;
}

module.exports = { calculInterestScore };
