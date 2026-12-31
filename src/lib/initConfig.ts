import lodash from 'lodash';
import { searchEngineDomain } from '../constants/crawlerconstants.ts';
import type {
    Config,
    DefaultConfig,
    Tag,
    TagOption,
    UserConfig,
} from '../types.ts';
import { compileDomainScoreFunction } from './compileDomainScoreFunction.ts';

const { uniqBy } = lodash;

/**
 * Puppeteer renamed ignoreHTTPSErrors to acceptInsecureCerts: keep the value of older user configs
 */
function renameIgnoreHTTPSErrors({
    ignoreHTTPSErrors,
    ...browserOptions
}: NonNullable<UserConfig['browserOptions']>) {
    if (ignoreHTTPSErrors === undefined) return browserOptions;
    return { acceptInsecureCerts: ignoreHTTPSErrors, ...browserOptions };
}

/**
 * The configuration of the user, completed by the default one
 */
export function initConfig(
    userConfig: UserConfig,
    defaultConfig: DefaultConfig,
): Config {
    // an undefined value of the user would remove the default one: JSON has none
    const options = { ...defaultConfig, ...userConfig } as DefaultConfig;

    /** The array of the user, with the default one after it when they are merged */
    function mergeArrays<
        Key extends
            | TagOption
            | 'authorizedLinksExtensions'
            | 'authorizedURIScheme'
            | 'domainWhitelist',
    >(key: Key, doMerge: boolean): DefaultConfig[Key] {
        if (!doMerge) return options[key] ?? [];
        return [
            ...(userConfig[key] ?? []),
            ...(defaultConfig[key] ?? []),
        ] as DefaultConfig[Key];
    }

    /** The first one wins when a tag is given twice */
    function mergeTags(
        key: TagOption,
        doMerge: boolean,
        defaultImpact: number,
    ): Tag[] {
        const tags = mergeArrays(key, doMerge)
            .map((item) => (typeof item === 'string' ? { tag: item } : item))
            .filter((item) => !!item?.tag)
            .map(({ tag, impact }: Partial<Tag>) => ({
                tag: tag as string,
                impact: impact ?? defaultImpact,
            }));
        return uniqBy(tags, 'tag');
    }

    const getDomainScore = compileDomainScoreFunction(
        options.domainScoreFunction,
    );

    return {
        ...options,
        mongo: { ...defaultConfig.mongo, ...userConfig.mongo },
        browserOptions: {
            ...defaultConfig.browserOptions,
            ...renameIgnoreHTTPSErrors(userConfig.browserOptions ?? {}),
        },
        interestRandRange:
            userConfig.interestRandRange === null
                ? null // no random part
                : {
                      ...defaultConfig.interestRandRange,
                      ...userConfig.interestRandRange,
                  },
        domainScoreFunction: (domain, nbFetch) =>
            domain === searchEngineDomain ? 0 : getDomainScore(domain, nbFetch),
        authorizedLinksExtensions: mergeArrays(
            'authorizedLinksExtensions',
            options.mergeAuthorizedLinksExtensions,
        ),
        authorizedURIScheme: mergeArrays(
            'authorizedURIScheme',
            options.mergeAuthorizedURIScheme,
        ),
        domainWhitelist: mergeArrays(
            'domainWhitelist',
            options.mergeDomainWhitelist,
        ),
        interestTag: mergeTags(
            'interestTag',
            options.mergeInterestTag,
            options.interestTagDefaultImpact,
        ),
        uninterestingTag: mergeTags(
            'uninterestingTag',
            options.mergeUninterestTag,
            options.uninterestingTagDefaultImpact,
        ),
        interestTagUrl: mergeTags(
            'interestTagUrl',
            options.mergeInterestTagUrl,
            options.interestTagUrlDefaultImpact,
        ),
        uninterestingTagUrl: mergeTags(
            'uninterestingTagUrl',
            options.mergeUninterestTagUrl,
            options.uninterestingTagUrlDefaultImpact,
        ),
    };
}
