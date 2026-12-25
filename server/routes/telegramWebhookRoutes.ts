import crypto from 'crypto';
import express from 'express';
import { escapeTelegramHtml } from '../config';
import { getPostgresStatus, saveStateToPostgres } from '../db';
import {
  enqueueDbWrite,
  getLatestConvergedDatabase,
  writeDatabaseAsync,
} from '../persistence';
import {
  AuthenticatedRequest,
  isAdminUser,
  telegramWebhookLimiter,
} from '../security';
import {
  MAX_INVOICE_MEDIA_BYTES,
  MAX_VOICE_AUDIO_BYTES,
  formatAiErrorPersian,
  isDuplicateTelegramVoiceUpdate,
  parseAllowedChatIds,
  processInvoicePhotoWithAI,
  processVoiceWithAI,
  recordAiVoiceLog,
} from '../services/aiVoiceService';
import { callTelegramApi } from '../services/telegramService';
import {
  assertSafeOutboundUrlResolved,
  downloadBufferWithHttpsFallback,
  getTelegramDispatcher,
  getTehranJalaliDateTime,
  sanitizeTelegramBotToken,
  toPersianDigitsServer,
} from '../utils/netAndDates';

// Helper to update a Telegram status message in-place (falls back to sendMessage if edit fails)
async function updateOrSendTelegramReply(
  botToken: string,
  chatId: number | string,
  replyToMessageId: number | undefined,
  statusMessageId: number | undefined,
  htmlText: string
): Promise<{ ok: boolean; messageId?: number }> {
  if (statusMessageId) {
    const edited = await callTelegramApi('editMessageText', {
      token: botToken,
      body: {
        chat_id: chatId,
        message_id: statusMessageId,
        text: htmlText,
        parse_mode: 'HTML',
      },
    });
    if (edited.ok) {
      return {
        ok: true,
        messageId: Number(edited?.data?.result?.message_id || statusMessageId) || statusMessageId,
      };
    }
  }
  const sent = await callTelegramApi('sendMessage', {
    token: botToken,
    body: {
      chat_id: chatId,
      ...(replyToMessageId ? { reply_to_message_id: replyToMessageId } : {}),
      text: htmlText,
      parse_mode: 'HTML',
    },
  });
  return {
    ok: Boolean(sent?.ok),
    messageId: Number(sent?.data?.result?.message_id || 0) || undefined,
  };
}

async function recordPendingTelegramMessagesOnReceipt(
  receiptId: string,
  pendingMessages: Array<{ chatId: string; messageId: number; isForwardedChannel?: boolean }>
) {
  if (!receiptId || pendingMessages.length === 0) return;
  try {
    await enqueueDbWrite(async () => {
      const { data: currentDb } = await getLatestConvergedDatabase(true);
      const list = Array.isArray(currentDb.inboundReceipts) ? currentDb.inboundReceipts : [];
      const idx = list.findIndex((r: any) => r && r.id === receiptId);
      if (idx < 0) return;
      const existing = list[idx];
      if (existing.telegramPendingMessagesCleared || existing.status !== 'pending_verification') return;
      list[idx] = {
        ...existing,
        telegramPendingMessages: pendingMessages,
      };
      currentDb.inboundReceipts = list;
      currentDb.updatedAt = new Date().toISOString();
      await writeDatabaseAsync(currentDb, true, true);
      if (getPostgresStatus().connected) {
        await saveStateToPostgres(currentDb);
      }
    });
  } catch (err: any) {
    console.warn('[Telegram Webhook] Failed to record pending Telegram message IDs:', err?.message || err);
  }
}

