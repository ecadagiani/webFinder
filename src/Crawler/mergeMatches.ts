import lodash from 'lodash';
import type { Match } from '../types.ts';

const { compact, uniq } = lodash;

/**
 * @param pluginMatches - result of the match hook of each plugin
 */
export function mergeMatches(
    selectorsMatch: Match,
    pluginMatches: Array<Partial<Match> | void>,
): Match {
    const matches = [selectorsMatch, ...pluginMatches].filter(
        (result) => !!result?.match,
    ) as Partial<Match>[];
    return {
        match: matches.length > 0,
        matchTags: uniq(compact(matches.flatMap(({ matchTags }) => matchTags))),
    };
}
