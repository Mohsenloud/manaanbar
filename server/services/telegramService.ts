import { escapeTelegramHtml } from '../config';
import { getPostgresStatus, saveStateToPostgres } from '../db';
import {
  enqueueDbWrite,
  getLatestConvergedDatabase,
  writeDatabaseAsync,
} from '../persistence';
import { appendLogToDbObject } from '../audit';
import {
  AuthSessionPayload,
  isAdminUser,
  isReadOnlyRoleUser,
} from '../security';
import {
  assertSafeOutboundUrlResolved,
  calculateDaysUntilJalaliDueServer,
  calculateInvoiceDaysAgeServer,
  formatPriceServer,
  getTelegramDispatcher,
  getTehranJalaliDateTime,
  httpsTelegramFallback,
  normalizeJalaliDateServer,
  sanitizeTelegramBotToken,
  serializeFormDataForHttps,
  toEnglishDigitsServer,
  toPersianDigitsServer,
} from '../utils/netAndDates';

export interface TelegramCallOptions {
  token?: string;
  apiUrl?: string;
  proxyUrl?: string;
  method?: 'GET' | 'POST';
  body?: any;
  formData?: any;
  timeoutMs?: number;
}

export async function callTelegramApi(endpoint: string, options: TelegramCallOptions = {}) {
  const { data: dbData } = await getLatestConvergedDatabase();
  const serverSettings = dbData?.settings || {};

  const cleanToken = sanitizeTelegramBotToken(
    options.token || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
  );
  if (!cleanToken) {
    throw new Error('توکن ربات تلگرام وارد نشده است.');
  }

  // Base API URL (supports custom reverse proxies like Cloudflare Worker)
  const rawBaseUrl = (
    options.apiUrl ||
    serverSettings?.telegramApiUrl ||
    process.env.TELEGRAM_API_URL ||
    'https://api.telegram.org'
  ).trim().replace(/\/+$/, '');
  const baseUrl = (await assertSafeOutboundUrlResolved(rawBaseUrl, { allowLocalProxy: false })).replace(/\/+$/, '');

  const proxyUrl = (options.proxyUrl || serverSettings?.telegramProxyUrl || '').trim();
  const dispatcher = await getTelegramDispatcher(proxyUrl);
  const timeoutMs = options.timeoutMs || (options.formData ? 60000 : 15000);
  const httpMethod = options.method || (options.body || options.formData ? 'POST' : 'GET');

  const url = `${baseUrl}/bot${cleanToken}/${endpoint.replace(/^\/+/, '')}`;
  const buildFetchOptions = (customDispatcher?: any) => {
    const opts: any = {
      method: httpMethod,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (customDispatcher) {
      opts.dispatcher = customDispatcher;
    }
    if (options.formData) {
      opts.body = options.formData;
    } else if (options.body) {
      opts.headers = { 'Content-Type': 'application/json' };
      opts.body = JSON.stringify(options.body);
    }
    return opts;
  };

  try {
    const response = await fetch(url, buildFetchOptions(dispatcher));
    const data = await response.json().catch(() => ({ ok: false, description: `HTTP ${response.status}` }));
    return { ok: response.ok, status: response.status, data };
  } catch (err: any) {
    // 1. If running inside Docker and proxy points to 127.0.0.1 / localhost, automatically retry via host.docker.internal
    if (proxyUrl && /(127\.0\.0\.1|localhost)/i.test(proxyUrl)) {
      try {
        const dockerHostProxy = proxyUrl.replace(/(127\.0\.0\.1|localhost)/i, 'host.docker.internal');
        const dockerDispatcher = await getTelegramDispatcher(dockerHostProxy);
        if (dockerDispatcher) {
          const retryRes = await fetch(url, buildFetchOptions(dockerDispatcher));
          const retryData = await retryRes.json().catch(() => ({ ok: false, description: `HTTP ${retryRes.status}` }));
          return { ok: retryRes.ok, status: retryRes.status, data: retryData };
        }
      } catch {
        // Continue to next fallback
      }
    }

    // 2. Fallback to Node native `https` with strict IPv4 (`family: 4`) for BOTH JSON and multipart uploads
    // This resolves the Alpine Linux Docker `undici` IPv6 Happy-Eyeballs `fetch failed` error
    if (!proxyUrl && baseUrl.startsWith('https://')) {
      let serializedMultipart: { contentType: string; body: Buffer } | null = null;
      if (options.formData instanceof FormData) {
        try {
          serializedMultipart = await serializeFormDataForHttps(options.formData);
        } catch {
          serializedMultipart = null;
        }
      }
      const canFallback = !options.formData || Boolean(serializedMultipart);
      if (canFallback) {
        try {
          return await httpsTelegramFallback(url, {
            method: httpMethod,
            body: serializedMultipart ? undefined : options.body,
            rawBody: serializedMultipart?.body,
            contentType: serializedMultipart?.contentType,
            timeoutMs,
          });
        } catch {
          // 3. Try direct official Telegram Bot API IPv4 (149.154.167.220) to bypass poisoned DNS on VPS
          if (baseUrl.includes('api.telegram.org')) {
            try {
              return await httpsTelegramFallback(url, {
                method: httpMethod,
                body: serializedMultipart ? undefined : options.body,
                rawBody: serializedMultipart?.body,
                contentType: serializedMultipart?.contentType,
                timeoutMs,
                directIp: '149.154.167.220',
              });
            } catch {
              // Continue
            }
          }
        }
      }
    }

    const causeCode = err?.cause?.code || err?.cause?.message || '';
    const isNetworkError =
      err?.name === 'TimeoutError' ||
      err?.message?.includes('timeout') ||
      err?.message?.includes('fetch failed') ||
      causeCode === 'ETIMEDOUT' ||
      causeCode === 'ECONNREFUSED' ||
      causeCode === 'ENOTFOUND' ||
      causeCode === 'UND_ERR_CONNECT_TIMEOUT';

    if (isNetworkError) {
      const detailedMsg = [
        'عدم برقراری ارتباط با سرور تلگرام (fetch failed).',
        'دسترسی مستقیم سرور به دامنه api.telegram.org به دلیل فیلترینگ دیتاسنتر یا تایم‌اوت مسدود است.',
        'راهکار پیشنهادی: در بخش «تنظیمات > تلگرام»، از «ریورس پروکسی» (مانند Cloudflare Worker) یا «پروکسی محلی سیستم» استفاده فرمایید.',
      ].join(' ');
      throw new Error(detailedMsg);
    }
    throw err;
  }
}

// Helper: resolve allowed target chatId cleanly for both admin and non-admin callers
export function resolveAuthorizedTelegramChatIdServer(
  dbData: any,
  serverSettings: any,
  callerIsAdmin: boolean,
  requestedChatId?: string
): string {
  const cleanRequested = String(requestedChatId || '').trim();
  const defaultChatId = String(serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
  if (callerIsAdmin) {
    return cleanRequested || defaultChatId;
  }
  if (!cleanRequested || cleanRequested === defaultChatId) {
    return defaultChatId;
  }
  const knownChats = new Set<string>();
  if (defaultChatId) knownChats.add(defaultChatId);
  (Array.isArray(dbData?.customers) ? dbData.customers : []).forEach((c: any) => {
    const id = String(c?.telegramChatId || '').trim();
    if (id) knownChats.add(id);
  });
  (Array.isArray(dbData?.invoices) ? dbData.invoices : []).forEach((inv: any) => {
    const id = String(inv?.telegramChatId || '').trim();
    if (id) knownChats.add(id);
  });
  (Array.isArray(dbData?.purchaseInvoices) ? dbData.purchaseInvoices : []).forEach((p: any) => {
    const id = String(p?.telegramChatId || '').trim();
    if (id) knownChats.add(id);
  });
  return knownChats.has(cleanRequested) ? cleanRequested : defaultChatId;
}

export function canUserSendTelegram(authUser?: AuthSessionPayload): boolean {
  if (!authUser) return false;
  if (isAdminUser(authUser)) return true;
  if (isReadOnlyRoleUser(authUser)) return false;
  const p = authUser.permissions;
  if (!p) return false;
  return Boolean(
    p.canCreateInvoice ||
      p.canSettleInvoices ||
      p.canManageCustomers ||
      p.canManageInventory ||
      p.canCreatePurchaseInvoice
  );
}

// 12.2.2 Proforma 7-day Follow-up Reminders
export async function checkAndSendServerProformaReminders(overrides?: {
  botToken?: string;
  chatId?: string;
}): Promise<{
  checkedCount: number;
  dueCount: number;
  sentCount: number;
  sentInvoiceNumbers: string[];
  errors: string[];
}> {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};
    const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];

    const isManualTest = Boolean(overrides?.botToken && overrides?.chatId);
    const isEnabled = isManualTest || (Boolean(serverSettings?.telegramBotEnabled) && serverSettings?.telegramAutoSendProformaReminder !== false);
    const botToken = sanitizeTelegramBotToken(overrides?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '');
    const defaultChatId = (overrides?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();

    if (!isEnabled || !botToken || !defaultChatId) {
      return {
        checkedCount: 0,
        dueCount: 0,
        sentCount: 0,
        sentInvoiceNumbers: [],
        errors: [!isEnabled ? 'قابلیت ارسال خودکار هشدار تلگرام غیرفعال است' : 'تنظیمات ربات تلگرام ناقص است (توکن یا شناسه چت وارد نشده است)'],
      };
    }

    const activeProformas = invoices.filter(
      (inv: any) =>
        (inv.isProforma === true || inv.isProforma === 'true') &&
        !inv.convertedAt &&
        !inv.isDeleted &&
        inv.deleted !== true
    );
    const sentInvoiceNumbers: string[] = [];
    const sentUpdates: Array<{ invoiceId?: string; invoiceNumber?: string; sentAt: string }> = [];
    const errors: string[] = [];
    let dueCount = 0;

    for (const inv of activeProformas) {
      const days = calculateInvoiceDaysAgeServer(inv);
      if (days >= 7) {
        dueCount++;
        // اگر هنوز هشداری برای این پیش‌فاکتور ارسال نشده باشد (یا در حالت تست دستی توسط کاربر باشد)
        if (!inv.proformaReminderSentAt || isManualTest) {
          // پیام هشدار پیگیری مستقیماً به کانال یا حساب تلگرام مدیریت/فروشگاه ارسال می‌شود
          const targetChatId = defaultChatId;

          const store = serverSettings.storeName || 'سامانه حسابداری و بازرگانی';
          const currency = serverSettings.currency || 'تومان';
          const usersList = Array.isArray(dbData?.users) ? dbData.users : [];
          const matchedCreator = usersList.find((u: any) =>
            (inv.createdById && u?.id === inv.createdById) ||
            (inv.createdByUsername && String(u?.username || '').toLowerCase() === String(inv.createdByUsername).toLowerCase())
          );
          const creatorName = String(
            inv.createdByName || matchedCreator?.fullName || matchedCreator?.name || matchedCreator?.username || ''
          ).trim();

          const itemsSummary: string[] = [];
          if (Array.isArray(inv.items) && inv.items.length > 0) {
            itemsSummary.push(`📦 <b>اقلام پیش‌فاکتور (${toPersianDigitsServer(inv.items.length)} قلم):</b>`);
            inv.items.slice(0, 10).forEach((item: any, idx: number) => {
              const num = toPersianDigitsServer(idx + 1);
              const name = escapeTelegramHtml(item.productName || item.name || 'کالای بدون عنوان');
              const qty = toPersianDigitsServer(item.quantity);
              const unit = item.unit ? ` ${escapeTelegramHtml(item.unit)}` : '';
              itemsSummary.push(`  ▫️ ${num}. ${name}: ${qty}${unit}`);
            });
            if (inv.items.length > 10) {
              itemsSummary.push(`  ▫️ <i>... و ${toPersianDigitsServer(inv.items.length - 10)} قلم دیگر</i>`);
            }
          }

          const messageLines = [
            `⚠️ <b>هشدار پیگیری پیش‌فاکتور (گذشت ${toPersianDigitsServer(days)} روز)</b>`,
            `━━━━━━━━━━━━━━━━━━━━`,
            `📋 <b>پیش‌فاکتور شماره:</b> <code>#${escapeTelegramHtml(toPersianDigitsServer(inv.invoiceNumber))}</code>`,
            `👤 <b>مشتری / طرف حساب:</b> <b>${escapeTelegramHtml(inv.customerName)}</b>`,
            inv.customerPhone ? `📞 <b>شماره تماس:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(inv.customerPhone))}</code>` : '',
            creatorName ? `👨‍💼 <b>ثبت‌کننده پیش‌فاکتور:</b> <b>${escapeTelegramHtml(creatorName)}</b>` : '',
            `📅 <b>تاریخ صدور:</b> ${escapeTelegramHtml(toPersianDigitsServer(inv.date))} (<b>${toPersianDigitsServer(days)} روز گذشته</b>)`,
            `💰 <b>مبلغ کل:</b> <b>${toPersianDigitsServer(formatPriceServer(inv.finalTotal))} ${escapeTelegramHtml(currency)}</b>`,
            ...(itemsSummary.length > 0 ? itemsSummary : [`📦 تعداد اقلام: ${toPersianDigitsServer(inv.items?.length || 0)} قلم`]),
            `━━━━━━━━━━━━━━━━━━━━`,
            `🔔 <b>اقدام لازم:</b>`,
            `بیش از ۷ روز از صدور این پیش‌فاکتور سپری شده است. لطفاً جهت پیگیری سفارش با خریدار تماس حاصل نموده تا در صورت تایید نهایی، به <b>فاکتور فروش</b> تبدیل شود.`,
            store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
          ].filter(Boolean);

          const messageText = messageLines.join('\n');

          try {
            const { ok, data } = await callTelegramApi('sendMessage', {
              token: botToken,
              body: {
                chat_id: targetChatId,
                text: messageText,
                parse_mode: 'HTML',
              },
            });
            if (ok && data.ok) {
              sentUpdates.push({
                invoiceId: inv.id,
                invoiceNumber: inv.invoiceNumber,
                sentAt: new Date().toISOString(),
              });
              sentInvoiceNumbers.push(inv.invoiceNumber);
              console.log(`[Proforma Reminder] Sent 7-day follow-up alert for proforma #${inv.invoiceNumber} (${days} days) to Telegram (${targetChatId}).`);
            } else {
              errors.push(`پیش‌فاکتور #${inv.invoiceNumber}: ${data.description || 'خطا در ارسال'}`);
            }
          } catch (err: any) {
            errors.push(`پیش‌فاکتور #${inv.invoiceNumber}: ${err?.message || 'خطا در ارتباط با تلگرام'}`);
          }
        }
      }
    }

    if (sentUpdates.length > 0) {
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const currentInvoices = Array.isArray(latestDb?.invoices) ? [...latestDb.invoices] : [];
        let anyUpdated = false;

        for (const upd of sentUpdates) {
          const idx = currentInvoices.findIndex(
            (inv: any) =>
              inv &&
              !inv.isDeleted &&
              inv.deleted !== true &&
              ((upd.invoiceId && inv.id === upd.invoiceId) ||
                (!upd.invoiceId && upd.invoiceNumber && inv.invoiceNumber === upd.invoiceNumber))
          );
          if (idx >= 0) {
            currentInvoices[idx] = {
              ...currentInvoices[idx],
              proformaReminderSentAt: upd.sentAt,
            };
            anyUpdated = true;
          }
        }

        if (!anyUpdated) return;
        const nextDb = {
          ...latestDb,
          invoices: currentInvoices,
          updatedAt: new Date().toISOString(),
        };
        await writeDatabaseAsync(nextDb, true, true);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(nextDb);
          } catch (pgErr: any) {
            console.warn('[Postgres Proforma Reminder Sync Notice]:', pgErr?.message);
          }
        }
      });
    }

    return {
      checkedCount: activeProformas.length,
      dueCount,
      sentCount: sentInvoiceNumbers.length,
      sentInvoiceNumbers,
      errors,
    };
  } catch (err: any) {
    console.error('[Proforma Reminder] Error running check:', err);
    return {
      checkedCount: 0,
      dueCount: 0,
      sentCount: 0,
      sentInvoiceNumbers: [],
      errors: [err?.message || 'خطای سرور'],
    };
  }
}

