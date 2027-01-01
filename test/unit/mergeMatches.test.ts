import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { mergeMatches } from '../../src/Crawler/mergeMatches.ts';

describe('mergeMatches', () => {
    it('should merge the tags of the selectors and of the plugins', () => {
        const result = mergeMatches({ match: true, matchTags: ['root'] }, [
            { match: true, matchTags: ['react', 'root'] },
            { match: true, matchTags: ['redux'] },
        ]);

        assert.deepEqual(result, {
            match: true,
            matchTags: ['root', 'react', 'redux'],
        });
    });

    it('should add no tag for a plugin that matches without matchTags', () => {
        const result = mergeMatches({ match: false, matchTags: [] }, [
            { match: true },
        ]);

        assert.deepEqual(result, { match: true, matchTags: [] });
    });

    it('should ignore the tags of a plugin that does not match', () => {
        const result = mergeMatches({ match: false, matchTags: [] }, [
            { match: false, matchTags: ['react'] },
        ]);

        assert.deepEqual(result, { match: false, matchTags: [] });
    });

    it('should not match when a plugin has failed', () => {
        const result = mergeMatches({ match: false, matchTags: [] }, [
            undefined,
        ]);

        assert.deepEqual(result, { match: false, matchTags: [] });
    });
});
