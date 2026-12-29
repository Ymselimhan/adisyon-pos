'use strict';

const crypto = require('crypto');

/**
 * Rejects request payloads where any specified plain-text field contains HTML tags.
 */
const validateTextFields = (fields) => (req, res, next) => {
    for (const field of fields) {
        const value = req.body?.[field];
        if (typeof value === 'string' && /<[^>]*>/.test(value)) {
            return res.status(400).json({ error: `${field} alanı HTML etiketi içeremez.` });
        }
    }
    next();
};

/**
 * Generates a deterministic HMAC-SHA256 QR token for a given table ID.
 */
const createTableQrToken = (tableId, secretKey) => crypto
    .createHmac('sha256', secretKey)
    .update(`table-qr:${tableId}`)
    .digest('hex');

/**
 * Timing-safe verification of a table QR token.
 */
const hasValidTableQrToken = (tableId, token, secretKey) => {
    if (typeof token !== 'string') return false;
    const expected = createTableQrToken(tableId, secretKey);
    const provided = Buffer.from(token, 'utf8');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    return provided.length === expectedBuffer.length && crypto.timingSafeEqual(provided, expectedBuffer);
};

module.exports = {
    validateTextFields,
    createTableQrToken,
    hasValidTableQrToken,
};