function buildInboundReceiptConfirmTelegramHtml(receipt: any, settings: any): string {
  const storeName = String(settings?.storeName || 'سامانه بازرگانی و انبارداری');
  const hasDiscrepancy = receipt?.status === 'has_discrepancy' || Number(receipt?.totalDiscrepancy || 0) !== 0;
  const items = Array.isArray(receipt?.items) ? receipt.items : [];
  const itemsLines: string[] = [];
  if (items.length > 0) {
    itemsLines.push(`📦 <b>اقلام تاییدشده (${toPersianDigitsServer(items.length)} ردیف):</b>`);
    items.slice(0, 12).forEach((item: any, idx: number) => {
      const unit = item?.unit ? ` ${escapeTelegramHtml(String(item.unit))}` : '';
      const disc = Number(item?.discrepancy || 0);
      const diffNote = disc !== 0 ? ` (${disc > 0 ? '+' : ''}${toPersianDigitsServer(disc)} مغایرت)` : '';
      itemsLines.push(
        `  ▫️ ${toPersianDigitsServer(idx + 1)}. <b>${escapeTelegramHtml(String(item?.productName || '-'))}</b>: ${toPersianDigitsServer(Number(item?.receivedQuantity || 0))}${unit}${diffNote}`
      );
    });
    if (items.length > 12) {
      itemsLines.push(`  ▫️ <i>... و ${toPersianDigitsServer(items.length - 12)} قلم دیگر</i>`);
    }
  }

  return [
    `✅ <b>تایید ورود کالا به انبار</b>`,
    `▫️ شماره حواله: <code>#${escapeTelegramHtml(toPersianDigitsServer(receipt?.receiptNumber || '-'))}</code>`,
    receipt?.supplierName ? `▫️ تامین‌کننده: <b>${escapeTelegramHtml(String(receipt.supplierName))}</b>` : '',
    receipt?.purchaseInvoiceNumber
      ? `▫️ مرجع: <code>${escapeTelegramHtml(toPersianDigitsServer(receipt.purchaseInvoiceNumber))}</code>`
      : '',
    `▫️ وضعیت: ${hasDiscrepancy ? `⚠️ تایید با مغایرت (${toPersianDigitsServer(Math.abs(Number(receipt?.totalDiscrepancy || 0)))} واحد)` : '✅ تایید کامل و ثبت در کاردکس انبار'}`,
    `▫️ تعداد تحویل‌شده: <b>${toPersianDigitsServer(Number(receipt?.totalReceivedQuantity || 0))} از ${toPersianDigitsServer(Number(receipt?.totalExpectedQuantity || 0))} واحد</b>`,
    ...itemsLines,
    receipt?.verifiedBy ? `▫️ انباردار تاییدکننده: <b>${escapeTelegramHtml(String(receipt.verifiedBy))}</b>` : '',
    receipt?.verifiedDate ? `▫️ زمان تایید: ${escapeTelegramHtml(toPersianDigitsServer(receipt.verifiedDate))}` : '',
    receipt?.warehouseNotes ? `▫️ یادداشت انباردار: <i>«${escapeTelegramHtml(String(receipt.warehouseNotes))}»</i>` : '',
    storeName ? `🏪 <i>${escapeTelegramHtml(storeName)}</i>` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function registerTelegramWebhookRoutes(
  app: express.Express,
  deps: { requireAdmin: express.RequestHandler }
): void {
  const { requireAdmin } = deps;

  // 12.4.2b Delete pending Telegram message(s) and send confirmation when an inbound receipt is approved
  app.post('/api/telegram/complete-inbound-notification', async (req, res) => {
    try {
      const authUser = (req as AuthenticatedRequest).authUser;
      const isAllowed =
        Boolean(authUser) &&
        (isAdminUser(authUser) ||
          authUser?.role === 'warehouse' ||
          Boolean(authUser?.permissions?.canManageInventory));
      if (!isAllowed) {
        return res.status(403).json({
          success: false,
          error: 'شما مجوز ارسال تاییدیه ورود کالا به تلگرام را ندارید.',
        });
      }

      const receiptId = String(req.body?.receiptId || '').trim();
      if (!receiptId) {
        return res.status(400).json({ success: false, error: 'شناسه حواله ورود مشخص نشده است.' });
      }

      const { data: dbData } = await getLatestConvergedDatabase();
      const serverSettings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(
        serverSettings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN
      );
      const apiUrl = serverSettings?.telegramApiUrl;
      const proxyUrl = serverSettings?.telegramProxyUrl;

      if (!botToken) {
        return res.json({
          success: false,
          skipped: true,
          deletedCount: 0,
          sentChatIds: [],
          error: 'توکن ربات تلگرام تنظیم نشده است.',
        });
      }

      const list = Array.isArray(dbData?.inboundReceipts) ? dbData.inboundReceipts : [];
      const serverReceipt = list.find((r: any) => r && r.id === receiptId);

      // Authoritative check: receipt MUST exist on server (never fabricate/route unpersisted client snapshots)
      if (!serverReceipt) {
        return res.status(404).json({ success: false, error: 'حواله ورود در سرور یافت نشد.' });
      }

      const isTelegramOrigin =
        serverReceipt.source === 'telegram_photo' || serverReceipt.source === 'telegram_voice';
      // Routing metadata is strictly authoritative from serverReceipt (never from req.body.receiptSnapshot)
      const pendingListRaw = Array.isArray(serverReceipt.telegramPendingMessages)
        ? serverReceipt.telegramPendingMessages
        : [];

      if (!isTelegramOrigin && pendingListRaw.length === 0) {
        return res.json({
          success: true,
          skipped: true,
          deletedCount: 0,
          sentChatIds: [],
        });
      }

      // Collect messages to delete (avoid duplicate deleteMessage calls)
      const deletedKeys = new Set<string>();
      const targetChatIds = new Set<string>();
      let deletedCount = 0;
      const errors: string[] = [];

      for (const entry of pendingListRaw) {
        const cId = String(entry?.chatId || '').trim();
        const mId = Number(entry?.messageId || 0);
        if (!cId || !/^(?:-?\d+|@[a-zA-Z0-9_]{3,})$/.test(cId)) continue;
        targetChatIds.add(cId);
        if (mId > 0) {
          const key = `${cId}:${mId}`;
          if (deletedKeys.has(key)) continue;
          deletedKeys.add(key);
          try {
            const delRes = await callTelegramApi('deleteMessage', {
              token: botToken,
              apiUrl,
              proxyUrl,
              body: { chat_id: cId, message_id: mId },
            });
            if (delRes.ok) {
              deletedCount += 1;
            } else {
              console.warn('[Telegram] deleteMessage non-ok:', key, delRes?.data?.description);
            }
          } catch (delErr: any) {
            console.warn('[Telegram] deleteMessage error:', key, delErr?.message || delErr);
          }
        }
      }

      // Also include original sender chatId from authoritative serverReceipt
      const senderChatId = String(serverReceipt?.voiceSender?.chatId || '').trim();
      if (isTelegramOrigin && senderChatId && /^(?:-?\d+|@[a-zA-Z0-9_]{3,})$/.test(senderChatId)) {
        targetChatIds.add(senderChatId);
      }

      // If telegram auto-send confirm is enabled and default channel exists, ensure it's included too
      const defaultChannelChatId = String(
        serverSettings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || ''
      ).trim();
      const shouldIncludeDefaultChannel = Boolean(
        serverSettings?.telegramBotEnabled &&
          (serverSettings?.telegramAutoSendInboundReceiptConfirm ?? Boolean(serverSettings?.telegramAutoSendInboundReceipt)) &&
          defaultChannelChatId
      );
      if (shouldIncludeDefaultChannel && defaultChannelChatId) {
        targetChatIds.add(defaultChannelChatId);
      }

      // Build safe display snapshot preserving server identity/routing and sanitizing any immediate client verification summary
      const clientSnap = req.body?.receiptSnapshot && typeof req.body.receiptSnapshot === 'object' ? req.body.receiptSnapshot : null;
      const safeStatus =
        clientSnap?.status === 'confirmed' || clientSnap?.status === 'has_discrepancy'
          ? clientSnap.status
          : serverReceipt.status;
      const safeItems = Array.isArray(clientSnap?.items)
        ? clientSnap.items.slice(0, 100).map((it: any) => ({
            productName: String(it?.productName || '-').slice(0, 160),
            unit: it?.unit ? String(it.unit).slice(0, 30) : undefined,
            receivedQuantity: Math.max(0, Number(it?.receivedQuantity) || 0),
            discrepancy: Number.isFinite(Number(it?.discrepancy)) ? Number(it.discrepancy) : 0,
          }))
        : serverReceipt.items;
      const receiptForMessage = {
        ...serverReceipt,
        status: safeStatus,
        supplierName: clientSnap?.supplierName ? String(clientSnap.supplierName).slice(0, 160) : serverReceipt.supplierName,
        purchaseInvoiceNumber: clientSnap?.purchaseInvoiceNumber
          ? String(clientSnap.purchaseInvoiceNumber).slice(0, 80)
          : serverReceipt.purchaseInvoiceNumber,
        verifiedBy: clientSnap?.verifiedBy ? String(clientSnap.verifiedBy).slice(0, 120) : serverReceipt.verifiedBy,
        verifiedDate: clientSnap?.verifiedDate ? String(clientSnap.verifiedDate).slice(0, 60) : serverReceipt.verifiedDate,
        warehouseNotes: clientSnap?.warehouseNotes ? String(clientSnap.warehouseNotes).slice(0, 500) : serverReceipt.warehouseNotes,
        totalReceivedQuantity: Number.isFinite(Number(clientSnap?.totalReceivedQuantity))
          ? Math.max(0, Number(clientSnap.totalReceivedQuantity))
          : serverReceipt.totalReceivedQuantity,
        totalExpectedQuantity: Number.isFinite(Number(clientSnap?.totalExpectedQuantity))
          ? Math.max(0, Number(clientSnap.totalExpectedQuantity))
          : serverReceipt.totalExpectedQuantity,
        totalDiscrepancy: Number.isFinite(Number(clientSnap?.totalDiscrepancy))
          ? Number(clientSnap.totalDiscrepancy)
          : serverReceipt.totalDiscrepancy,
        items: safeItems,
      };

      // Always generate escaped confirmation HTML strictly on the server (never raw client HTML)
      const htmlMessage = buildInboundReceiptConfirmTelegramHtml(receiptForMessage, serverSettings).slice(0, 4096);

      const sentChatIds: string[] = [];
      for (const cId of targetChatIds) {
        try {
          let sendRes = await callTelegramApi('sendMessage', {
            token: botToken,
            apiUrl,
            proxyUrl,
            body: {
              chat_id: cId,
              text: htmlMessage,
              parse_mode: 'HTML',
            },
          });
          if (!sendRes.ok && sendRes?.data?.description?.includes("can't parse entities")) {
            sendRes = await callTelegramApi('sendMessage', {
              token: botToken,
              apiUrl,
              proxyUrl,
              body: {
                chat_id: cId,
                text: htmlMessage.replace(/<[^>]+>/g, ''),
              },
            });
          }
          if (sendRes.ok) {
            sentChatIds.push(cId);
          } else {
            errors.push(`${cId}: ${sendRes?.data?.description || 'خطا در ارسال پیام'}`);
          }
        } catch (sendErr: any) {
          errors.push(`${cId}: ${sendErr?.message || 'خطای شبکه'}`);
        }
      }

      // Clear pending message IDs atomically so subsequent edits don't try to re-delete
      if (serverReceipt) {
        await enqueueDbWrite(async () => {
          const { data: currentDb } = await getLatestConvergedDatabase(true);
          const curList = Array.isArray(currentDb.inboundReceipts) ? currentDb.inboundReceipts : [];
          const idx = curList.findIndex((r: any) => r && r.id === receiptId);
          if (idx >= 0) {
            curList[idx] = {
              ...curList[idx],
              telegramPendingMessages: [],
              telegramPendingMessagesCleared: true,
            };
            currentDb.inboundReceipts = curList;
            currentDb.updatedAt = new Date().toISOString();
            await writeDatabaseAsync(currentDb, true, true);
            if (getPostgresStatus().connected) {
              await saveStateToPostgres(currentDb);
            }
          }
        });
      }

      return res.json({
        success: sentChatIds.length > 0 || deletedCount > 0,
        deletedCount,
        sentChatIds,
        errors,
      });
    } catch (err: any) {
      console.error('[Telegram] complete-inbound-notification error:', err);
      return res.status(500).json({
        success: false,
        deletedCount: 0,
        sentChatIds: [],
        error: err?.message || 'خطا در بروزرسانی پیام تلگرام',
      });
    }
  });

  // 12.4.3 Telegram Webhook Handler (Voice, Audio & /in Text Inbound with Deduplication, Auth & Atomic DB Sync)
  app.post('/api/telegram/webhook', telegramWebhookLimiter, async (req, res) => {
    // Always acknowledge Telegram promptly so it never stalls or floods retries
    res.status(200).json({ ok: true });

    let activeBotToken = '';
    let activeChatId: number | string | undefined;
    let activeReplyMsgId: number | undefined;
    let statusMsgId: number | undefined;
    let senderLabel = 'کاربر تلگرام';
    const webhookStartedAt = Date.now();

    try {
      const update = req.body;
      if (!update || typeof update !== 'object') return;

      const message = update.message || update.edited_message;
      if (!message || !message.chat?.id) return;

      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};

      // 1. Strictly verify webhook secret token (constant-time comparison; reject empty secret)
      const expectedSecret = String(settings?.telegramWebhookSecret || '').trim();
      const receivedSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '').trim();
      const expectedSecretHash = crypto.createHash('sha256').update(expectedSecret).digest();
      const receivedSecretHash = crypto.createHash('sha256').update(receivedSecret).digest();
      if (!expectedSecret || !receivedSecret || !crypto.timingSafeEqual(expectedSecretHash, receivedSecretHash)) {
        console.warn('[Telegram Webhook] Rejected request: missing or invalid secret token.');
        return;
      }

      const botToken = sanitizeTelegramBotToken(settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
      if (!botToken || !settings.telegramBotEnabled) {
        return;
      }
      activeBotToken = botToken;

      const chatId = message.chat.id;
      activeChatId = chatId;
      activeReplyMsgId = message.message_id;

      const sender = message.from || {};
      senderLabel =
        [sender.first_name, sender.last_name].filter(Boolean).join(' ').trim() ||
        (sender.username ? `@${sender.username}` : `چت ${chatId}`);

      const rawText = String(message.text || '').trim();
      const captionHint = String(message.caption || '').trim();

      // 2. Utility commands (/start, /help, /myid)
      if (rawText.startsWith('/myid') || rawText === '/id') {
        await callTelegramApi('sendMessage', {
          token: botToken,
          body: {
            chat_id: chatId,
            reply_to_message_id: message.message_id,
            text: [
              '🆔 <b>شناسه چت (Chat ID) شما:</b>',
              `<code>${escapeTelegramHtml(String(chatId))}</code>`,
              '',
              'برای محدودسازی دسترسی ثبت ویس در پنل مدیریت، این عدد را در بخش «چت‌های مجاز» وارد کنید.',
            ].join('\n'),
            parse_mode: 'HTML',
          },
        });
        return;
      }

      if (rawText.startsWith('/start') || rawText.startsWith('/help')) {
        const welcomeText = [
          '👋 <b>دستیار هوشمند ورود کالا به انبار</b>',
          '',
          '📸 <b>ثبت با عکس فاکتور خرید (جدید):</b>',
          'عکس یا فایل PDF فاکتور خرید را مستقیم در همین گروه ارسال کنید تا اقلام به‌صورت خودکار استخراج و حواله ورود کالا ثبت شود.',
          '',
          '🎙️ <b>ثبت با پیام صوتی (Voice):</b>',
          'کافیست ویس ورود کالا را بفرستید؛ مثلاً:',
          '<i>«سلام، امروز ۲۰ پاکت سیمان تیپ ۲ و ۵ شاخه لوله پلیکا از آقای رضایی وارد کارگاه شد.»</i>',
          '',
          '✍️ <b>ثبت با پیام متنی:</b>',
          'کافیست کلمه <b>ورود</b> را در ابتدای پیام بنویسید (یا از <code>/in</code> استفاده کنید)؛ مثلاً:',
          '<code>ورود ۲۰ پاکت سیمان تیپ ۲ و ۵ عدد کلید مینیاتوری از آقای رضایی</code>',
          '',
          `🆔 شناسه چت شما: <code>${escapeTelegramHtml(String(chatId))}</code>`,
        ].join('\n');

        await callTelegramApi('sendMessage', {
          token: botToken,
          body: { chat_id: chatId, text: welcomeText, parse_mode: 'HTML' },
        });
        return;
      }

      // 3. Determine if message is inbound audio, purchase invoice photo/document, or text starting with ورود (/in / /ورود)
      const isVoice = Boolean(message.voice);
      const isAudio = Boolean(message.audio);
      const docMime = String(message.document?.mime_type || '').toLowerCase().trim();
      const docFileName = String(message.document?.file_name || '').toLowerCase().trim();
      const isDocumentAudio = Boolean(message.document && docMime.startsWith('audio/'));
      const isPhoto = Array.isArray(message.photo) && message.photo.length > 0;
      const isInvoiceDoc = Boolean(
        message.document &&
        (/^(image\/(jpeg|jpg|png|webp|heic|heif)|application\/pdf)$/i.test(docMime) ||
          ((!docMime || docMime === 'application/octet-stream') && /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(docFileName)))
      );
      const isPhotoInbound = isPhoto || isInvoiceDoc;
      const normalizedLeadText = rawText.replace(/^[\s\u200B-\u200D\uFEFF]+/, '');
      const textInboundMatch = normalizedLeadText.match(
        /^(?:\/(?:in|ورود)|ورود(?:\s+کالا)?)(?:[:：\-،\s]+)([\s\S]+)/i
      );
      const isTextInbound = Boolean(textInboundMatch && textInboundMatch[1]?.trim());

      if (!isVoice && !isAudio && !isDocumentAudio && !isPhotoInbound && !isTextInbound) {
        return;
      }

      // Check master enable flag
      if (settings.aiVoiceInboundEnabled === false) {
        await callTelegramApi('sendMessage', {
          token: botToken,
          body: {
            chat_id: chatId,
            reply_to_message_id: message.message_id,
            text: '⏸️ قابلیت ثبت هوشمند ورود کالا در تنظیمات سیستم غیرفعال است.',
            parse_mode: 'HTML',
          },
        });
        return;
      }

      // 4. Optional Chat ID Allowlist Enforcement (empty = all chats/users permitted)
      const allowedChatIds = parseAllowedChatIds(settings.aiVoiceAllowedChatIds);
      if (allowedChatIds.size > 0) {
        const normalizedChatId = String(chatId).trim().toLowerCase();
        const chatUsername = message.chat?.username ? `@${String(message.chat.username).trim().toLowerCase()}` : '';
        const senderId = sender?.id ? String(sender.id).trim().toLowerCase() : '';
        const senderUsername = sender?.username ? `@${String(sender.username).trim().toLowerCase()}` : '';
        const isAuthorizedChat =
          allowedChatIds.has(normalizedChatId) ||
          (chatUsername && allowedChatIds.has(chatUsername)) ||
          (senderId && allowedChatIds.has(senderId)) ||
          (senderUsername && allowedChatIds.has(senderUsername));

        if (!isAuthorizedChat) {
          await callTelegramApi('sendMessage', {
            token: botToken,
            body: {
              chat_id: chatId,
              reply_to_message_id: message.message_id,
              text: [
                '⛔ <b>دسترسی ثبت ورودی برای این چت فعال نیست.</b>',
                `شناسه چت شما: <code>${escapeTelegramHtml(String(chatId))}</code>`,
                'لطفاً این شناسه را برای مدیر سیستم ارسال کنید تا در لیست چت‌های مجاز ثبت شود.',
              ].join('\n'),
              parse_mode: 'HTML',
            },
          });
          return;
        }
      }

      // 5. Deduplication guard against Telegram webhook retries
      const bestPhoto = isPhoto ? message.photo[message.photo.length - 1] : null;
      const fileUniqueId =
        bestPhoto?.file_unique_id ||
        message.voice?.file_unique_id ||
        message.audio?.file_unique_id ||
        message.document?.file_unique_id ||
        '';
      const dedupKey = update.update_id
        ? `upd:${update.update_id}`
        : fileUniqueId
        ? `file:${chatId}:${fileUniqueId}`
        : `msg:${chatId}:${message.message_id}`;

      if (isDuplicateTelegramVoiceUpdate(dedupKey)) {
        console.log(`[Telegram Webhook] Skipping duplicate update (${dedupKey}).`);
        return;
      }

      // 6. Send single live status message (we will edit this same message upon completion or error)
      const ackText = isPhotoInbound
        ? '📸 <b>تصویر فاکتور خرید دریافت شد.</b>\nدر حال خواندن اقلام و تطبیق با انبار توسط هوش مصنوعی...'
        : isTextInbound
        ? '🤖 <b>پیام ورود کالا دریافت شد.</b>\nدر حال تحلیل هوشمند و تطبیق اقلام با انبار...'
        : '🎙️ <b>ویس شما دریافت شد.</b>\nدر حال رونویسی فارسی و استخراج اقلام ورودی به انبار...';

      const ackRes = await callTelegramApi('sendMessage', {
        token: botToken,
        body: {
          chat_id: chatId,
          reply_to_message_id: message.message_id,
          text: ackText,
          parse_mode: 'HTML',
        },
      });
      statusMsgId = ackRes?.data?.result?.message_id;

      // Shared Telegram media downloader with strict SSRF, file_path, MIME and size checks
      const downloadTelegramMedia = async (
        fileId: string,
        reportedSize: number,
        maxBytes: number,
        label: string
      ): Promise<Buffer> => {
        if (!fileId) {
          throw new Error(`شناسه ${label} در پیام تلگرام یافت نشد.`);
        }
        if (reportedSize > maxBytes) {
          throw new Error(`حجم ${label} بیش از حد مجاز (${Math.round(maxBytes / (1024 * 1024))} مگابایت) است.`);
        }
        const { ok: fileOk, data: fileInfo } = await callTelegramApi(`getFile?file_id=${encodeURIComponent(fileId)}`, {
          token: botToken,
        });
        const remotePath = String(fileInfo?.result?.file_path || '').trim();
        if (!fileOk || !remotePath || !/^[a-zA-Z0-9._\/-]+$/.test(remotePath) || remotePath.includes('..')) {
          throw new Error(`امکان دریافت آدرس معتبر ${label} از سرور تلگرام وجود نداشت.`);
        }
        const rawTgBaseUrl = String(settings.telegramApiUrl || process.env.TELEGRAM_API_URL || 'https://api.telegram.org')
          .trim()
          .replace(/\/+$/, '');
        const tgBaseUrl = (await assertSafeOutboundUrlResolved(rawTgBaseUrl, { allowLocalProxy: false })).replace(/\/+$/, '');
        const downloadUrl = `${tgBaseUrl}/file/bot${sanitizeTelegramBotToken(botToken)}/${remotePath}`;
        const proxyUrl = String(settings.telegramProxyUrl || '').trim();
        const dispatcher = await getTelegramDispatcher(proxyUrl);

        let buf: Buffer | null = null;
        let lastDownloadError: any = null;
        try {
          const mediaRes = await fetch(downloadUrl, {
            redirect: 'error',
            ...(dispatcher ? ({ dispatcher } as any) : {}),
            signal: AbortSignal.timeout(30000),
          });
          if (!mediaRes.ok) {
            throw new Error(`خطا در دانلود ${label} از تلگرام (کد ${mediaRes.status}).`);
          }
          buf = Buffer.from(await mediaRes.arrayBuffer());
        } catch (fetchErr: any) {
          lastDownloadError = fetchErr;
          if (proxyUrl && /(127\.0\.0\.1|localhost)/i.test(proxyUrl)) {
            try {
              const dockerHostProxy = proxyUrl.replace(/(127\.0\.0\.1|localhost)/i, 'host.docker.internal');
              const dockerDispatcher = await getTelegramDispatcher(dockerHostProxy);
              if (dockerDispatcher) {
                const retryRes = await fetch(downloadUrl, {
                  redirect: 'error',
                  dispatcher: dockerDispatcher,
                  signal: AbortSignal.timeout(30000),
                } as any);
                if (retryRes.ok) {
                  buf = Buffer.from(await retryRes.arrayBuffer());
                }
              }
            } catch (e) {
              lastDownloadError = e;
            }
          }
          if (!buf && !proxyUrl && tgBaseUrl.startsWith('https://')) {
            try {
              const fallbackRes = await downloadBufferWithHttpsFallback(downloadUrl, maxBytes, label);
              if (!fallbackRes.ok) {
                throw new Error(`خطا در دانلود ${label} از تلگرام (کد ${fallbackRes.status}).`);
              }
              buf = fallbackRes.buffer;
            } catch (e1) {
              lastDownloadError = e1;
              if (tgBaseUrl.includes('api.telegram.org')) {
                try {
                  const directRes = await downloadBufferWithHttpsFallback(downloadUrl, maxBytes, label, '149.154.167.220');
                  if (!directRes.ok) {
                    throw new Error(`خطا در دانلود ${label} از تلگرام (کد ${directRes.status}).`);
                  }
                  buf = directRes.buffer;
                } catch (e2) {
                  lastDownloadError = e2;
                }
              }
            }
          }
        }

        if (!buf) {
          throw lastDownloadError || new Error(`خطا در دانلود ${label} از تلگرام.`);
        }
        if (buf.length === 0) {
          throw new Error(`${label} دانلودشده خالی بود.`);
        }
        if (buf.length > maxBytes) {
          throw new Error(`حجم ${label} بیش از ${Math.round(maxBytes / (1024 * 1024))} مگابایت است.`);
        }
        return buf;
      };

      const tehranNow = getTehranJalaliDateTime();
      const nowJalali = tehranNow.dateOnly;
      const nowTime = tehranNow.time.slice(0, 5);
      const productsList = Array.isArray(dbData?.products) ? dbData.products : [];

      // BRANCH A: Purchase Invoice Photo / Image Document / PDF
      if (isPhotoInbound) {
        const fileId = bestPhoto?.file_id || message.document?.file_id;
        const reportedSize = Number(bestPhoto?.file_size || message.document?.file_size || 0);
        const inferredExtMime = docFileName.endsWith('.pdf')
          ? 'application/pdf'
          : docFileName.endsWith('.png')
          ? 'image/png'
          : docFileName.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
        const mediaMime = isPhoto
          ? 'image/jpeg'
          : (docMime && docMime !== 'application/octet-stream' ? docMime : inferredExtMime);

        const mediaBuffer = await downloadTelegramMedia(
          fileId,
          reportedSize,
          MAX_INVOICE_MEDIA_BYTES,
          'تصویر فاکتور'
        );

        const photoResult = await processInvoicePhotoWithAI(
          {
            mediaBuffer,
            mimeType: mediaMime,
            captionHint: captionHint || undefined,
          },
          settings,
          productsList
        );

        if (!photoResult.items || photoResult.items.length === 0) {
          recordAiVoiceLog({
            source: 'telegram_photo',
            provider: settings?.aiProvider || 'gemini',
            model: photoResult.engineUsed,
            durationMs: Date.now() - webhookStartedAt,
            status: 'error',
            itemCount: 0,
            matchedCount: 0,
            sender: senderLabel,
            transcriptPreview: (photoResult.summary || captionHint || 'تصویر فاکتور').slice(0, 120),
            error: 'هیچ ردیف کالایی در تصویر فاکتور تشخیص داده نشد',
          });

          await updateOrSendTelegramReply(
            botToken,
            chatId,
            message.message_id,
            statusMsgId,
            [
              '⚠️ <b>هیچ قلم کالایی در تصویر ارسالی تشخیص داده نشد.</b>',
              photoResult.summary ? `\n📝 <i>${escapeTelegramHtml(photoResult.summary)}</i>` : '',
              '',
              '💡 لطفاً عکسی واضح‌تر، با نور مناسب و به‌صورت مستقیم از جدول فاکتور خرید ارسال کنید.',
            ]
              .filter(Boolean)
              .join('\n')
          );
          return;
        }

        const receiptCode = `REC-PH-${Date.now().toString().slice(-5)}`;
        const inboundItems = photoResult.items.map((it, idx) => {
          const matched = it.matchedProductId
            ? productsList.find((p: any) => p && p.id === it.matchedProductId)
            : null;
          const catalogPrice = matched ? Number(matched.buyPrice || matched.purchasePrice || 0) : 0;

          return {
            id: `item-${Date.now()}-${idx}`,
            productId: matched ? matched.id : `photo-prod-${Date.now()}-${idx}`,
            productName: matched ? matched.name : it.productName,
            productCode: matched ? (matched.code || `PH-${idx + 1}`) : 'NEW-PHOTO',
            unit: it.unit || matched?.unit || 'عدد',
            expectedQuantity: Number(it.quantity) || 1,
            receivedQuantity: Number(it.quantity) || 1,
            discrepancy: 0,
            discrepancyReason: it.notes || '',
            buyPrice: it.unitPrice > 0 ? it.unitPrice : catalogPrice,
            matchConfidence: it.matchConfidence,
          };
        });

        const allMatched = inboundItems.every((it) => it.matchConfidence !== 'unmatched');
        const autoConfirmAllowed = settings.aiVoiceRequireAdminApproval === false && allMatched;
        const summaryText =
          photoResult.summary ||
          `فاکتور خرید${photoResult.invoiceNumber ? ` شماره ${photoResult.invoiceNumber}` : ''}${photoResult.supplierName ? ` از ${photoResult.supplierName}` : ''} (${inboundItems.length} قلم کالا)`;

        const parsedInvoiceDateMatch = String(photoResult.invoiceDate || '')
          .trim()
          .match(/^(1[34]\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
        const safePhotoDate = parsedInvoiceDateMatch
          ? `${parsedInvoiceDateMatch[1]}/${parsedInvoiceDateMatch[2].padStart(2, '0')}/${parsedInvoiceDateMatch[3].padStart(2, '0')}`
          : nowJalali;

        const newReceipt: any = {
          id: `inb-photo-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          receiptNumber: receiptCode,
          purchaseInvoiceId: '',
          purchaseInvoiceNumber: photoResult.invoiceNumber || 'عکس-تلگرام',
          supplierName: photoResult.supplierName || `${senderLabel} (تلگرام)`,
          date: safePhotoDate,
          status: autoConfirmAllowed ? 'confirmed' : 'pending_verification',
          ...(autoConfirmAllowed ? { verifiedDate: nowJalali, verifiedBy: 'تایید خودکار هوش مصنوعی' } : {}),
          items: inboundItems,
          totalExpectedQuantity: inboundItems.reduce((sum, i) => sum + i.expectedQuantity, 0),
          totalReceivedQuantity: inboundItems.reduce((sum, i) => sum + i.receivedQuantity, 0),
          totalDiscrepancy: 0,
          source: 'telegram_photo',
          ocrSummary: summaryText,
          voiceSender: {
            userId: sender.id,
            username: sender.username,
            firstName: senderLabel,
            chatId,
          },
          ...(!autoConfirmAllowed && statusMsgId
            ? { telegramPendingMessages: [{ chatId: String(chatId), messageId: Number(statusMsgId) }] }
            : {}),
          createdByName: senderLabel,
          notes: `ثبت هوشمند از تصویر فاکتور خرید تلگرام (${senderLabel}).${photoResult.invoiceNumber ? ` شماره فاکتور: ${photoResult.invoiceNumber}.` : ''}${photoResult.totalAmount > 0 ? ` جمع فاکتور: ${photoResult.totalAmount.toLocaleString('fa-IR')}.` : ''}${captionHint ? ` توضیح فرستنده: «${captionHint}»` : ''}`,
          warehouseNotes: autoConfirmAllowed
            ? 'ثبت و افزایش موجودی خودکار بر اساس تنظیمات هوش مصنوعی'
            : 'استخراج‌شده از عکس فاکتور خرید — در انتظار بررسی و تایید انباردار',
          createdAt: nowJalali,
          createdAtMs: Date.now(),
          updatedAt: nowJalali,
        };

        await enqueueDbWrite(async () => {
          const { data: currentDb } = await getLatestConvergedDatabase(true);
          const currentReceipts = Array.isArray(currentDb.inboundReceipts) ? [...currentDb.inboundReceipts] : [];
          currentReceipts.unshift(newReceipt);
          currentDb.inboundReceipts = currentReceipts;

          if (autoConfirmAllowed && Array.isArray(currentDb.products)) {
            const currentMovements = Array.isArray(currentDb.movements) ? [...currentDb.movements] : [];
            for (const item of inboundItems) {
              const prodIdx = currentDb.products.findIndex((p: any) => p && p.id === item.productId);
              if (prodIdx >= 0) {
                const prevStock = Number(currentDb.products[prodIdx].stock) || 0;
                const nextStock = prevStock + item.receivedQuantity;
                currentDb.products[prodIdx] = {
                  ...currentDb.products[prodIdx],
                  stock: nextStock,
                  updatedAt: nowJalali,
                };
                currentMovements.unshift({
                  id: `mov-ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  productId: item.productId,
                  productName: item.productName,
                  type: 'purchase',
                  quantity: item.receivedQuantity,
                  remainingStock: nextStock,
                  invoiceNumber: receiptCode,
                  date: nowJalali,
                  note: `ورود خودکار از عکس فاکتور خرید تلگرام (${receiptCode}) توسط ${senderLabel}`,
                });
              }
            }
            currentDb.movements = currentMovements;
          }

          const currentLogs = Array.isArray(currentDb.activityLogs) ? [...currentDb.activityLogs] : [];
          currentLogs.unshift({
            id: `log-ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: 'telegram-bot',
            userName: senderLabel,
            userRole: 'system',
            userRoleTitle: 'دستیار هوشمند تلگرام',
            category: 'warehouse',
            actionType: autoConfirmAllowed ? 'telegram_photo_inbound_auto' : 'telegram_photo_inbound_pending',
            actionTitle: autoConfirmAllowed ? 'ثبت و تایید خودکار ورود از عکس فاکتور' : 'ثبت حواله ورود از عکس فاکتور (در انتظار تایید)',
            details: `حواله ${receiptCode} شامل ${inboundItems.length} قلم کالا از عکس فاکتور ارسالی ${senderLabel}`,
            timestamp: `${nowJalali} - ${nowTime}`,
            dateOnly: nowJalali,
            createdAtMs: Date.now(),
            severity: allMatched ? 'info' : 'warning',
            entityType: 'inbound_receipt',
            entityId: newReceipt.id,
            entityLabel: receiptCode,
          });
          currentDb.activityLogs = currentLogs.slice(0, 2000);

          currentDb.updatedAt = new Date().toISOString();
          await writeDatabaseAsync(currentDb, true, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(currentDb);
          }
        });

        const matchedCount = inboundItems.filter((i) => i.matchConfidence !== 'unmatched').length;
        const totalDurationMs = Date.now() - webhookStartedAt;

        recordAiVoiceLog({
          source: 'telegram_photo',
          provider: settings?.aiProvider || 'gemini',
          model: photoResult.engineUsed,
          durationMs: totalDurationMs,
          status: 'success',
          itemCount: inboundItems.length,
          matchedCount,
          sender: senderLabel,
          transcriptPreview: summaryText.slice(0, 120),
        });

        const itemsSummary = inboundItems
          .map((it, idx) => {
            const badge = it.matchConfidence === 'exact' ? '✅' : it.matchConfidence === 'fuzzy' ? '🔎' : '🆕';
            const priceNote = it.buyPrice > 0 ? ` • فی ${it.buyPrice.toLocaleString('fa-IR')}` : '';
            return `  ${idx + 1}. ${badge} <b>${escapeTelegramHtml(it.productName)}</b>: ${it.expectedQuantity} ${escapeTelegramHtml(it.unit)}${priceNote}`;
          })
          .join('\n');

        const unmatchedNote =
          matchedCount < inboundItems.length
            ? '\n⚠️ <i>اقلام با علامت 🆕 در انبار تطبیق قطعی نداشتند و هنگام تایید قابل اتصال به کالای موجود هستند.</i>'
            : '';

        const replyText = [
          `📸 <b>حواله ورود کالا از عکس فاکتور ثبت شد</b> (<code>${escapeTelegramHtml(receiptCode)}</code>)`,
          photoResult.invoiceNumber ? `🧾 <b>شماره فاکتور:</b> <code>${escapeTelegramHtml(photoResult.invoiceNumber)}</code>` : '',
          photoResult.supplierName ? `🏢 <b>تامین‌کننده:</b> ${escapeTelegramHtml(photoResult.supplierName)}` : '',
          photoResult.totalAmount > 0 ? `💰 <b>جمع کل فاکتور:</b> ${photoResult.totalAmount.toLocaleString('fa-IR')}` : '',
          senderLabel ? `👨‍💼 <b>ثبت‌کننده:</b> <b>${escapeTelegramHtml(senderLabel)}</b>` : '',
          '',
          `📦 <b>اقلام استخراج‌شده (${inboundItems.length} ردیف):</b>`,
          itemsSummary,
          unmatchedNote,
          '',
          autoConfirmAllowed
            ? '🟢 <b>وضعیت:</b> تایید خودکار انجام شد و موجودی انبار به‌روزرسانی گردید.'
            : '⏳ <b>وضعیت:</b> در انتظار بررسی و تایید نهایی در بخش «انبارداری › حواله‌های ورود»',
          `⚡ زمان پردازش: ${(totalDurationMs / 1000).toFixed(1)} ثانیه`,
        ]
          .filter((line) => line !== '')
          .join('\n');

        const replyResult = await updateOrSendTelegramReply(botToken, chatId, message.message_id, statusMsgId, replyText);
        const pendingPhotoMsgs: Array<{ chatId: string; messageId: number; isForwardedChannel?: boolean }> = [];
        if (!autoConfirmAllowed && replyResult.messageId) {
          pendingPhotoMsgs.push({ chatId: String(chatId), messageId: replyResult.messageId });
        }

        const defaultChannelChatId = String(settings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
        const shouldForwardWebhookInbound = autoConfirmAllowed
          ? (settings?.telegramAutoSendInboundReceiptConfirm ?? Boolean(settings?.telegramAutoSendInboundReceipt))
          : (settings?.telegramAutoSendInboundReceiptIssue ?? Boolean(settings?.telegramAutoSendInboundReceipt));
        if (
          settings?.telegramBotEnabled &&
          shouldForwardWebhookInbound &&
          defaultChannelChatId &&
          defaultChannelChatId !== String(chatId).trim()
        ) {
          const fwdRes = await callTelegramApi('sendMessage', {
            token: botToken,
            apiUrl: settings?.telegramApiUrl,
            proxyUrl: settings?.telegramProxyUrl,
            body: {
              chat_id: defaultChannelChatId,
              text: replyText,
              parse_mode: 'HTML',
            },
          }).catch((e) => {
            console.warn('[Telegram Webhook] Forward photo inbound notification error:', e);
            return null;
          });
          const fwdMsgId = Number(fwdRes?.data?.result?.message_id || 0);
          if (!autoConfirmAllowed && fwdRes?.ok && fwdMsgId > 0) {
            pendingPhotoMsgs.push({
              chatId: String(defaultChannelChatId),
              messageId: fwdMsgId,
              isForwardedChannel: true,
            });
          }
        }
        if (!autoConfirmAllowed && pendingPhotoMsgs.length > 0) {
          const seededMatches =
            pendingPhotoMsgs.length === 1 &&
            statusMsgId &&
            pendingPhotoMsgs[0].chatId === String(chatId) &&
            pendingPhotoMsgs[0].messageId === Number(statusMsgId);
          if (!seededMatches) {
            await recordPendingTelegramMessagesOnReceipt(newReceipt.id, pendingPhotoMsgs);
          }
        }
        return;
      }

      // BRANCH B: Voice / Audio / Text /in Inbound
      let audioBuffer: Buffer | undefined;
      let mimeType = 'audio/ogg';

      if (!isTextInbound) {
        const fileId = message.voice?.file_id || message.audio?.file_id || message.document?.file_id;
        const reportedSize = Number(message.voice?.file_size || message.audio?.file_size || message.document?.file_size || 0);
        mimeType = message.voice?.mime_type || message.audio?.mime_type || message.document?.mime_type || 'audio/ogg';
        audioBuffer = await downloadTelegramMedia(
          fileId,
          reportedSize,
          MAX_VOICE_AUDIO_BYTES,
          'فایل صوتی'
        );
      }

      // 7. Run optimized AI extraction
      const aiResult = await processVoiceWithAI(
        {
          audioBuffer,
          mimeType,
          textInput: isTextInbound ? textInboundMatch?.[1]?.trim() : undefined,
          captionHint: captionHint || undefined,
        },
        settings,
        productsList
      );

      if (!aiResult.items || aiResult.items.length === 0) {
        recordAiVoiceLog({
          source: isTextInbound ? 'telegram_text' : 'telegram_voice',
          provider: settings?.aiProvider || 'gemini',
          model: aiResult.engineUsed,
          transcriptionModel: aiResult.transcriptionModel,
          durationMs: Date.now() - webhookStartedAt,
          status: 'error',
          itemCount: 0,
          matchedCount: 0,
          sender: senderLabel,
          transcriptPreview: aiResult.transcript.slice(0, 120),
          error: 'هیچ قلم کالایی تشخیص داده نشد',
        });

        await updateOrSendTelegramReply(
          botToken,
          chatId,
          message.message_id,
          statusMsgId,
          [
            '⚠️ <b>هیچ قلم کالایی در این پیام تشخیص داده نشد.</b>',
            '',
            '📝 <b>متن پیاده‌سازی‌شده:</b>',
            `<i>«${escapeTelegramHtml(aiResult.transcript)}»</i>`,
            '',
            '💡 لطفاً نام کالا و تعداد آن را واضح‌تر بیان کنید (مثال: «۱۰ پاکت سیمان تیپ ۲»).',
          ].join('\n')
        );
        return;
      }

      // 8. Build InboundReceipt & save atomically with proper revision increment, checksum & ActivityLog
      const receiptCode = `REC-VC-${Date.now().toString().slice(-5)}`;

      const inboundItems = aiResult.items.map((it, idx) => {
        const matched = it.matchedProductId
          ? productsList.find((p: any) => p && p.id === it.matchedProductId)
          : null;
        const catalogPrice = matched ? Number(matched.buyPrice || matched.purchasePrice || 0) : 0;
        const resolvedCategory = matched?.category || it.category || '';

        return {
          id: `item-${Date.now()}-${idx}`,
          productId: matched ? matched.id : `voice-prod-${Date.now()}-${idx}`,
          productName: matched ? matched.name : it.productName,
          productCode: matched ? (matched.code || `VC-${idx + 1}`) : 'NEW-VOICE',
          unit: it.unit || matched?.unit || 'عدد',
          ...(resolvedCategory ? { category: resolvedCategory } : {}),
          expectedQuantity: Number(it.quantity) || 1,
          receivedQuantity: Number(it.quantity) || 1,
          discrepancy: 0,
          discrepancyReason: '',
          buyPrice: it.unitPrice && it.unitPrice > 0 ? it.unitPrice : catalogPrice,
          matchConfidence: it.matchConfidence,
        };
      });

      const allMatched = inboundItems.every((it) => it.matchConfidence !== 'unmatched');
      const autoConfirmAllowed = settings.aiVoiceRequireAdminApproval === false && allMatched;

      const newReceipt: any = {
        id: `inb-voice-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        receiptNumber: receiptCode,
        purchaseInvoiceId: '',
        purchaseInvoiceNumber: isTextInbound ? 'متنی-تلگرام' : 'صوتی-تلگرام',
        supplierName: aiResult.supplierName || `${senderLabel} (تلگرام)`,
        date: nowJalali,
        status: autoConfirmAllowed ? 'confirmed' : 'pending_verification',
        ...(autoConfirmAllowed ? { verifiedDate: nowJalali, verifiedBy: 'تایید خودکار هوش مصنوعی' } : {}),
        items: inboundItems,
        totalExpectedQuantity: inboundItems.reduce((sum, i) => sum + i.expectedQuantity, 0),
        totalReceivedQuantity: inboundItems.reduce((sum, i) => sum + i.receivedQuantity, 0),
        totalDiscrepancy: 0,
        source: 'telegram_voice',
        voiceTranscription: aiResult.transcript,
        voiceSender: {
          userId: sender.id,
          username: sender.username,
          firstName: senderLabel,
          chatId,
        },
        ...(!autoConfirmAllowed && statusMsgId
          ? { telegramPendingMessages: [{ chatId: String(chatId), messageId: Number(statusMsgId) }] }
          : {}),
        createdByName: senderLabel,
        notes: `ثبت هوشمند از ${isTextInbound ? 'پیام متنی' : 'ویس'} تلگرام (${senderLabel}). متن: «${aiResult.transcript}»`,
        warehouseNotes: autoConfirmAllowed
          ? 'ثبت و افزایش موجودی خودکار بر اساس تنظیمات هوش مصنوعی'
          : 'در انتظار بررسی و تایید نهایی مدیر یا انباردار',
        createdAt: nowJalali,
        createdAtMs: Date.now(),
        updatedAt: nowJalali,
      };

      await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const currentReceipts = Array.isArray(currentDb.inboundReceipts) ? [...currentDb.inboundReceipts] : [];
        currentReceipts.unshift(newReceipt);
        currentDb.inboundReceipts = currentReceipts;

        if (autoConfirmAllowed && Array.isArray(currentDb.products)) {
          const currentMovements = Array.isArray(currentDb.movements) ? [...currentDb.movements] : [];
          for (const item of inboundItems) {
            const prodIdx = currentDb.products.findIndex((p: any) => p && p.id === item.productId);
            if (prodIdx >= 0) {
              const prevStock = Number(currentDb.products[prodIdx].stock) || 0;
              const nextStock = prevStock + item.receivedQuantity;
              currentDb.products[prodIdx] = {
                ...currentDb.products[prodIdx],
                stock: nextStock,
                updatedAt: nowJalali,
              };
              currentMovements.unshift({
                id: `mov-vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                productId: item.productId,
                productName: item.productName,
                type: 'purchase',
                quantity: item.receivedQuantity,
                remainingStock: nextStock,
                invoiceNumber: receiptCode,
                date: nowJalali,
                note: `ورود خودکار از ${isTextInbound ? 'پیام متنی' : 'ویس'} تلگرام (${receiptCode}) توسط ${senderLabel}`,
              });
            }
          }
          currentDb.movements = currentMovements;
        }

        const currentLogs = Array.isArray(currentDb.activityLogs) ? [...currentDb.activityLogs] : [];
        currentLogs.unshift({
          id: `log-vc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId: 'telegram-bot',
          userName: senderLabel,
          userRole: 'system',
          userRoleTitle: isTextInbound ? 'دستیار متنی تلگرام' : 'دستیار صوتی تلگرام',
          category: 'warehouse',
          actionType: autoConfirmAllowed ? 'telegram_voice_inbound_auto' : 'telegram_voice_inbound_pending',
          actionTitle: autoConfirmAllowed
            ? (isTextInbound ? 'ثبت و تایید خودکار ورود متنی' : 'ثبت و تایید خودکار ورود صوتی')
            : (isTextInbound ? 'ثبت حواله ورود متنی (در انتظار تایید)' : 'ثبت حواله ورود صوتی (در انتظار تایید)'),
          details: `حواله ${receiptCode} شامل ${inboundItems.length} قلم کالا از ${senderLabel} — متن: «${aiResult.transcript.slice(0, 140)}»`,
          timestamp: `${nowJalali} - ${nowTime}`,
          dateOnly: nowJalali,
          createdAtMs: Date.now(),
          severity: allMatched ? 'info' : 'warning',
          entityType: 'inbound_receipt',
          entityId: newReceipt.id,
          entityLabel: receiptCode,
        });
        currentDb.activityLogs = currentLogs.slice(0, 2000);

        currentDb.updatedAt = new Date().toISOString();
        await writeDatabaseAsync(currentDb, true, true);
        if (getPostgresStatus().connected) {
          await saveStateToPostgres(currentDb);
        }
      });

      const matchedCount = inboundItems.filter((i) => i.matchConfidence !== 'unmatched').length;
      const totalDurationMs = Date.now() - webhookStartedAt;

      recordAiVoiceLog({
        source: isTextInbound ? 'telegram_text' : 'telegram_voice',
        provider: settings?.aiProvider || 'gemini',
        model: aiResult.engineUsed,
        transcriptionModel: aiResult.transcriptionModel,
        durationMs: totalDurationMs,
        status: 'success',
        itemCount: inboundItems.length,
        matchedCount,
        sender: senderLabel,
        transcriptPreview: aiResult.transcript.slice(0, 120),
      });

      const itemsSummary = inboundItems
        .map((it, idx) => {
          const badge = it.matchConfidence === 'exact' ? '✅' : it.matchConfidence === 'fuzzy' ? '🔎' : '🆕';
          return `  ${idx + 1}. ${badge} <b>${escapeTelegramHtml(it.productName)}</b>: ${it.expectedQuantity} ${escapeTelegramHtml(it.unit)}`;
        })
        .join('\n');

      const unmatchedNote =
        matchedCount < inboundItems.length
          ? '\n⚠️ <i>اقلام با علامت 🆕 در انبار تطبیق قطعی نداشتند و هنگام تایید قابل اتصال به کالای موجود هستند.</i>'
          : '';

      const replyText = [
        `✅ <b>حواله ورود کالا ثبت شد</b> (<code>${escapeTelegramHtml(receiptCode)}</code>)`,
        aiResult.supplierName ? `🏢 <b>تامین‌کننده/مبدأ:</b> ${escapeTelegramHtml(aiResult.supplierName)}` : '',
        senderLabel ? `👨‍💼 <b>ثبت‌کننده:</b> <b>${escapeTelegramHtml(senderLabel)}</b>` : '',
        '',
        isTextInbound ? `📝 <b>متن پیام ورودی:</b>` : `📝 <b>متن پیاده‌سازی‌شده:</b>`,
        `<i>«${escapeTelegramHtml(aiResult.transcript)}»</i>`,
        '',
        `📦 <b>اقلام استخراج‌شده (${inboundItems.length} ردیف):</b>`,
        itemsSummary,
        unmatchedNote,
        '',
        autoConfirmAllowed
          ? '🟢 <b>وضعیت:</b> تایید خودکار انجام شد و موجودی انبار به‌روزرسانی گردید.'
          : '⏳ <b>وضعیت:</b> در انتظار بررسی و تایید نهایی در بخش «انبارداری › حواله‌های ورود»',
        `⚡ زمان پردازش: ${(totalDurationMs / 1000).toFixed(1)} ثانیه`,
      ]
        .filter((line) => line !== '')
        .join('\n');

      const replyResult = await updateOrSendTelegramReply(botToken, chatId, message.message_id, statusMsgId, replyText);
      const pendingVoiceMsgs: Array<{ chatId: string; messageId: number; isForwardedChannel?: boolean }> = [];
      if (!autoConfirmAllowed && replyResult.messageId) {
        pendingVoiceMsgs.push({ chatId: String(chatId), messageId: replyResult.messageId });
      }

      const defaultChannelChatId = String(settings?.telegramChatId || process.env.TELEGRAM_CHAT_ID || '').trim();
      const shouldForwardWebhookInbound = autoConfirmAllowed
        ? (settings?.telegramAutoSendInboundReceiptConfirm ?? Boolean(settings?.telegramAutoSendInboundReceipt))
        : (settings?.telegramAutoSendInboundReceiptIssue ?? Boolean(settings?.telegramAutoSendInboundReceipt));
      if (
        settings?.telegramBotEnabled &&
        shouldForwardWebhookInbound &&
        defaultChannelChatId &&
        defaultChannelChatId !== String(chatId).trim()
      ) {
        const fwdRes = await callTelegramApi('sendMessage', {
          token: botToken,
          apiUrl: settings?.telegramApiUrl,
          proxyUrl: settings?.telegramProxyUrl,
          body: {
            chat_id: defaultChannelChatId,
            text: replyText,
            parse_mode: 'HTML',
          },
        }).catch((e) => {
          console.warn('[Telegram Webhook] Forward inbound notification error:', e);
          return null;
        });
        const fwdMsgId = Number(fwdRes?.data?.result?.message_id || 0);
        if (!autoConfirmAllowed && fwdRes?.ok && fwdMsgId > 0) {
          pendingVoiceMsgs.push({
            chatId: String(defaultChannelChatId),
            messageId: fwdMsgId,
            isForwardedChannel: true,
          });
        }
      }
      if (!autoConfirmAllowed && pendingVoiceMsgs.length > 0) {
        const seededMatches =
          pendingVoiceMsgs.length === 1 &&
          statusMsgId &&
          pendingVoiceMsgs[0].chatId === String(chatId) &&
          pendingVoiceMsgs[0].messageId === Number(statusMsgId);
        if (!seededMatches) {
          await recordPendingTelegramMessagesOnReceipt(newReceipt.id, pendingVoiceMsgs);
        }
      }
    } catch (webhookErr: any) {
      console.error('[Telegram Webhook Processing] Error:', webhookErr);
      const friendlyError = formatAiErrorPersian(webhookErr);
      recordAiVoiceLog({
        source: 'telegram_voice',
        provider: 'telegram',
        model: '-',
        durationMs: Date.now() - webhookStartedAt,
        status: 'error',
        itemCount: 0,
        matchedCount: 0,
        sender: senderLabel,
        error: friendlyError,
      });

      if (activeBotToken && activeChatId) {
        await updateOrSendTelegramReply(
          activeBotToken,
          activeChatId,
          activeReplyMsgId,
          statusMsgId,
          `❌ <b>خطا در پردازش پیام ورود کالا</b>\n\n${escapeTelegramHtml(friendlyError)}\n\nلطفاً لحظاتی دیگر دوباره ارسال کنید یا به مدیر سیستم اطلاع دهید.`
        ).catch(() => {});
      }
    }
  });

  // 12.4.4 Set Telegram Webhook with automatic secret_token protection
  app.post('/api/telegram/set-webhook', requireAdmin, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(req.body?.botToken || settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);
      const webhookUrl = String(req.body?.webhookUrl || '').trim();

      if (!botToken) {
        return res.status(400).json({ ok: false, success: false, description: 'توکن ربات تلگرام مشخص نیست.' });
      }
      if (!webhookUrl || !/^https:\/\//i.test(webhookUrl)) {
        return res.status(400).json({
          ok: false,
          success: false,
          description: 'آدرس وبهوک باید معتبر و با پروتکل امن https:// شروع شود.',
        });
      }

      let secretToken = String(settings?.telegramWebhookSecret || '').trim();
      if (!secretToken || secretToken.length < 16) {
        secretToken = `whsec_${crypto.randomBytes(20).toString('hex')}`;
      }

      const { data } = await callTelegramApi('setWebhook', {
        token: botToken,
        body: {
          url: webhookUrl,
          secret_token: secretToken,
          max_connections: 40,
          allowed_updates: ['message', 'edited_message'],
          drop_pending_updates: true,
        },
      });

      if (data?.ok) {
        await enqueueDbWrite(async () => {
          const { data: currentDb } = await getLatestConvergedDatabase(true);
          currentDb.settings = {
            ...(currentDb.settings || {}),
            telegramWebhookSecret: secretToken,
          };
          currentDb.updatedAt = new Date().toISOString();
          await writeDatabaseAsync(currentDb, false, true);
          if (getPostgresStatus().connected) {
            await saveStateToPostgres(currentDb);
          }
        });
      }

      return res.json({ ...data, secretTokenProtected: Boolean(data?.ok) });
    } catch (err: any) {
      console.error('[Telegram Set Webhook] Error:', err);
      return res.status(500).json({ ok: false, success: false, description: err?.message || 'خطا در ثبت وبهوک تلگرام' });
    }
  });

  // 12.4.5 Delete / Disable Telegram Webhook
  app.post('/api/telegram/delete-webhook', requireAdmin, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken(req.body?.botToken || settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);

      if (!botToken) {
        return res.status(400).json({ ok: false, success: false, description: 'توکن ربات تلگرام مشخص نیست.' });
      }

      const { data } = await callTelegramApi('deleteWebhook', {
        token: botToken,
        body: { drop_pending_updates: true },
      });
      return res.json(data);
    } catch (err: any) {
      return res.status(500).json({ ok: false, success: false, description: err?.message || 'خطا در حذف وبهوک تلگرام' });
    }
  });

  // 12.4.6 Get Webhook Info
  app.get('/api/telegram/webhook-info', requireAdmin, async (req, res) => {
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const botToken = sanitizeTelegramBotToken((req.query?.botToken as string) || settings?.telegramBotToken || process.env.TELEGRAM_BOT_TOKEN);

      if (!botToken) {
        return res.status(400).json({ ok: false, success: false, description: 'توکن ربات تلگرام مشخص نیست.' });
      }

      const { data } = await callTelegramApi('getWebhookInfo', {
        token: botToken,
      });
      return res.json(data);
    } catch (err: any) {
      return res.status(500).json({ ok: false, success: false, description: err?.message });
    }
  });
}
