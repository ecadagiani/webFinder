import { stripTypeScriptTypes } from 'node:module';
import * as espree from 'espree';

/**
 * Lets ESLint read TypeScript as Node.js does: the types become spaces, so the positions stay the same.
 * What concerns the types is checked by tsc.
 */
export const typescriptParser = {
    meta: { name: 'strip-types' },
    parse: (code, options) => espree.parse(stripTypeScriptTypes(code), options),
};
