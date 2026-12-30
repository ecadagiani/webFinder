const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const defaultConfig = require('../../src/constants/defaultConfig.json');

const readmePath = path.join(__dirname, '..', '..', 'README.md');

/**
 * Rows of the option tables: | `name` | `default value, in JSON` | effect |
 */
function getDocumentedOptions() {
    const readme = fs.readFileSync(readmePath, 'utf8');
    const [section] = readme.split('\n## Configuration\n')[1].split('\n## ');
    return [...section.matchAll(/^\| `([^`]+)` +\| `([^`]+)` +\|/gm)].map(
        ([, name, value]) => [name, JSON.parse(value)],
    );
}

function getDefaultOptions() {
    const { mongo, ...options } = defaultConfig;
    const mongoOptions = Object.entries(mongo).map(([name, value]) => [
        `mongo.${name}`,
        value,
    ]);
    return [...Object.entries(options), ...mongoOptions];
}

const byName = ([a], [b]) => a.localeCompare(b);

describe('README', () => {
    it('should name each option once, with its default value', () => {
        assert.deepEqual(
            getDocumentedOptions().sort(byName),
            getDefaultOptions().sort(byName),
        );
    });
});
