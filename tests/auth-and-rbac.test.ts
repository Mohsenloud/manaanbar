import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anbar-auth-test-'));
process.env.DATA_DIR = tmpDir;
process.env.NODE_ENV = 'test';
delete process.env.INITIAL_ADMIN_PASSWORD;
delete process.env.INITIAL_USER_PASSWORD;

let server: http.Server;
let baseUrl = '';
let stopCleanup: (() => void) | null = null;
let securityMod: typeof import('../server/security');
let configMod: typeof import('../server/config');
let persistenceMod: typeof import('../server/persistence');

async function reqJson(
  urlPath: string,
  options: { method?: string; body?: any; token?: string; headers?: Record<string, string> } = {}
) {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...(options.headers || {}),
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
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

  configMod.ensureDataDirectories();

  const app = express();
  app.use(express.json());

  const pub = authRoutes.registerPublicAuthRoutes(app, {
    callTelegramApi: async () => ({ ok: false, status: 500, data: { ok: false } }),
  });
  stopCleanup = pub.stopAuthCleanupTimer;

  app.use('/api', authRoutes.authGuardMiddleware);
  app.use('/api', authRoutes.readOnlyAccountantGuard);
  authRoutes.registerAuthenticatedAuthRoutes(app);

  // Protected mutation route for RBAC & mustChangePassword verification
  app.post('/api/test-mutation', (_req, res) => {
    res.json({ success: true });
  });
  app.get('/api/test-admin', authRoutes.requireAdmin, (_req, res) => {
    res.json({ success: true });
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (stopCleanup) stopCleanup();
  await persistenceMod.waitForPendingDbWrites().catch(() => {});
  await new Promise<void>((resolve) => server.close(() => resolve()));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('Authentication, Lockout, Default Password Prevention & RBAC', () => {
  let adminToken = '';
  const strongPass = 'Str0ngAdmin!Pass#2026';

  it('has zero hardcoded 1234 passwords in DEFAULT_INITIAL_DATA and rejects weak bootstrap passwords', async () => {
    for (const u of configMod.DEFAULT_INITIAL_DATA.users) {
      assert.notEqual(u.password, '1234', `User ${u.username} must not default to 1234`);
      assert.notEqual(u.pin, '1234', `User ${u.username} pin must not default to 1234`);
    }

    const boot = await reqJson('/api/auth/bootstrap');
    assert.equal(boot.status, 200);
    assert.equal(boot.data.needsInitialSetup, true);

    // Reject weak default password 1234 on setup
    const weakSetup = await reqJson('/api/auth/setup-admin', {
      method: 'POST',
      body: { username: 'admin', password: '1234' },
    });
    assert.equal(weakSetup.status, 400);

    // Reject logging in with 1234 before setup
    const login1234 = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: '1234' },
    });
    assert.equal(login1234.status, 401);

    // Claim initial admin with strong password
    const validSetup = await reqJson('/api/auth/setup-admin', {
      method: 'POST',
      body: { username: 'admin', fullName: 'مدیر تست', password: strongPass },
    });
    assert.equal(validSetup.status, 200);
    assert.equal(validSetup.data.success, true);
    assert.ok(validSetup.data.token);
    assert.equal(validSetup.data.user.password, undefined);
    assert.equal(validSetup.data.user.pin, undefined);
    adminToken = validSetup.data.token;

    // One-time setup must permanently lock itself after claim
    const secondSetup = await reqJson('/api/auth/setup-admin', {
      method: 'POST',
      body: { username: 'attacker', password: 'AnotherStrongPassword#1' },
    });
    assert.equal(secondSetup.status, 403);
    assert.equal(secondSetup.data.code, 'SETUP_ALREADY_COMPLETED');

    const bootAfter = await reqJson('/api/auth/bootstrap');
    assert.equal(bootAfter.data.needsInitialSetup, false);
  });

  it('allows login with correct password and rejects wrong password or 1234', async () => {
    const wrong = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'WrongPassword!1' },
    });
    assert.equal(wrong.status, 401);

    const def = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: '1234' },
    });
    assert.equal(def.status, 401);

    const ok = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: strongPass },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.success, true);
    assert.equal(ok.data.user.username, 'admin');
    assert.equal(ok.data.user.password, undefined);
    assert.equal(ok.data.user.pin, undefined);
    adminToken = ok.data.token;
  });

  it('locks out account after 5 consecutive failed login attempts', async () => {
    securityMod.loginAttemptsMap.clear();
    for (let i = 0; i < 4; i++) {
      const r = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { username: 'lockout_user', password: `badpass-${i}` },
      });
      assert.equal(r.status, 401);
    }
    const fifth = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'lockout_user', password: 'badpass-4' },
    });
    assert.equal(fifth.status, 429);
    assert.ok(fifth.data.retryAfterSeconds > 0);

    // Subsequent attempt while locked must still return 429
    const sixth = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'lockout_user', password: 'any' },
    });
    assert.equal(sixth.status, 429);
    securityMod.loginAttemptsMap.clear();
  });

  it('enforces mustChangePassword on mutating endpoints until password is changed', async () => {
    const db = persistenceMod.readDatabase();
    const initialPass = 'TempInitPass#99';
    const hashed = securityMod.hashSecret(initialPass);
    db.users.push({
      id: 'user-temp-force',
      username: 'forceuser',
      fullName: 'کاربر تغییر رمز',
      role: 'cashier',
      roleTitle: 'صندوق‌دار',
      permissions: securityMod.normalizeUserPermissionsServer('cashier', null),
      isActive: true,
      password: hashed,
      pin: hashed,
      mustChangePassword: true,
      createdAt: '1404/01/01',
    });
    await persistenceMod.writeDatabaseAsync(db, false, true);

    const loginRes = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'forceuser', password: initialPass },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.data.user.mustChangePassword, true);
    const tempToken = loginRes.data.token;

    // Mutation must be blocked until password is changed
    const blocked = await reqJson('/api/test-mutation', {
      method: 'POST',
      token: tempToken,
      body: {},
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code, 'PASSWORD_CHANGE_REQUIRED');

    // Reject weak new password
    const weakChange = await reqJson('/api/auth/change-password', {
      method: 'POST',
      token: tempToken,
      body: { currentPassword: initialPass, newPassword: '1234' },
    });
    assert.equal(weakChange.status, 400);

    // Valid password change clears flag and issues new token
    const goodChange = await reqJson('/api/auth/change-password', {
      method: 'POST',
      token: tempToken,
      body: { currentPassword: initialPass, newPassword: 'NewStrongUserPass#2026' },
    });
    assert.equal(goodChange.status, 200);
    assert.equal(goodChange.data.user.mustChangePassword, false);

    // Old token must be revoked after password change
    const oldTokenCheck = await reqJson('/api/auth/me', { token: tempToken });
    assert.equal(oldTokenCheck.status, 401);

    // New token can mutate
    const allowed = await reqJson('/api/test-mutation', {
      method: 'POST',
      token: goodChange.data.token,
      body: {},
    });
    assert.equal(allowed.status, 200);
  });

  it('enforces role-based access control and data sanitization across roles', async () => {
    const db = persistenceMod.readDatabase();
    const accHash = securityMod.hashSecret('AccountantPass#123');
    db.users.push({
      id: 'user-acc-test',
      username: 'acctest',
      fullName: 'حسابدار تست',
      role: 'accountant',
      roleTitle: 'حسابدار',
      permissions: securityMod.normalizeUserPermissionsServer('accountant', { canAccessAdmin: true, canCreateInvoice: true }),
      isActive: true,
      password: accHash,
      pin: accHash,
      createdAt: '1404/01/01',
    });
    await persistenceMod.writeDatabaseAsync(db, false, true);

    // Accountant privilege escalation flags must be stripped
    const accPerms = securityMod.normalizeUserPermissionsServer('accountant', {
      canAccessAdmin: true,
      canCreateInvoice: true,
      canDeleteInvoice: true,
    });
    assert.equal(accPerms.canAccessAdmin, false);
    assert.equal(accPerms.canCreateInvoice, false);
    assert.equal(accPerms.canDeleteInvoice, false);
    assert.equal(accPerms.canViewBuyPrices, true);

    // Cashier must never see buy prices even if requested
    const cashierPerms = securityMod.normalizeUserPermissionsServer('cashier', { canViewBuyPrices: true });
    assert.equal(cashierPerms.canViewBuyPrices, false);

    // Accountant login -> blocked on mutations and admin route
    const accLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { username: 'acctest', password: 'AccountantPass#123' },
    });
    assert.equal(accLogin.status, 200);
    const accToken = accLogin.data.token;

    const mutRes = await reqJson('/api/test-mutation', { method: 'POST', token: accToken, body: {} });
    assert.equal(mutRes.status, 403);
    assert.equal(mutRes.data.code, 'READ_ONLY_ACCOUNTANT');

    const admRes = await reqJson('/api/test-admin', { token: accToken });
    assert.equal(admRes.status, 403);

    // Admin passes admin route
    const admOk = await reqJson('/api/test-admin', { token: adminToken });
    assert.equal(admOk.status, 200);

    // sanitizeDbForClient hides buyPrice for cashier and all prices/PII for warehouse
    const sampleDb = {
      ...db,
      products: [{ id: 'p1', name: 'کالا', buyPrice: 500, purchasePrice: 500, sellPrice: 900, stock: 10 }],
      customers: [{ id: 'c1', name: 'مشتری', phone: '09121112233', address: 'تهران', balance: 50000 }],
      invoices: [
        {
          id: 'i1',
          invoiceNumber: '1001',
          finalTotal: 900,
          customerPhone: '09121112233',
          items: [{ productId: 'p1', buyPrice: 500, unitPrice: 900, quantity: 1 }],
        },
      ],
    };

    const cashierView = securityMod.sanitizeDbForClient(sampleDb, {
      userId: 'u-cash',
      username: 'cash',
      role: 'cashier',
      permissions: cashierPerms,
      exp: Date.now() + 60000,
    });
    assert.equal(cashierView.products[0].buyPrice, 0);
    assert.equal(cashierView.products[0].sellPrice, 900);
    assert.equal(cashierView.invoices[0].items[0].buyPrice, 0);

    const whView = securityMod.sanitizeDbForClient(sampleDb, {
      userId: 'u-wh',
      username: 'wh',
      role: 'warehouse',
      permissions: securityMod.normalizeUserPermissionsServer('warehouse', null),
      exp: Date.now() + 60000,
    });
    assert.equal(whView.products[0].buyPrice, 0);
    assert.equal(whView.products[0].sellPrice, 0);
    assert.equal(whView.customers[0].phone, '');
    assert.equal(whView.invoices[0].finalTotal, 0);
  });
});
