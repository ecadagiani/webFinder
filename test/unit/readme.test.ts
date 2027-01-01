import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import defaultConfig from '../../src/constants/defaultConfig.json' with { type: 'json' };

describe('README', () => {
    it('should name each option once, with its default value', () => {
        const readme = fs.readFileSync(
            path.join(import.meta.dirname, '..', '..', 'README.md'),
            'utf8',
        );
        const [section] = readme
            .split('\n## Configuration\n')[1]
            .split('\n## ');
        // rows of the option tables: | `name` | `default value, in JSON` | effect |
        const documentedOptions = [
            ...section.matchAll(/^\| `([^`]+)` +\| `([^`]+)` +\|/gm),
        ].map(([, name, value]) => [name, JSON.parse(value)]);
        const { mongo, ...options } = defaultConfig;
        const defaultOptions = [
            ...Object.entries(options),
            ...Object.entries(mongo).map(([name, value]) => [
                `mongo.${name}`,
                value,
            ]),
        ];

        assert.deepEqual(documentedOptions.sort(), defaultOptions.sort());
    });
});
