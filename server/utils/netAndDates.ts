import express from 'express';
import crypto from 'crypto';
import dns from 'dns';
import https from 'https';
import net from 'net';
import { normalizePersianDigitsServer } from '../config';

export function setNoCacheHeaders(res: express.Response) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
}

export function getRequestClientIp(req?: express.Request): string {
  if (!req || typeof req !== 'object') return 'system';
  const headers = (req as any).headers;
  if (!headers && !req.ip && !req.socket?.remoteAddress) return 'system';
  const fwd = headers?.['x-forwarded-for'];
  let ip = '';
  if (typeof fwd === 'string' && fwd.trim()) {
    ip = fwd.split(',')[0].trim();
  } else if (Array.isArray(fwd) && fwd.length > 0) {
    ip = String(fwd[0]).trim();
  } else {
    ip = String(req.ip || req.socket?.remoteAddress || '').trim();
  }
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip === '::1') ip = '127.0.0.1';
  return ip || 'نامشخص';
}

export function parseUserAgentSummary(req?: express.Request): string {
  if (!req || typeof req !== 'object' || !(req as any).headers) return 'هسته سرور';
  const ua = String(req.headers['user-agent'] || '');
  if (!ua) return 'مرورگر وب';
  if (/curl|wget|node-fetch|undici|python/i.test(ua)) return 'درخواست API / اسکریپت';

  let osName = 'نامشخص';
  let form = 'رایانه';
  if (/Android/i.test(ua)) {
    osName = 'Android';
    form = 'موبایل';
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    osName = 'iOS';
    form = /iPad/i.test(ua) ? 'تبلت' : 'موبایل';
  } else if (/Windows/i.test(ua)) {
    osName = 'Windows';
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    osName = 'macOS';
  } else if (/Linux/i.test(ua)) {
    osName = 'Linux';
  }

  let browser = 'مرورگر';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return `${browser} • ${osName} (${form})`;
}

export function toPersianDigitsServer(n: any): string {
  if (n === null || n === undefined) return '';
  const fa = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(n).replace(/\d/g, (w) => fa[Number(w)]);
}

export function formatPriceServer(price: number | string): string {
  const num = Number(price) || 0;
  return num.toLocaleString('en-US');
}

export function toEnglishDigitsServer(str: string): string {
  if (!str) return '';
  const fa = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const ar = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  let res = String(str);
  for (let i = 0; i < 10; i++) {
    res = res.replace(new RegExp(fa[i], 'g'), String(i)).replace(new RegExp(ar[i], 'g'), String(i));
  }
  return res;
}

export function gregorianToJalaliServer(gy: number, gm: number, gd: number): [number, number, number] {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = gy <= 1600 ? 0 : 979;
  const adjGy = gy - (gy <= 1600 ? 621 : 1600);
  const gy2 = gm > 2 ? adjGy + 1 : adjGy;
  let days =
    365 * adjGy +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) -
    80 +
    gd +
    g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  jy += Math.floor((days - 1) / 365);
  if (days > 0) {
    days = (days - 1) % 365;
  }
  let jm: number;
  let jd: number;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return [jy, jm, jd];
}

