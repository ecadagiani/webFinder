import type { DomainScoreFunction } from '../types.ts';

// called by another name, eval runs in the global scope: the source sees no variable of this module
const globalEval = eval;

/**
 * Function of the option domainScoreFunction, from its source in the configuration
 * @param source - any function expression, such as "(domain, nbFetch) => 0" or "function (domain, nbFetch) { ... }"
 */
export function compileDomainScoreFunction(
    source: string,
): DomainScoreFunction {
    // parentheses: "function () {}" is only an expression inside them. The line break ends a final comment.
    return globalEval(`(${String(source).trim().replace(/;+$/, '')}\n)`);
}
