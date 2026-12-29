'use strict';

/**
 * Converts a value to a finite number, returning 0 for NaN, Infinity, null, or undefined.
 */
const toFiniteAmount = (value) => {
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : 0;
};

/**
 * Computes the non-negative net order total after discount.
 */
const computeNetAmount = (totalAmount, discount = 0) => {
    const total = parseFloat(totalAmount) || 0;
    const disc = parseFloat(discount) || 0;
    return Math.max(0, total - disc);
};

/**
 * Splits a courier order's net amount into { cash, pos } based on paymentMethod and split payments.
 */
const getCourierOrderCashPos = (order) => {
    const net = computeNetAmount(order?.totalAmount, order?.discount);
    if (order?.paymentMethod === 'cash') return { cash: net, pos: 0 };
    if (order?.paymentMethod === 'pos' || order?.paymentMethod === 'credit_card') return { cash: 0, pos: net };
    if (order?.paymentMethod === 'split' && Array.isArray(order?.payments)) {
        let cash = 0;
        let pos = 0;
        for (const p of order.payments) {
            const amt = toFiniteAmount(p?.amount);
            if (amt <= 0) continue;
            if (p?.method === 'cash') cash += amt;
            else if (p?.method === 'pos' || p?.method === 'credit_card') pos += amt;
        }
        return { cash, pos };
    }
    return { cash: 0, pos: 0 };
};

/**
 * Computes courier cash balance: cash_in + cash_collected - expenses.
 */
const computeCourierBalance = ({ transactions = [], orders = [] }) => {
    const totalCashIn = transactions
        .filter((t) => t.type === 'cash_in')
        .reduce((s, t) => s + toFiniteAmount(t.amount), 0);
    const totalExpense = transactions
        .filter((t) => t.type === 'expense')
        .reduce((s, t) => s + toFiniteAmount(t.amount), 0);
    const totalCollected = orders.reduce((s, o) => s + getCourierOrderCashPos(o).cash, 0);
    return totalCashIn + totalCollected - totalExpense;
};

module.exports = {
    toFiniteAmount,
    computeNetAmount,
    getCourierOrderCashPos,
    computeCourierBalance,
};