// 12.2.3 Customer Negotiation Notes & Next Call Reminder
export async function checkAndSendCustomerFollowUpReminders(overrides?: {
  botToken?: string;
  chatId?: string;
  customerId?: string;
  noteId?: string;
  forceSend?: boolean;
}): Promise<{
  checkedCount: number;
  dueCount: number;
  sentCount: number;
  sentCustomerNames: string[];
  errors: string[];
}> {
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};
    const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];

    const isManualForce = Boolean(overrides?.forceSend);
    const isEnabled = isManualForce || Boolean(serverSettings?.telegramBotEnabled);
    const botToken = sanitizeTelegramBotToken(overrides?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '');
    const targetChatId = (overrides?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();

    if (!isEnabled || !botToken || !targetChatId) {
      return {
        checkedCount: 0,
        dueCount: 0,
        sentCount: 0,
        sentCustomerNames: [],
        errors: [
          !isEnabled
            ? 'ربات تلگرام در تنظیمات سیستم غیرفعال است.'
            : 'تنظیمات ربات تلگرام ناقص است (توکن ربات یا شناسه چت در تنظیمات وارد نشده است).',
        ],
      };
    }

    const todayJalali = getTehranJalaliDateTime().dateOnly;
    const sentCustomerNames: string[] = [];
    const sentUpdates: Array<{
      customerId?: string;
      customerName?: string;
      noteId?: string;
      noteIndex: number;
      custDueDate?: string;
      sentAt: string;
    }> = [];
    const errors: string[] = [];
    let dueCount = 0;

    const targetCustomers = overrides?.customerId
      ? customers.filter((c: any) => c.id === overrides.customerId)
      : customers;

    for (const cust of targetCustomers) {
      const followUps = Array.isArray(cust.followUps) ? cust.followUps : [];

      let targetNote = overrides?.noteId
        ? followUps.find((fn: any) => fn.id === overrides.noteId)
        : followUps.find(
            (fn: any) =>
              !fn.isCompleted &&
              fn.nextFollowUpDate &&
              normalizeJalaliDateServer(fn.nextFollowUpDate) <= todayJalali
          );

      const custDueDate = normalizeJalaliDateServer(
        targetNote?.nextFollowUpDate || cust.nextFollowUpDate
      );

      if (!custDueDate && !isManualForce) {
        continue;
      }

      const isDue = isManualForce || (Boolean(custDueDate) && custDueDate <= todayJalali);
      if (!isDue) {
        continue;
      }

      dueCount++;

      const alreadySentForNote = Boolean(targetNote?.telegramReminderSentAt);
      const alreadySentForCustomerDate =
        Boolean(custDueDate) &&
        normalizeJalaliDateServer(cust.lastTelegramReminderForDate) === custDueDate;

      if (!isManualForce && (alreadySentForNote || alreadySentForCustomerDate)) {
        continue;
      }

      if (!targetNote && followUps.length > 0) {
        targetNote = followUps[0];
      }

      const store = serverSettings.storeName || 'سامانه حسابداری و بازرگانی';
      const noteText = targetNote?.note || cust.notes || 'یادآوری تماس و پیگیری وضعیت سفارش مشتری';
      const noteDate = targetNote?.date || cust.createdAt || todayJalali;
      const createdBy = targetNote?.createdBy || 'مدیریت';
      const dueLabel = custDueDate || todayJalali;
      const isTodayDue = dueLabel === todayJalali;

      const messageLines = [
        `🔔 <b>یادآوری تماس با مشتری (موعد پیگیری مذاکره)</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `👤 <b>نام مشتری / طرف‌حساب:</b> <b>${escapeTelegramHtml(cust.name)}</b>${cust.customerType === 'colleague' ? ' (همکار / عمده)' : ''}`,
        cust.phone ? `📞 <b>شماره تماس:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(cust.phone))}</code>` : '',
        `📅 <b>تاریخ یادآور تماس:</b> <b>${escapeTelegramHtml(toPersianDigitsServer(dueLabel))}</b>${isTodayDue ? ' (موعد امروز)' : ''}`,
        `📝 <b>متن یادداشت مذاکره:</b>`,
        `<i>«${escapeTelegramHtml(noteText)}»</i>`,
        `🗓️ <b>تاریخ ثبت مذاکره:</b> ${escapeTelegramHtml(toPersianDigitsServer(noteDate))}`,
        createdBy ? `👨‍💼 <b>ثبت‌کننده:</b> ${escapeTelegramHtml(createdBy)}` : '',
        `━━━━━━━━━━━━━━━━━━━━`,
        `📌 <b>اقدام لازم:</b> زمان یادآوری تماس با <b>${escapeTelegramHtml(cust.name)}</b> فرا رسیده است. لطفاً جهت پیگیری مذاکرات و هماهنگی سفارش با مشتری تماس حاصل فرمایید.`,
        store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
      ].filter(Boolean);

      const messageText = messageLines.join('\n');

      try {
        const { ok, data } = await callTelegramApi('sendMessage', {
          token: botToken,
          body: {
            chat_id: targetChatId,
            text: messageText,
            parse_mode: 'HTML',
          },
        });
        if (ok && data.ok) {
          sentUpdates.push({
            customerId: cust.id,
            customerName: cust.name,
            noteId: targetNote?.id,
            noteIndex: targetNote ? followUps.indexOf(targetNote) : -1,
            custDueDate: custDueDate || undefined,
            sentAt: new Date().toISOString(),
          });
          sentCustomerNames.push(cust.name);
          console.log(`[Follow-Up Reminder] Sent Telegram call reminder for customer "${cust.name}" (due: ${dueLabel}).`);
        } else {
          errors.push(`مشتری «${cust.name}»: ${data.description || 'خطا در ارسال به تلگرام'}`);
        }
      } catch (err: any) {
        errors.push(`مشتری «${cust.name}»: ${err?.message || 'خطا در ارتباط با تلگرام'}`);
      }
    }

    if (sentUpdates.length > 0) {
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const currentCustomers = Array.isArray(latestDb?.customers) ? [...latestDb.customers] : [];
        let anyUpdated = false;

        for (const upd of sentUpdates) {
          const custIdx = currentCustomers.findIndex(
            (c: any) =>
              c &&
              ((upd.customerId && c.id === upd.customerId) ||
                (!upd.customerId && upd.customerName && c.name === upd.customerName))
          );
          if (custIdx < 0) continue;

          const existingCust = currentCustomers[custIdx];
          const updatedCust: any = { ...existingCust };
          if (upd.custDueDate) {
            updatedCust.lastTelegramReminderForDate = upd.custDueDate;
          }
          if (Array.isArray(existingCust.followUps) && (upd.noteId || upd.noteIndex >= 0)) {
            updatedCust.followUps = existingCust.followUps.map((fn: any, idx: number) => {
              const matches = upd.noteId ? fn?.id === upd.noteId : idx === upd.noteIndex;
              return matches && fn ? { ...fn, telegramReminderSentAt: upd.sentAt } : fn;
            });
          }
          currentCustomers[custIdx] = updatedCust;
          anyUpdated = true;
        }

        if (!anyUpdated) return;
        const nextDb = {
          ...latestDb,
          customers: currentCustomers,
          updatedAt: new Date().toISOString(),
        };
        await writeDatabaseAsync(nextDb, true, true);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(nextDb);
          } catch (pgErr: any) {
            console.warn('[Postgres Follow-Up Reminder Sync Notice]:', pgErr?.message);
          }
        }
      });
    }

    return {
      checkedCount: targetCustomers.length,
      dueCount,
      sentCount: sentCustomerNames.length,
      sentCustomerNames,
      errors,
    };
  } catch (err: any) {
    console.error('[Follow-Up Reminder] Error running check:', err);
    return {
      checkedCount: 0,
      dueCount: 0,
      sentCount: 0,
      sentCustomerNames: [],
      errors: [err?.message || 'خطای سرور در بررسی یادآورهای تماس'],
    };
  }
}

// 12.2.4 Receivable & Payable Cheque 7-Day Advance Telegram Reminders
let chequeReminderDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let isChequeReminderCheckRunning = false;

export function scheduleServerChequeReminderCheck() {
  if (chequeReminderDebounceTimer) {
    clearTimeout(chequeReminderDebounceTimer);
  }
  chequeReminderDebounceTimer = setTimeout(() => {
    chequeReminderDebounceTimer = null;
    checkAndSendServerChequeReminders().catch((e) =>
      console.warn('[Cheque Reminder] Debounced check error:', e)
    );
  }, 2500);
}

export interface ChequeReminderCandidate {
  kind: 'invoice' | 'purchase' | 'transaction';
  direction: 'receivable' | 'payable';
  record: any;
  chequeNumber: string;
  dueDate: string;
  daysRemaining: number;
  amount: number;
  counterpartyName: string;
  counterpartyPhone?: string;
  accountHolder?: string;
  sourceLabel: string;
  registrarName?: string;
  notes?: string;
}

export function collectActiveChequesForReminder(
  dbData: any,
  todayJalali: string
): ChequeReminderCandidate[] {
  const candidates: ChequeReminderCandidate[] = [];
  const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
  const purchases = Array.isArray(dbData?.purchaseInvoices) ? dbData.purchaseInvoices : [];
  const transactions = Array.isArray(dbData?.customerTransactions) ? dbData.customerTransactions : [];
  const customers = Array.isArray(dbData?.customers) ? dbData.customers : [];
  const usersList = Array.isArray(dbData?.users) ? dbData.users : [];

  const userMap = new Map<string, any>();
  usersList.forEach((u: any) => {
    if (u?.id) userMap.set(u.id, u);
  });

  const resolveRecordRegistrar = (rec: any): string => {
    const direct = String(rec?.createdByName || rec?.recordedBy || '').trim();
    if (direct) return direct;
    const matched = rec?.createdById ? userMap.get(rec.createdById) : null;
    return String(matched?.fullName || matched?.name || matched?.username || '').trim();
  };

  const customerMap = new Map<string, any>();
  customers.forEach((c: any) => {
    if (c?.id) customerMap.set(c.id, c);
  });

  const invoiceChequeKeys = new Set<string>();

  // 1. Sales Invoices -> Receivable Cheques
  for (const inv of invoices) {
    if (!inv || inv.isProforma === true || inv.isProforma === 'true') continue;
    if (inv.isDeleted || inv.deleted === true) continue;
    if (inv.paymentStatus === 'unpaid') continue;
    if (inv.paymentMethod !== 'cheque' && !inv.chequeNumber) continue;

    const dueDate = normalizeJalaliDateServer(inv.chequeDueDate);
    const daysRemaining = calculateDaysUntilJalaliDueServer(dueDate, todayJalali);
    if (!dueDate || daysRemaining === null) continue;

    const chequeNumber = String(inv.chequeNumber || '').trim();
    const cust = inv.customerId ? customerMap.get(inv.customerId) : null;
    if (inv.id) {
      invoiceChequeKeys.add(`${inv.id}::${dueDate}::${toEnglishDigitsServer(chequeNumber)}`);
    }

    candidates.push({
      kind: 'invoice',
      direction: 'receivable',
      record: inv,
      chequeNumber,
      dueDate,
      daysRemaining,
      amount: Number(inv.paidAmount) > 0 ? Number(inv.paidAmount) : Number(inv.finalTotal) || 0,
      counterpartyName: inv.customerName || cust?.name || 'مشتری',
      counterpartyPhone: inv.customerPhone || cust?.phone || '',
      accountHolder: inv.chequeName || '',
      sourceLabel: `فاکتور فروش #${inv.invoiceNumber || inv.id}`,
      registrarName: resolveRecordRegistrar(inv),
      notes: inv.notes || '',
    });
  }

  // 2. Purchase Invoices -> Payable Cheques
  for (const pur of purchases) {
    if (!pur || pur.isDeleted || pur.deleted === true) continue;
    if (pur.paymentStatus === 'unpaid') continue;
    if (pur.paymentMethod !== 'cheque' && !pur.chequeNumber) continue;

    const dueDate = normalizeJalaliDateServer(pur.chequeDueDate);
    const daysRemaining = calculateDaysUntilJalaliDueServer(dueDate, todayJalali);
    if (!dueDate || daysRemaining === null) continue;

    candidates.push({
      kind: 'purchase',
      direction: 'payable',
      record: pur,
      chequeNumber: String(pur.chequeNumber || '').trim(),
      dueDate,
      daysRemaining,
      amount: Number(pur.paidAmount) > 0 ? Number(pur.paidAmount) : Number(pur.finalTotal) || 0,
      counterpartyName: pur.supplierName || 'تامین‌کننده',
      counterpartyPhone: pur.supplierPhone || '',
      accountHolder: pur.chequeName || '',
      sourceLabel: `فاکتور خرید #${pur.invoiceNumber || pur.id}`,
      registrarName: resolveRecordRegistrar(pur),
      notes: pur.notes || '',
    });
  }

  // 3. Customer Ledger Transactions -> Deposit (Receivable) or Debt/Payable
  for (const tx of transactions) {
    if (!tx || tx.isDeleted || tx.deleted === true) continue;
    if (tx.paymentMethod !== 'cheque' && !tx.chequeDueDate) continue;

    const dueDate = normalizeJalaliDateServer(tx.chequeDueDate);
    const daysRemaining = calculateDaysUntilJalaliDueServer(dueDate, todayJalali);
    if (!dueDate || daysRemaining === null) continue;

    const chequeNumber = String(tx.trackingNumber || tx.chequeNumber || '').trim();
    if (
      tx.invoiceId &&
      invoiceChequeKeys.has(`${tx.invoiceId}::${dueDate}::${toEnglishDigitsServer(chequeNumber)}`)
    ) {
      continue;
    }

    const cust = tx.customerId ? customerMap.get(tx.customerId) : null;
    const isPayable = tx.type === 'debt';

    candidates.push({
      kind: 'transaction',
      direction: isPayable ? 'payable' : 'receivable',
      record: tx,
      chequeNumber,
      dueDate,
      daysRemaining,
      amount: Number(tx.amount) || 0,
      counterpartyName: tx.customerName || cust?.name || 'طرف حساب',
      counterpartyPhone: cust?.phone || '',
      accountHolder: tx.bankName || '',
      sourceLabel: tx.title || (isPayable ? 'چک پرداختی دفتر حساب' : 'چک دریافتی دفتر حساب'),
      registrarName: resolveRecordRegistrar(tx),
      notes: tx.notes || '',
    });
  }

  return candidates;
}

