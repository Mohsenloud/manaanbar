import express from 'express';
import fs from 'fs';
import path from 'path';
import { escapeTelegramHtml } from '../config';
import {
  exportLiveDatabaseDump,
  generatePostgresSqlDump,
  loadStateFromPostgres,
} from '../db';
import {
  computeBackupStats,
  computeChecksum,
  getLatestConvergedDatabase,
  readDatabase,
  resolveSafeBackupPath,
} from '../persistence';
import {
  AuthenticatedRequest,
  ensureUsersPasswordsHashed,
  isAdminUser,
  isReadOnlyRoleUser,
} from '../security';
import {
  callTelegramApi,
  canUserSendTelegram,
  checkAndSendCustomerFollowUpReminders,
  checkAndSendServerChequeReminders,
  checkAndSendServerProformaReminders,
  collectActiveChequesForReminder,
  resolveAuthorizedTelegramChatIdServer,
} from '../services/telegramService';
import {
  calculateInvoiceDaysAgeServer,
  formatTelegramErrorMessage,
  getTehranJalaliDateTime,
  sanitizeTelegramBotToken,
  toPersianDigitsServer,
} from '../utils/netAndDates';

export function registerTelegramRoutes(
  app: express.Express,
  deps: { requireAdmin: express.RequestHandler }
): void {
  const { requireAdmin } = deps;

  // 12.1 Test Bot Connection (getMe)
  app.post('/api/telegram/test-connection', requireAdmin, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = (dbData?.settings || {}) as Record<string, any>;
      const rawBotToken = req.body?.botToken || serverSettings.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '';
      const botToken = sanitizeTelegramBotToken(rawBotToken);
      if (!botToken) {
        return res.status(400).json({ success: false, error: 'توکن ربات تلگرام وارد نشده است.' });
      }

      const apiUrl = req.body?.apiUrl ?? serverSettings.telegramApiUrl;
      const proxyUrl = req.body?.proxyUrl ?? serverSettings.telegramProxyUrl;

      const { ok, status, data } = await callTelegramApi('getMe', {
        token: botToken,
        apiUrl,
        proxyUrl,
      });

      if (!ok || !data.ok) {
        let desc = data.description || '';
        if (status === 401 || desc.toLowerCase().includes('unauthorized')) {
          desc = 'توکن ربات نامعتبر است (کد ۴۰۱). لطفاً توکن دریافتی از @BotFather را مجدداً بررسی فرمایید.';
        } else if (status === 404 || desc.toLowerCase().includes('not found')) {
          desc = 'آدرس یا ربات در تلگرام یافت نشد (کد ۴۰۴). لطفاً توکن را به شکل صحیح بدون کلمات اضافه وارد فرمایید.';
        }
        return res.status(400).json({
          success: false,
          error: desc || 'توکن ربات نامعتبر است. لطفاً توکن دریافتی از BotFather را بررسی نمایید.',
        });
      }

      return res.json({
        success: true,
        bot: data.result,
        message: `اتصال به ربات «${data.result.first_name}» (@${data.result.username}) با موفقیت برقرار شد.`,
      });
    } catch (err: any) {
      console.error('[Telegram API] test-connection error:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'خطا در ارتباط با سرور تلگرام',
      });
    }
  });

  // 12.2 Test Message to Chat/Channel/Group (sendMessage)
  app.post('/api/telegram/test-message', requireAdmin, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = (dbData?.settings || {}) as Record<string, any>;
      const rawBotToken = req.body?.botToken || serverSettings.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN || '';
      const botToken = sanitizeTelegramBotToken(rawBotToken);
      const chatId = (req.body?.chatId || serverSettings.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
      const customText = req.body?.text;
      const apiUrl = req.body?.apiUrl ?? serverSettings.telegramApiUrl;
      const proxyUrl = req.body?.proxyUrl ?? serverSettings.telegramProxyUrl;

      if (!botToken) {
        return res.status(400).json({ success: false, error: 'توکن ربات وارد نشده است.' });
      }
      if (!chatId) {
        return res.status(400).json({ success: false, error: 'شناسه چت / گروه / کانال مقصد وارد نشده است.' });
      }

      const text = customText || [
        '🔔 <b>پیام تستی اتصال سامانه حسابداری به تلگرام</b>',
        '',
        '✅ اتصال به این چت با موفقیت تایید شد.',
        '📄 قابلیت ارسال مستقیم فایل‌های PDF فاکتور و حواله خروج انبار فعال است.',
        '',
        `🕒 زمان تست: ${new Date().toLocaleTimeString('fa-IR')}`,
      ].join('\n');

      const { ok, data } = await callTelegramApi('sendMessage', {
        token: botToken,
        apiUrl,
        proxyUrl,
        body: {
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
        },
      });

      if (!ok || !data.ok) {
        return res.status(400).json({
          success: false,
          error: data.description || 'ارسال پیام با خطا مواجه شد. اطمینان حاصل فرمایید ربات در چت/کانال عضو و ادمین باشد یا دکمه Start را زده باشید.',
        });
      }

      return res.json({
        success: true,
        message: 'پیام آزمایشی با موفقیت به تلگرام ارسال گردید.',
        result: data.result,
      });
    } catch (err: any) {
      console.error('[Telegram API] test-message error:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'خطا در ارسال پیام به تلگرام',
      });
    }
  });

  // 12.2.1 Send Text Report / Message to Chat/Channel/Group (Direct & Unfiltered)
  app.post('/api/telegram/send-message', async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!canUserSendTelegram(authUser)) {
        return res.status(403).json({ success: false, error: 'شما مجوز ارسال پیام یا گزارش به تلگرام را ندارید.' });
      }
      const callerIsAdmin = isAdminUser(authUser);
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};

      const botToken = sanitizeTelegramBotToken(
        (callerIsAdmin ? req.body?.botToken : '') ||
        serverSettings?.telegramBotToken ||
        process.env.TELEGRAM_BOT_TOKEN
      );

      const chatId = resolveAuthorizedTelegramChatIdServer(
        dbData,
        serverSettings,
        callerIsAdmin,
        req.body?.chatId
      );

      const text = String(req.body?.text || '').trim();
      const parseMode = req.body?.parse_mode === 'Markdown' ? 'Markdown' : 'HTML';
      const apiUrl = callerIsAdmin ? req.body?.apiUrl : serverSettings?.telegramApiUrl;
      const proxyUrl = callerIsAdmin ? req.body?.proxyUrl : serverSettings?.telegramProxyUrl;

      if (!botToken) {
        return res.status(400).json({ success: false, error: 'توکن ربات تلگرام مشخص نشده است.' });
      }
      if (!chatId) {
        return res.status(400).json({ success: false, error: 'شناسه چت یا کانال مقصد مشخص نشده است.' });
      }
      if (!text) {
        return res.status(400).json({ success: false, error: 'متن پیام خالی است.' });
      }
      if (text.length > 4096) {
        return res.status(400).json({ success: false, error: 'طول متن پیام بیش از حد مجاز تلگرام (۴۰۹۶ کاراکتر) است.' });
      }

      let { ok, data } = await callTelegramApi('sendMessage', {
        token: botToken,
        apiUrl,
        proxyUrl,
        body: {
          chat_id: chatId,
          text,
          parse_mode: parseMode,
        },
      });

      // Fallback: If Telegram rejected due to HTML entity syntax, retry without parse_mode
      if (!ok && data?.description && data.description.includes("can't parse entities")) {
        console.warn('[Telegram API] send-message HTML entity parse error, retrying without parse_mode...');
        const fallbackRes = await callTelegramApi('sendMessage', {
          token: botToken,
          apiUrl,
          proxyUrl,
          body: {
            chat_id: chatId,
            text: text.replace(/<[^>]+>/g, ''),
          },
        });
        ok = fallbackRes.ok;
        data = fallbackRes.data;
      }

      if (!ok || !data.ok) {
        return res.status(400).json({
          success: false,
          error: data.description || 'ارسال پیام متنی به تلگرام ناموفق بود.',
        });
      }

      return res.json({
        success: true,
        message: 'گزارش متنی با موفقیت به تلگرام ارسال گردید.',
        result: data.result,
      });
    } catch (err: any) {
      console.error('[Telegram API] send-message error:', err);
      return res.status(500).json({
        success: false,
        error: err?.message || 'خطا در ارسال پیام متنی به تلگرام',
      });
    }
  });

  // Check proforma reminders endpoint
  app.post('/api/telegram/check-proforma-reminders', requireAdmin, async (req, res) => {
    try {
      const customBotToken = req.body?.botToken;
      const customChatId = req.body?.chatId;
      const result = await checkAndSendServerProformaReminders({
        botToken: customBotToken,
        chatId: customChatId,
      });
      if (result.errors.length > 0 && result.sentCount === 0) {
        return res.json({
          success: false,
          result,
          error: result.errors.join(' | '),
        });
      }
      return res.json({
        success: true,
        result,
        message: result.sentCount > 0
          ? `پیام هشدار برای ${toPersianDigitsServer(result.sentCount)} پیش‌فاکتور نیازمند پیگیری با موفقیت به تلگرام ارسال شد.`
          : result.dueCount > 0
          ? `تمام پیش‌فاکتورهای نیازمند پیگیری قبلاً هشدار تلگرام دریافت کرده‌اند.`
          : `بررسی انجام شد (${toPersianDigitsServer(result.checkedCount)} پیش‌فاکتور فعال): هیچ پیش‌فاکتوری با بیش از ۷ روز تاخیر یافت نشد.`,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
    }
  });

  // Proforma reminders status endpoint
  app.get('/api/telegram/proforma-reminders-status', requireAdmin, async (_req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const invoices = Array.isArray(dbData?.invoices) ? dbData.invoices : [];
      const activeProformas = invoices.filter(
        (inv: any) =>
          (inv.isProforma === true || inv.isProforma === 'true') &&
          !inv.convertedAt &&
          !inv.isDeleted &&
          inv.deleted !== true
      );

      const dueList = activeProformas
        .map((inv: any) => ({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          customerName: inv.customerName,
          customerPhone: inv.customerPhone,
          date: inv.date,
          finalTotal: inv.finalTotal,
          daysPassed: calculateInvoiceDaysAgeServer(inv),
          reminderSentAt: inv.proformaReminderSentAt,
        }))
        .filter((item: any) => item.daysPassed >= 7);

      return res.json({
        success: true,
        totalActiveProformas: activeProformas.length,
        dueCount: dueList.length,
        dueList,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
    }
  });

  app.post('/api/telegram/check-followup-reminders', async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser;
      const callerIsAdmin = isAdminUser(authUser);
      if (isReadOnlyRoleUser(authUser) || authUser?.role === 'warehouse' || (!callerIsAdmin && !authUser?.permissions?.canManageCustomers)) {
        return res.status(403).json({
          success: false,
          error: 'فقط مدیر سیستم یا مسئول بخش مشتریان مجاز به ارسال یادآور پیگیری مشتری است.',
        });
      }
      const result = await checkAndSendCustomerFollowUpReminders({
        botToken: callerIsAdmin ? req.body?.botToken : undefined,
        chatId: callerIsAdmin ? req.body?.chatId : undefined,
        customerId: req.body?.customerId,
        noteId: req.body?.noteId,
        forceSend: Boolean(req.body?.forceSend),
      });

      if (result.errors.length > 0 && result.sentCount === 0) {
        return res.json({
          success: false,
          result,
          error: result.errors.join(' | '),
        });
      }

      return res.json({
        success: true,
        result,
        message:
          result.sentCount > 0
            ? `پیام یادآوری تماس برای ${toPersianDigitsServer(result.sentCount)} مشتری (${result.sentCustomerNames.join('، ')}) با موفقیت به تلگرام ارسال شد.`
            : result.dueCount > 0
            ? 'پیام یادآوری تماس برای موعدهای امروز قبلاً به تلگرام ارسال شده است.'
            : 'هیچ یادآور تماسی که موعد آن فرا رسیده باشد یافت نشد.',
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
    }
  });

  app.post('/api/telegram/check-cheque-reminders', requireAdmin, async (req, res) => {
    try {
      const result = await checkAndSendServerChequeReminders({
        botToken: req.body?.botToken,
        chatId: req.body?.chatId,
        forceSend: Boolean(req.body?.forceSend),
      });

      if (result.errors.length > 0 && result.sentCount === 0) {
        return res.json({
          success: false,
          result,
          error: result.errors.join(' | '),
        });
      }

      return res.json({
        success: true,
        result,
        message:
          result.sentCount > 0
            ? `یادآوری یک هفته قبل برای ${toPersianDigitsServer(result.sentCount)} فقره چک (دریافتی و پرداختی) با موفقیت به تلگرام ارسال شد.`
            : result.upcomingCount > 0
            ? `تمام ${toPersianDigitsServer(result.upcomingCount)} چک در بازه ۷ روز آینده قبلاً یادآوری تلگرام دریافت کرده‌اند.`
            : `بررسی انجام شد (${toPersianDigitsServer(result.checkedCount)} چک ثبت‌شده): هیچ چکی با سررسید در ۷ روز آینده یافت نشد.`,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
    }
  });

  app.get('/api/telegram/cheque-reminders-status', requireAdmin, (_req, res) => {
    try {
      const dbData = readDatabase();
      const todayJalali = getTehranJalaliDateTime().dateOnly;
      const allCheques = collectActiveChequesForReminder(dbData, todayJalali);
      const upcomingList = allCheques
        .filter((c) => c.daysRemaining >= 0 && c.daysRemaining <= 7)
        .map((c) => ({
          kind: c.kind,
          direction: c.direction,
          chequeNumber: c.chequeNumber,
          dueDate: c.dueDate,
          daysRemaining: c.daysRemaining,
          amount: c.amount,
          counterpartyName: c.counterpartyName,
          sourceLabel: c.sourceLabel,
          reminderSentAt: c.record?.chequeReminderSentAt || null,
          reminderSentForDate: c.record?.chequeReminderSentForDate || null,
        }));

      return res.json({
        success: true,
        todayJalali,
        totalActiveCheques: allCheques.length,
        upcomingCount: upcomingList.length,
        upcomingList,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطای سرور' });
    }
  });

  // 12.3 Send PDF Document to Chat/Channel/Group (sendDocument)
  app.post('/api/telegram/send-pdf', async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!canUserSendTelegram(authUser)) {
        return res.status(403).json({ success: false, error: 'شما مجوز ارسال فایل PDF به تلگرام را ندارید.' });
      }
      const callerIsAdmin = isAdminUser(authUser);
      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};

      const botToken = sanitizeTelegramBotToken(
        (callerIsAdmin ? req.body?.botToken : '') ||
        serverSettings?.telegramBotToken ||
        process.env.TELEGRAM_BOT_TOKEN
      );

      const chatId = resolveAuthorizedTelegramChatIdServer(
        dbData,
        serverSettings,
        callerIsAdmin,
        req.body?.chatId
      );

      const { pdfBase64, filename, caption } = req.body;
      const apiUrl = callerIsAdmin ? req.body?.apiUrl : serverSettings?.telegramApiUrl;
      const proxyUrl = callerIsAdmin ? req.body?.proxyUrl : serverSettings?.telegramProxyUrl;

      if (!botToken) {
        return res.status(400).json({ success: false, error: 'توکن ربات تلگرام در تنظیمات ثبت نشده است.' });
      }
      if (!chatId) {
        return res.status(400).json({ success: false, error: 'شناسه چت یا کانال مقصد مشخص نشده است.' });
      }
      if (!pdfBase64) {
        return res.status(400).json({ success: false, error: 'محتوای فایل PDF یافت نشد.' });
      }
      const rawCaption = typeof caption === 'string' ? caption.trim() : '';
      if (rawCaption.length > 2048) {
        return res.status(400).json({ success: false, error: 'طول توضیحات همراه فایل PDF بیش از حد مجاز است.' });
      }
      const safeCaption = rawCaption.slice(0, 1024);

      const rawBaseName = path.basename(String(filename || 'invoice.pdf')).replace(/["\\/\r\n\x00-\x1f]/g, '_').trim();
      const cleanedName = (rawBaseName || 'invoice.pdf').slice(0, 120);
      const safeFilename = cleanedName.toLowerCase().endsWith('.pdf') ? cleanedName : `${cleanedName}.pdf`;
      const cleanBase64 = String(pdfBase64).replace(/^data:[^,]*;base64,/i, '').trim();
      const pdfBuffer = Buffer.from(cleanBase64, 'base64');
      if (pdfBuffer.length === 0) {
        return res.status(400).json({ success: false, error: 'محتوای فایل PDF معتبر نیست.' });
      }
      if (pdfBuffer.length > 25 * 1024 * 1024) {
        return res.status(413).json({ success: false, error: 'حجم فایل PDF بیش از حد مجاز (۲۵ مگابایت) است.' });
      }
      const fileBlob = new Blob([pdfBuffer], { type: 'application/pdf' });

      const formData = new FormData();
      formData.append('chat_id', chatId);
      formData.append('document', fileBlob, safeFilename);
      if (safeCaption) {
        formData.append('caption', safeCaption);
        formData.append('parse_mode', 'HTML');
      }

      let { ok, data } = await callTelegramApi('sendDocument', {
        token: botToken,
        apiUrl,
        proxyUrl,
        formData,
      });

      // Fallback: If Telegram rejected due to HTML parse entity syntax, retry without parse_mode
      if (!ok && data?.description && data.description.includes('can\'t parse entities')) {
        console.warn('[Telegram API] HTML entity parse error, retrying without parse_mode...');
        const fallbackFd = new FormData();
        fallbackFd.append('chat_id', chatId);
        fallbackFd.append('document', fileBlob, safeFilename);
        if (safeCaption) {
          fallbackFd.append('caption', safeCaption.replace(/<[^>]+>/g, '').slice(0, 1024));
        }
        const retryRes = await callTelegramApi('sendDocument', {
          token: botToken,
          apiUrl,
          proxyUrl,
          formData: fallbackFd,
        });
        ok = retryRes.ok;
        data = retryRes.data;
      }

      if (!ok || !data.ok) {
        console.error('[Telegram API] sendDocument failed:', data);
        return res.status(400).json({
          success: false,
          error: data.description || 'ارسال فایل PDF به تلگرام با خطا مواجه شد. لطفاً دسترسی ربات به این چت را بررسی فرمایید.',
        });
      }

      return res.json({
        success: true,
        message: `فایل PDF «${safeFilename}» با موفقیت به تلگرام ارسال شد.`,
        result: data.result,
      });
    } catch (err: any) {
      console.error('[Telegram API] send-pdf exception:', err);
      return res.status(500).json({
        success: false,
        error: 'خطای سرور در ارسال فایل به تلگرام: ' + (err?.message || ''),
      });
    }
  });

  // 12.3.5 Send Database Backup (SQL + restorable JSON envelope) to Chat/Channel/Group via Telegram
  app.post('/api/telegram/send-backup', requireAdmin, async (req, res) => {
    const MAX_TELEGRAM_DOC_BYTES = 49 * 1024 * 1024;
    try {
      const { data: dbData } = await getLatestConvergedDatabase(true);
      const serverSettings = dbData?.settings || {};

      const botToken = sanitizeTelegramBotToken(
        req.body?.botToken ||
        serverSettings?.telegramBotToken ||
        process.env.TELEGRAM_BOT_TOKEN ||
        ''
      );

      const chatId = String(
        req.body?.chatId ||
        serverSettings?.telegramChatId ||
        process.env.TELEGRAM_CHAT_ID ||
        ''
      ).trim();

      const apiUrl = serverSettings?.telegramApiUrl;
      const proxyUrl = serverSettings?.telegramProxyUrl;

      const rawRequestedFilename = req.body?.filename;
      const hasSpecificFilename = rawRequestedFilename !== undefined && rawRequestedFilename !== null && rawRequestedFilename !== '';
      let specificTarget: { safeFilename: string; filePath: string } | null = null;

      if (hasSpecificFilename) {
        specificTarget = resolveSafeBackupPath(rawRequestedFilename);
        if (!specificTarget) {
          return res.status(400).json({
            success: false,
            error: 'نام فایل پشتیبان نامعتبر است.',
          });
        }
      }

      if (!botToken) {
        return res.status(400).json({
          success: false,
          error: 'توکن ربات تلگرام در تنظیمات سیستم ثبت نشده است. لطفاً ابتدا در بخش «تنظیمات > تلگرام»، توکن ربات را وارد و ذخیره فرمایید.',
        });
      }
      if (!chatId) {
        return res.status(400).json({
          success: false,
          error: 'شناسه چت یا کانال تلگرام (Chat ID) در سیستم ثبت نشده است. لطفاً ابتدا در «تنظیمات > تلگرام»، چت‌آیدی را ثبت فرمایید.',
        });
      }

      // 1. Get authoritative raw database payload (unwrap envelope when reading from archive file)
      let rawDbPayload: any = null;
      let sourceLabel = 'نسخه پشتیبان زنده پایگاه‌داده';
      let sourceCreatedAt = new Date().toISOString();

      if (specificTarget) {
        if (!fs.existsSync(specificTarget.filePath)) {
          return res.status(404).json({
            success: false,
            error: 'فایل پشتیبان مورد نظر یافت نشد.',
          });
        }
        try {
          const raw = fs.readFileSync(specificTarget.filePath, 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            const isEnvelope = Boolean(parsed.backupVersion && parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data));
            rawDbPayload = isEnvelope ? parsed.data : parsed;
            if (isEnvelope && parsed.label) sourceLabel = String(parsed.label);
            if (isEnvelope && parsed.createdAt) sourceCreatedAt = String(parsed.createdAt);
          }
        } catch (e) {
          console.warn('[Telegram Backup] Failed reading archive file:', e);
          return res.status(500).json({
            success: false,
            error: 'خطا در خواندن فایل پشتیبان انتخاب‌شده.',
          });
        }
      }

      if (!rawDbPayload) {
        rawDbPayload = dbData || (await loadStateFromPostgres()) || readDatabase();
      }

      const exportData = { ...(rawDbPayload || {}) };
      if (Array.isArray(exportData.users)) {
        exportData.users = ensureUsersPasswordsHashed(exportData.users).users;
      }

      let sqlScript = '';
      if (!specificTarget) {
        try {
          const liveDump = await exportLiveDatabaseDump();
          if (liveDump?.sql) {
            sqlScript = liveDump.sql;
          }
        } catch (dumpErr: any) {
          console.warn('[Telegram Backup] Live database dump failed; falling back to SQL generator:', dumpErr?.message || dumpErr);
        }
      }
      if (!sqlScript) {
        try {
          sqlScript = generatePostgresSqlDump(exportData);
        } catch (sqlGenErr: any) {
          console.warn('[Telegram Backup] SQL dump generator failed:', sqlGenErr?.message || sqlGenErr);
        }
      }

      const tehranNow = getTehranJalaliDateTime();
      const jalaliDate = tehranNow.dateOnly;
      const jalaliStr = jalaliDate.replace(/\//g, '-');
      const jalaliTime = tehranNow.time.slice(0, 5);
      const timeStr = jalaliTime.replace(':', '-');

      const stats = computeBackupStats(exportData);
      const safeLabel = escapeTelegramHtml(sourceLabel);

      const sendDocumentWithRetry = async (blob: Blob, filename: string, captionHtml: string) => {
        const fd = new FormData();
        fd.append('chat_id', chatId);
        fd.append('document', blob, filename);
        fd.append('caption', captionHtml);
        fd.append('parse_mode', 'HTML');
        let resp = await callTelegramApi('sendDocument', {
          token: botToken,
          apiUrl,
          proxyUrl,
          formData: fd,
          timeoutMs: 60000,
        });
        if (!resp.ok && resp.data?.description && String(resp.data.description).includes("can't parse entities")) {
          const plainFd = new FormData();
          plainFd.append('chat_id', chatId);
          plainFd.append('document', blob, filename);
          plainFd.append('caption', captionHtml.replace(/<[^>]+>/g, ''));
          resp = await callTelegramApi('sendDocument', {
            token: botToken,
            apiUrl,
            proxyUrl,
            formData: plainFd,
            timeoutMs: 60000,
          });
        }
        return resp;
      };

      let sqlSent = false;
      let sqlError = '';
      let sqlResult: any = null;
      if (sqlScript) {
        const sqlFilename = `mana_db_backup_${jalaliStr}_${timeStr}.sql`;
        const sqlBuffer = Buffer.from(sqlScript, 'utf-8');
        if (sqlBuffer.length > MAX_TELEGRAM_DOC_BYTES) {
          sqlError = 'حجم فایل SQL بیشتر از سقف مجاز تلگرام (۵۰ مگابایت) است.';
        } else {
          const sqlBlob = new Blob([sqlBuffer], { type: 'application/sql' });
          const sqlSizeKb = Math.max(1, Math.round(sqlBuffer.length / 1024));
          const sqlCaption = [
            '🗄 <b>نسخه اسکریپت SQL پایگاه‌داده (PostgreSQL - mana_db)</b>',
            `🏷 <b>منبع:</b> ${safeLabel}`,
            `📅 <b>تاریخ:</b> ${escapeTelegramHtml(jalaliDate)} ساعت ${escapeTelegramHtml(jalaliTime)}`,
            `📊 <b>آمار:</b> ${stats.productsCount} کالا | ${stats.invoicesCount} فاکتور | ${stats.customersCount} طرف‌حساب | ${stats.usersCount} کاربر`,
            `💾 <b>حجم فایل:</b> ${sqlSizeKb} کیلوبایت (فرمت .sql)`,
          ].join('\n');

          try {
            const sqlResp = await sendDocumentWithRetry(sqlBlob, sqlFilename, sqlCaption);
            if (sqlResp.ok && sqlResp.data?.ok) {
              sqlSent = true;
              sqlResult = sqlResp.data.result;
            } else {
              sqlError = formatTelegramErrorMessage(sqlResp.status, sqlResp.data?.description);
              console.error('[Telegram API] send-backup SQL failed:', sqlResp.data);
            }
          } catch (err: any) {
            sqlError = err?.message || 'خطا در ارسال فایل SQL به تلگرام.';
            console.error('[Telegram API] send-backup SQL exception:', err);
          }
        }
      } else {
        sqlError = 'امکان تولید اسکریپت SQL وجود نداشت.';
      }

      // 2. Always attempt to send standard restorable JSON envelope (with hashed user passwords intact)
      let jsonSent = false;
      let jsonError = '';
      let jsonResult: any = null;
      const backupEnvelope = {
        backupVersion: 1,
        createdAt: sourceCreatedAt,
        trigger: 'manual',
        label: sourceLabel,
        checksum: computeChecksum(exportData),
        stats,
        data: exportData,
      };
      const jsonBuffer = Buffer.from(JSON.stringify(backupEnvelope, null, 2), 'utf-8');
      if (jsonBuffer.length > MAX_TELEGRAM_DOC_BYTES) {
        jsonError = 'حجم فایل JSON بیشتر از سقف مجاز تلگرام (۵۰ مگابایت) است.';
      } else {
        const jsonFilename = `mana_db_backup_${jalaliStr}_${timeStr}.json`;
        const jsonBlob = new Blob([jsonBuffer], { type: 'application/json' });
        const jsonSizeKb = Math.max(1, Math.round(jsonBuffer.length / 1024));
        const jsonCaption = [
          '📦 <b>نسخه کامل و قابل بازیابی سامانه (فرمت JSON)</b>',
          `🏷 <b>منبع:</b> ${safeLabel}`,
          `📅 <b>تاریخ:</b> ${escapeTelegramHtml(jalaliDate)} ساعت ${escapeTelegramHtml(jalaliTime)}`,
          `📊 <b>آمار:</b> ${stats.productsCount} کالا | ${stats.invoicesCount} فاکتور | ${stats.customersCount} طرف‌حساب | ${stats.usersCount} کاربر`,
          `💾 <b>حجم فایل:</b> ${jsonSizeKb} کیلوبایت (شامل اطلاعات کامل کاربران)`,
          '🔄 <i>مستقیماً از بخش «پشتیبان‌گیری > بارگذاری و بازیابی از فایل» قابل بازیابی روی سرور پشتیبان است.</i>',
        ].join('\n');

        try {
          const jsonResp = await sendDocumentWithRetry(jsonBlob, jsonFilename, jsonCaption);
          if (jsonResp.ok && jsonResp.data?.ok) {
            jsonSent = true;
            jsonResult = jsonResp.data.result;
          } else {
            jsonError = formatTelegramErrorMessage(jsonResp.status, jsonResp.data?.description);
            console.error('[Telegram API] send-backup JSON failed:', jsonResp.data);
          }
        } catch (err: any) {
          jsonError = err?.message || 'خطا در ارسال فایل JSON به تلگرام.';
          console.error('[Telegram API] send-backup JSON exception:', err);
        }
      }

      if (!sqlSent && !jsonSent) {
        return res.status(400).json({
          success: false,
          error: jsonError || sqlError || 'ارسال فایل پشتیبان به تلگرام با خطا مواجه شد.',
          sqlError,
          jsonError,
        });
      }

      const message =
        sqlSent && jsonSent
          ? 'نسخه‌های پشتیبان پایگاه‌داده (هر دو فایل SQL و JSON قابل بازیابی) با موفقیت به تلگرام ارسال شدند.'
          : jsonSent
            ? `فایل پشتیبان JSON با موفقیت به تلگرام ارسال شد (ارسال SQL انجام نشد: ${sqlError}).`
            : `فایل پشتیبان SQL با موفقیت به تلگرام ارسال شد (ارسال JSON انجام نشد: ${jsonError}).`;

      return res.json({
        success: true,
        message,
        sqlSent,
        jsonSent,
        sqlError: sqlSent ? undefined : sqlError,
        jsonError: jsonSent ? undefined : jsonError,
        result: sqlResult || jsonResult,
        jsonResult,
      });
    } catch (err: any) {
      console.error('[Telegram API] send-backup exception:', err);
      return res.status(500).json({
        success: false,
        error: 'خطای سرور در ارسال نسخه پشتیبان به تلگرام: ' + (err?.message || ''),
      });
    }
  });
}