export function jalaliToGregorianServer(jy: number, jm: number, jd: number): [number, number, number] {
  let gy: number, gm: number, gd: number, days: number;
  jy += 1595;
  days = -355668 + (365 * jy) + (Math.floor(jy / 33) * 8) + Math.floor(((jy % 33) + 3) / 4) + jd + ((jm < 7) ? (jm - 1) * 31 : ((jm - 7) * 30) + 186);
  gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  gd = days + 1;
  const sal_a = [0, 31, ((gy % 4 === 0 && gy % 100 !== 0) || (gy % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  for (gm = 0; gm < 13 && gd > sal_a[gm]; gm++) gd -= sal_a[gm];
  return [gy, gm, gd];
}

export function getTehranJalaliDateTime(date: Date = new Date()): { dateOnly: string; time: string; timestamp: string; createdAtMs: number } {
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Tehran',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const getPart = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
    const gy = getPart('year') || date.getFullYear();
    const gm = getPart('month') || date.getMonth() + 1;
    const gd = getPart('day') || date.getDate();
    const hh = getPart('hour') % 24;
    const mm = getPart('minute');
    const ss = getPart('second');
    const [jy, jm, jd] = gregorianToJalaliServer(gy, gm, gd);
    const dateOnly = `${jy}/${pad(jm)}/${pad(jd)}`;
    const time = `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
    return { dateOnly, time, timestamp: `${dateOnly} - ${time}`, createdAtMs: date.getTime() };
  } catch {
    const [jy, jm, jd] = gregorianToJalaliServer(date.getFullYear(), date.getMonth() + 1, date.getDate());
    const dateOnly = `${jy}/${pad(jm)}/${pad(jd)}`;
    const time = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    return { dateOnly, time, timestamp: `${dateOnly} - ${time}`, createdAtMs: date.getTime() };
  }
}

export function getJalaliDateStr(date: Date = new Date()): string {
  const [jy, jm, jd] = gregorianToJalaliServer(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${jy}/${pad(jm)}/${pad(jd)}`;
}

export function normalizeJalaliDateServer(raw?: string | null): string {
  if (!raw) return '';
  const clean = toEnglishDigitsServer(String(raw)).replace(/[^\d/]/g, '').trim();
  const parts = clean.split('/').map(Number);
  if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
    let jy = parts[0];
    if (jy < 100) jy += 1400;
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    return `${jy}/${pad(parts[1])}/${pad(parts[2])}`;
  }
  return clean;
}

export function calculateInvoiceDaysAgeServer(inv: any): number {
  const now = new Date();
  if (inv.date) {
    try {
      const clean = toEnglishDigitsServer(inv.date).replace(/[^\d/]/g, '').trim();
      const parts = clean.split('/').map(Number);
      if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        let jy = parts[0];
        if (jy < 100) jy += 1400;
        const [gy, gm, gd] = jalaliToGregorianServer(jy, parts[1], parts[2]);
        const d = new Date(gy, gm - 1, gd);
        const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const invMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        const diffDays = Math.round((todayMidnight - invMidnight) / (1000 * 60 * 60 * 24));
        if (diffDays >= 0) return diffDays;
      }
    } catch {}
  }
  if (inv.createdAt) {
    const c = new Date(inv.createdAt);
    if (!isNaN(c.getTime())) {
      const diffMs = now.getTime() - c.getTime();
      return Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
    }
  }
  return 0;
}

export function calculateDaysUntilJalaliDueServer(dueDateRaw?: string | null, todayJalaliOverride?: string): number | null {
  const normDue = normalizeJalaliDateServer(dueDateRaw);
  if (!normDue) return null;
  const dueParts = normDue.split('/').map(Number);
  if (dueParts.length !== 3 || !dueParts[0] || !dueParts[1] || !dueParts[2]) return null;

  const todayStr = todayJalaliOverride || getTehranJalaliDateTime().dateOnly;
  const todayParts = normalizeJalaliDateServer(todayStr).split('/').map(Number);
  if (todayParts.length !== 3 || !todayParts[0] || !todayParts[1] || !todayParts[2]) return null;

  try {
    const [dgy, dgm, dgd] = jalaliToGregorianServer(dueParts[0], dueParts[1], dueParts[2]);
    const [tgy, tgm, tgd] = jalaliToGregorianServer(todayParts[0], todayParts[1], todayParts[2]);
    const dueUtc = Date.UTC(dgy, dgm - 1, dgd);
    const todayUtc = Date.UTC(tgy, tgm - 1, tgd);
    if (!Number.isFinite(dueUtc) || !Number.isFinite(todayUtc)) return null;
    return Math.round((dueUtc - todayUtc) / (1000 * 60 * 60 * 24));
  } catch {
    return null;
  }
}

export function isServiceItemServer(item: any, products?: any[]): boolean {
  if (!item) return false;
  if (item.isService === true || item.itemType === 'service') return true;
  if (typeof item.id === 'string' && (item.id.startsWith('service-') || item.id.startsWith('pur-srv-'))) {
    return true;
  }
  const rawCode = String(item.productCode || item.code || '').trim().toUpperCase();
  if (rawCode.startsWith('SRV')) return true;
  if (
    item.productId === '' ||
    item.productId === undefined ||
    item.productId === null ||
    (typeof item.productId === 'string' && (item.productId.startsWith('service-') || item.productId.startsWith('srv-')))
  ) {
    return true;
  }
  if (Array.isArray(products) && products.length > 0 && item.productId) {
    const prod = products.find(
      (p: any) =>
        p?.id === item.productId ||
        (p?.code && item.productCode && String(p.code).trim() === String(item.productCode).trim())
    );
    if (prod) {
      if (prod.isService === true || prod.type === 'service') return true;
      const cat = String(prod.category || '').trim().toLowerCase();
      if (cat === 'خدمات' || cat.includes('خدمات') || cat === 'service' || cat === 'services') {
        return true;
      }
    }
  }
  return false;
}

export function hasPhysicalGoodsServer(invoice: any, products?: any[]): boolean {
  if (!invoice || !Array.isArray(invoice.items) || invoice.items.length === 0) return false;
  return invoice.items.some((it: any) => !isServiceItemServer(it, products));
}

export function extractExitSeqServer(raw?: string): number {
  if (!raw) return 0;
  const normalized = normalizePersianDigitsServer(String(raw)).trim();
  const matches = normalized.match(/\d+/g);
  if (!matches || matches.length === 0) return 0;
  const lastNum = parseInt(matches[matches.length - 1], 10);
  return Number.isFinite(lastNum) && lastNum < 9999999 ? lastNum : 0;
}

export function reconcileServerExitSlips(
  rawInvoices: any[],
  rawProducts: any[],
  rawExitLogs: any,
  deletedIds?: Set<string>
): { invoices: any[]; exitSlipLogs: Record<string, any> } {
  const invoicesList = Array.isArray(rawInvoices) ? rawInvoices : [];
  const productsList = Array.isArray(rawProducts) ? rawProducts : [];
  const nextLogs: Record<string, any> =
    rawExitLogs && typeof rawExitLogs === 'object' && !Array.isArray(rawExitLogs)
      ? { ...rawExitLogs }
      : {};

  let maxSeq = 1000;
  for (const log of Object.values(nextLogs)) {
    const seq = extractExitSeqServer((log as any)?.slipNumber);
    if (seq > maxSeq) maxSeq = seq;
  }
  for (const inv of invoicesList) {
    const seq = extractExitSeqServer(inv?.exitSlip?.slipNumber);
    if (seq > maxSeq) maxSeq = seq;
  }
  if (maxSeq === 1000) {
    for (const inv of invoicesList) {
      if (inv && !inv.isProforma && (!deletedIds || !deletedIds.has(inv.id)) && hasPhysicalGoodsServer(inv, productsList)) {
        const seq = extractExitSeqServer(inv.invoiceNumber);
        if (seq > maxSeq) maxSeq = seq;
      }
    }
  }

  const activePhysicalIds = new Set<string>();
  const nextInvoices = invoicesList.map((inv: any) => {
    if (!inv || !inv.id) return inv;
    const isDeleted = Boolean(deletedIds && deletedIds.has(inv.id));
    if (isDeleted || inv.isProforma || !hasPhysicalGoodsServer(inv, productsList)) {
      if (nextLogs[inv.id]) {
        delete nextLogs[inv.id];
      }
      if (inv.exitSlip) {
        const { exitSlip: _removed, ...restInv } = inv;
        return restInv;
      }
      return inv;
    }

    activePhysicalIds.add(inv.id);
    const existingLog = nextLogs[inv.id] && typeof nextLogs[inv.id] === 'object' ? nextLogs[inv.id] : null;
    const invSlip = inv.exitSlip && typeof inv.exitSlip === 'object' ? inv.exitSlip : null;

    let slipNumber = existingLog?.slipNumber || invSlip?.slipNumber || '';
    if (!slipNumber) {
      maxSeq += 1;
      slipNumber = `EXT-${maxSeq}`;
    }

    const mergedSlip = {
      ...(invSlip || {}),
      ...(existingLog || {}),
      invoiceId: inv.id,
      slipNumber,
      printCount: existingLog?.printCount ?? invSlip?.printCount ?? 0,
      history: Array.isArray(existingLog?.history)
        ? existingLog.history
        : Array.isArray(invSlip?.history)
          ? invSlip.history
          : [],
    };
    nextLogs[inv.id] = mergedSlip;
    return {
      ...inv,
      exitSlip: mergedSlip,
    };
  });

  for (const logInvId of Object.keys(nextLogs)) {
    if (!activePhysicalIds.has(logInvId)) {
      delete nextLogs[logInvId];
    }
  }

  return { invoices: nextInvoices, exitSlipLogs: nextLogs };
}

export function sanitizeTelegramBotToken(rawToken?: string): string {
  if (!rawToken) return '';
  let token = String(rawToken).trim();
  token = token.replace(/[\u200B-\u200D\uFEFF\u0000-\u001F]/g, '').trim();
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩';
  token = token.replace(/[۰-۹٠-٩]/g, (ch) => {
    const idx = persianDigits.indexOf(ch);
    return idx !== -1 ? String(idx % 10) : ch;
  });
  token = token.replace(/^["'`]+|["'`]+$/g, '').trim();
  token = token.replace(/^https?:\/\/[^/]+\/bot/i, '');
  token = token.replace(/\/.*$/, '').trim();
  if (/^bot\d+:/i.test(token)) {
    token = token.replace(/^bot/i, '');
  }
  return token.trim();
}

export function isPrivateOrMetadataIp(rawIp: string): boolean {
  const cleaned = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!cleaned) return true;

  let ipv4Candidate = cleaned;
  if (cleaned.startsWith('::ffff:')) {
    const mapped = cleaned.slice(7);
    if (mapped.includes('.')) {
      ipv4Candidate = mapped;
    } else {
      const hexParts = mapped.split(':');
      if (hexParts.length !== 2) return true;
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isFinite(hi) || !Number.isFinite(lo) || hi < 0 || hi > 0xffff || lo < 0 || lo > 0xffff) {
        return true;
      }
      ipv4Candidate = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
  }

  if (ipv4Candidate === '0.0.0.0' || ipv4Candidate === '::1' || ipv4Candidate === '::') {
    return true;
  }

  if (
    ipv4Candidate.startsWith('64:ff9b:') ||
    ipv4Candidate.startsWith('fe8') ||
    ipv4Candidate.startsWith('fe9') ||
    ipv4Candidate.startsWith('fea') ||
    ipv4Candidate.startsWith('feb') ||
    ipv4Candidate.startsWith('fc') ||
    ipv4Candidate.startsWith('fd') ||
    ipv4Candidate.startsWith('ff')
  ) {
    return true;
  }

  const v4 = ipv4Candidate.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const octets = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return true;
    const [a, b] = octets;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  return net.isIP(ipv4Candidate) !== 6;
}

export function isPrivateOrMetadataHost(rawHostname: string): boolean {
  const host = String(rawHostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  const ipv4Mapped = host.startsWith('::ffff:') ? host.slice(7) : host;

  if (
    ipv4Mapped === 'localhost' ||
    ipv4Mapped.endsWith('.localhost') ||
    ipv4Mapped === 'metadata.google.internal' ||
    ipv4Mapped === 'metadata' ||
    ipv4Mapped.endsWith('.internal') ||
    ipv4Mapped.endsWith('.local')
  ) {
    return true;
  }

  if (net.isIP(host) !== 0 || net.isIP(ipv4Mapped) !== 0) {
    return isPrivateOrMetadataIp(host);
  }

  // Reject bare numeric/hex/octal obfuscated IP literals if passed directly
  if (/^(\d+|0x[0-9a-f]+)(\.(\d+|0x[0-9a-f]+))*$/i.test(ipv4Mapped)) {
    return true;
  }

  return false;
}

export function assertSafeOutboundUrl(rawUrl: string, opts?: { allowLocalProxy?: boolean }): string {
  const trimmed = String(rawUrl || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('آدرس URL نامعتبر است.');
  }

  const allowedProtocols = opts?.allowLocalProxy
    ? ['http:', 'https:', 'socks:', 'socks4:', 'socks4a:', 'socks5:', 'socks5h:']
    : ['http:', 'https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    throw new Error(`پروتکل ${parsed.protocol} برای ارتباط خروجی مجاز نیست.`);
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const mappedHost = host.startsWith('::ffff:') ? host.slice(7) : host;
  if (mappedHost === 'metadata.google.internal' || mappedHost === 'metadata' || mappedHost.startsWith('169.254.')) {
    throw new Error('دسترسی به آدرس‌های متادیتای شبکه مسدود است.');
  }

  if (!opts?.allowLocalProxy && process.env.ALLOW_PRIVATE_API_URLS !== 'true' && isPrivateOrMetadataHost(host)) {
    throw new Error('آدرس‌های شبکه داخلی یا لوکال برای API خروجی مجاز نیستند.');
  }

  return trimmed;
}

export async function assertSafeOutboundUrlResolved(rawUrl: string, opts?: { allowLocalProxy?: boolean }): Promise<string> {
  const safeUrl = assertSafeOutboundUrl(rawUrl, opts);
  if (opts?.allowLocalProxy || process.env.ALLOW_PRIVATE_API_URLS === 'true') {
    return safeUrl;
  }
  const parsed = new URL(safeUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLiteralIp = net.isIP(host) !== 0;
  if (!isLiteralIp) {
    let records: { address: string; family: number }[];
    try {
      records = await dns.promises.lookup(host, { all: true });
    } catch {
      throw new Error('امکان اعتبارسنجی آدرس دامنه مقصد وجود ندارد.');
    }
    if (!records || records.length === 0) {
      throw new Error('امکان اعتبارسنجی آدرس دامنه مقصد وجود ندارد.');
    }
    for (const rec of records) {
      if (isPrivateOrMetadataIp(rec.address)) {
        throw new Error('دامنه مقصد به آدرس شبکه داخلی یا مسدودشده اشاره دارد.');
      }
    }
  }
  return safeUrl;
}

export async function getTelegramDispatcher(proxyUrl?: string) {
  const proxy = (
    proxyUrl ||
    process.env.HTTPS_PROXY ||
    process.env.HTTP_PROXY ||
    process.env.ALL_PROXY ||
    process.env.TELEGRAM_PROXY_URL ||
    ''
  ).trim();
  if (!proxy) return undefined;
  try {
    const safeProxy = assertSafeOutboundUrl(proxy, { allowLocalProxy: true });
    const undiciMod = await import('undici');
    const ProxyAgentClass = undiciMod.ProxyAgent || (undiciMod as any).default?.ProxyAgent;
    if (ProxyAgentClass) {
      return new ProxyAgentClass(safeProxy);
    }
    return undefined;
  } catch (err) {
    console.warn('[Telegram API] Failed to initialize ProxyAgent for proxy:', proxy, err);
    return undefined;
  }
}

export async function serializeFormDataForHttps(
  formData: FormData
): Promise<{ contentType: string; body: Buffer }> {
  const boundary = `----ManaBotForm${crypto.randomBytes(12).toString('hex')}`;
  const chunks: Buffer[] = [];
  const escapeDisposition = (v: string) => v.replace(/["\r\n]/g, '_');

  for (const [key, value] of formData.entries()) {
    chunks.push(Buffer.from(`--${boundary}\r\n`, 'utf-8'));
    if (typeof value === 'string') {
      chunks.push(Buffer.from(`Content-Disposition: form-data; name="${escapeDisposition(key)}"\r\n\r\n`, 'utf-8'));
      chunks.push(Buffer.from(value, 'utf-8'));
      chunks.push(Buffer.from('\r\n', 'utf-8'));
    } else {
      const fileObj = value as Blob & { name?: string };
      const fname = escapeDisposition(fileObj.name || 'file.bin');
      const mime = fileObj.type || 'application/octet-stream';
      const arrBuf = await fileObj.arrayBuffer();
      chunks.push(
        Buffer.from(
          `Content-Disposition: form-data; name="${escapeDisposition(key)}"; filename="${fname}"\r\nContent-Type: ${mime}\r\n\r\n`,
          'utf-8'
        )
      );
      chunks.push(Buffer.from(arrBuf));
      chunks.push(Buffer.from('\r\n', 'utf-8'));
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf-8'));

  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(chunks),
  };
}

export function formatTelegramErrorMessage(status: number, rawDesc?: string): string {
  const desc = String(rawDesc || '').trim();
  const lower = desc.toLowerCase();
  if (status === 401 || lower.includes('unauthorized')) {
    return 'توکن ربات تلگرام نامعتبر است (کد ۴۰۱). لطفاً توکن را در تنظیمات تلگرام بررسی فرمایید.';
  }
  if (lower.includes('chat not found')) {
    return 'شناسه چت یا کانال تلگرام (Chat ID) پیدا نشد. لطفاً مطمئن شوید ربات به گروه/کانال اضافه شده و Chat ID صحیح است.';
  }
  if (lower.includes('bot was kicked') || lower.includes('bot is not a member')) {
    return 'ربات از گروه یا کانال تلگرام حذف شده است یا عضو آن نیست.';
  }
  if (lower.includes('not enough rights') || lower.includes('have no rights')) {
    return 'ربات دسترسی ارسال فایل/پیام در این کانال یا گروه را ندارد (لطفاً ربات را ادمین کنید).';
  }
  if (status === 413 || lower.includes('file is too big') || lower.includes('request entity too large')) {
    return 'حجم فایل پشتیبان بیشتر از حد مجاز تلگرام (۵۰ مگابایت) است.';
  }
  if (lower.includes('too many requests')) {
    return 'تعداد درخواست‌ها به تلگرام بیش از حد مجاز است؛ لطفاً چند ثانیه دیگر دوباره تلاش فرمایید.';
  }
  return desc || 'ارسال به تلگرام با خطا مواجه شد. لطفاً تنظیمات ربات و دسترسی به چت را بررسی فرمایید.';
}

export function httpsTelegramFallback(
  urlStr: string,
  options: {
    method: string;
    body?: any;
    rawBody?: Buffer;
    contentType?: string;
    timeoutMs: number;
    directIp?: string;
  }
): Promise<{ ok: boolean; status: number; data: any }> {
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(urlStr);
      const payloadBuf = options.rawBody
        ? options.rawBody
        : options.body
          ? Buffer.from(JSON.stringify(options.body), 'utf-8')
          : undefined;
      const headers: Record<string, string> = {
        Host: parsed.host,
        Accept: 'application/json',
        Connection: 'close',
      };
      if (payloadBuf) {
        headers['Content-Type'] = options.contentType || 'application/json';
        headers['Content-Length'] = String(payloadBuf.length);
      }

      const reqOptions: https.RequestOptions = {
        protocol: parsed.protocol,
        hostname: options.directIp || parsed.hostname,
        port: parsed.port || 443,
        path: parsed.pathname + parsed.search,
        method: options.method,
        headers,
        family: 4,
        servername: parsed.hostname,
        timeout: options.timeoutMs,
      };

      const req = https.request(reqOptions, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
        res.on('end', () => {
          try {
            const rawText = Buffer.concat(chunks).toString('utf-8');
            const data = JSON.parse(rawText);
            const status = res.statusCode || 500;
            resolve({ ok: status >= 200 && status < 300, status, data });
          } catch (parseErr) {
            reject(parseErr);
          }
        });
      });

      req.on('timeout', () => {
        req.destroy(new Error('Telegram HTTPS fallback timeout'));
      });
      req.on('error', (err) => {
        reject(err);
      });

      if (payloadBuf) {
        req.write(payloadBuf);
      }
      req.end();
    } catch (err) {
      reject(err);
    }
  });
}

export function downloadBufferWithHttpsFallback(
  targetUrl: string,
  maxBytes: number,
  label: string,
  directIp?: string
): Promise<{ ok: boolean; status: number; buffer: Buffer }> {
  return new Promise((resolve, reject) => {
    try {
      const parsed = new URL(targetUrl);
      const req = https.request(
        {
          protocol: parsed.protocol,
          hostname: directIp || parsed.hostname,
          port: parsed.port || 443,
          path: parsed.pathname + parsed.search,
          method: 'GET',
          headers: {
            Host: parsed.host,
            Connection: 'close',
          },
          family: 4,
          servername: parsed.hostname,
          timeout: 30000,
        },
        (resp) => {
          const chunks: Buffer[] = [];
          let totalLen = 0;
          resp.on('data', (chunk) => {
            const b = Buffer.from(chunk);
            totalLen += b.length;
            if (totalLen > maxBytes + 1024) {
              req.destroy(new Error(`حجم ${label} بیش از ${Math.round(maxBytes / (1024 * 1024))} مگابایت است.`));
              return;
            }
            chunks.push(b);
          });
          resp.on('end', () => {
            const status = resp.statusCode || 500;
            resolve({
              ok: status >= 200 && status < 300,
              status,
              buffer: Buffer.concat(chunks),
            });
          });
        }
      );
      req.on('timeout', () => req.destroy(new Error(`دانلود ${label} از تلگرام منقضی شد (Timeout).`)));
      req.on('error', reject);
      req.end();
    } catch (e) {
      reject(e);
    }
  });
}