export async function checkAndSendServerChequeReminders(overrides?: {
  botToken?: string;
  chatId?: string;
  forceSend?: boolean;
}): Promise<{
  checkedCount: number;
  upcomingCount: number;
  receivableDueCount: number;
  payableDueCount: number;
  sentCount: number;
  sentCheques: Array<{ direction: 'receivable' | 'payable'; chequeNumber: string; dueDate: string; counterparty: string }>;
  errors: string[];
}> {
  if (isChequeReminderCheckRunning) {
    return {
      checkedCount: 0,
      upcomingCount: 0,
      receivableDueCount: 0,
      payableDueCount: 0,
      sentCount: 0,
      sentCheques: [],
      errors: [],
    };
  }

  isChequeReminderCheckRunning = true;
  try {
    const { data: dbData } = await getLatestConvergedDatabase();
    const serverSettings = dbData?.settings || {};

    const isManualForce = Boolean(overrides?.forceSend);
    const isManualCheck = Boolean(overrides?.botToken && overrides?.chatId) || isManualForce;
    const isEnabled =
      isManualCheck ||
      (Boolean(serverSettings?.telegramBotEnabled) && serverSettings?.telegramAutoSendChequeReminder !== false);
    const botToken = sanitizeTelegramBotToken(
      overrides?.botToken || serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || ''
    );
    const targetChatId = String(
      overrides?.chatId || serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ''
    ).trim();

    if (!isEnabled || !botToken || !targetChatId) {
      return {
        checkedCount: 0,
        upcomingCount: 0,
        receivableDueCount: 0,
        payableDueCount: 0,
        sentCount: 0,
        sentCheques: [],
        errors: [
          !isEnabled
            ? 'یادآوری خودکار چک در تنظیمات تلگرام غیرفعال است.'
            : 'تنظیمات ربات تلگرام ناقص است (توکن ربات یا شناسه چت وارد نشده است).',
        ],
      };
    }

    const todayJalali = getTehranJalaliDateTime().dateOnly;
    const allCheques = collectActiveChequesForReminder(dbData, todayJalali);
    const upcomingCheques = allCheques.filter((c) => c.daysRemaining >= 0 && c.daysRemaining <= 7);

    const receivableDueCount = upcomingCheques.filter((c) => c.direction === 'receivable').length;
    const payableDueCount = upcomingCheques.filter((c) => c.direction === 'payable').length;

    const sentCheques: Array<{
      direction: 'receivable' | 'payable';
      chequeNumber: string;
      dueDate: string;
      counterparty: string;
    }> = [];
    const sentUpdates: Array<{
      kind: 'invoice' | 'purchase' | 'transaction';
      recordId?: string;
      invoiceNumber?: string;
      chequeNumber: string;
      dueDate: string;
      sentAt: string;
    }> = [];
    const errors: string[] = [];

    const store = serverSettings.storeName || 'سامانه حسابداری و انبارداری';
    const currency = serverSettings.currency || 'تومان';

    for (const item of upcomingCheques) {
      const alreadySentForDate = normalizeJalaliDateServer(item.record?.chequeReminderSentForDate);
      if (!isManualForce && alreadySentForDate === item.dueDate) {
        continue;
      }

      const isPayable = item.direction === 'payable';
      const directionBadge = isPayable ? '📤 چک پرداختی (تعهد مالی)' : '📥 چک دریافتی (وصولی)';
      const headerLine = isPayable
        ? `🔴 <b>یادآوری سررسید چک پرداختی</b>`
        : `🟢 <b>یادآوری سررسید چک دریافتی</b>`;

      const countdownLabel =
        item.daysRemaining === 0
          ? 'موعد سررسید امروز است!'
          : item.daysRemaining === 7
          ? 'دقیقاً ۷ روز (یک هفته) تا سررسید'
          : `${toPersianDigitsServer(item.daysRemaining)} روز مانده تا سررسید`;

      const actionHint = isPayable
        ? 'لطفاً جهت تامین موجودی حساب بانکی و جلوگیری از برگشت چک اقدام فرمایید.'
        : 'لطفاً جهت یادآوری به صادرکننده و پیگیری وصول چک در موعد مقرر اقدام فرمایید.';

      const messageLines = [
        headerLine,
        `━━━━━━━━━━━━━━━━━━━━`,
        `🏷️ <b>نوع چک:</b> ${directionBadge}`,
        `⏳ <b>وضعیت موعد:</b> <b>${countdownLabel}</b>`,
        `📅 <b>تاریخ سررسید:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(item.dueDate))}</code>`,
        item.chequeNumber
          ? `🧾 <b>شماره چک / صیاد:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(item.chequeNumber))}</code>`
          : '',
        `💰 <b>مبلغ چک:</b> <b>${toPersianDigitsServer(formatPriceServer(item.amount))} ${escapeTelegramHtml(currency)}</b>`,
        `👤 <b>${isPayable ? 'در وجه / تامین‌کننده' : 'صادرکننده / مشتری'}:</b> <b>${escapeTelegramHtml(item.counterpartyName)}</b>`,
        item.counterpartyPhone
          ? `📞 <b>تلفن:</b> <code>${escapeTelegramHtml(toPersianDigitsServer(item.counterpartyPhone))}</code>`
          : '',
        item.accountHolder
          ? `🏦 <b>بانک / صاحب حساب:</b> ${escapeTelegramHtml(item.accountHolder)}`
          : '',
        `📄 <b>مستند ثبت:</b> ${escapeTelegramHtml(item.sourceLabel)}`,
        item.registrarName ? `👨‍💼 <b>ثبت‌کننده:</b> <b>${escapeTelegramHtml(item.registrarName)}</b>` : '',
        item.notes ? `📝 <b>توضیحات:</b> <i>${escapeTelegramHtml(item.notes)}</i>` : '',
        `━━━━━━━━━━━━━━━━━━━━`,
        `🔔 <b>توصیه:</b> ${actionHint}`,
        store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
      ].filter(Boolean);

      try {
        const { ok, data } = await callTelegramApi('sendMessage', {
          token: botToken,
          body: {
            chat_id: targetChatId,
            text: messageLines.join('\n'),
            parse_mode: 'HTML',
          },
        });

        if (ok && data.ok) {
          sentUpdates.push({
            kind: item.kind,
            recordId: item.record?.id,
            invoiceNumber: item.record?.invoiceNumber,
            chequeNumber: item.chequeNumber,
            dueDate: item.dueDate,
            sentAt: new Date().toISOString(),
          });

          sentCheques.push({
            direction: item.direction,
            chequeNumber: item.chequeNumber || 'بدون شماره',
            dueDate: item.dueDate,
            counterparty: item.counterpartyName,
          });
          console.log(
            `[Cheque Reminder] Sent 7-day alert for ${item.direction} cheque (${item.chequeNumber || item.sourceLabel}, due ${item.dueDate}) to Telegram.`
          );
        } else {
          errors.push(
            `چک ${item.chequeNumber || item.counterpartyName}: ${data.description || 'خطا در ارسال به تلگرام'}`
          );
        }
      } catch (err: any) {
        errors.push(
          `چک ${item.chequeNumber || item.counterpartyName}: ${err?.message || 'خطا در ارتباط با تلگرام'}`
        );
      }
    }

    if (sentUpdates.length > 0) {
      await enqueueDbWrite(async () => {
        const { data: latestDb } = await getLatestConvergedDatabase(true);
        const nextDb = {
          ...latestDb,
          invoices: Array.isArray(latestDb?.invoices) ? [...latestDb.invoices] : [],
          purchaseInvoices: Array.isArray(latestDb?.purchaseInvoices) ? [...latestDb.purchaseInvoices] : [],
          customerTransactions: Array.isArray(latestDb?.customerTransactions) ? [...latestDb.customerTransactions] : [],
        };

        for (const upd of sentUpdates) {
          const collectionKey =
            upd.kind === 'invoice'
              ? 'invoices'
              : upd.kind === 'purchase'
              ? 'purchaseInvoices'
              : 'customerTransactions';
          const list = nextDb[collectionKey] as any[];
          const idx = list.findIndex((rec: any) => {
            if (!rec || rec.isDeleted || rec.deleted === true) return false;
            if (upd.recordId) return rec.id === upd.recordId;
            if (upd.kind === 'transaction') {
              return (
                normalizeJalaliDateServer(rec.chequeDueDate) === upd.dueDate &&
                String(rec.trackingNumber || rec.chequeNumber || '').trim() === upd.chequeNumber
              );
            }
            return (
              rec.invoiceNumber === upd.invoiceNumber &&
              normalizeJalaliDateServer(rec.chequeDueDate) === upd.dueDate
            );
          });

          if (idx >= 0) {
            list[idx] = {
              ...list[idx],
              chequeReminderSentAt: upd.sentAt,
              chequeReminderSentForDate: upd.dueDate,
            };
          }
        }

        appendLogToDbObject(nextDb, undefined, {
          actionType: 'cheque_telegram_reminder_sent',
          actionTitle: 'ارسال خودکار یادآوری سررسید چک به تلگرام',
          details: `یادآوری یک هفته قبل برای ${toPersianDigitsServer(sentCheques.length)} فقره چک (${sentCheques
            .map((c) => `${c.direction === 'payable' ? 'پرداختی' : 'دریافتی'} ${c.counterparty} - سررسید ${c.dueDate}`)
            .join('، ')}) به تلگرام ارسال شد.`,
          category: 'system',
          severity: 'info',
          entityType: 'cheque',
          entityLabel: `${toPersianDigitsServer(sentCheques.length)} چک`,
          metadata: {
            sentCount: sentCheques.length,
            receivableDueCount,
            payableDueCount,
          },
        });

        nextDb.updatedAt = new Date().toISOString();
        await writeDatabaseAsync(nextDb, true, true);
        if (getPostgresStatus().connected) {
          try {
            await saveStateToPostgres(nextDb);
          } catch (pgErr: any) {
            console.warn('[Postgres Cheque Reminder Sync Notice]:', pgErr?.message);
          }
        }
      });
    }

    return {
      checkedCount: allCheques.length,
      upcomingCount: upcomingCheques.length,
      receivableDueCount,
      payableDueCount,
      sentCount: sentCheques.length,
      sentCheques,
      errors,
    };
  } catch (err: any) {
    console.error('[Cheque Reminder] Error running check:', err);
    return {
      checkedCount: 0,
      upcomingCount: 0,
      receivableDueCount: 0,
      payableDueCount: 0,
      sentCount: 0,
      sentCheques: [],
      errors: [err?.message || 'خطای سرور در بررسی سررسید چک‌ها'],
    };
  } finally {
    isChequeReminderCheckRunning = false;
  }
}

