import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Invoice, ExitSlipData, StoreSettings, AppUser, InboundReceipt, PurchaseInvoice, Customer, CustomerTransaction, CustomerFollowUpNote } from '../types';
import { toPersianDigits, formatPrice, getCurrentJalaliTime, getCurrentJalaliDate, getInvoiceDaysAge } from './jalali';
import { getInvoicePdfFilename } from './pdfPresets';
import { StorageService } from './storage';
import { apiFetch } from './authClient';
import { SimpleInvoiceLayout } from '../components/SimpleInvoiceLayout';
import { StandardInvoiceLayout } from '../components/StandardInvoiceLayout';
import { SimpleExitSlipLayout } from '../components/SimpleExitSlipLayout';
import { StandardExitSlipLayout } from '../components/StandardExitSlipLayout';
import { InboundReceiptPrintLayout } from '../components/InboundReceiptPrintLayout';
import { isPureServiceInvoice } from './serviceHelper';
import { getExitSlipItemProgress } from './exitSlipHelper';
import { resolveInvoiceCreatorInfo } from './invoiceCreator';

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('خطا در تبدیل فایل به Base64'));
      }
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function sanitizeTelegramToken(rawToken?: string): string {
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

export async function testTelegramBotConnection(
  botToken: string,
  apiUrl?: string,
  proxyUrl?: string
): Promise<{
  success: boolean;
  bot?: { id: number; first_name: string; username: string };
  message?: string;
  error?: string;
}> {
  const cleanToken = sanitizeTelegramToken(botToken);
  if (!cleanToken) {
    return { success: false, error: 'توکن ربات تلگرام وارد نشده است.' };
  }

  try {
    const res = await apiFetch('/api/telegram/test-connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botToken: cleanToken,
        apiUrl: apiUrl?.trim(),
        proxyUrl: proxyUrl?.trim(),
      }),
    });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return {
      success: false,
      error: 'عدم امکان برقراری ارتباط با سرور برنامه (در صورت محدودیت شبکه سرور، پروکسی تلگرام یا آدرس رابط جایگزین را در تنظیمات تلگرام وارد نمایید): ' + (err?.message || ''),
    };
  }
}

export async function testTelegramMessage(
  botToken: string,
  chatId: string,
  text?: string,
  apiUrl?: string,
  proxyUrl?: string
): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  const cleanToken = sanitizeTelegramToken(botToken);
  const cleanChatId = chatId?.trim();
  const messageText =
    text ||
    `✅ <b>تست اتصال سامانه حسابداری و انبارداری</b>\n\nارتباط با ربات تلگرام با موفقیت برقرار گردید.\n🕒 زمان: ${getCurrentJalaliDate()} - ${getCurrentJalaliTime()}`;

  try {
    const res = await apiFetch('/api/telegram/test-message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botToken: cleanToken,
        chatId: cleanChatId,
        text: messageText,
        apiUrl: apiUrl?.trim(),
        proxyUrl: proxyUrl?.trim(),
      }),
    });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return {
      success: false,
      error: 'خطا در ارسال پیام تستی از طریق سرور: ' + (err?.message || ''),
    };
  }
}

export async function sendTelegramTextMessage(params: {
  botToken?: string;
  chatId?: string;
  text: string;
  parseMode?: 'HTML' | 'Markdown';
  apiUrl?: string;
  proxyUrl?: string;
}): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  const settings = StorageService.getSettings();
  const cleanToken = sanitizeTelegramToken(params.botToken || settings?.telegramBotToken);
  const cleanChatId = (params.chatId || settings?.telegramChatId || '').trim();
  const parseMode = params.parseMode || 'HTML';

  try {
    const res = await apiFetch('/api/telegram/send-message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botToken: cleanToken,
        chatId: cleanChatId,
        text: params.text,
        parse_mode: parseMode,
        apiUrl: params.apiUrl?.trim(),
        proxyUrl: params.proxyUrl?.trim(),
      }),
    });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return {
      success: false,
      error: 'خطا در ارتباط با سرور برای ارسال پیام تلگرام: ' + (err?.message || ''),
    };
  }
}

export async function sendPdfToTelegram(params: {
  botToken?: string;
  chatId?: string;
  pdfBlob: Blob;
  filename: string;
  caption?: string;
}): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  const settings = StorageService.getSettings();
  const cleanToken = sanitizeTelegramToken(params.botToken || settings?.telegramBotToken);
  const cleanChatId = (params.chatId || settings?.telegramChatId || '').trim();

  try {
    const pdfBase64 = await blobToBase64(params.pdfBlob);
    const res = await apiFetch('/api/telegram/send-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        botToken: cleanToken,
        chatId: cleanChatId,
        pdfBase64,
        filename: params.filename,
        caption: params.caption,
      }),
    });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return {
      success: false,
      error: 'خطا در ارتباط با سرور برای ارسال فایل PDF به تلگرام: ' + (err?.message || ''),
    };
  }
}

export function hasTelegramBotTokenAvailable(settings?: StoreSettings): boolean {
  return Boolean(
    sanitizeTelegramToken(settings?.telegramBotToken) ||
    settings?.telegramBotTokenConfigured
  );
}

export function isTelegramConfigured(settings?: StoreSettings): boolean {
  return Boolean(
    settings?.telegramBotEnabled &&
    hasTelegramBotTokenAvailable(settings) &&
    settings?.telegramChatId?.trim()
  );
}

