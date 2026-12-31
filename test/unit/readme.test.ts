import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import defaultConfig from '../../src/constants/defaultConfig.json' with { type: 'json' };

type Option = [name: string, value: unknown];

const readmePath = path.join(import.meta.dirname, '..', '..', 'README.md');

/**
 * Rows of the option tables: | `name` | `default value, in JSON` | effect |
 */
function getDocumentedOptions(): Option[] {
    const readme = fs.readFileSync(readmePath, 'utf8');
    const [section] = readme.split('\n## Configuration\n')[1].split('\n## ');
    return [...section.matchAll(/^\| `([^`]+)` +\| `([^`]+)` +\|/gm)].map(
        ([, name, value]) => [name, JSON.parse(value)],
    );
}

function getDefaultOptions(): Option[] {
    const { mongo, ...options } = defaultConfig;
    const mongoOptions: Option[] = Object.entries(mongo).map(
        ([name, value]) => [`mongo.${name}`, value],
    );
    return [...Object.entries(options), ...mongoOptions];
}

const byName = ([a]: Option, [b]: Option) => a.localeCompare(b);

describe('README', () => {
    it('should name each option once, with its default value', () => {
        assert.deepEqual(
            getDocumentedOptions().sort(byName),
            getDefaultOptions().sort(byName),
        );
    });
});