export function startTelegramReminderSchedulers(): () => void {
  // Run background proforma reminder check periodically (every 30 mins) & 10 seconds after startup
  const proformaStartupTimer = setTimeout(() => {
    checkAndSendServerProformaReminders().catch((e) => console.warn('[Proforma Reminder] Initial check error:', e));
  }, 10000);
  proformaStartupTimer.unref();
  const proformaInterval = setInterval(() => {
    checkAndSendServerProformaReminders().catch((e) => console.warn('[Proforma Reminder] Interval check error:', e));
  }, 30 * 60 * 1000);
  proformaInterval.unref();

  // Run background customer follow-up reminder check periodically (every 15 mins) & 12 seconds after startup
  const followUpStartupTimer = setTimeout(() => {
    checkAndSendCustomerFollowUpReminders().catch((e) => console.warn('[Follow-Up Reminder] Initial check error:', e));
  }, 12000);
  followUpStartupTimer.unref();
  const followUpInterval = setInterval(() => {
    checkAndSendCustomerFollowUpReminders().catch((e) => console.warn('[Follow-Up Reminder] Interval check error:', e));
  }, 15 * 60 * 1000);
  followUpInterval.unref();

  // Run background 7-day cheque reminder check periodically (every 30 mins) & 15 seconds after startup
  const chequeStartupTimer = setTimeout(() => {
    checkAndSendServerChequeReminders().catch((e) => console.warn('[Cheque Reminder] Initial check error:', e));
  }, 15000);
  chequeStartupTimer.unref();
  const chequeInterval = setInterval(() => {
    checkAndSendServerChequeReminders().catch((e) => console.warn('[Cheque Reminder] Interval check error:', e));
  }, 30 * 60 * 1000);
  chequeInterval.unref();

  return () => {
    clearTimeout(proformaStartupTimer);
    clearInterval(proformaInterval);
    clearTimeout(followUpStartupTimer);
    clearInterval(followUpInterval);
    if (chequeReminderDebounceTimer) {
      clearTimeout(chequeReminderDebounceTimer);
      chequeReminderDebounceTimer = null;
    }
    clearTimeout(chequeStartupTimer);
    clearInterval(chequeInterval);
  };
}
