'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    validateTextFields,
    createTableQrToken,
    hasValidTableQrToken,
} = require('../src/middleware/security');

test('validateTextFields rejects HTML tags and allows plain text', () => {
    const middleware = validateTextFields(['name', 'note']);

    let nextCalled = false;
    let statusCode = null;
    let jsonBody = null;

    const makeRes = () => ({
        status(code) {
            statusCode = code;
            return this;
        },
        json(body) {
            jsonBody = body;
            return this;
        },
    });

    middleware({ body: { name: 'Masa 1', note: 'Az acılı' } }, makeRes(), () => {
        nextCalled = true;
    });
    assert.equal(nextCalled, true);

    nextCalled = false;
    middleware({ body: { name: '<script>alert(1)</script>', note: 'Normal' } }, makeRes(), () => {
        nextCalled = true;
    });
    assert.equal(nextCalled, false);
    assert.equal(statusCode, 400);
    assert.match(jsonBody.error, /HTML etiketi içeremez/);
});

test('table QR token generation and timing-safe validation', () => {
    const secret = 'test-secret-key';
    const token = createTableQrToken(12, secret);

    assert.equal(hasValidTableQrToken(12, token, secret), true);
    assert.equal(hasValidTableQrToken(13, token, secret), false);
    assert.equal(hasValidTableQrToken(12, 'invalid', secret), false);
    assert.equal(hasValidTableQrToken(12, null, secret), false);
});
