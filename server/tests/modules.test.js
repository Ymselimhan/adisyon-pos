'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const registerTableRoutes = require('../src/routes/tables');
const registerCustomerRoutes = require('../src/routes/customers');
const registerExpenseRoutes = require('../src/routes/expenses');
const registerOrderRoutes = require('../src/routes/orders');
const registerReportRoutes = require('../src/routes/reports');
const registerCourierRoutes = require('../src/routes/courier');

const createMockApp = () => {
    const routes = [];
    const record = (method) => (routePath, ...handlers) => {
        routes.push({ method, path: routePath, handlerCount: handlers.length });
    };
    return {
        routes,
        get: record('GET'),
        post: record('POST'),
        put: record('PUT'),
        delete: record('DELETE'),
    };
};

const noopMiddleware = () => (_req, _res, next) => next && next();

test('modular route files register expected endpoints', () => {
    const app = createMockApp();
    const baseDeps = {
        sequelize: {},
        Op: {},
        Table: {},
        Order: {},
        OrderItem: {},
        Product: {},
        Category: {},
        User: {},
        Customer: {},
        Transaction: {},
        Expense: {},
        CourierTransaction: {},
        Setting: {},
        productLiteInclude: {},
        productWithCategoryLiteInclude: {},
        parsePageParams: () => ({ page: 1, limit: 50, offset: 0 }),
        authorizeRoles: noopMiddleware,
        validateTextFields: noopMiddleware,
        createTableQrToken: () => 'token',
        emptyOrDestroyTable: async () => {},
        emitUpdate: () => {},
        toFiniteAmount: (v) => Number(v) || 0,
        getCourierOrderCashPos: () => ({ cash: 0, pos: 0 }),
        paymentLocks: new Set(),
        courierResetLocks: new Set(),
        getCachedSettingsMap: async () => ({}),
    };

    registerTableRoutes(app, baseDeps);
    registerCustomerRoutes(app, baseDeps);
    registerExpenseRoutes(app, baseDeps);
    registerOrderRoutes(app, baseDeps);
    registerReportRoutes(app, baseDeps);
    registerCourierRoutes(app, baseDeps);

    const registered = new Set(app.routes.map((r) => `${r.method} ${r.path}`));
    assert.ok(registered.has('GET /api/tables'));
    assert.ok(registered.has('POST /api/tables/merge'));
    assert.ok(registered.has('GET /api/customers'));
    assert.ok(registered.has('POST /api/transactions'));
    assert.ok(registered.has('GET /api/expenses'));
    assert.ok(registered.has('DELETE /api/expenses/:id'));
    assert.ok(registered.has('GET /api/orders/history'));
    assert.ok(registered.has('POST /api/orders/:orderId/pay'));
    assert.ok(registered.has('POST /api/orders/pay-items'));
    assert.ok(registered.has('GET /api/reports/daily'));
    assert.ok(registered.has('GET /api/reports/waiter-performance'));
    assert.ok(registered.has('GET /api/courier/orders'));
    assert.ok(registered.has('POST /api/cashier/couriers/:id/reset'));
});

test('entry files pass Node syntax check', () => {
    const root = path.resolve(__dirname, '..');
    for (const file of ['index.js', 'database.js']) {
        execFileSync(process.execPath, ['--check', path.join(root, file)]);
    }
});
