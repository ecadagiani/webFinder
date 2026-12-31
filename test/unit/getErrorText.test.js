const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { getErrorText } = require('../../src/lib/getErrorText.ts');

describe('getErrorText', () => {
    it('should return the message of an error', () => {
        assert.equal(getErrorText(new Error('boom')), 'boom');
    });

    it('should return a thrown string', () => {
        assert.equal(getErrorText('boom'), 'boom');
    });

    it('should accept null', () => {
        assert.equal(getErrorText(null), 'null');
    });

    it('should accept undefined', () => {
        assert.equal(getErrorText(undefined), 'undefined');
    });

    it('should replace the line breaks and the codes of the terminal', () => {
        assert.equal(
            getErrorText(
                new Error('boom\r\n[date] Manager:  stopped\u001b[2J'),
            ),
            'boom [date] Manager:  stopped [2J',
        );
    });

    it('should replace the characters that change the direction of the text', () => {
        assert.equal(getErrorText(new Error('a\u202eb')), 'a b');
    });

    it('should cut a long message to 500 characters', () => {
        const text = getErrorText(new Error('a'.repeat(501)));

        assert.equal(text, 'a'.repeat(500));
    });
});
