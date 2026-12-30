'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    toFiniteAmount,
    computeNetAmount,
    getCourierOrderCashPos,
    computeCourierBalance,
} = require('../src/utils/finance');

test('toFiniteAmount handles numbers, numeric strings, and invalid values', () => {
    assert.equal(toFiniteAmount(125.5), 125.5);
    assert.equal(toFiniteAmount('42.75'), 42.75);
    assert.equal(toFiniteAmount(NaN), 0);
    assert.equal(toFiniteAmount(Infinity), 0);
    assert.equal(toFiniteAmount(undefined), 0);
    assert.equal(toFiniteAmount(null), 0);
});

test('computeNetAmount subtracts discount and clamps at 0', () => {
    assert.equal(computeNetAmount(250, 50), 200);
    assert.equal(computeNetAmount('100', '150'), 0);
    assert.equal(computeNetAmount(180, null), 180);
});

test('getCourierOrderCashPos handles cash, pos, credit_card, and split payments', () => {
    assert.deepEqual(
        getCourierOrderCashPos({ totalAmount: 300, discount: 50, paymentMethod: 'cash' }),
        { cash: 250, pos: 0 }
    );
    assert.deepEqual(
        getCourierOrderCashPos({ totalAmount: 300, discount: 0, paymentMethod: 'credit_card' }),
        { cash: 0, pos: 300 }
    );
    assert.deepEqual(
        getCourierOrderCashPos({
            totalAmount: 400,
            discount: 0,
            paymentMethod: 'split',
            payments: [
                { method: 'cash', amount: 150 },
                { method: 'pos', amount: 250 },
                { method: 'cash', amount: -20 },
            ],
        }),
        { cash: 150, pos: 250 }
    );
    assert.deepEqual(
        getCourierOrderCashPos({ totalAmount: 100, paymentMethod: 'veresiye' }),
        { cash: 0, pos: 0 }
    );
});

test('computeCourierBalance calculates cash_in + cash_collected - expenses', () => {
    const balance = computeCourierBalance({
        transactions: [
            { type: 'cash_in', amount: 500 },
            { type: 'expense', amount: 120 },
        ],
        orders: [
            { totalAmount: 200, discount: 20, paymentMethod: 'cash' },
            { totalAmount: 300, discount: 0, paymentMethod: 'pos' },
            {
                totalAmount: 250,
                discount: 0,
                paymentMethod: 'split',
                payments: [
                    { method: 'cash', amount: 100 },
                    { method: 'credit_card', amount: 150 },
                ],
            },
        ],
    });
    assert.equal(balance, 500 + 180 + 100 - 120);
});

test("getCourierOrderCashPos excludes full ikram and split ikram amounts from cash/pos", () => {
    assert.deepEqual(
        getCourierOrderCashPos({ totalAmount: 350, discount: 0, paymentMethod: "ikram" }),
        { cash: 0, pos: 0 }
    );
    assert.deepEqual(
        getCourierOrderCashPos({
            totalAmount: 500,
            discount: 0,
            paymentMethod: "split",
            payments: [
                { method: "cash", amount: 200 },
                { method: "pos", amount: 150 },
                { method: "ikram", amount: 150 },
            ],
        }),
        { cash: 200, pos: 150 }
    );
    assert.deepEqual(
        getCourierOrderCashPos({
            totalAmount: 300,
            discount: 0,
            paymentMethod: "split",
            payments: [
                { method: "ikram", amount: 100 },
                { method: "veresiye", amount: 200 },
            ],
        }),
        { cash: 0, pos: 0 }
    );
});