export function escapeTelegramHtml(text?: string | null): string {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getActiveUserDisplayName(): string {
  try {
    const active = StorageService.getLoggedInUser();
    return (active?.fullName || active?.name || active?.username || '').trim();
  } catch {
    return '';
  }
}

function resolveTelegramRegistrarName(
  explicitName?: string | null,
  explicitId?: string | null,
  fallbackToActiveUser = true
): string {
  const cleanName = (explicitName || '').trim();
  if (cleanName) return cleanName;

  if (explicitId) {
    try {
      const users = StorageService.getUsers();
      const found = users.find((u) => u.id === explicitId);
      const foundName = (found?.fullName || found?.name || found?.username || '').trim();
      if (foundName) return foundName;
    } catch {
      // ignore
    }
  }

  return fallbackToActiveUser ? getActiveUserDisplayName() : '';
}

export function formatInvoiceTelegramCaption(invoice: Invoice, settings?: StoreSettings): string {
  const store = settings?.storeName || 'سامانه حسابداری و فروشگاه';
  const currency = settings?.currency || 'تومان';
  const creatorInfo = resolveInvoiceCreatorInfo(invoice);
  const registrarName =
    creatorInfo.name ||
    resolveTelegramRegistrarName(invoice.updatedByName, invoice.updatedById, true);
  const lines: string[] = [
    `🧾 <b>${invoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور فروش'} شماره ${toPersianDigits(invoice.invoiceNumber)}</b>`,
    `🏢 <b>فروشگاه:</b> ${escapeTelegramHtml(store)}`,
    registrarName
      ? `👨‍💼 <b>ثبت‌کننده:</b> <b>${escapeTelegramHtml(registrarName)}</b>${creatorInfo.role ? ` (${escapeTelegramHtml(creatorInfo.role)})` : ''}`
      : '',
    creatorInfo.hasCreator && creatorInfo.phone
      ? `☎️ <b>تلفن:</b> ${toPersianDigits(creatorInfo.phone)}`
      : '',
    `👤 <b>خریدار:</b> ${escapeTelegramHtml(invoice.customerName)}`,
  ].filter(Boolean);

  if (invoice.customerPhone) {
    lines.push(`📞 <b>شماره تماس:</b> ${toPersianDigits(invoice.customerPhone)}`);
  }

  lines.push(`💰 <b>مبلغ نهایی:</b> ${toPersianDigits(formatPrice(invoice.finalTotal, ''))} ${currency}`);
  lines.push(`📅 <b>تاریخ صدور:</b> ${toPersianDigits(invoice.date)}`);

  if (invoice.items && invoice.items.length > 0) {
    lines.push(`📦 <b>اقلام فاکتور شده (${toPersianDigits(invoice.items.length)} قلم):</b>`);
    invoice.items.slice(0, 15).forEach((item, idx) => {
      const name = item.productName || item.name || 'کالا';
      const qty = toPersianDigits(item.quantity);
      const unit = item.unit ? ` ${item.unit}` : '';
      lines.push(`▫️ ${toPersianDigits(idx + 1)}. ${escapeTelegramHtml(name)}: ${qty}${escapeTelegramHtml(unit)}`);
    });
    if (invoice.items.length > 15) {
      lines.push(`▫️ <i>... و ${toPersianDigits(invoice.items.length - 15)} قلم دیگر</i>`);
    }
  }

  lines.push('');
  lines.push('📎 <i>فایل رسمی PDF فاکتور ضمیمه گردید.</i>');

  return lines.join('\n');
}

export function formatExitSlipTelegramCaption(
  invoice: Invoice,
  slipLog: ExitSlipData,
  settings?: StoreSettings,
  currentUser?: AppUser
): string {
  const warehouse = settings?.originWarehouseName || 'انبار مرکزی';
  const creatorInfo = resolveInvoiceCreatorInfo(invoice);
  const currentUserName = (currentUser?.fullName || currentUser?.name || currentUser?.username || '').trim();
  const delivererName = (slipLog.deliveredBy || '').trim();
  const registrarName =
    delivererName ||
    currentUserName ||
    (slipLog.lastPrintedBy || '').trim() ||
    creatorInfo.name ||
    getActiveUserDisplayName();

  const progress = getExitSlipItemProgress(invoice, slipLog);
  const statusLine =
    progress.status === 'partial'
      ? `📦 <b>وضعیت تحویل:</b> تحویل جزئی (${toPersianDigits(progress.totalDelivered)} از ${toPersianDigits(progress.totalOrdered)} • مانده: ${toPersianDigits(progress.totalRemaining)})`
      : progress.status === 'delivered'
        ? `✅ <b>وضعیت تحویل:</b> تحویل کامل`
        : '';

  const lines: string[] = [
    `🚚 <b>حواله خروج انبار - فاکتور شماره ${invoice.invoiceNumber}</b>`,
    statusLine,
    `🏢 <b>انبار مبدأ:</b> ${escapeTelegramHtml(warehouse)}`,
    `👤 <b>تحویل‌گیرنده / راننده:</b> ${escapeTelegramHtml(slipLog.receiverName || invoice.customerName)}`,
  ].filter(Boolean);

  if (slipLog.receiverPhone || invoice.customerPhone) {
    lines.push(`📞 <b>تلفن تماس:</b> ${toPersianDigits(slipLog.receiverPhone || invoice.customerPhone || '')}`);
  }

  if (slipLog.vehicleInfo) {
    lines.push(`🚛 <b>مشخصات خودرو:</b> ${escapeTelegramHtml(toPersianDigits(slipLog.vehicleInfo))}`);
  }

  if (slipLog.deliveredAt) {
    lines.push(`🕒 <b>زمان تایید خروج:</b> ${toPersianDigits(slipLog.deliveredAt)}`);
  }

  if (delivererName) {
    lines.push(`👨‍💼 <b>انباردار مسئول:</b> ${escapeTelegramHtml(delivererName)}`);
  } else if (registrarName) {
    lines.push(`👨‍💼 <b>ثبت‌کننده حواله:</b> ${escapeTelegramHtml(registrarName)}`);
  }

  if (creatorInfo.hasCreator && creatorInfo.name && creatorInfo.name !== (delivererName || registrarName)) {
    lines.push(`🧾 <b>ثبت‌کننده فاکتور:</b> ${escapeTelegramHtml(creatorInfo.name)}`);
  }

  if (slipLog.deliveryNotes) {
    lines.push(`📝 <b>توضیحات:</b> ${escapeTelegramHtml(slipLog.deliveryNotes)}`);
  }

  lines.push('');
  lines.push('📎 <i>فایل رسمی PDF برگه خروج انبار ضمیمه گردید.</i>');

  return lines.join('\n');
}

export function formatInboundReceiptTelegramCaption(
  receipt: InboundReceipt,
  settings?: StoreSettings
): string {
  const warehouse = settings?.originWarehouseName || 'انبار مرکزی';
  const registrarName = resolveTelegramRegistrarName(
    receipt.createdByName || receipt.voiceSender?.firstName || receipt.voiceSender?.username,
    receipt.createdById,
    true
  );
  const verifierName = (receipt.verifiedBy || '').trim();
  const lines: string[] = [
    `📥 <b>رسید ورود کالا به انبار - شماره #${escapeTelegramHtml(receipt.receiptNumber)}</b>`,
    `🏢 <b>انبار مقصد:</b> ${escapeTelegramHtml(warehouse)}`,
    `👤 <b>تامین‌کننده:</b> ${escapeTelegramHtml(receipt.supplierName)}`,
  ];

  if (receipt.purchaseInvoiceNumber && receipt.purchaseInvoiceNumber.trim()) {
    lines.push(`🧾 <b>فاکتور خرید متناظر:</b> ${escapeTelegramHtml(toPersianDigits(receipt.purchaseInvoiceNumber))}`);
  }

  lines.push(`📦 <b>تعداد اقلام:</b> ${toPersianDigits(receipt.items?.length || 0)} قلم (${toPersianDigits(receipt.totalReceivedQuantity || receipt.totalExpectedQuantity || 0)} واحد)`);

  if (verifierName) {
    lines.push(`👨‍💼 <b>انباردار تاییدکننده:</b> ${escapeTelegramHtml(verifierName)}`);
  }

  if (registrarName && registrarName !== verifierName) {
    lines.push(`✍️ <b>ثبت‌کننده:</b> ${escapeTelegramHtml(registrarName)}`);
  }

  if (receipt.verifiedDate) {
    lines.push(`🕒 <b>تاریخ و ساعت تایید:</b> ${escapeTelegramHtml(toPersianDigits(receipt.verifiedDate))}`);
  }

  lines.push('');
  lines.push('📎 <i>فایل رسمی PDF رسید ورود انبار ضمیمه گردید.</i>');

  return lines.join('\n');
}

/**
 * گزارش متنی ساده و تفصیلی فاکتور فروش همراه با لیست اقلام
 */
export function formatInvoiceTextReport(invoice: Invoice, settings?: StoreSettings): string {
  const store = settings?.storeName || 'سامانه حسابداری و بازرگانی';
  const currency = settings?.currency || 'تومان';

  // اقلام فاکتور شده
  const itemsLines: string[] = [];
  if (invoice.items && invoice.items.length > 0) {
    itemsLines.push(`📦 <b>اقلام فاکتور شده (${toPersianDigits(invoice.items.length)} قلم):</b>`);
    invoice.items.forEach((item, index) => {
      const num = toPersianDigits(index + 1);
      const name = item.productName || item.name || 'کالای بدون عنوان';
      const qty = toPersianDigits(item.quantity);
      const unit = item.unit ? ` ${item.unit}` : '';
      const unitPrice = toPersianDigits(formatPrice(item.unitPrice || item.price || 0, ''));
      const lineTotal = toPersianDigits(
        formatPrice(item.total || ((item.quantity || 1) * (item.unitPrice || item.price || 0)), '')
      );
      itemsLines.push(`  ▫️ ${num}. <b>${escapeTelegramHtml(name)}</b>: ${qty}${escapeTelegramHtml(unit)} × ${unitPrice} = <b>${lineTotal} ${currency}</b>`);
    });
  }

  const creatorInfo = resolveInvoiceCreatorInfo(invoice);
  const registrarName =
    creatorInfo.name ||
    resolveTelegramRegistrarName(invoice.updatedByName, invoice.updatedById, true);
  const editorName = (invoice.updatedByName || '').trim();
  const lines = [
    `🧾 <b>گزارش ثبت فاکتور فروش</b>`,
    `▫️ شماره فاکتور: <code>${toPersianDigits(invoice.invoiceNumber)}</code>`,
    `▫️ خریدار: <b>${escapeTelegramHtml(invoice.customerName)}</b>`,
    invoice.customerPhone ? `▫️ تلفن: <code>${toPersianDigits(invoice.customerPhone)}</code>` : '',
    `▫️ تاریخ صدور: ${toPersianDigits(invoice.date)}`,
    registrarName
      ? `▫️ ثبت‌کننده: <b>${escapeTelegramHtml(registrarName)}</b>${creatorInfo.role ? ` (${escapeTelegramHtml(creatorInfo.role)})` : ''}`
      : '',
    editorName && editorName !== registrarName
      ? `▫️ آخرین ویرایش‌کننده: <b>${escapeTelegramHtml(editorName)}</b>`
      : '',
    creatorInfo.hasCreator && creatorInfo.phone
      ? `▫️ تلفن بخش فروش: <code>${toPersianDigits(creatorInfo.phone)}</code>`
      : '',
    ...(itemsLines.length > 0 ? itemsLines : [`▫️ تعداد اقلام: ${toPersianDigits(invoice.items?.length || 0)} قلم کالا`]),
    `▫️ مبلغ کل فاکتور: <b>${toPersianDigits(formatPrice(invoice.finalTotal, ''))} ${currency}</b>`,
    (invoice.paidAmount || 0) > 0 && invoice.paymentStatus !== 'unpaid'
      ? `▫️ مبلغ پرداخت‌شده: <b>${toPersianDigits(formatPrice(invoice.paymentStatus === 'paid' ? invoice.finalTotal : (invoice.paidAmount || 0), ''))} ${currency}</b>`
      : '',
    `▫️ مبلغ مانده قابل پرداخت: <b>${toPersianDigits(formatPrice(invoice.paymentStatus === 'paid' ? 0 : Math.max(0, invoice.finalTotal - (invoice.paidAmount || 0)), ''))} ${currency}</b>`,
    `▫️ وضعیت پرداخت: ${invoice.paymentStatus === 'paid' ? '✅ تسویه کامل شده' : invoice.paymentStatus === 'partial' ? '⚠️ بیعانه / بخشی' : '⏳ نسیه / حساب دفتری'}`,
    invoice.notes ? `▫️ توضیحات: <i>«${escapeTelegramHtml(invoice.notes)}»</i>` : '',
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

/**
 * گزارش متنی فاکتور خرید کالا یا خرید خدمات و هزینه همراه با لیست اقلام
 */
export function formatPurchaseInvoiceTextReport(purchaseInvoice: PurchaseInvoice, settings?: StoreSettings): string {
  const store = settings?.storeName || 'سامانه حسابداری و بازرگانی';
  const currency = settings?.currency || 'تومان';
  const isServiceOnly = Boolean(
    purchaseInvoice.isServiceOnly ||
      (purchaseInvoice.items &&
        purchaseInvoice.items.length > 0 &&
        purchaseInvoice.items.every((it) => it.isService || it.itemType === 'service'))
  );
  const paymentLabel = purchaseInvoice.paymentStatus === 'paid'
    ? '✅ تسویه نقدی کامل'
    : purchaseInvoice.paymentStatus === 'partial'
      ? '⚠️ پرداخت بخشی / بیعانه'
      : '⏳ حساب دفتری / نسیه';
  const paidAmt =
    purchaseInvoice.paymentStatus === 'paid'
      ? purchaseInvoice.finalTotal
      : purchaseInvoice.paymentStatus === 'unpaid'
      ? 0
      : Math.min(purchaseInvoice.finalTotal, Math.max(0, purchaseInvoice.paidAmount || 0));
  const remainingAmt = Math.max(0, purchaseInvoice.finalTotal - paidAmt);

  const itemsLines: string[] = [];
  if (purchaseInvoice.items && purchaseInvoice.items.length > 0) {
    itemsLines.push(
      `${isServiceOnly ? '🛠' : '📦'} <b>${isServiceOnly ? 'شرح خدمات و هزینه‌ها' : 'اقلام فاکتور خرید'} (${toPersianDigits(purchaseInvoice.items.length)} ردیف):</b>`
    );
    purchaseInvoice.items.forEach((item, index) => {
      const num = toPersianDigits(index + 1);
      const name = item.productName || (item.isService ? 'خدمت / هزینه' : 'کالا');
      const qty = toPersianDigits(item.quantity);
      const unit = item.unit ? ` ${item.unit}` : '';
      const unitPrice = toPersianDigits(formatPrice(item.buyPrice || 0, ''));
      const lineTotal = toPersianDigits(formatPrice(item.total || ((item.quantity || 1) * (item.buyPrice || 0)), ''));
      itemsLines.push(`  ▫️ ${num}. <b>${escapeTelegramHtml(name)}</b>: ${qty}${escapeTelegramHtml(unit)} × ${unitPrice} = <b>${lineTotal} ${currency}</b>`);
    });
  }

  const registrarName = resolveTelegramRegistrarName(
    purchaseInvoice.createdByName,
    purchaseInvoice.createdById,
    true
  );

  const lines = [
    isServiceOnly
      ? `🛠 <b>گزارش ثبت فاکتور خرید خدمات و هزینه</b>`
      : `🛒 <b>گزارش ثبت فاکتور خرید کالا</b>`,
    `▫️ شماره فاکتور: <code>${toPersianDigits(purchaseInvoice.invoiceNumber)}</code>`,
    `▫️ ${isServiceOnly ? 'مجری خدمات / طرف حساب' : 'تامین‌کننده'}: <b>${escapeTelegramHtml(purchaseInvoice.supplierName)}</b>`,
    purchaseInvoice.supplierPhone ? `▫️ تلفن: <code>${toPersianDigits(purchaseInvoice.supplierPhone)}</code>` : '',
    `▫️ تاریخ صدور: ${toPersianDigits(purchaseInvoice.date)}`,
    registrarName
      ? `▫️ ثبت‌کننده: <b>${escapeTelegramHtml(registrarName)}</b>${purchaseInvoice.createdByRole ? ` (${escapeTelegramHtml(purchaseInvoice.createdByRole)})` : ''}`
      : '',
    ...(itemsLines.length > 0 ? itemsLines : [`▫️ تعداد اقلام: ${toPersianDigits(purchaseInvoice.items?.length || 0)} ردیف`]),
    `▫️ مبلغ کل فاکتور: <b>${toPersianDigits(formatPrice(purchaseInvoice.finalTotal, ''))} ${currency}</b>`,
    paidAmt > 0
      ? `▫️ مبلغ پرداخت‌شده: <b>${toPersianDigits(formatPrice(paidAmt, ''))} ${currency}</b>`
      : '',
    `▫️ مبلغ مانده قابل پرداخت: <b>${toPersianDigits(formatPrice(remainingAmt, ''))} ${currency}</b>`,
    `▫️ وضعیت پرداخت: ${paymentLabel}`,
    !isServiceOnly && purchaseInvoice.inboundReceiptId
      ? `▫️ وضعیت انبار: 📦 حواله ورود به انبار صادر شد`
      : isServiceOnly
      ? `▫️ نوع سند: 🧾 هزینه و خدمات (بی‌نیاز از انبار)`
      : '',
    purchaseInvoice.notes ? `▫️ توضیحات: <i>«${escapeTelegramHtml(purchaseInvoice.notes)}»</i>` : '',
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

/**
 * گزارش متنی پیش‌فاکتور همراه با لیست اقلام
 */
export function formatProformaTextReport(invoice: Invoice, settings?: StoreSettings): string {
  const store = settings?.storeName || 'سامانه حسابداری و بازرگانی';
  const currency = settings?.currency || 'تومان';

  const itemsLines: string[] = [];
  if (invoice.items && invoice.items.length > 0) {
    itemsLines.push(`📦 <b>اقلام پیش‌فاکتور (${toPersianDigits(invoice.items.length)} قلم):</b>`);
    invoice.items.forEach((item, index) => {
      const num = toPersianDigits(index + 1);
      const name = item.productName || item.name || 'کالای بدون عنوان';
      const qty = toPersianDigits(item.quantity);
      const unit = item.unit ? ` ${item.unit}` : '';
      const unitPrice = toPersianDigits(formatPrice(item.unitPrice || item.price || 0, ''));
      const lineTotal = toPersianDigits(
        formatPrice(item.total || ((item.quantity || 1) * (item.unitPrice || item.price || 0)), '')
      );
      itemsLines.push(`  ▫️ ${num}. <b>${escapeTelegramHtml(name)}</b>: ${qty}${escapeTelegramHtml(unit)} × ${unitPrice} = <b>${lineTotal} ${currency}</b>`);
    });
  }

  const creatorInfo = resolveInvoiceCreatorInfo(invoice);
  const registrarName =
    creatorInfo.name ||
    resolveTelegramRegistrarName(invoice.updatedByName, invoice.updatedById, true);
  const lines = [
    `📑 <b>گزارش صدور پیش‌فاکتور</b>`,
    `▫️ شماره: <code>${toPersianDigits(invoice.invoiceNumber)}</code>`,
    `▫️ مشتری: <b>${escapeTelegramHtml(invoice.customerName)}</b>`,
    invoice.customerPhone ? `▫️ تلفن: <code>${toPersianDigits(invoice.customerPhone)}</code>` : '',
    `▫️ تاریخ صدور: ${toPersianDigits(invoice.date)}`,
    registrarName
      ? `▫️ ثبت‌کننده: <b>${escapeTelegramHtml(registrarName)}</b>${creatorInfo.role ? ` (${escapeTelegramHtml(creatorInfo.role)})` : ''}`
      : '',
    creatorInfo.hasCreator && creatorInfo.phone
      ? `▫️ تلفن بخش فروش: <code>${toPersianDigits(creatorInfo.phone)}</code>`
      : '',
    ...(itemsLines.length > 0 ? itemsLines : [`▫️ تعداد اقلام: ${toPersianDigits(invoice.items.length)} قلم کالا`]),
    `▫️ مبلغ برآورد: <b>${toPersianDigits(formatPrice(invoice.finalTotal, ''))} ${currency}</b>`,
    `▫️ وضعیت: ⏳ در انتظار تایید مشتری`,
    invoice.notes ? `▫️ توضیحات: <i>«${escapeTelegramHtml(invoice.notes)}»</i>` : '',
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

/**
 * گزارش هشدار و یادآوری پیگیری پیش‌فاکتور پس از گذشت ۷ روز جهت پیگیری و تبدیل به فاکتور فروش
 */
export function formatProformaFollowUpWarningReport(invoice: Invoice, daysPassed: number, settings?: StoreSettings): string {
  const store = settings?.storeName || 'سامانه حسابداری و بازرگانی';
  const currency = settings?.currency || 'تومان';
  const creatorInfo = resolveInvoiceCreatorInfo(invoice);

  const itemsSummary: string[] = [];
  if (invoice.items && invoice.items.length > 0) {
    itemsSummary.push(`📦 <b>اقلام پیش‌فاکتور (${toPersianDigits(invoice.items.length)} قلم):</b>`);
    invoice.items.slice(0, 10).forEach((item, index) => {
      const num = toPersianDigits(index + 1);
      const name = item.productName || item.name || 'کالای بدون عنوان';
      const qty = toPersianDigits(item.quantity);
      const unit = item.unit ? ` ${item.unit}` : '';
      itemsSummary.push(`  ▫️ ${num}. ${escapeTelegramHtml(name)}: ${qty}${escapeTelegramHtml(unit)}`);
    });
    if (invoice.items.length > 10) {
      itemsSummary.push(`  ▫️ <i>... و ${toPersianDigits(invoice.items.length - 10)} قلم دیگر</i>`);
    }
  }

  const lines = [
    `⚠️ <b>هشدار پیگیری پیش‌فاکتور (گذشت ${toPersianDigits(daysPassed)} روز)</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📋 <b>پیش‌فاکتور شماره:</b> <code>#${toPersianDigits(invoice.invoiceNumber)}</code>`,
    `👤 <b>مشتری / طرف حساب:</b> <b>${escapeTelegramHtml(invoice.customerName)}</b>`,
    invoice.customerPhone ? `📞 <b>شماره تماس:</b> <code>${toPersianDigits(invoice.customerPhone)}</code>` : '',
    creatorInfo.hasCreator && creatorInfo.name
      ? `👨‍💼 <b>ثبت‌کننده پیش‌فاکتور:</b> <b>${escapeTelegramHtml(creatorInfo.name)}</b>`
      : '',
    `📅 <b>تاریخ صدور:</b> ${toPersianDigits(invoice.date)} (<b>${toPersianDigits(daysPassed)} روز گذشته</b>)`,
    `💰 <b>مبلغ کل:</b> <b>${toPersianDigits(formatPrice(invoice.finalTotal, ''))} ${currency}</b>`,
    ...(itemsSummary.length > 0 ? itemsSummary : [`📦 تعداد اقلام: ${toPersianDigits(invoice.items?.length || 0)} قلم`]),
    `━━━━━━━━━━━━━━━━━━━━`,
    `🔔 <b>اقدام لازم:</b>`,
    `بیش از ۷ روز از صدور این پیش‌فاکتور سپری شده است. لطفاً جهت پیگیری سفارش با مشتری تماس حاصل فرمایید تا در صورت تایید، آن را به <b>فاکتور فروش</b> تبدیل فرمایید.`,
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);

  return lines.join('\n');
}

/**
 * گزارش متنی صدور حواله ورود کالا به انبار
 */
export function formatInboundReceiptIssueTextReport(receipt: InboundReceipt, settings?: StoreSettings): string {
  const store = settings?.storeName || 'سامانه بازرگانی و انبارداری';
  const warehouse = settings?.originWarehouseName || 'انبار مرکزی';
  const registrarName = resolveTelegramRegistrarName(
    receipt.createdByName || receipt.voiceSender?.firstName || receipt.voiceSender?.username,
    receipt.createdById,
    true
  );
  const lines = [
    `📥 <b>گزارش صدور حواله ورود کالا به انبار</b>`,
    `▫️ شماره حواله: <code>#${escapeTelegramHtml(toPersianDigits(receipt.receiptNumber))}</code>`,
    `▫️ تامین‌کننده: <b>${escapeTelegramHtml(receipt.supplierName)}</b>`,
    receipt.purchaseInvoiceNumber && receipt.purchaseInvoiceNumber.trim()
      ? `▫️ فاکتور خرید متناظر: <code>${escapeTelegramHtml(toPersianDigits(receipt.purchaseInvoiceNumber))}</code>`
      : '',
    `▫️ انبار مقصد: ${escapeTelegramHtml(warehouse)}`,
    `▫️ تعداد اقلام وارده: ${toPersianDigits(receipt.items.length)} قلم (${toPersianDigits(receipt.totalExpectedQuantity)} واحد)`,
    `▫️ تاریخ صدور: ${escapeTelegramHtml(toPersianDigits(receipt.date))}`,
    registrarName ? `▫️ ثبت‌کننده: <b>${escapeTelegramHtml(registrarName)}</b>` : '',
    `▫️ وضعیت: ⏳ در انتظار شمارش و تایید انباردار`,
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

/**
 * گزارش متنی تایید و تخلیه ورود کالا به انبار
 */
export function formatInboundReceiptConfirmTextReport(receipt: InboundReceipt, settings?: StoreSettings): string {
  const store = settings?.storeName || 'سامانه بازرگانی و انبارداری';
  const hasDiscrepancy = receipt.status === 'has_discrepancy' || receipt.totalDiscrepancy !== 0;
  const verifierName = resolveTelegramRegistrarName(receipt.verifiedBy, undefined, true);
  const registrarName = resolveTelegramRegistrarName(
    receipt.createdByName || receipt.voiceSender?.firstName || receipt.voiceSender?.username,
    receipt.createdById,
    false
  );

  const itemsLines: string[] = [];
  if (Array.isArray(receipt.items) && receipt.items.length > 0) {
    itemsLines.push(`📦 <b>اقلام تاییدشده (${toPersianDigits(receipt.items.length)} ردیف):</b>`);
    receipt.items.slice(0, 12).forEach((item, idx) => {
      const unit = item.unit ? ` ${escapeTelegramHtml(item.unit)}` : '';
      const diffNote =
        item.discrepancy !== 0
          ? ` (${item.discrepancy > 0 ? '+' : ''}${toPersianDigits(item.discrepancy)} مغایرت)`
          : '';
      itemsLines.push(
        `  ▫️ ${toPersianDigits(idx + 1)}. <b>${escapeTelegramHtml(item.productName)}</b>: ${toPersianDigits(item.receivedQuantity)}${unit}${diffNote}`
      );
    });
    if (receipt.items.length > 12) {
      itemsLines.push(`  ▫️ <i>... و ${toPersianDigits(receipt.items.length - 12)} قلم دیگر</i>`);
    }
  }

  const lines = [
    `✅ <b>گزارش تایید ورود و تخلیه کالا در انبار</b>`,
    `▫️ شماره حواله: <code>#${escapeTelegramHtml(toPersianDigits(receipt.receiptNumber))}</code>`,
    `▫️ تامین‌کننده: <b>${escapeTelegramHtml(receipt.supplierName)}</b>`,
    receipt.purchaseInvoiceNumber && receipt.purchaseInvoiceNumber.trim()
      ? `▫️ فاکتور خرید: <code>${escapeTelegramHtml(toPersianDigits(receipt.purchaseInvoiceNumber))}</code>`
      : '',
    `▫️ وضعیت شمارش: ${hasDiscrepancy ? `⚠️ تایید با مغایرت (${toPersianDigits(Math.abs(receipt.totalDiscrepancy))} واحد ${receipt.totalDiscrepancy < 0 ? 'کسری' : 'مازاد'})` : '✅ تایید کامل و ثبت قطعی در کاردکس'}`,
    `▫️ تعداد تحویل‌شده: <b>${toPersianDigits(receipt.totalReceivedQuantity)} از ${toPersianDigits(receipt.totalExpectedQuantity)} واحد</b>`,
    ...itemsLines,
    verifierName ? `▫️ انباردار تاییدکننده: <b>${escapeTelegramHtml(verifierName)}</b>` : '',
    registrarName && registrarName !== verifierName ? `▫️ ثبت‌کننده اولیه: <b>${escapeTelegramHtml(registrarName)}</b>` : '',
    receipt.verifiedDate ? `▫️ زمان تایید: ${escapeTelegramHtml(toPersianDigits(receipt.verifiedDate))}` : '',
    receipt.warehouseNotes ? `▫️ یادداشت انباردار: <i>«${escapeTelegramHtml(receipt.warehouseNotes)}»</i>` : '',
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

/**
 * گزارش متنی صدور حواله خروج کالا از انبار
 */
export function formatExitSlipIssueTextReport(
  invoice: Invoice,
  exitSlipNumber?: string,
  settings?: StoreSettings,
  currentUser?: AppUser
): string {
  const store = settings?.storeName || 'سامانه بازرگانی و انبارداری';
  const warehouse = settings?.originWarehouseName || 'انبار مرکزی';
  const creatorInfo = resolveInvoiceCreatorInfo(invoice);
  const registrarName =
    (currentUser?.fullName || currentUser?.name || currentUser?.username || '').trim() ||
    creatorInfo.name ||
    resolveTelegramRegistrarName(invoice.updatedByName, invoice.updatedById, true);
  const lines = [
    `📤 <b>گزارش صدور حواله خروج کالا</b>`,
    `▫️ فاکتور متناظر: <code>${toPersianDigits(invoice.invoiceNumber)}</code>`,
    exitSlipNumber ? `▫️ شماره حواله خروج: <code>${toPersianDigits(exitSlipNumber)}</code>` : '',
    `▫️ انبار مبدأ: ${escapeTelegramHtml(warehouse)}`,
    `▫️ خریدار: <b>${escapeTelegramHtml(invoice.customerName)}</b>`,
    invoice.customerPhone ? `▫️ تلفن خریدار: <code>${toPersianDigits(invoice.customerPhone)}</code>` : '',
    `▫️ تعداد اقلام حواله: ${toPersianDigits(invoice.items.length)} قلم کالا`,
    `▫️ تاریخ صدور: ${toPersianDigits(invoice.date)}`,
    registrarName ? `▫️ ثبت‌کننده: <b>${escapeTelegramHtml(registrarName)}</b>` : '',
    `▫️ وضعیت: ⏳ در انتظار بارگیری و تحویل نهایی`,
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

/**
 * گزارش متنی تایید خروج و تحویل بار به راننده / مشتری
 */
export function formatExitSlipConfirmTextReport(
  invoice: Invoice,
  slipLog: ExitSlipData,
  settings?: StoreSettings,
  currentUser?: AppUser
): string {
  const store = settings?.storeName || 'سامانه بازرگانی و انبارداری';
  const warehouse = settings?.originWarehouseName || 'انبار مرکزی';
  const creatorInfo = resolveInvoiceCreatorInfo(invoice);
  const delivererName =
    (slipLog.deliveredBy || '').trim() ||
    (currentUser?.fullName || currentUser?.name || currentUser?.username || '').trim() ||
    getActiveUserDisplayName();
  const progress = getExitSlipItemProgress(invoice, slipLog);
  const latestBatch = progress.batches.length > 0 ? progress.batches[progress.batches.length - 1] : null;
  const isPartial = progress.status === 'partial';
  const batchLines: string[] = [];
  if (latestBatch && (isPartial || progress.batches.length > 1)) {
    batchLines.push(`📦 <b>اقلام تحویلی این نوبت (مرحله ${toPersianDigits(latestBatch.batchNumber)}):</b>`);
    latestBatch.items.forEach((bi) => {
      batchLines.push(
        `  ▫️ ${escapeTelegramHtml(bi.productName)}${bi.variantName ? ` (${escapeTelegramHtml(bi.variantName)})` : ''}: <b>${toPersianDigits(bi.quantity)} ${escapeTelegramHtml(bi.unit || 'عدد')}</b>`
      );
    });
    if (isPartial) {
      batchLines.push(`⏳ <b>باقیمانده در انبار:</b> ${toPersianDigits(progress.totalRemaining)} از ${toPersianDigits(progress.totalOrdered)} واحد`);
    }
  }

  const lines = [
    isPartial
      ? `📦 <b>گزارش تحویل جزئی / مرحله‌ای بار از انبار (مرحله ${toPersianDigits(latestBatch?.batchNumber || 1)})</b>`
      : `🚚 <b>گزارش تایید تحویل و خروج قطعی از انبار</b>`,
    `▫️ فاکتور فروش: <code>${toPersianDigits(invoice.invoiceNumber)}</code>`,
    `▫️ انبار مبدأ: ${escapeTelegramHtml(warehouse)}`,
    `▫️ تحویل‌گیرنده: <b>${escapeTelegramHtml(slipLog.receiverName || invoice.customerName)}</b>`,
    (slipLog.receiverPhone || invoice.customerPhone) ? `▫️ تلفن تماس: <code>${toPersianDigits(slipLog.receiverPhone || invoice.customerPhone || '')}</code>` : '',
    slipLog.vehicleInfo ? `▫️ مشخصات خودرو / باربری: <b>${escapeTelegramHtml(toPersianDigits(slipLog.vehicleInfo))}</b>` : '',
    ...batchLines,
    delivererName ? `▫️ انباردار تحویل‌دهنده: <b>${escapeTelegramHtml(delivererName)}</b>` : '',
    creatorInfo.hasCreator && creatorInfo.name && creatorInfo.name !== delivererName
      ? `▫️ ثبت‌کننده فاکتور: <b>${escapeTelegramHtml(creatorInfo.name)}</b>`
      : '',
    slipLog.deliveredAt ? `▫️ زمان خروج بار: ${toPersianDigits(slipLog.deliveredAt)}` : '',
    slipLog.deliveryNotes ? `▫️ توضیحات: <i>«${escapeTelegramHtml(slipLog.deliveryNotes)}»</i>` : '',
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

const PAYMENT_METHOD_MAP: Record<string, string> = {
  cash: 'نقدی',
  transfer: 'واریز بانکی / پایا / کارت‌به‌کارت',
  pos: 'دستگاه کارتخوان (POS)',
  cheque: 'چک بانکی',
  card: 'کارت‌به‌کارت',
  credit: 'نسیه / حساب دفتری',
  other: 'سایر / توافقی',
};

/**
 * فرمت پیام تلگرام برای دریافت مبلغ از مشتری (واریزی / چک / تسویه)
 */
export function formatCustomerPaymentTelegramReport(
  txn: CustomerTransaction,
  customer?: Customer | null,
  settings?: StoreSettings,
  balanceAfter?: number
): string {
  const store = settings?.storeName || 'سامانه حسابداری و بازرگانی';
  const currency = settings?.currency || 'تومان';
  const methodLabel = txn.paymentMethod
    ? PAYMENT_METHOD_MAP[txn.paymentMethod] || txn.paymentMethod
    : 'واریز بانکی / نقدی';

  const registrarName = resolveTelegramRegistrarName(txn.recordedBy, undefined, true);

  const lines = [
    `💵 <b>رسید دریافت وجه از مشتری</b>`,
    `▫️ نام خریدار: <b>${escapeTelegramHtml(txn.customerName)}</b>`,
    customer?.phone ? `▫️ شماره تماس: <code>${toPersianDigits(customer.phone)}</code>` : '',
    `▫️ مبلغ دریافتی: <b>${toPersianDigits(formatPrice(txn.amount, ''))} ${currency}</b>`,
    `▫️ روش دریافت: <b>${escapeTelegramHtml(methodLabel)}</b>`,
    txn.title ? `▫️ بابت / عنوان سند: <i>«${escapeTelegramHtml(txn.title)}»</i>` : '',
    txn.invoiceNumber ? `▫️ مربوط به فاکتور: شماره <code>${toPersianDigits(txn.invoiceNumber)}</code>` : '',
    txn.trackingNumber ? `▫️ شماره پیگیری / ارجاع / صیادی: <code>${toPersianDigits(txn.trackingNumber)}</code>` : '',
    txn.bankName ? `▫️ حساب / بانک مقصد: <b>${escapeTelegramHtml(txn.bankName)}</b>` : '',
    txn.chequeDueDate ? `▫️ سررسید چک: <b>${toPersianDigits(txn.chequeDueDate)}</b>` : '',
    `▫️ تاریخ ثبت: ${toPersianDigits(txn.date)}`,
    balanceAfter !== undefined
      ? `▫️ وضعیت مانده حساب مشتری: <b>${
          balanceAfter > 0
            ? `${toPersianDigits(formatPrice(balanceAfter, ''))} ${currency} (بدهکار)`
            : balanceAfter < 0
            ? `${toPersianDigits(formatPrice(Math.abs(balanceAfter), ''))} ${currency} (بستانکار/طلبکار)`
            : '✅ تسویه حساب کامل (صفر)'
        }</b>`
      : '',
    registrarName ? `▫️ ثبت‌کننده: <b>${escapeTelegramHtml(registrarName)}</b>` : '',
    txn.notes ? `▫️ توضیحات: <i>«${escapeTelegramHtml(txn.notes)}»</i>` : '',
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);

  return lines.join('\n');
}

/**
 * فرمت پیام تلگرام برای پرداخت مبلغ به تامین‌کننده (پرداختی / تسویه فاکتور خرید)
 */
export function formatSupplierPaymentTelegramReport(params: {
  supplierName: string;
  supplierPhone?: string;
  amount: number;
  paymentMethod?: string;
  trackingNumber?: string;
  bankName?: string;
  chequeDueDate?: string;
  invoiceNumber?: string;
  date?: string;
  title?: string;
  notes?: string;
  recordedBy?: string;
  settings?: StoreSettings;
  balanceAfter?: number;
}): string {
  const store = params.settings?.storeName || 'سامانه حسابداری و بازرگانی';
  const currency = params.settings?.currency || 'تومان';
  const methodLabel = params.paymentMethod
    ? PAYMENT_METHOD_MAP[params.paymentMethod] || params.paymentMethod
    : 'واریز بانکی / نقدی';
  const registrarName = resolveTelegramRegistrarName(params.recordedBy, undefined, true);

  const lines = [
    `💳 <b>رسید پرداخت وجه به تامین‌کننده</b>`,
    `▫️ تامین‌کننده / فروشنده: <b>${escapeTelegramHtml(params.supplierName)}</b>`,
    params.supplierPhone ? `▫️ شماره تماس: <code>${toPersianDigits(params.supplierPhone)}</code>` : '',
    `▫️ مبلغ پرداختی: <b>${toPersianDigits(formatPrice(params.amount, ''))} ${currency}</b>`,
    `▫️ روش پرداخت: <b>${escapeTelegramHtml(methodLabel)}</b>`,
    params.title ? `▫️ بابت / عنوان سند: <i>«${escapeTelegramHtml(params.title)}»</i>` : '',
    params.invoiceNumber ? `▫️ مربوط به فاکتور خرید: شماره <code>${toPersianDigits(params.invoiceNumber)}</code>` : '',
    params.trackingNumber ? `▫️ شماره پیگیری / ارجاع / چک: <code>${toPersianDigits(params.trackingNumber)}</code>` : '',
    params.bankName ? `▫️ بانک / حساب مبدأ: <b>${escapeTelegramHtml(params.bankName)}</b>` : '',
    params.chequeDueDate ? `▫️ تاریخ سررسید چک: <b>${toPersianDigits(params.chequeDueDate)}</b>` : '',
    `▫️ تاریخ پرداخت: ${toPersianDigits(params.date || getCurrentJalaliDate())}`,
    params.balanceAfter !== undefined
      ? `▫️ وضعیت مانده با تامین‌کننده: <b>${
          params.balanceAfter < 0
            ? `${toPersianDigits(formatPrice(Math.abs(params.balanceAfter), ''))} ${currency} (طلبکار از ما)`
            : params.balanceAfter > 0
            ? `${toPersianDigits(formatPrice(params.balanceAfter, ''))} ${currency} (بدهکار به ما)`
            : '✅ تسویه حساب کامل (صفر)'
        }</b>`
      : '',
    registrarName ? `▫️ ثبت‌کننده: <b>${escapeTelegramHtml(registrarName)}</b>` : '',
    params.notes ? `▫️ توضیحات: <i>«${escapeTelegramHtml(params.notes)}»</i>` : '',
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);

  return lines.join('\n');
}

/**
 * Generate Invoice PDF Blob whether the invoice modal is currently open or not.
 */
export async function generateInvoicePdfBlob(
  invoice: Invoice,
  passedSettings?: StoreSettings
): Promise<{ success: boolean; blob?: Blob; file?: File; error?: string }> {
  const settings = StorageService.getSettings() || passedSettings;
  const filename = getInvoicePdfFilename(invoice, { includeExtension: true });
  const quality = (settings?.pdfInvoiceQuality as any) || 'standard';
  const pageSize = settings?.telegramInvoicePageSize || 'a4';
  const orientation = settings?.telegramInvoiceOrientation || 'portrait';
  const isA5 = pageSize === 'a5';
  const isLandscape = orientation === 'landscape';

  let containerWidth = '820px';
  let containerMinHeight = '1173px';
  if (isA5) {
    if (isLandscape) {
      containerWidth = '900px';
      containerMinHeight = '626px';
    } else {
      containerWidth = '620px';
      containerMinHeight = '891px';
    }
  } else {
    if (isLandscape) {
      containerWidth = '1180px';
      containerMinHeight = '825px';
    } else {
      containerWidth = '820px';
      containerMinHeight = '1173px';
    }
  }

  // Create an offscreen container in the DOM:
  // Positioned offscreen cleanly, fully accessible for html2canvas
  const container = document.createElement('div');
  const containerId = `telegram-offscreen-invoice-${Date.now()}`;
  container.id = containerId;
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0px';
  container.style.width = containerWidth;
  container.style.minHeight = containerMinHeight;
  container.style.backgroundColor = '#ffffff';
  container.style.zIndex = '-9999';
  container.style.pointerEvents = 'none';
  container.style.opacity = '1';
  container.dir = 'rtl';
  document.body.appendChild(container);

  const root = createRoot(container);
  try {
    const invoiceTemplate = settings?.telegramInvoiceTemplate || 'standard';
    const InvoiceComponent = invoiceTemplate === 'simple' ? SimpleInvoiceLayout : StandardInvoiceLayout;
    const creatorInfo = resolveInvoiceCreatorInfo(invoice);
    const enrichedInvoice: Invoice = {
      ...invoice,
      createdByName: creatorInfo.name || invoice.createdByName,
      createdByRole: creatorInfo.role || invoice.createdByRole,
      createdByPhone: creatorInfo.phone || invoice.createdByPhone,
      createdByUsername: creatorInfo.username || invoice.createdByUsername,
    };

    root.render(
      React.createElement(
        'div',
        {
          id: 'printable-invoice-offscreen',
          'data-invoice-id': invoice.id,
          style: {
            width: containerWidth,
            minHeight: containerMinHeight,
            backgroundColor: '#ffffff',
            padding: isA5
              ? (isLandscape ? '12px 16px 24px 16px' : '14px 16px 28px 16px')
              : (isLandscape ? '16px 22px 32px 22px' : '20px 24px 40px 24px'),
            border: 'none',
            outline: 'none',
            boxShadow: 'none',
            boxSizing: 'border-box',
            direction: 'rtl',
          },
        },
        React.createElement(InvoiceComponent, {
          invoice: enrichedInvoice,
          settings: settings as StoreSettings,
          pageSize,
          orientation,
        })
      )
    );

    // Wait briefly for browser layout after flushSync
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (document.fonts) {
      try {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 80)),
        ]);
      } catch {}
    }

    const { generatePdfBlob } = await import('./pdfHelper');
    const result = await generatePdfBlob(containerId, filename, {
      pageSize,
      orientation,
      documentType: 'invoice',
      quality,
      author: creatorInfo.hasCreator ? creatorInfo.name : settings?.storeName,
      creator: creatorInfo.hasCreator ? creatorInfo.name : settings?.storeName,
    });

    return result;
  } catch (err: any) {
    console.error('[generateInvoicePdfBlob] Error:', err);
    return {
      success: false,
      error: 'خطا در ایجاد خودکار فایل PDF فاکتور: ' + (err?.message || ''),
    };
  } finally {
    setTimeout(() => {
      try {
        root.unmount();
        container.remove();
      } catch (e) {
        console.warn('Offscreen cleanup warning:', e);
      }
    }, 500);
  }
}

/**
 * Generate Exit Slip PDF Blob whether the exit slip modal is currently open or not.
 */
export async function generateExitSlipPdfBlob(
  invoice: Invoice,
  slipLog: ExitSlipData,
  passedSettings?: StoreSettings,
  currentUser?: AppUser
): Promise<{ success: boolean; blob?: Blob; file?: File; error?: string }> {
  const settings = StorageService.getSettings() || passedSettings;
  const filename = `برگه_خروج_انبار_فاکتور_${invoice.invoiceNumber}.pdf`;
  const quality = (settings?.pdfExitSlipQuality as any) || 'high';
  const pageSize = settings?.telegramExitSlipPageSize || 'a4';
  const orientation = settings?.telegramExitSlipOrientation || 'portrait';
  const isA5 = pageSize === 'a5';
  const isLandscape = orientation === 'landscape';

  let containerWidth = '820px';
  let containerMinHeight = '1175px';
  if (isA5) {
    if (isLandscape) {
      containerWidth = '900px';
      containerMinHeight = '625px';
    } else {
      containerWidth = '620px';
      containerMinHeight = '892px';
    }
  } else {
    if (isLandscape) {
      containerWidth = '1180px';
      containerMinHeight = '824px';
    } else {
      containerWidth = '820px';
      containerMinHeight = '1175px';
    }
  }

  // Create an offscreen container in the DOM:
  const container = document.createElement('div');
  const containerId = `telegram-offscreen-exit-slip-${Date.now()}`;
  container.id = containerId;
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0px';
  container.style.width = containerWidth;
  container.style.minHeight = containerMinHeight;
  container.style.backgroundColor = '#ffffff';
  container.style.zIndex = '-9999';
  container.style.pointerEvents = 'none';
  container.style.opacity = '1';
  container.dir = 'rtl';
  document.body.appendChild(container);

  const originWarehouseName =
    settings?.originWarehouseName ||
    settings?.warehouses?.find((w) => w.id === settings?.defaultWarehouseId)?.name ||
    'انبار مرکزی';
  const slipNumber = StorageService.getOrAssignExitSlipNumber(invoice.id, invoice.invoiceNumber);
  const issuedTime = getCurrentJalaliTime();
  const totalUnits = (invoice.items || []).reduce((sum, item) => sum + (Number(item?.quantity) || 0), 0);

  const root = createRoot(container);
  try {
    const exitSlipTemplate = settings?.telegramExitSlipTemplate || 'standard';
    const ExitSlipComponent = exitSlipTemplate === 'simple' ? SimpleExitSlipLayout : StandardExitSlipLayout;

    root.render(
      React.createElement(
        'div',
        {
          id: 'printable-exit-slip-offscreen',
          'data-invoice-id': invoice.id,
          style: {
            width: containerWidth,
            minHeight: containerMinHeight,
            backgroundColor: '#ffffff',
            padding: isA5 ? '16px' : '24px',
            boxSizing: 'border-box',
            direction: 'rtl',
          },
        },
        React.createElement(ExitSlipComponent, {
          invoice,
          settings: settings as StoreSettings,
          slipLog,
          currentUser,
          slipNumber,
          issuedTime,
          originWarehouseName,
          totalUnits,
          pageSize,
          orientation,
        })
      )
    );

    await new Promise((resolve) => setTimeout(resolve, 60));
    if (document.fonts) {
      try {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 80)),
        ]);
      } catch {}
    }

    const { generatePdfBlob } = await import('./pdfHelper');
    const result = await generatePdfBlob(containerId, filename, {
      pageSize,
      orientation,
      documentType: 'exit_slip',
      quality,
    });

    return result;
  } catch (err: any) {
    console.error('[generateExitSlipPdfBlob] Error:', err);
    return {
      success: false,
      error: 'خطا در ایجاد خودکار فایل PDF حواله خروج: ' + (err?.message || ''),
    };
  } finally {
    setTimeout(() => {
      try {
        root.unmount();
        container.remove();
      } catch (e) {
        console.warn('Offscreen cleanup warning:', e);
      }
    }, 500);
  }
}

/**
 * Generate Inbound Receipt PDF Blob whether the print modal is currently open or not.
 */
export async function generateInboundReceiptPdfBlob(
  receipt: InboundReceipt,
  passedSettings?: StoreSettings,
  currentUser?: AppUser
): Promise<{ success: boolean; blob?: Blob; file?: File; error?: string }> {
  const settings = StorageService.getSettings() || passedSettings;
  const filename = `رسید_ورود_انبار_${receipt.receiptNumber}.pdf`;

  // If the print modal is currently open in the DOM, reuse its visible layout directly
  const existingEl = document.getElementById('printable-inbound-receipt');
  if (existingEl) {
    const { generatePdfBlob } = await import('./pdfHelper');
    return generatePdfBlob('printable-inbound-receipt', filename, {
      pageSize: 'a4',
      orientation: 'portrait',
      documentType: 'exit_slip',
      quality: 'standard',
    });
  }

  const containerWidth = '820px';
  const containerMinHeight = '1175px';
  const container = document.createElement('div');
  const containerId = `telegram-offscreen-inbound-receipt-${Date.now()}`;
  container.id = containerId;
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0px';
  container.style.width = containerWidth;
  container.style.minHeight = containerMinHeight;
  container.style.backgroundColor = '#ffffff';
  container.style.zIndex = '-9999';
  container.style.pointerEvents = 'none';
  container.style.opacity = '1';
  container.dir = 'rtl';
  document.body.appendChild(container);

  const root = createRoot(container);
  try {
    root.render(
      React.createElement(
        'div',
        {
          id: 'printable-inbound-receipt-offscreen',
          'data-inbound-receipt-id': receipt.id,
          style: {
            width: containerWidth,
            minHeight: containerMinHeight,
            backgroundColor: '#ffffff',
            padding: '24px',
            boxSizing: 'border-box',
            direction: 'rtl',
          },
        },
        React.createElement(InboundReceiptPrintLayout, {
          id: 'printable-inbound-receipt-layout-offscreen',
          receipt,
          settings: settings as StoreSettings,
          currentUser,
          pageSize: 'a4',
          orientation: 'portrait',
          className: 'shadow-none border-none',
        })
      )
    );

    await new Promise((resolve) => setTimeout(resolve, 60));
    if (document.fonts) {
      try {
        await Promise.race([
          document.fonts.ready,
          new Promise((resolve) => setTimeout(resolve, 80)),
        ]);
      } catch {}
    }

    const { generatePdfBlob } = await import('./pdfHelper');
    const result = await generatePdfBlob(containerId, filename, {
      pageSize: 'a4',
      orientation: 'portrait',
      documentType: 'exit_slip',
      quality: 'standard',
    });

    return result;
  } catch (err: any) {
    console.error('[generateInboundReceiptPdfBlob] Error:', err);
    return {
      success: false,
      error: 'خطا در ایجاد خودکار فایل PDF رسید ورود: ' + (err?.message || ''),
    };
  } finally {
    setTimeout(() => {
      try {
        root.unmount();
        container.remove();
      } catch (e) {
        console.warn('Offscreen cleanup warning:', e);
      }
    }, 500);
  }
}

/**
 * Automatically send Invoice or Proforma Report to Telegram Bot (Text, PDF, or Both)
 */
export async function autoSendInvoiceReportToTelegram(
  invoice: Invoice,
  passedSettings?: StoreSettings,
  callbacks?: {
    onStart?: () => void;
    onSuccess?: (msg: string) => void;
    onError?: (err: string) => void;
  },
  options?: {
    forceProformaConvert?: boolean;
  }
): Promise<boolean> {
  const settings = StorageService.getSettings() || passedSettings;
  if (!settings?.telegramBotEnabled) {
    return false;
  }

  // بررسی فعال بودن نوع فاکتور در تنظیمات
  if (invoice.isProforma) {
    const isProformaEnabled = settings.telegramAutoSendProforma ?? (settings.telegramAutoSendOnlyConfirmed === false);
    if (!isProformaEnabled) {
      return false;
    }
  } else {
    const isInvoiceEnabled =
      Boolean(settings.telegramAutoSendInvoice) ||
      (Boolean(options?.forceProformaConvert) && settings.telegramAutoSendOnProformaConvert !== false);
    if (!isInvoiceEnabled) {
      return false;
    }
  }

  const botToken = settings.telegramBotToken?.trim() || '';
  const hasBotToken = hasTelegramBotTokenAvailable(settings);
  const primaryChatId = (settings.telegramChatId || '').trim();
  const customerChatId = (invoice.telegramChatId || '').trim();
  const targetChatId = (customerChatId && settings.telegramAutoSendCustomerDirect !== false) 
    ? customerChatId 
    : primaryChatId;

  if (!hasBotToken || !targetChatId) {
    const missing = !hasBotToken ? 'توکن ربات' : 'شناسه چت مقصد';
    console.warn(`[Telegram Auto-Send] ${missing} تنظیم نشده است.`);
    callbacks?.onError?.(`ارسال به تلگرام ناموفق بود: ${missing} در تنظیمات وارد نشده است.`);
    return false;
  }

  const sendMode = settings.telegramSendMode || 'text_only';
  const isTextOnly = sendMode === 'text_only' || (sendMode as string) === 'text';
  const isBoth = sendMode === 'both';
  const isFileOnly =
    sendMode === 'pdf_with_caption' ||
    (sendMode as string) === 'file' ||
    (sendMode as string) === 'pdf' ||
    (!isTextOnly && !isBoth);

  try {
    callbacks?.onStart?.();

    // ۱. حالت فقط متنی (اگر تنظیم روی متن بود -> فقط بصورت متنی)
    if (isTextOnly) {
      const textReport = invoice.isProforma
        ? formatProformaTextReport(invoice, settings)
        : formatInvoiceTextReport(invoice, settings);

      const res = await sendTelegramTextMessage({
        botToken,
        chatId: targetChatId,
        text: textReport,
      });

      if (!res.success) {
        callbacks?.onError?.(res.error || 'خطا در ارسال گزارش متنی به تلگرام');
        return false;
      }

      // در صورت ارسال مستقیم به مشتری، نسخه رونوشت به کانال اصلی فروشگاه
      if (targetChatId !== primaryChatId && primaryChatId) {
        sendTelegramTextMessage({
          botToken,
          chatId: primaryChatId,
          text: textReport + '\n\n📢 <i>نسخه رونوشت به کانال فروشگاه</i>',
        }).catch((e) => console.warn(e));
      }

      const successMsg = `گزارش متنی ${invoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${invoice.invoiceNumber} با موفقیت به تلگرام ارسال گردید.`;
      callbacks?.onSuccess?.(successMsg);
      StorageService.logActivity({
        category: 'system',
        actionType: 'telegram_auto_sent',
        actionTitle: `ارسال گزارش متنی ${invoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} به تلگرام`,
        details: `گزارش متنی ${invoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${invoice.invoiceNumber} به چت (${targetChatId}) ارسال شد.`,
      });
      return true;
    }

    // ۲. حالت فقط فایل (اگر تنظیم روی فایل بود -> فقط بصورت فایل با کپشن)
    if (isFileOnly) {
      const pdfResult = await generateInvoicePdfBlob(invoice, settings);
      if (!pdfResult.success || !pdfResult.blob) {
        const errorDesc = pdfResult.error || 'خطا در ایجاد فایل PDF فاکتور';
        console.error('[Telegram Auto-Send] File-only PDF generation failed:', errorDesc);
        callbacks?.onError?.(`تولید فایل PDF فاکتور با خطا مواجه شد: ${errorDesc}`);
        return false;
      }

      const filename = getInvoicePdfFilename(invoice, { includeExtension: true });
      const caption = formatInvoiceTelegramCaption(invoice, settings);

      const sendResult = await sendPdfToTelegram({
        botToken,
        chatId: targetChatId,
        pdfBlob: pdfResult.blob,
        filename,
        caption,
      });

      if (!sendResult.success) {
        callbacks?.onError?.(sendResult.error || 'خطا در ارسال فایل PDF فاکتور به تلگرام');
        return false;
      }

      // رونوشت به کانال اصلی فروشگاه در صورت ارسال مستقیم به مشتری
      if (targetChatId !== primaryChatId && primaryChatId) {
        sendPdfToTelegram({
          botToken,
          chatId: primaryChatId,
          pdfBlob: pdfResult.blob,
          filename,
          caption: caption + '\n\n📢 <i>نسخه رونوشت به کانال فروشگاه</i>',
        }).catch((e) => console.warn(e));
      }

      const successMsg = `فایل PDF ${invoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${invoice.invoiceNumber} با موفقیت به تلگرام ارسال شد.`;
      callbacks?.onSuccess?.(successMsg);
      StorageService.logActivity({
        category: 'system',
        actionType: 'telegram_auto_sent',
        actionTitle: `ارسال فایل PDF ${invoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} به تلگرام`,
        details: `فایل PDF «${filename}» شماره ${invoice.invoiceNumber} به تلگرام (${targetChatId}) ارسال شد.`,
      });
      return true;
    }

    // ۳. حالت هر دو (اگر تنظیم روی هر دو بود -> فایل PDF + گزارش متنی تفکیک‌شده)
    if (isBoth) {
      const pdfResult = await generateInvoicePdfBlob(invoice, settings);
      const textReport = invoice.isProforma
        ? formatProformaTextReport(invoice, settings)
        : formatInvoiceTextReport(invoice, settings);

      let pdfSent = false;
      let filename = '';

      if (pdfResult.success && pdfResult.blob) {
        filename = getInvoicePdfFilename(invoice, { includeExtension: true });
        const caption = formatInvoiceTelegramCaption(invoice, settings);
        const sendPdfRes = await sendPdfToTelegram({
          botToken,
          chatId: targetChatId,
          pdfBlob: pdfResult.blob,
          filename,
          caption,
        });

        if (sendPdfRes.success) {
          pdfSent = true;
          // رونوشت فایل PDF به کانال اصلی فروشگاه
          if (targetChatId !== primaryChatId && primaryChatId) {
            sendPdfToTelegram({
              botToken,
              chatId: primaryChatId,
              pdfBlob: pdfResult.blob,
              filename,
              caption: caption + '\n\n📢 <i>نسخه رونوشت به کانال فروشگاه</i>',
            }).catch((e) => console.warn(e));
          }
        } else {
          console.error('[Telegram Auto-Send] Failed to send PDF in both mode:', sendPdfRes.error);
        }
      } else {
        console.error('[Telegram Auto-Send] PDF blob generation failed in both mode:', pdfResult.error);
      }

      // ارسال پیام متنی مجزا و تفکیک‌شده
      const sendTextRes = await sendTelegramTextMessage({
        botToken,
        chatId: targetChatId,
        text: textReport,
      });

      if (sendTextRes.success) {
        if (targetChatId !== primaryChatId && primaryChatId) {
          sendTelegramTextMessage({
            botToken,
            chatId: primaryChatId,
            text: textReport + '\n\n📢 <i>نسخه رونوشت به کانال فروشگاه</i>',
          }).catch((e) => console.warn(e));
        }
      }

      if (pdfSent && sendTextRes.success) {
        const successMsg = `فایل PDF و گزارش متنی ${invoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} شماره ${invoice.invoiceNumber} با موفقیت به تلگرام ارسال گردید.`;
        callbacks?.onSuccess?.(successMsg);
        StorageService.logActivity({
          category: 'system',
          actionType: 'telegram_auto_sent',
          actionTitle: `ارسال فایل PDF و متن ${invoice.isProforma ? 'پیش‌فاکتور' : 'فاکتور'} به تلگرام`,
          details: `فایل PDF «${filename}» و گزارش متنی فاکتور شماره ${invoice.invoiceNumber} به تلگرام (${targetChatId}) ارسال شد.`,
        });
        return true;
      } else if (pdfSent && !sendTextRes.success) {
        callbacks?.onSuccess?.(`فایل PDF فاکتور شماره ${invoice.invoiceNumber} ارسال شد (پیام متنی با خطا مواجه شد).`);
        return true;
      } else if (!pdfSent && sendTextRes.success) {
        callbacks?.onSuccess?.(`گزارش متنی فاکتور شماره ${invoice.invoiceNumber} ارسال شد (تولید فایل PDF با خطا مواجه شد).`);
        return true;
      } else {
        callbacks?.onError?.('خطا در ارسال فایل PDF و گزارش متنی به تلگرام.');
        return false;
      }
    }

    return false;
  } catch (err: any) {
    callbacks?.onError?.(err?.message || 'خطای غیرمنتظره در ارسال خودکار فاکتور');
    return false;
  }
}
export const autoSendInvoicePdfToTelegram = autoSendInvoiceReportToTelegram;

/**
 * ارسال پیام هشدار پیگیری پیش‌فاکتور به تلگرام جهت تبدیل به فاکتور فروش
 */
export async function sendProformaFollowUpReminder(
  invoice: Invoice,
  daysPassed?: number,
  passedSettings?: StoreSettings,
  callbacks?: {
    onStart?: () => void;
    onSuccess?: (msg: string) => void;
    onError?: (err: string) => void;
  }
): Promise<{ success: boolean; message?: string; error?: string }> {
  const settings = StorageService.getSettings() || passedSettings;
  if (!settings?.telegramBotEnabled) {
    const err = 'ربات تلگرام در تنظیمات سیستم فعال نیست.';
    callbacks?.onError?.(err);
    return { success: false, error: err };
  }

  const botToken = settings.telegramBotToken?.trim() || '';
  const hasBotToken = hasTelegramBotTokenAvailable(settings);
  const primaryChatId = (settings.telegramChatId || '').trim();
  const customerChatId = (invoice.telegramChatId || '').trim();
  const targetChatId = primaryChatId;

  if (!hasBotToken || !targetChatId) {
    const err = 'توکن ربات یا شناسه چت تلگرام در تنظیمات ثبت نشده است.';
    callbacks?.onError?.(err);
    return { success: false, error: err };
  }

  callbacks?.onStart?.();

  const days = typeof daysPassed === 'number' ? daysPassed : getInvoiceDaysAge(invoice.date, invoice.createdAt);
  const text = formatProformaFollowUpWarningReport(invoice, days, settings);

  try {
    const res = await sendTelegramTextMessage({
      botToken,
      chatId: targetChatId,
      text,
      parseMode: 'HTML',
    });

    if (res.success) {
      // در صورت وجود چت تلگرام اختصاصی مشتری و فعال بودن ارسال مستقیم، ارسال رونوشت به مشتری
      if (customerChatId && customerChatId !== primaryChatId && settings.telegramAutoSendCustomerDirect !== false) {
        sendTelegramTextMessage({
          botToken,
          chatId: customerChatId,
          text,
          parseMode: 'HTML',
        }).catch((e) => console.warn('[Telegram] Customer reminder copy error:', e));
      }

      const msg = `پیام هشدار پیگیری پیش‌فاکتور #${invoice.invoiceNumber} با موفقیت به تلگرام ارسال شد.`;
      callbacks?.onSuccess?.(msg);
      StorageService.logActivity({
        category: 'system',
        actionType: 'telegram_proforma_reminder_sent',
        actionTitle: `ارسال هشدار پیگیری پیش‌فاکتور به تلگرام`,
        details: `پیام هشدار پیگیری پیش‌فاکتور #${invoice.invoiceNumber} (${days} روز گذشته) به تلگرام (${targetChatId}) ارسال شد.`,
      });
      return { success: true, message: msg };
    } else {
      const err = res.error || 'خطا در ارسال پیام هشدار به تلگرام';
      callbacks?.onError?.(err);
      return { success: false, error: err };
    }
  } catch (err: any) {
    const errorMsg = err?.message || 'خطا در برقراری ارتباط با تلگرام';
    callbacks?.onError?.(errorMsg);
    return { success: false, error: errorMsg };
  }
}

/**
 * بررسی تمام پیش‌فاکتورهای صادر شده و ارسال پیام هشدار برای مواردی که بیش از ۷ روز از صدور آنها گذشته است
 */
export async function checkAndSendProformaFollowUpReminders(
  invoices: Invoice[],
  passedSettings?: StoreSettings,
  onInvoicesUpdated?: (updatedInvoices: Invoice[]) => void
): Promise<{
  checkedCount: number;
  dueCount: number;
  sentCount: number;
  sentInvoiceNumbers: string[];
  dueInvoices: Invoice[];
  errors: string[];
}> {
  const settings = StorageService.getSettings() || passedSettings;
  if (!settings?.telegramBotEnabled) {
    return { checkedCount: 0, dueCount: 0, sentCount: 0, sentInvoiceNumbers: [], dueInvoices: [], errors: ['ربات تلگرام در تنظیمات سیستم فعال نیست.'] };
  }

  if (settings.telegramAutoSendProformaReminder === false) {
    return { checkedCount: 0, dueCount: 0, sentCount: 0, sentInvoiceNumbers: [], dueInvoices: [], errors: ['ارسال خودکار هشدار ۷ روزه پیش‌فاکتور در تنظیمات غیرفعال است.'] };
  }

  const hasBotToken = hasTelegramBotTokenAvailable(settings);
  const chatId = settings.telegramChatId?.trim();
  if (!hasBotToken || !chatId) {
    return { checkedCount: 0, dueCount: 0, sentCount: 0, sentInvoiceNumbers: [], dueInvoices: [], errors: ['توکن یا چت‌آیدی تلگرام تنظیم نشده است.'] };
  }

  const activeProformas = invoices.filter((i) => i.isProforma && !i.convertedAt);
  const dueInvoices: Invoice[] = [];
  const sentInvoiceNumbers: string[] = [];
  const errors: string[] = [];
  let updatedInvoices = [...invoices];
  let changed = false;

  for (const inv of activeProformas) {
    const days = getInvoiceDaysAge(inv.date, inv.createdAt);
    if (days >= 7) {
      dueInvoices.push(inv);

      // اگر قبلاً برای این پیش‌فاکتور هشدار ارسال نشده باشد
      if (!inv.proformaReminderSentAt) {
        const res = await sendProformaFollowUpReminder(inv, days, settings);
        if (res.success) {
          sentInvoiceNumbers.push(inv.invoiceNumber);
          const nowIso = new Date().toISOString();
          updatedInvoices = updatedInvoices.map((item) =>
            item.id === inv.id ? { ...item, proformaReminderSentAt: nowIso } : item
          );
          changed = true;
        } else {
          errors.push(`پیش‌فاکتور #${inv.invoiceNumber}: ${res.error || 'خطا در ارسال'}`);
        }
      }
    }
  }

  if (changed) {
    StorageService.saveInvoices(updatedInvoices);
    if (onInvoicesUpdated) {
      onInvoicesUpdated(updatedInvoices);
    }
  }

  return {
    checkedCount: activeProformas.length,
    dueCount: dueInvoices.length,
    sentCount: sentInvoiceNumbers.length,
    sentInvoiceNumbers,
    dueInvoices,
    errors,
  };
}

/**
 * Automatically send Purchase Invoice Report to Telegram Bot (Text Only or with PDF)
 */
export async function autoSendPurchaseInvoiceReportToTelegram(
  purchaseInvoice: PurchaseInvoice,
  passedSettings?: StoreSettings,
  callbacks?: {
    onStart?: () => void;
    onSuccess?: (msg: string) => void;
    onError?: (err: string) => void;
  }
): Promise<boolean> {
  const settings = StorageService.getSettings() || passedSettings;
  if (!settings?.telegramBotEnabled) {
    return false;
  }

  // بررسی وضعیت فعال بودن ارسال فاکتور خرید در تنظیمات
  const isEnabled = Boolean(settings.telegramAutoSendPurchaseInvoice);
  if (!isEnabled) {
    return false;
  }

  const botToken = settings.telegramBotToken?.trim() || '';
  const hasBotToken = hasTelegramBotTokenAvailable(settings);
  const chatId = (settings.telegramChatId || '').trim();

  if (!hasBotToken || !chatId) {
    const missing = !hasBotToken ? 'توکن ربات' : 'شناسه چت تلگرام';
    callbacks?.onError?.(`ارسال فاکتور خرید به تلگرام ناموفق بود: ${missing} در تنظیمات وارد نشده است.`);
    return false;
  }

  try {
    callbacks?.onStart?.();

    const textReport = formatPurchaseInvoiceTextReport(purchaseInvoice, settings);
    const res = await sendTelegramTextMessage({
      botToken,
      chatId,
      text: textReport,
    });

    if (res.success) {
      callbacks?.onSuccess?.(`گزارش متنی فاکتور خرید شماره ${purchaseInvoice.invoiceNumber} به تلگرام ارسال گردید.`);
      StorageService.logActivity({
        category: 'purchase',
        actionType: 'telegram_auto_sent',
        actionTitle: 'ارسال گزارش متنی فاکتور خرید به تلگرام',
        details: `گزارش متنی فاکتور خرید شماره ${purchaseInvoice.invoiceNumber} به تلگرام (${chatId}) ارسال گردید.`,
      });
      return true;
    } else {
      callbacks?.onError?.(res.error || 'خطا در ارسال گزارش فاکتور خرید به تلگرام');
      return false;
    }
  } catch (err: any) {
    callbacks?.onError?.(err?.message || 'خطای غیرمنتظره در ارسال خودکار فاکتور خرید');
    return false;
  }
}

/**
 * ارسال خودکار یا دستی رسید دریافت وجه از مشتری به تلگرام
 */
export async function autoSendCustomerPaymentReportToTelegram(
  txn: CustomerTransaction,
  customer?: Customer | null,
  passedSettings?: StoreSettings,
  balanceAfter?: number,
  callbacks?: {
    onStart?: () => void;
    onSuccess?: (msg: string) => void;
    onError?: (err: string) => void;
  }
): Promise<boolean> {
  const settings = StorageService.getSettings() || passedSettings;
  if (!settings?.telegramBotEnabled) {
    return false;
  }

  // بررسی فعال بودن در تنظیمات (پیش‌فرض فعال در صورت عدم غیرفعال‌سازی صریح)
  if (settings.telegramAutoSendCustomerPayment === false) {
    return false;
  }

  const botToken = settings.telegramBotToken?.trim() || '';
  const hasBotToken = hasTelegramBotTokenAvailable(settings);
  const primaryChatId = (settings.telegramChatId || '').trim();
  const customerChatId = (customer?.telegramChatId || '').trim();
  const targetChatId = (customerChatId && settings.telegramAutoSendCustomerDirect !== false)
    ? customerChatId
    : primaryChatId;

  if (!hasBotToken || !targetChatId) {
    const missing = !hasBotToken ? 'توکن ربات' : 'شناسه چت تلگرام';
    callbacks?.onError?.(`ارسال به تلگرام انجام نشد: ${missing} در تنظیمات وارد نشده است.`);
    return false;
  }

  try {
    callbacks?.onStart?.();

    const reportText = formatCustomerPaymentTelegramReport(txn, customer, settings, balanceAfter);

    const res = await sendTelegramTextMessage({
      botToken,
      chatId: targetChatId,
      text: reportText,
    });

    if (res.success) {
      // در صورت ارسال به چت مستقیم مشتری، نسخه رونوشت به کانال فروشگاه
      if (targetChatId !== primaryChatId && primaryChatId) {
        sendTelegramTextMessage({
          botToken,
          chatId: primaryChatId,
          text: reportText + '\n\n📢 <i>نسخه رونوشت به کانال فروشگاه</i>',
        }).catch((e) => console.warn(e));
      }

      const successMsg = `رسید دریافت وجه از «${txn.customerName}» با موفقیت به تلگرام ارسال شد.`;
      callbacks?.onSuccess?.(successMsg);
      StorageService.logActivity({
        category: 'customer',
        actionType: 'telegram_auto_sent',
        actionTitle: 'ارسال رسید دریافت وجه مشتری به تلگرام',
        details: `رسید دریافت وجه به مبلغ ${txn.amount.toLocaleString('fa-IR')} ${settings.currency || 'تومان'} از «${txn.customerName}» به تلگرام ارسال شد.`,
      });
      return true;
    } else {
      callbacks?.onError?.(res.error || 'خطا در ارسال رسید دریافت وجه به تلگرام');
      return false;
    }
  } catch (err: any) {
    callbacks?.onError?.(err?.message || 'خطا در ارسال به تلگرام');
    return false;
  }
}

/**
 * ارسال خودکار یا دستی رسید پرداخت وجه به تامین‌کننده به تلگرام
 */
export async function autoSendSupplierPaymentReportToTelegram(
  params: {
    supplierName: string;
    supplierPhone?: string;
    amount: number;
    paymentMethod?: string;
    trackingNumber?: string;
    bankName?: string;
    chequeDueDate?: string;
    invoiceNumber?: string;
    date?: string;
    title?: string;
    notes?: string;
    recordedBy?: string;
    balanceAfter?: number;
  },
  passedSettings?: StoreSettings,
  callbacks?: {
    onStart?: () => void;
    onSuccess?: (msg: string) => void;
    onError?: (err: string) => void;
  }
): Promise<boolean> {
  const settings = StorageService.getSettings() || passedSettings;
  if (!settings?.telegramBotEnabled) {
    return false;
  }

  // بررسی فعال بودن در تنظیمات
  if (settings.telegramAutoSendSupplierPayment === false) {
    return false;
  }

  const botToken = settings.telegramBotToken?.trim() || '';
  const hasBotToken = hasTelegramBotTokenAvailable(settings);
  const chatId = (settings.telegramChatId || '').trim();

  if (!hasBotToken || !chatId) {
    const missing = !hasBotToken ? 'توکن ربات' : 'شناسه چت تلگرام';
    callbacks?.onError?.(`ارسال به تلگرام انجام نشد: ${missing} در تنظیمات وارد نشده است.`);
    return false;
  }

  try {
    callbacks?.onStart?.();

    const reportText = formatSupplierPaymentTelegramReport({ ...params, settings });

    const res = await sendTelegramTextMessage({
      botToken,
      chatId,
      text: reportText,
    });

    if (res.success) {
      const successMsg = `رسید پرداخت وجه به «${params.supplierName}» با موفقیت به تلگرام ارسال شد.`;
      callbacks?.onSuccess?.(successMsg);
      StorageService.logActivity({
        category: 'purchase',
        actionType: 'telegram_auto_sent',
        actionTitle: 'ارسال رسید پرداخت به تامین‌کننده به تلگرام',
        details: `رسید پرداخت وجه به مبلغ ${params.amount.toLocaleString('fa-IR')} ${settings.currency || 'تومان'} به «${params.supplierName}» به تلگرام ارسال شد.`,
      });
      return true;
    } else {
      callbacks?.onError?.(res.error || 'خطا در ارسال رسید پرداخت به تلگرام');
      return false;
    }
  } catch (err: any) {
    callbacks?.onError?.(err?.message || 'خطا در ارسال به تلگرام');
    return false;
  }
}

/**
 * Automatically send Exit Slip Report to Telegram Bot (Text, PDF, or Both)
 */
export async function autoSendExitSlipReportToTelegram(
  invoice: Invoice,
  slipLog: ExitSlipData | null,
  isConfirmation: boolean,
  passedSettings?: StoreSettings,
  currentUser?: AppUser,
  callbacks?: {
    onStart?: () => void;
    onSuccess?: (msg: string) => void;
    onError?: (err: string) => void;
  }
): Promise<boolean> {
  const settings = StorageService.getSettings() || passedSettings;
  if (!settings?.telegramBotEnabled) {
    return false;
  }

  // ثبت خدمات نیازی به حواله خروج ندارد و گزارش حواله خروج برای آن صادر نمی‌شود
  if (isPureServiceInvoice(invoice)) {
    return false;
  }

  // بررسی وضعیت فعال بودن ارسال صدور یا تایید حواله خروج
  const isEnabled = isConfirmation
    ? (settings.telegramAutoSendExitSlipConfirm ?? Boolean(settings.telegramAutoSendExitSlip))
    : (settings.telegramAutoSendExitSlipIssue ?? (Boolean(settings.telegramAutoSendExitSlip) && settings.telegramAutoSendOnlyConfirmed === false));

  if (!isEnabled) {
    return false;
  }

  const botToken = settings.telegramBotToken?.trim() || '';
  const hasBotToken = hasTelegramBotTokenAvailable(settings);
  const chatId = (settings.telegramChatId || '').trim();

  if (!hasBotToken || !chatId) {
    const missing = !hasBotToken ? 'توکن ربات' : 'شناسه چت تلگرام';
    callbacks?.onError?.(`ارسال حواله خروج به تلگرام ناموفق بود: ${missing} در تنظیمات وارد نشده است.`);
    return false;
  }

  const sendMode = settings.telegramSendMode || 'text_only';
  const isTextOnly = sendMode === 'text_only' || (sendMode as string) === 'text';

  try {
    callbacks?.onStart?.();

    if (isTextOnly || !isConfirmation || !slipLog) {
      const textReport = (isConfirmation && slipLog)
        ? formatExitSlipConfirmTextReport(invoice, slipLog, settings, currentUser)
        : formatExitSlipIssueTextReport(invoice, slipLog?.slipNumber, settings, currentUser);

      const res = await sendTelegramTextMessage({
        botToken,
        chatId,
        text: textReport,
      });

      if (res.success) {
        const title = isConfirmation ? 'تایید خروج و تحویل بار' : 'صدور حواله خروج';
        callbacks?.onSuccess?.(`گزارش متنی ${title} فاکتور شماره ${invoice.invoiceNumber} به تلگرام ارسال شد.`);
        StorageService.logActivity({
          category: 'system',
          actionType: 'telegram_auto_sent',
          actionTitle: `ارسال گزارش متنی ${title} به تلگرام`,
          details: `گزارش متنی ${title} فاکتور ${invoice.invoiceNumber} به تلگرام (${chatId}) ارسال گردید.`,
        });
        return true;
      }
      callbacks?.onError?.(res.error || 'خطا در ارسال گزارش متنی حواله خروج به تلگرام');
      return false;
    }

    // حالت PDF یا هر دو برای تایید خروج
    const pdfResult = await generateExitSlipPdfBlob(invoice, slipLog, settings, currentUser);
    if (!pdfResult.success || !pdfResult.blob) {
      const textReport = formatExitSlipConfirmTextReport(invoice, slipLog, settings, currentUser);
      const fallbackRes = await sendTelegramTextMessage({ botToken, chatId, text: textReport });
      if (fallbackRes.success) {
        callbacks?.onSuccess?.(`گزارش متنی تایید حواله خروج فاکتور شماره ${invoice.invoiceNumber} به تلگرام ارسال شد.`);
        StorageService.logActivity({
          category: 'system',
          actionType: 'telegram_auto_sent',
          actionTitle: 'ارسال گزارش متنی تایید خروج و تحویل بار به تلگرام',
          details: `گزارش متنی تایید حواله خروج فاکتور ${invoice.invoiceNumber} به تلگرام (${chatId}) ارسال گردید.`,
        });
        return true;
      }
      callbacks?.onError?.(fallbackRes.error || pdfResult.error || 'خطا در ارسال حواله خروج به تلگرام');
      return false;
    }

    const filename = `برگه_خروج_انبار_فاکتور_${invoice.invoiceNumber}.pdf`;
    const caption = formatExitSlipTelegramCaption(invoice, slipLog, settings, currentUser);

    const sendResult = await sendPdfToTelegram({
      botToken,
      chatId,
      pdfBlob: pdfResult.blob,
      filename,
      caption,
    });

    if (sendMode === 'both') {
      const textReport = formatExitSlipConfirmTextReport(invoice, slipLog, settings, currentUser);
      const textRes = await sendTelegramTextMessage({ botToken, chatId, text: textReport });

      if (sendResult.success && textRes.success) {
        callbacks?.onSuccess?.(`فایل PDF و گزارش متنی حواله خروج فاکتور شماره ${invoice.invoiceNumber} به تلگرام ارسال شد.`);
        StorageService.logActivity({
          category: 'system',
          actionType: 'telegram_auto_sent',
          actionTitle: 'ارسال PDF و گزارش متنی حواله خروج به تلگرام',
          details: `فایل PDF و گزارش متنی تایید حواله خروج فاکتور ${invoice.invoiceNumber} به تلگرام (${chatId}) ارسال شد.`,
        });
        return true;
      }
      if (sendResult.success || textRes.success) {
        callbacks?.onSuccess?.(
          sendResult.success
            ? `فایل PDF حواله خروج فاکتور شماره ${invoice.invoiceNumber} به تلگرام ارسال شد.`
            : `گزارش متنی حواله خروج فاکتور شماره ${invoice.invoiceNumber} به تلگرام ارسال شد.`
        );
        StorageService.logActivity({
          category: 'system',
          actionType: 'telegram_auto_sent',
          actionTitle: 'ارسال حواله خروج به تلگرام',
          details: `گزارش تایید حواله خروج فاکتور ${invoice.invoiceNumber} به تلگرام (${chatId}) ارسال شد.`,
        });
        return true;
      }
      callbacks?.onError?.(sendResult.error || textRes.error || 'خطا در ارسال حواله خروج به تلگرام');
      return false;
    }

    if (sendResult.success) {
      callbacks?.onSuccess?.(`فایل PDF حواله خروج فاکتور شماره ${invoice.invoiceNumber} با موفقیت به تلگرام ارسال شد.`);
      StorageService.logActivity({
        category: 'system',
        actionType: 'telegram_auto_sent',
        actionTitle: 'ارسال فایل PDF حواله خروج به تلگرام',
        details: `فایل PDF حواله خروج فاکتور ${invoice.invoiceNumber} به تلگرام (${chatId}) ارسال شد.`,
      });
      return true;
    }
    callbacks?.onError?.(sendResult.error || 'خطا در ارسال فایل PDF حواله خروج به تلگرام');
    return false;
  } catch (err: any) {
    callbacks?.onError?.(err?.message || 'خطا در ارسال حواله خروج');
    return false;
  }
}
export const autoSendExitSlipPdfToTelegram = (
  invoice: Invoice,
  slipLog: ExitSlipData,
  passedSettings?: StoreSettings,
  currentUser?: AppUser,
  callbacks?: any
) => autoSendExitSlipReportToTelegram(invoice, slipLog, true, passedSettings, currentUser, callbacks);

/**
 * Automatically send Inbound Receipt Report to Telegram (Text, PDF, or Both)
 */
export async function autoSendInboundReceiptReportToTelegram(
  receipt: InboundReceipt,
  isConfirmation: boolean,
  passedSettings?: StoreSettings,
  callbacks?: {
    onStart?: () => void;
    onSuccess?: (msg: string) => void;
    onError?: (err: string) => void;
  }
): Promise<boolean> {
  const settings = StorageService.getSettings() || passedSettings;
  if (!settings?.telegramBotEnabled) {
    return false;
  }

  const isEnabled = isConfirmation
    ? (settings.telegramAutoSendInboundReceiptConfirm ?? Boolean(settings.telegramAutoSendInboundReceipt))
    : (settings.telegramAutoSendInboundReceiptIssue ?? Boolean(settings.telegramAutoSendInboundReceipt));

  if (!isEnabled) {
    return false;
  }

  const botToken = settings.telegramBotToken?.trim() || '';
  const hasBotToken = hasTelegramBotTokenAvailable(settings);
  const chatId = (settings.telegramChatId || '').trim();

  if (!hasBotToken || !chatId) {
    const missing = !hasBotToken ? 'توکن ربات' : 'شناسه چت تلگرام';
    callbacks?.onError?.(`ارسال حواله ورود به تلگرام ناموفق بود: ${missing} در تنظیمات وارد نشده است.`);
    return false;
  }

  const sendMode = settings.telegramSendMode || 'text_only';
  const isTextOnly = sendMode === 'text_only' || (sendMode as string) === 'text';

  try {
    callbacks?.onStart?.();

    if (isTextOnly || !isConfirmation) {
      const textReport = isConfirmation
        ? formatInboundReceiptConfirmTextReport(receipt, settings)
        : formatInboundReceiptIssueTextReport(receipt, settings);

      const res = await sendTelegramTextMessage({
        botToken,
        chatId,
        text: textReport,
      });

      if (res.success) {
        const title = isConfirmation ? 'تایید ورود کالا به انبار' : 'صدور حواله ورود کالا';
        callbacks?.onSuccess?.(`گزارش متنی ${title} شماره ${receipt.receiptNumber} به تلگرام ارسال شد.`);
        StorageService.logActivity({
          category: 'system',
          actionType: 'telegram_auto_sent',
          actionTitle: `ارسال گزارش متنی ${title} به تلگرام`,
          details: `گزارش متنی ${title} شماره ${receipt.receiptNumber} به تلگرام (${chatId}) ارسال شد.`,
        });
        return true;
      }
      callbacks?.onError?.(res.error || 'خطا در ارسال گزارش حواله ورود به تلگرام');
      return false;
    }

    // حالت PDF یا هر دو برای تایید ورود (تولید رندر آف‌اسکرین حتی زمانی که پنجره چاپ باز نیست)
    const pdfResult = await generateInboundReceiptPdfBlob(receipt, settings);
    let pdfSent = false;
    let pdfError = pdfResult.error;

    if (pdfResult.success && pdfResult.blob) {
      const sendResult = await sendPdfToTelegram({
        botToken,
        chatId,
        pdfBlob: pdfResult.blob,
        filename: `رسید_ورود_انبار_${receipt.receiptNumber}.pdf`,
        caption: formatInboundReceiptTelegramCaption(receipt, settings),
      });

      if (sendResult.success) {
        pdfSent = true;
      } else {
        pdfError = sendResult.error;
      }
    }

    if (sendMode === 'both') {
      const textReport = formatInboundReceiptConfirmTextReport(receipt, settings);
      const textRes = await sendTelegramTextMessage({ botToken, chatId, text: textReport });

      if (pdfSent && textRes.success) {
        callbacks?.onSuccess?.(`فایل PDF و گزارش متنی تایید ورود کالا شماره ${receipt.receiptNumber} به تلگرام ارسال شد.`);
        StorageService.logActivity({
          category: 'system',
          actionType: 'telegram_auto_sent',
          actionTitle: 'ارسال PDF و گزارش متنی تایید ورود کالا به تلگرام',
          details: `فایل PDF و گزارش متنی تایید حواله ورود شماره ${receipt.receiptNumber} به تلگرام (${chatId}) ارسال شد.`,
        });
        return true;
      }
      if (pdfSent || textRes.success) {
        callbacks?.onSuccess?.(
          pdfSent
            ? `فایل PDF تایید ورود کالا شماره ${receipt.receiptNumber} به تلگرام ارسال شد.`
            : `گزارش متنی تایید ورود کالا شماره ${receipt.receiptNumber} به تلگرام ارسال شد.`
        );
        StorageService.logActivity({
          category: 'system',
          actionType: 'telegram_auto_sent',
          actionTitle: 'ارسال گزارش تایید ورود کالا به تلگرام',
          details: `گزارش تایید حواله ورود شماره ${receipt.receiptNumber} به تلگرام (${chatId}) ارسال شد.`,
        });
        return true;
      }
      callbacks?.onError?.(pdfError || textRes.error || 'خطا در ارسال فایل PDF و گزارش متنی تایید ورود به تلگرام');
      return false;
    }

    // حالت فقط فایل PDF + کپشن
    if (pdfSent) {
      callbacks?.onSuccess?.(`فایل PDF رسید ورود کالا شماره ${receipt.receiptNumber} با موفقیت به تلگرام ارسال شد.`);
      StorageService.logActivity({
        category: 'system',
        actionType: 'telegram_auto_sent',
        actionTitle: 'ارسال فایل PDF تایید ورود کالا به تلگرام',
        details: `فایل PDF رسید ورود کالا شماره ${receipt.receiptNumber} به تلگرام (${chatId}) ارسال شد.`,
      });
      return true;
    }

    // اگر تولید یا ارسال PDF ناموفق بود، ارسال گزارش متنی تایید به عنوان جایگزین مطمئن
    const textReport = formatInboundReceiptConfirmTextReport(receipt, settings);
    const textRes = await sendTelegramTextMessage({ botToken, chatId, text: textReport });
    if (textRes.success) {
      callbacks?.onSuccess?.(`گزارش متنی تایید ورود کالا شماره ${receipt.receiptNumber} به تلگرام ارسال شد.`);
      StorageService.logActivity({
        category: 'system',
        actionType: 'telegram_auto_sent',
        actionTitle: 'ارسال گزارش متنی تایید ورود کالا به تلگرام',
        details: `گزارش متنی تایید حواله ورود شماره ${receipt.receiptNumber} به تلگرام (${chatId}) ارسال شد.`,
      });
      return true;
    }
    callbacks?.onError?.(textRes.error || pdfError || 'خطا در ارسال گزارش تایید ورود کالا به تلگرام');
    return false;
  } catch (err: any) {
    callbacks?.onError?.(err?.message || 'خطا در ارسال رسید ورود به تلگرام');
    return false;
  }
}
export const autoSendInboundReceiptToTelegram = (
  receipt: InboundReceipt,
  passedSettings?: StoreSettings,
  callbacks?: any
) => autoSendInboundReceiptReportToTelegram(receipt, true, passedSettings, callbacks);

/**
 * Deletes the pending-verification message(s) in Telegram for a Telegram-originated inbound receipt
 * (photo, voice, or text) and sends the confirmed inbound notification message.
 */
export async function completeInboundReceiptTelegramNotification(
  receipt: InboundReceipt,
  settings?: StoreSettings
): Promise<{
  success: boolean;
  skipped?: boolean;
  deletedCount: number;
  sentChatIds: string[];
  errors?: string[];
  error?: string;
}> {
  try {
    const confirmationText = formatInboundReceiptConfirmTextReport(receipt, settings);
    const res = await apiFetch('/api/telegram/complete-inbound-notification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        receiptId: receipt.id,
        receiptSnapshot: {
          id: receipt.id,
          receiptNumber: receipt.receiptNumber,
          purchaseInvoiceNumber: receipt.purchaseInvoiceNumber,
          supplierName: receipt.supplierName,
          date: receipt.date,
          verifiedDate: receipt.verifiedDate,
          verifiedBy: receipt.verifiedBy,
          status: receipt.status,
          items: receipt.items,
          totalExpectedQuantity: receipt.totalExpectedQuantity,
          totalReceivedQuantity: receipt.totalReceivedQuantity,
          totalDiscrepancy: receipt.totalDiscrepancy,
          warehouseNotes: receipt.warehouseNotes,
          source: receipt.source,
          voiceSender: receipt.voiceSender,
          telegramPendingMessages: receipt.telegramPendingMessages,
        },
        confirmationText,
      }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      success: Boolean(data?.success),
      skipped: Boolean(data?.skipped),
      deletedCount: Number(data?.deletedCount || 0),
      sentChatIds: Array.isArray(data?.sentChatIds) ? data.sentChatIds.map(String) : [],
      errors: Array.isArray(data?.errors) ? data.errors : undefined,
      error: data?.error,
    };
  } catch (err: any) {
    return {
      success: false,
      deletedCount: 0,
      sentChatIds: [],
      error: err?.message || 'خطا در بروزرسانی پیام تلگرام',
    };
  }
}

/**
 * Test AI Provider Connection & API Key
 */
export async function testAiConnection(params: {
  provider: 'gemini' | 'openai' | 'custom';
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  provider?: string;
  model?: string;
  transcriptionModel?: string;
  latencyMs?: number;
  usedServerKey?: boolean;
}> {
  try {
    const res = await apiFetch('/api/ai/test-connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return {
      success: false,
      error: 'خطا در ارتباط با سرور برنامه: ' + (err?.message || ''),
    };
  }
}

export interface AiVoiceRunLogEntry {
  id: string;
  timestamp: string;
  source: 'telegram_voice' | 'telegram_photo' | 'telegram_text' | 'studio_test';
  provider: string;
  model: string;
  transcriptionModel?: string;
  durationMs: number;
  status: 'success' | 'error';
  itemCount: number;
  matchedCount: number;
  sender?: string;
  transcriptPreview?: string;
  error?: string;
}

export interface TinyAsrSystemStatus {
  available: boolean;
  binaryReady: boolean;
  ffmpegReady: boolean;
  modelReady: boolean;
  vadReady: boolean;
  binaryPath: string;
  modelPath: string;
  vadPath: string;
  modelSizeBytes: number;
  vadSizeBytes: number;
  downloading: boolean;
  modelFileName: 'en-fa.tzf';
}

export interface AiVoiceSystemStatus {
  success: boolean;
  provider?: string;
  effectiveModel?: string;
  transcriptionEngine?: 'cloud' | 'tinyasr';
  transcriptionModel?: string;
  hasServerGeminiKey?: boolean;
  hasSettingsKey?: boolean;
  isAiReady?: boolean;
  webhookSecretActive?: boolean;
  voiceInboundEnabled?: boolean;
  catalogProductsCount?: number;
  tinyAsr?: TinyAsrSystemStatus;
  recentLogs?: AiVoiceRunLogEntry[];
  error?: string;
}

/**
 * Fetch live AI engine & Telegram voice diagnostics from server (never exposes secrets)
 */
export async function getAiVoiceStatus(): Promise<AiVoiceSystemStatus> {
  try {
    const res = await apiFetch('/api/ai/status');
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'خطا در دریافت وضعیت هوش مصنوعی' };
  }
}

/**
 * Download ONLY the bilingual TinyASR en-fa.tzf model (+ silero_vad.onnx companion) to persistent server storage
 */
export async function downloadTinyAsrModel(force = false): Promise<{
  success: boolean;
  message?: string;
  tinyAsr?: TinyAsrSystemStatus;
  error?: string;
}> {
  try {
    const res = await apiFetch('/api/ai/tinyasr/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ force }),
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'خطا در ارتباط با سرور برای دانلود مدل' };
  }
}

/**
 * Register Telegram Webhook for receiving voice messages
 */
export async function setTelegramWebhook(botToken: string, webhookUrl: string): Promise<{
  ok: boolean;
  description?: string;
  result?: boolean;
  secretTokenProtected?: boolean;
}> {
  const cleanToken = sanitizeTelegramToken(botToken);
  try {
    const res = await apiFetch('/api/telegram/set-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botToken: cleanToken, webhookUrl }),
    });
    return await res.json();
  } catch (err: any) {
    return { ok: false, description: err?.message || 'خطا در اتصال به سرور' };
  }
}

/**
 * Delete / disable active Telegram Webhook
 */
export async function deleteTelegramWebhook(botToken: string): Promise<{
  ok: boolean;
  description?: string;
  result?: boolean;
}> {
  const cleanToken = sanitizeTelegramToken(botToken);
  try {
    const res = await apiFetch('/api/telegram/delete-webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botToken: cleanToken }),
    });
    return await res.json();
  } catch (err: any) {
    return { ok: false, description: err?.message || 'خطا در حذف وبهوک تلگرام' };
  }
}

/**
 * Get current Telegram Webhook Info
 */
export async function getTelegramWebhookInfo(botToken: string): Promise<{
  ok: boolean;
  result?: {
    url: string;
    has_custom_certificate: boolean;
    pending_update_count: number;
    last_error_date?: number;
    last_error_message?: string;
  };
  description?: string;
}> {
  const cleanToken = sanitizeTelegramToken(botToken);
  try {
    const res = await apiFetch(`/api/telegram/webhook-info?botToken=${encodeURIComponent(cleanToken)}`);
    return await res.json();
  } catch (err: any) {
    return { ok: false, description: err?.message || 'خطا در دریافت وضعیت وبهوک' };
  }
}

export interface VoiceAnalysisResult {
  success: boolean;
  transcript?: string;
  supplierName?: string;
  engineUsed?: string;
  transcriptionModel?: string;
  durationMs?: number;
  items?: Array<{
    productName: string;
    quantity: number;
    unit?: string;
    notes?: string;
    matchedProductId?: string;
    matchedProductName?: string;
    matchedProductCode?: string;
    matchConfidence?: 'exact' | 'fuzzy' | 'unmatched';
  }>;
  error?: string;
}

/**
 * Test voice audio or sample text processing directly with AI
 */
export async function processVoiceDirectly(
  input: string | { audioBase64?: string; mimeType?: string; text?: string },
  mimeType = 'audio/ogg'
): Promise<VoiceAnalysisResult> {
  const payload =
    typeof input === 'string'
      ? { audioBase64: input, mimeType }
      : {
          audioBase64: input.audioBase64,
          mimeType: input.mimeType || mimeType,
          text: input.text,
        };

  try {
    const res = await apiFetch('/api/ai/process-voice', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'خطا در پردازش صدا' };
  }
}

/**
 * Send database backup JSON file directly to registered Telegram bot/chat
 */
export async function sendDatabaseBackupToTelegram(params?: {
  filename?: string;
  botToken?: string;
  chatId?: string;
}): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const res = await apiFetch('/api/telegram/send-backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params || {}),
    });
    return await res.json();
  } catch (err: any) {
    return {
      success: false,
      error: 'خطا در برقراری ارتباط با سرور: ' + (err?.message || ''),
    };
  }
}

/**
 * فرمت پیام یادآوری تماس با مشتری (مذاکرات و پیگیری) برای ارسال به تلگرام
 */
export function formatCustomerFollowUpReminderText(
  customer: Customer,
  note?: CustomerFollowUpNote | null,
  settings?: StoreSettings
): string {
  const store = settings?.storeName || 'سامانه حسابداری و بازرگانی';
  const todayJalali = getCurrentJalaliDate();
  const targetNote = note || (customer.followUps && customer.followUps.length > 0 ? customer.followUps[0] : undefined);
  const dueDate = targetNote?.nextFollowUpDate || customer.nextFollowUpDate || todayJalali;
  const noteText = targetNote?.note || customer.notes || 'یادآوری تماس و پیگیری وضعیت سفارش مشتری';
  const noteDate = targetNote?.date || customer.createdAt || todayJalali;
  const createdBy = resolveTelegramRegistrarName(targetNote?.createdBy, undefined, true) || 'مدیریت';

  const lines = [
    `🔔 <b>یادآوری تماس با مشتری (موعد پیگیری مذاکره)</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `👤 <b>نام مشتری / طرف‌حساب:</b> <b>${escapeTelegramHtml(customer.name)}</b>${customer.customerType === 'colleague' ? ' (همکار / عمده)' : ''}`,
    customer.phone ? `📞 <b>شماره تماس:</b> <code>${escapeTelegramHtml(toPersianDigits(customer.phone))}</code>` : '',
    `📅 <b>تاریخ یادآور تماس:</b> <b>${escapeTelegramHtml(toPersianDigits(dueDate))}</b>${dueDate === todayJalali ? ' (موعد امروز)' : ''}`,
    `📝 <b>متن یادداشت مذاکره:</b>`,
    `<i>«${escapeTelegramHtml(noteText)}»</i>`,
    `🗓️ <b>تاریخ ثبت مذاکره:</b> ${escapeTelegramHtml(toPersianDigits(noteDate))}`,
    createdBy ? `👨‍💼 <b>ثبت‌کننده:</b> <b>${escapeTelegramHtml(createdBy)}</b>` : '',
    `━━━━━━━━━━━━━━━━━━━━`,
    `📌 <b>اقدام لازم:</b> زمان یادآوری تماس با <b>${escapeTelegramHtml(customer.name)}</b> فرا رسیده است. لطفاً جهت پیگیری مذاکرات و هماهنگی سفارش با مشتری تماس حاصل فرمایید.`,
    store ? `🏪 <i>${escapeTelegramHtml(store)}</i>` : '',
  ].filter(Boolean);

  return lines.join('\n');
}

/**
 * ارسال پیام یادآوری تماس مشتری به تلگرام (دستی یا خودکار)
 */
export async function sendCustomerFollowUpReminderToTelegram(
  customer: Customer,
  note?: CustomerFollowUpNote | null,
  passedSettings?: StoreSettings
): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  const settings = StorageService.getSettings() || passedSettings;
  const botToken = settings?.telegramBotToken?.trim() || '';
  const hasBotToken = hasTelegramBotTokenAvailable(settings);
  const chatId = settings?.telegramChatId?.trim();

  if (!hasBotToken || !chatId) {
    return {
      success: false,
      error: 'تنظیمات ربات تلگرام (توکن ربات یا شناسه چت) در بخش تنظیمات سیستم ثبت نشده است.',
    };
  }

  const text = formatCustomerFollowUpReminderText(customer, note, settings);
  const res = await sendTelegramTextMessage({
    botToken,
    chatId,
    text,
    parseMode: 'HTML',
  });

  if (res.success) {
    StorageService.logActivity({
      category: 'customer',
      actionType: 'telegram_followup_reminder_sent',
      actionTitle: 'ارسال یادآور تماس مشتری به تلگرام',
      details: `پیام یادآوری تماس با مشتری «${customer.name}» به تلگرام ارسال گردید.`,
    });
  }

  return res;
}

/**
 * بررسی و ارسال خودکار یادآورهای تماس مشتریان که موعد آن‌ها فرا رسیده است
 */
export async function checkDueFollowUpRemindersOnTelegram(params?: {
  customerId?: string;
  noteId?: string;
  forceSend?: boolean;
}): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  result?: {
    checkedCount: number;
    dueCount: number;
    sentCount: number;
    sentCustomerNames: string[];
    errors: string[];
  };
}> {
  try {
    const res = await apiFetch('/api/telegram/check-followup-reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params || {}),
    });
    return await res.json();
  } catch (err: any) {
    return {
      success: false,
      error: 'خطا در ارتباط با سرور جهت بررسی یادآورهای تماس: ' + (err?.message || ''),
    };
  }
}
