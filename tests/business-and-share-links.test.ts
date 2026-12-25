import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

// Provide an in-memory localStorage shim so real StorageService / invoice handlers run in Node
const memStorage = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (memStorage.has(k) ? memStorage.get(k)! : null),
  setItem: (k: string, v: string) => {
    memStorage.set(k, String(v));
  },
  removeItem: (k: string) => {
    memStorage.delete(k);
  },
  clear: () => memStorage.clear(),
  key: (i: number) => Array.from(memStorage.keys())[i] ?? null,
  get length() {
    return memStorage.size;
  },
};

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anbar-biz-test-'));
process.env.DATA_DIR = tmpDir;
process.env.NODE_ENV = 'test';
delete process.env.INITIAL_ADMIN_PASSWORD;

let server: http.Server;
let baseUrl = '';
let stopCleanup: (() => void) | null = null;
let adminToken = '';
let persistenceMod: typeof import('../server/persistence');
let securityMod: typeof import('../server/security');
let configMod: typeof import('../server/config');

async function reqJson(
  urlPath: string,
  options: { method?: string; body?: any; token?: string; headers?: Record<string, string> } = {}
) {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers || {}),
  };
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data: any = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  configMod = await import('../server/config');
  securityMod = await import('../server/security');
  persistenceMod = await import('../server/persistence');
  const authRoutes = await import('../server/routes/authRoutes');
  const dbSyncRoutes = await import('../server/routes/dbSyncRoutes');
  const publicRoutes = await import('../server/routes/publicInvoiceRoutes');

  configMod.ensureDataDirectories();

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const pub = authRoutes.registerPublicAuthRoutes(app, {
    callTelegramApi: async () => ({ ok: false, status: 500, data: { ok: false } }),
  });
  stopCleanup = pub.stopAuthCleanupTimer;

  app.use('/api', authRoutes.authGuardMiddleware);
  app.use('/api', authRoutes.readOnlyAccountantGuard);
  authRoutes.registerAuthenticatedAuthRoutes(app);
  dbSyncRoutes.registerDbSyncRoutes(app, {
    requireAdmin: authRoutes.requireAdmin,
    scheduleServerChequeReminderCheck: () => {},
  });
  publicRoutes.registerPublicInvoiceRoutes(app);

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const setup = await reqJson('/api/auth/setup-admin', {
    method: 'POST',
    body: { username: 'admin', password: 'StrongBizAdmin#2026' },
  });
  assert.equal(setup.status, 200);
  adminToken = setup.data.token;
});

