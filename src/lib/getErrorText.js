const MAX_LENGTH = 500;

/**
 * Text of what was caught, safe for the logs and the database: a crawled page can throw any value, with any text
 * @param {*} error - an Error, or any other thrown value
 * @return {string}
 */
function getErrorText(error) {
    return (
        String(error?.message ?? error)
            // cut first: a page can throw millions of characters
            .slice(0, MAX_LENGTH)
            .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    );
}

module.exports = { getErrorText };
