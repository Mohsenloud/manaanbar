import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anbar-sync-test-'));
process.env.DATA_DIR = tmpDir;
process.env.NODE_ENV = 'test';
delete process.env.INITIAL_ADMIN_PASSWORD;

let server: http.Server;
let baseUrl = '';
let stopCleanup: (() => void) | null = null;
let adminToken = '';
let persistenceMod: typeof import('../server/persistence');
let syncMod: typeof import('../server/syncEngine');
let securityMod: typeof import('../server/security');
let configMod: typeof import('../server/config');
let auditMod: typeof import('../server/audit');
let netMod: typeof import('../server/utils/netAndDates');

async function reqJson(
  urlPath: string,
  options: { method?: string; body?: any; token?: string } = {}
) {
  const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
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
  syncMod = await import('../server/syncEngine');
  auditMod = await import('../server/audit');
  netMod = await import('../server/utils/netAndDates');
  const authRoutes = await import('../server/routes/authRoutes');
  const dbSyncRoutes = await import('../server/routes/dbSyncRoutes');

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

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const setup = await reqJson('/api/auth/setup-admin', {
    method: 'POST',
    body: { username: 'admin', password: 'StrongSyncAdmin#2026' },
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

describe('Backup Restore, Tombstones, Two-Server Sync & Outbound URL Security', () => {
  it('validates backup schema and preserves admin credentials & secrets on restore', () => {
    assert.equal(persistenceMod.validateDatabaseSchema(null).valid, false);
    assert.equal(persistenceMod.validateDatabaseSchema({ products: 'invalid' }).valid, false);

    const adminHash = securityMod.hashSecret('LiveAdminPass#99');
    const currentDb = {
      ...configMod.DEFAULT_INITIAL_DATA,
      users: [
        {
          id: 'user-admin-live',
          username: 'admin',
          fullName: 'مدیر زنده',
          role: 'admin',
          isActive: true,
          password: adminHash,
          pin: adminHash,
          permissions: securityMod.normalizeUserPermissionsServer('admin', null),
        },
      ],
      settings: {
        ...configMod.DEFAULT_INITIAL_DATA.settings,
        telegramBotToken: '123456:REAL_LIVE_SECRET_TOKEN',
        aiApiKey: 'REAL_LIVE_AI_KEY',
      },
    };

    // Incoming backup omits passwords and secrets (sanitized export)
    const incomingBackup = {
      ...configMod.DEFAULT_INITIAL_DATA,
      products: [{ id: 'prod-restored', name: 'کالای بازیابی‌شده', stock: 7 }],
      users: [
        {
          id: 'user-admin-live',
          username: 'admin',
          fullName: 'مدیر بازیابی',
          role: 'admin',
          isActive: true,
          // no password/pin fields
        },
      ],
      settings: {
        ...configMod.DEFAULT_INITIAL_DATA.settings,
        telegramBotToken: '',
        aiApiKey: '',
      },
    };

    assert.equal(persistenceMod.validateDatabaseSchema(incomingBackup).valid, true);

    const restored = persistenceMod.prepareRestoredDatabaseStateWithMeta(currentDb, incomingBackup);
    assert.equal(restored.credentialsPreservedCount, 1);
    assert.equal(restored.state.users[0].password, adminHash);
    assert.equal(restored.state.products[0].id, 'prod-restored');
    assert.equal(restored.state.settings.telegramBotToken, '123456:REAL_LIVE_SECRET_TOKEN');
    assert.equal(restored.state.settings.aiApiKey, 'REAL_LIVE_AI_KEY');

    // Even if incoming backup has NO admin user, existing active admin is preserved
    const noAdminBackup = {
      ...incomingBackup,
      users: [{ id: 'user-cashier-only', username: 'cashier1', role: 'cashier', isActive: true }],
    };
    const safeRestored = persistenceMod.prepareRestoredDatabaseStateWithMeta(currentDb, noAdminBackup);
    assert.equal(safeRestored.preservedAdminFallback, true);
    assert.ok(safeRestored.state.users.some((u: any) => u.role === 'admin' && u.isActive && u.password));
  });

  it('deletes invoices with tombstones and prevents resurrection during collection merge', async () => {
    const saveRes = await reqJson('/api/db', {
      method: 'POST',
      token: adminToken,
      body: {
        invoices: [
          {
            id: 'inv-to-delete-1',
            invoiceNumber: '9001',
            customerName: 'مشتری حذف',
            finalTotal: 100000,
            items: [],
          },
          {
            id: 'inv-keep-2',
            invoiceNumber: '9002',
            customerName: 'مشتری ماندگار',
            finalTotal: 200000,
            items: [],
          },
        ],
      },
    });
    assert.equal(saveRes.status, 200);

    const delRes = await reqJson('/api/db/delete-item', {
      method: 'POST',
      token: adminToken,
      body: { type: 'invoice', id: 'inv-to-delete-1' },
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.data.success, true);

    const after = await reqJson('/api/db', { token: adminToken });
    assert.equal(after.status, 200);
    assert.ok(!after.data.data.invoices.some((i: any) => i.id === 'inv-to-delete-1'));
    assert.ok(after.data.data.invoices.some((i: any) => i.id === 'inv-keep-2'));
    assert.ok(after.data.data.tombstones?.invoices?.includes('inv-to-delete-1'));

    // mergeCollectionById must NOT resurrect tombstoned IDs
    const delSet = new Set<string>(after.data.data.tombstones.invoices);
    const merged = persistenceMod.mergeCollectionById(
      after.data.data.invoices,
      [{ id: 'inv-to-delete-1', invoiceNumber: '9001' }],
      delSet
    );
    assert.ok(!merged.some((i: any) => i.id === 'inv-to-delete-1'));
  });

  it('validates peer URLs, sync secrets, diffs and merges two diverged servers respecting tombstones', async () => {
    // Reject localhost / private / metadata peer URLs
    const badLocal = await syncMod.validateSafePeerUrl('http://127.0.0.1:3000');
    assert.equal(badLocal.valid, false);
    const badPriv = await syncMod.validateSafePeerUrl('http://192.168.1.50:3000');
    assert.equal(badPriv.valid, false);
    const badMeta = await syncMod.validateSafePeerUrl('http://169.254.169.254/latest/meta-data');
    assert.equal(badMeta.valid, false);
    const goodPublic = await syncMod.validateSafePeerUrl('https://149.154.167.220');
    assert.equal(goodPublic.valid, true);

    // Timing-safe sync secret check rejects short/wrong secrets
    assert.equal(syncMod.verifySyncSecretHeader('short', 'short'), false);
    assert.equal(syncMod.verifySyncSecretHeader('wrongsecret123', 'rightsecret123'), false);
    assert.equal(syncMod.verifySyncSecretHeader('rightsecret123', 'rightsecret123'), true);

    // Two diverged databases: local deleted inv-del & has prod-local, remote has newer prod-shared & prod-remote
    const localDb = {
      ...configMod.DEFAULT_INITIAL_DATA,
      products: [
        { id: 'prod-shared', name: 'کالای قدیمی', sellPrice: 1000, updatedAt: '2026-01-01T00:00:00.000Z' },
        { id: 'prod-local', name: 'کالای سرور ۱', sellPrice: 2000, updatedAt: '2026-01-02T00:00:00.000Z' },
      ],
      invoices: [],
      tombstones: { ...configMod.DEFAULT_INITIAL_DATA.tombstones, invoices: ['inv-deleted'] },
      deletedInvoiceIds: ['inv-deleted'],
    };

    const remoteDb = {
      ...configMod.DEFAULT_INITIAL_DATA,
      products: [
        { id: 'prod-shared', name: 'کالای جدیدتر', sellPrice: 1500, updatedAt: '2026-01-05T00:00:00.000Z' },
        { id: 'prod-remote', name: 'کالای سرور ۲', sellPrice: 3000, updatedAt: '2026-01-03T00:00:00.000Z' },
      ],
      invoices: [
        { id: 'inv-deleted', invoiceNumber: '777', finalTotal: 500 },
        { id: 'inv-remote-new', invoiceNumber: '888', finalTotal: 900 },
      ],
      tombstones: { ...configMod.DEFAULT_INITIAL_DATA.tombstones, invoices: [] },
      deletedInvoiceIds: [],
    };

    const fpLocal = syncMod.buildBusinessFingerprint(localDb);
    const fpRemote = syncMod.buildBusinessFingerprint(remoteDb);
    assert.notEqual(fpLocal.businessChecksum, fpRemote.businessChecksum);

    const diff = syncMod.diffDatabases(localDb, remoteDb, undefined);
    assert.equal(diff.totals.hasDifferences, true);
    assert.ok(diff.totals.onlyLocal >= 1);
    assert.ok(diff.totals.onlyRemote >= 1);
    assert.ok(diff.totals.conflicts >= 1);

    const merged = syncMod.applySyncMerge(
      localDb,
      remoteDb,
      {
        strategy: 'smart_merge',
        conflictPolicy: 'newer_wins',
        respectTombstones: true,
        preserveNodeNetworkSettings: true,
      },
      {
        defaultSettings: configMod.DEFAULT_INITIAL_DATA.settings,
        reconcileExitSlips: (invs, prods, logs, delSet) =>
          netMod.reconcileServerExitSlips(invs, prods, logs, delSet),
        ensureUsersPasswordsHashed: securityMod.ensureUsersPasswordsHashed,
        mergeActivityLogs: auditMod.mergeActivityLogs,
      }
    );

    assert.equal(merged.products.find((p: any) => p.id === 'prod-shared').sellPrice, 1500);
    assert.ok(merged.products.some((p: any) => p.id === 'prod-local'));
    assert.ok(merged.products.some((p: any) => p.id === 'prod-remote'));
    assert.ok(merged.invoices.some((i: any) => i.id === 'inv-remote-new'));
    assert.ok(!merged.invoices.some((i: any) => i.id === 'inv-deleted'), 'Tombstoned invoice must not reappear after sync');
  });

  it('allows public API domains like api.telegram.org while blocking internal/metadata URLs', () => {
    assert.equal(netMod.assertSafeOutboundUrl('https://api.telegram.org'), 'https://api.telegram.org');
    assert.equal(netMod.assertSafeOutboundUrl('https://generativelanguage.googleapis.com'), 'https://generativelanguage.googleapis.com');
    assert.throws(() => netMod.assertSafeOutboundUrl('http://localhost:3000'));
    assert.throws(() => netMod.assertSafeOutboundUrl('http://127.0.0.1'));
    assert.throws(() => netMod.assertSafeOutboundUrl('http://169.254.169.254/latest/meta-data'));
    assert.throws(() => netMod.assertSafeOutboundUrl('http://[::ffff:7f00:1]'));
  });
});