after(async () => {
  if (stopCleanup) stopCleanup();
  await persistenceMod.waitForPendingDbWrites().catch(() => {});
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('Invoices, Stock Deduction, Proforma Conversion, Ledger & Share Links', () => {
  it('saves finalized invoice, deducts stock, and skips deduction for proforma until converted', async () => {
    const { createInvoiceHandlers } = await import('../src/app/createInvoiceHandlers');

    let products: any[] = [
      {
        id: 'prod-t1',
        code: 'T1',
        name: 'فیلتر هوای تست',
        category: 'فیلترجات',
        buyPrice: 100000,
        purchasePrice: 100000,
        sellPrice: 150000,
        stock: 20,
        minStockAlert: 5,
        unit: 'عدد',
        updatedAt: '1404/01/01',
        hasVariants: false,
        variants: [],
      },
    ];
    let invoices: any[] = [];
    let movements: any[] = [];
    const toasts: string[] = [];

    const makeHandlers = () =>
      createInvoiceHandlers({
        currentUser: {
          id: 'user-1',
          username: 'admin',
          fullName: 'مدیر',
          role: 'admin',
          roleTitle: 'مدیر کل',
          isActive: true,
          permissions: securityMod.normalizeUserPermissionsServer('admin', null),
          createdAt: '1404/01/01',
        },
        customerTransactions: [],
        customers: [],
        exitSlipLogs: {},
        invoices,
        movements,
        products,
        resolveProductVariantIndex: () => -1,
        setActiveTab: () => {},
        setEditingInvoice: () => {},
        setInvoices: (next: any[]) => {
          invoices = next;
        },
        setMovements: (next: any[]) => {
          movements = next;
        },
        setPreselectedCustomerForInvoice: () => {},
        setProducts: (next: any[]) => {
          products = next;
        },
        setViewingInvoice: () => {},
        settings: { ...configMod.DEFAULT_INITIAL_DATA.settings, autoDeductStock: true },
        showToast: (m: string) => toasts.push(m),
        updated: null,
        users: [],
        viewingInvoice: null,
      });

    // 1. Save a proforma invoice (must NOT deduct stock)
    const proforma: any = {
      id: 'inv-proforma-1',
      invoiceNumber: 'PF-100',
      date: '1404/01/10',
      customerId: 'cust-1',
      customerName: 'مشتری تست',
      items: [
        {
          id: 'item-1',
          productId: 'prod-t1',
          productName: 'فیلتر هوای تست',
          quantity: 4,
          unitPrice: 150000,
          discount: 0,
          total: 600000,
        },
      ],
      subtotal: 600000,
      totalDiscount: 0,
      taxAmount: 0,
      finalTotal: 600000,
      paidAmount: 0,
      paymentStatus: 'unpaid',
      isProforma: true,
      createdAt: new Date().toISOString(),
    };
    makeHandlers().handleSaveInvoice(proforma, false);
    assert.equal(invoices.length, 1);
    assert.equal(products[0].stock, 20, 'Proforma must not deduct stock');
    assert.equal(movements.length, 0);

    // 2. Convert proforma -> finalized invoice (must deduct 4 units -> 16)
    const converted = makeHandlers().handleConvertProforma(proforma, 'INV-100');
    assert.ok(converted !== false);
    assert.equal(products[0].stock, 16, 'Converting proforma must deduct stock');
    assert.equal(movements.length, 1);
    assert.equal(movements[0].quantity, -4);
    const finalizedInv = invoices.find((i) => i.id === 'inv-proforma-1');
    assert.equal(finalizedInv.isProforma, false);

    // 3. Save a direct finalized invoice (must deduct 6 more units -> 10)
    const directInv: any = {
      ...proforma,
      id: 'inv-direct-2',
      invoiceNumber: 'INV-101',
      isProforma: false,
      items: [{ ...proforma.items[0], quantity: 6, total: 900000 }],
      subtotal: 900000,
      finalTotal: 900000,
    };
    makeHandlers().handleSaveInvoice(directInv, false);
    assert.equal(products[0].stock, 10, 'Finalized invoice must deduct stock');
    assert.equal(movements.length, 2);

    // 4. Persist invoice to server via POST /api/db and confirm retrieval
    const saveRes = await reqJson('/api/db', {
      method: 'POST',
      token: adminToken,
      body: {
        products,
        invoices,
        movements,
      },
    });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.data.success, true);

    const fetched = await reqJson('/api/db', { token: adminToken });
    assert.equal(fetched.status, 200);
    assert.ok(fetched.data.data.invoices.some((i: any) => i.id === 'inv-direct-2'));
    assert.equal(fetched.data.data.products.find((p: any) => p.id === 'prod-t1').stock, 10);
  });

  it('computes customer payment & ledger balances accurately', async () => {
    const { buildCustomerLedgerHelper } = await import('../src/utils/storage/customerLedger');

    const customer: any = {
      id: 'cust-ledger-1',
      name: 'شرکت آزمایشی سپهر',
      phone: '09121110000',
      address: 'تهران',
      balance: 0,
      totalInvoices: 1,
      totalSpent: 1000000,
      createdAt: '1404/01/01',
    };
    const invs: any[] = [
      {
        id: 'inv-led-1',
        invoiceNumber: '501',
        date: '1404/01/05',
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        finalTotal: 1000000,
        paidAmount: 0,
        paymentStatus: 'unpaid',
        isProforma: false,
        items: [],
      },
    ];
    const txs: any[] = [
      {
        id: 'tx-pay-1',
        customerId: customer.id,
        customerName: customer.name,
        type: 'deposit',
        amount: 400000,
        paymentMethod: 'transfer',
        date: '1404/01/06',
        title: 'واریز بخشی از بدهی',
      },
    ];

    const partialLedger = buildCustomerLedgerHelper(customer, invs, txs);
    assert.equal(partialLedger.totalDebit, 1000000);
    assert.equal(partialLedger.totalCredit, 400000);
    assert.equal(partialLedger.netBalance, 600000);
    assert.equal(partialLedger.balanceStatus, 'debtor');

    txs.push({
      id: 'tx-pay-2',
      customerId: customer.id,
      customerName: customer.name,
      type: 'deposit',
      amount: 600000,
      paymentMethod: 'cash',
      date: '1404/01/07',
      title: 'تسویه کامل',
    });
    const settledLedger = buildCustomerLedgerHelper(customer, invs, txs);
    assert.equal(settledLedger.netBalance, 0);
    assert.equal(settledLedger.balanceStatus, 'settled');
  });

  it('supports one-time invoice share links and revokes access after first view or delete', async () => {
    // Ensure invoice exists on server
    const invId = 'inv-direct-2';
    const createLink = await reqJson(`/api/invoices/${invId}/share-link`, {
      method: 'POST',
      token: adminToken,
      body: { enabled: true, isOneTime: true },
    });
    assert.equal(createLink.status, 200);
    const token = createLink.data.shareLink?.token;
    assert.ok(token);

    // First public fetch succeeds
    const first = await reqJson(`/api/public/invoice/${token}`, { method: 'POST', body: {} });
    assert.equal(first.status, 200);
    assert.equal(first.data.success, true);
    assert.equal(first.data.invoice.id, invId);

    // Second public fetch must be rejected (410 ONE_TIME_EXHAUSTED or LINK_DISABLED)
    const second = await reqJson(`/api/public/invoice/${token}`, { method: 'POST', body: {} });
    assert.ok(second.status === 410 || second.status === 403, `Expected 410/403, got ${second.status}`);

    // Delete (disable) share link -> 403 LINK_DISABLED (or 404) on fetch
    const del = await reqJson(`/api/invoices/${invId}/share-link`, {
      method: 'DELETE',
      token: adminToken,
    });
    assert.equal(del.status, 200);

    const afterDel = await reqJson(`/api/public/invoice/${token}`, { method: 'POST', body: {} });
    assert.ok(afterDel.status === 403 || afterDel.status === 404, `Expected 403/404, got ${afterDel.status}`);
  });

  it('protects public share links with hashed/encrypted PIN and hides PII before verification', async () => {
    const invId = 'inv-proforma-1';
    const createPinLink = await reqJson(`/api/invoices/${invId}/share-link`, {
      method: 'POST',
      token: adminToken,
      body: { enabled: true, pinRequired: true, pinCode: '482915' },
    });
    assert.equal(createPinLink.status, 200);
    const pinToken = createPinLink.data.shareLink?.token;
    assert.ok(pinToken);

    // Ensure server seals PIN properly
    const sealed = securityMod.sealShareLinkServer({ token: 't', pinRequired: true, pinCode: '482915' });
    assert.ok(sealed.pinHash?.startsWith('scrypt$'));
    assert.ok(sealed.pinCodeEncrypted?.startsWith('encv1$'));
    assert.equal(sealed.pinCode, undefined);

    // Fetch without PIN -> PIN_REQUIRED and no customerName/items leaked
    const noPin = await reqJson(`/api/public/invoice/${pinToken}`, { method: 'POST', body: {} });
    assert.equal(noPin.data.code, 'PIN_REQUIRED');
    assert.equal(noPin.data.pinRequired, true);
    assert.equal(noPin.data.invoice, undefined);

    // Fetch with wrong PIN -> 401 INVALID_PIN
    const wrongPin = await reqJson(`/api/public/invoice/${pinToken}`, {
      method: 'POST',
      body: { pin: '000000' },
    });
    assert.equal(wrongPin.status, 401);
    assert.equal(wrongPin.data.code, 'INVALID_PIN');

    // Fetch with correct PIN -> 200 with full invoice
    const okPin = await reqJson(`/api/public/invoice/${pinToken}`, {
      method: 'POST',
      body: { pin: '482915' },
    });
    assert.equal(okPin.status, 200);
    assert.equal(okPin.data.success, true);
    assert.equal(okPin.data.invoice.id, invId);
  });
});
