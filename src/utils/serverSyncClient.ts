import { apiFetch } from './authClient';
import { StorageService } from './storage';
import {
  ConflictResolutionPolicy,
  ServerNodeRole,
  AutoSyncDirection,
  ServerSyncDiffReport,
  ServerSyncNodeConfig,
  SyncStrategy,
} from '../types';

export interface ServerSyncConfigResponse {
  success: boolean;
  message?: string;
  config?: ServerSyncNodeConfig;
  localMeta?: {
    label: string;
    revision: number;
    updatedAt: string;
    checksum: string;
    counts: Record<string, number>;
  };
}

export async function fetchServerSyncConfig(): Promise<ServerSyncConfigResponse> {
  try {
    const res = await apiFetch('/api/server-sync/config', {
      method: 'GET',
      headers: { 'Cache-Control': 'no-cache' },
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, message: err?.message || 'خطا در دریافت تنظیمات همگام‌سازی سرور' };
  }
}

export async function saveServerSyncConfig(payload: {
  serverLabel: string;
  nodeRole: ServerNodeRole;
  peerUrl: string;
  syncSecret?: string;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  autoSyncDirection: AutoSyncDirection;
  clearSplitBrainPause?: boolean;
}): Promise<ServerSyncConfigResponse> {
  try {
    const res = await apiFetch('/api/server-sync/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, message: err?.message || 'خطا در ذخیره تنظیمات همگام‌سازی سرور' };
  }
}

export async function testPeerServerConnection(payload?: {
  peerUrl?: string;
  syncSecret?: string;
}): Promise<{
  success: boolean;
  latencyMs?: number;
  message?: string;
  peer?: {
    serverLabel: string;
    nodeRole: ServerNodeRole;
    revision: number;
    updatedAt: string;
    checksum: string;
    counts: Record<string, number>;
  };
}> {
  try {
    const res = await apiFetch('/api/server-sync/test-peer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, message: err?.message || 'خطا در تست اتصال به سرور مقابل' };
  }
}

export async function compareWithServerOrBackup(payload: {
  sourceType: 'peer' | 'file';
  peerUrl?: string;
  syncSecret?: string;
  backupContent?: string;
  fileLabel?: string;
}): Promise<{
  success: boolean;
  message?: string;
  report?: ServerSyncDiffReport;
}> {
  try {
    const res = await apiFetch('/api/server-sync/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, message: err?.message || 'خطا در مقایسه اطلاعات دو سرور' };
  }
}

export async function applyApprovedServerSync(payload: {
  sourceType: 'peer' | 'file';
  peerUrl?: string;
  syncSecret?: string;
  backupContent?: string;
  fileLabel?: string;
  strategy: SyncStrategy;
  conflictPolicy: ConflictResolutionPolicy;
  resolutionOverrides: Record<string, 'local' | 'remote'>;
  modules?: string[];
  respectTombstones: boolean;
  preserveNodeNetworkSettings?: boolean;
  pushMergedToPeer: boolean;
  expectedRemoteChecksum?: string;
}): Promise<{
  success: boolean;
  message?: string;
  pushedToPeer?: boolean;
  peerPushWarning?: string;
  config?: ServerSyncNodeConfig;
}> {
  try {
    const res = await apiFetch('/api/server-sync/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data.success) {
      await StorageService.syncFromServer(true, true);
    }
    return data;
  } catch (err: any) {
    return { success: false, message: err?.message || 'خطا در اعمال همگام‌سازی' };
  }
}

export async function runAutoSyncNow(): Promise<{
  success: boolean;
  status?: string;
  message?: string;
  config?: ServerSyncNodeConfig;
}> {
  try {
    const res = await apiFetch('/api/server-sync/run-now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await res.json();
    if (data.success) {
      await StorageService.syncFromServer(true, true);
    }
    return data;
  } catch (err: any) {
    return { success: false, message: err?.message || 'خطا در اجرای همگام‌سازی فوری' };
  }
}
