/**
 * Function of the option domainScoreFunction, from its source in the configuration
 * @param {string} source - any function expression, such as "(domain, nbFetch) => 0" or "function (domain, nbFetch) { ... }"
 */
function compileDomainScoreFunction(source) {
    // parentheses: "function () {}" is only an expression inside them. The line break ends a final comment.
    return eval(`(${String(source).trim().replace(/;+$/, '')}\n)`);
}

module.exports = { compileDomainScoreFunction };
