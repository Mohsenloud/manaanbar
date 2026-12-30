import express from 'express';
import { getLatestConvergedDatabase } from '../persistence';
import {
  AuthenticatedRequest,
  isAdminUser,
  isReadOnlyRoleUser,
} from '../security';
import {
  GEMINI_TRANSCRIPTION_MODEL,
  MAX_VOICE_AUDIO_BYTES,
  PLATE_ALLOWED_VEHICLE_TYPES,
  PLATE_OCR_JSON_SCHEMA,
  ThinkingLevel,
  Type,
  createGeminiClient,
  formatAiErrorPersian,
  getRecentAiVoiceLogs,
  normalizeIranPlateLetter,
  parseJsonSafely,
  processVoiceWithAI,
  recordAiVoiceLog,
  resolveGeminiExtractionModel,
  supportsThinkingConfig,
  toAsciiDigits,
  toPersianPlateDigits,
  withAiRetry,
} from '../services/aiVoiceService';
import { assertSafeOutboundUrlResolved, setNoCacheHeaders } from '../utils/netAndDates';
import {
  downloadTinyAsrModels,
  getTinyAsrStatus,
  transcribeAudioWithTinyAsr,
} from '../services/tinyAsrService';

export function registerAiRoutes(
  app: express.Express,
  deps: {
    requireAdmin: express.RequestHandler;
    requireAdminOrInventory: express.RequestHandler;
  }
): void {
  const { requireAdmin, requireAdminOrInventory } = deps;

  // 12.4.0 AI & Voice System Status (never exposes API keys or secrets)
  app.get('/api/ai/status', requireAdmin, async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      const provider = settings?.aiProvider || 'gemini';
      const hasServerGeminiKey = Boolean((process.env.GEMINI_API_KEY || '').trim());
      const hasSettingsKey = Boolean((settings?.aiApiKey || '').trim());
      const effectiveModel =
        provider === 'gemini'
          ? resolveGeminiExtractionModel(settings?.aiModel)
          : (settings?.aiModel || (provider === 'openai' ? 'gpt-4o-mini' : 'custom-model'));

      const transcriptionEngine = String(settings?.aiTranscriptionEngine || 'gemini').toLowerCase();
      const tinyAsr = await getTinyAsrStatus();

      return res.json({
        success: true,
        provider,
        effectiveModel,
        transcriptionEngine,
        transcriptionModel:
          transcriptionEngine === 'tinyasr' || (transcriptionEngine === 'auto' && tinyAsr.ready)
            ? tinyAsr.ready
              ? `tinyasr:en-fa (${settings?.aiTinyAsrLang === 'en' ? 'en' : 'fa'})`
              : `tinyasr (not ready) / ${GEMINI_TRANSCRIPTION_MODEL}`
            : provider === 'gemini'
            ? GEMINI_TRANSCRIPTION_MODEL
            : hasServerGeminiKey
            ? `whisper-1 / ${GEMINI_TRANSCRIPTION_MODEL}`
            : 'whisper-1',
        tinyAsr,
        hasServerGeminiKey,
        hasSettingsKey,
        isAiReady: provider === 'gemini' ? (hasServerGeminiKey || hasSettingsKey) : (provider === 'custom' || hasSettingsKey),
        webhookSecretActive: Boolean((settings?.telegramWebhookSecret || '').trim()),
        voiceInboundEnabled: settings?.aiVoiceInboundEnabled !== false,
        plateOcrEnabled: settings?.aiPlateOcrEnabled !== false,
        catalogProductsCount: Array.isArray(dbData?.products) ? dbData.products.length : 0,
        recentLogs: getRecentAiVoiceLogs(10),
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطا در دریافت وضعیت هوش مصنوعی' });
    }
  });

  // 12.4.0b Iranian License Plate OCR from temporary photo (never stored on exit slip or DB)
  app.post('/api/ai/scan-plate', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }
      if (isReadOnlyRoleUser(authUser)) {
        return res.status(403).json({
          success: false,
          message: 'کاربر با دسترسی فقط‌خواندنی مجاز به استفاده از اسکن پلاک نیست.',
        });
      }
      const canOperatePlateScan =
        isAdminUser(authUser) ||
        authUser.role === 'warehouse' ||
        Boolean(authUser.permissions?.canManageInventory || authUser.permissions?.canCreateInvoice);
      if (!canOperatePlateScan) {
        return res.status(403).json({
          success: false,
          message: 'شما مجوز استفاده از اسکن پلاک خودرو را ندارید.',
        });
      }

      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      if (settings?.aiPlateOcrEnabled === false) {
        return res.status(403).json({
          success: false,
          message: 'قابلیت خواندن خودکار پلاک در تنظیمات پنل مدیریت غیرفعال است.',
        });
      }

      const rawImageBase64 = String(req.body?.imageBase64 || '').trim();
      let mimeType = String(req.body?.mimeType || 'image/jpeg').trim().toLowerCase();
      if (!rawImageBase64) {
        return res.status(400).json({ success: false, message: 'تصویر پلاک ارسال نشده است.' });
      }

      let base64Data = rawImageBase64;
      const dataUriMatch = rawImageBase64.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
      if (dataUriMatch) {
        mimeType = dataUriMatch[1].toLowerCase();
        base64Data = dataUriMatch[2].trim();
      }
      if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        return res.status(400).json({
          success: false,
          message: 'فرمت تصویر پشتیبانی نمی‌شود. فقط JPG، PNG یا WebP مجاز است.',
        });
      }

      const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
      if (estimatedBytes < 500 || estimatedBytes > 5 * 1024 * 1024) {
        return res.status(400).json({
          success: false,
          message: 'حجم تصویر نامعتبر است. لطفاً دوباره عکس بگیرید.',
        });
      }

      const provider = String(settings?.aiProvider || 'gemini').toLowerCase();
      const baseUrl = String(settings?.aiBaseUrl || '').trim();
      const apiKey =
        String(settings?.aiApiKey || '').trim() ||
        (provider === 'gemini' ? String(process.env.GEMINI_API_KEY || '').trim() : '');

      if (provider === 'gemini' && !apiKey) {
        return res.status(503).json({
          success: false,
          message: 'کلید هوش مصنوعی در پنل مدیریت تنظیم نشده است.',
        });
      }
      if (provider === 'openai' && !apiKey && !baseUrl) {
        return res.status(503).json({
          success: false,
          message: 'کلید API هوش مصنوعی در پنل مدیریت تنظیم نشده است.',
        });
      }

      const systemInstruction =
        'شما متخصص دقیق خواندن پلاک خودروهای ایران هستید. از روی تصویر ارسالی فقط اطلاعات قابل مشاهده را استخراج کنید و هیچ عددی را حدس نزنید.\n' +
        'ساختار پلاک ملی ایران از چپ به راست: [2 رقم: part1] [حرف فارسی: letter] [3 رقم: part2] [کد 2 رقمی ایران: iranCode].\n' +
        'اگر پلاک خوانا نیست یا در تصویر پلاکی وجود ندارد، detected را false بگذارید.\n' +
        'همه اعداد را فقط با ارقام انگلیسی (0-9) برگردانید.\n' +
        'نوع خودرو را در صورت دیده شدن از این گزینه‌ها انتخاب کنید: ' +
        PLATE_ALLOWED_VEHICLE_TYPES.join('، ') +
        '.';

      let parsed: any = null;

      if (provider === 'gemini') {
        const aiClient = createGeminiClient(apiKey);
        const visionModel = resolveGeminiExtractionModel(settings?.aiModel);
        const interaction = await withAiRetry(() =>
          aiClient.interactions.create({
            model: visionModel,
            store: false,
            system_instruction: systemInstruction,
            input: [
              {
                type: 'image',
                data: base64Data,
                mime_type: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
              },
              {
                type: 'text',
                text: 'شماره پلاک ایران، نوع احتمالی خودرو و رنگ آن را از تصویر استخراج کن.',
              },
            ],
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: PLATE_OCR_JSON_SCHEMA,
            },
            ...(supportsThinkingConfig(visionModel)
              ? { generation_config: { thinking_level: 'low' as any } }
              : {}),
          })
        );
        parsed = parseJsonSafely((interaction as any)?.output_text || '{}');
      } else if (provider === 'openai' || provider === 'custom') {
        const chatModel = String(settings?.aiModel || 'gpt-4o-mini').trim();
        const chatUrl = await assertSafeOutboundUrlResolved(
          baseUrl ? `${baseUrl.replace(/\/$/, '')}/chat/completions` : 'https://api.openai.com/v1/chat/completions',
          { allowLocalProxy: false }
        );
        const chatRes = await withAiRetry(() =>
          fetch(chatUrl, {
            method: 'POST',
            redirect: 'error',
            headers: {
              'Content-Type': 'application/json',
              ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
            },
            body: JSON.stringify({
              model: chatModel,
              messages: [
                {
                  role: 'system',
                  content:
                    systemInstruction +
                    '\n\nفقط و فقط یک آبجکت JSON خالص با کلیدهای detected (boolean), part1, letter, part2, iranCode, vehicleType, colorDesc, confidence ("high"|"medium"|"low") برگردان.',
                },
                {
                  role: 'user',
                  content: [
                    {
                      type: 'text',
                      text: 'پلاک خودرو، نوع احتمالی و رنگ آن را از این عکس بخوان.',
                    },
                    {
                      type: 'image_url',
                      image_url: {
                        url: `data:${mimeType};base64,${base64Data}`,
                      },
                    },
                  ],
                },
              ],
              response_format: { type: 'json_object' },
            }),
            signal: AbortSignal.timeout(30000),
          })
        );
        const chatData = await chatRes.json().catch(() => ({}));
        if (!chatRes.ok) {
          throw new Error(chatData?.error?.message || `خطای سرویس هوش مصنوعی (${chatRes.status})`);
        }
        parsed = parseJsonSafely(chatData?.choices?.[0]?.message?.content || '{}');
      } else {
        return res.status(400).json({
          success: false,
          message: `ارائه‌دهنده هوش مصنوعی «${provider}» پشتیبانی نمی‌شود.`,
        });
      }

      const part1 = toAsciiDigits(String(parsed?.part1 || '')).replace(/\D/g, '').slice(0, 2);
      const letter = normalizeIranPlateLetter(String(parsed?.letter || ''));
      const part2 = toAsciiDigits(String(parsed?.part2 || '')).replace(/\D/g, '').slice(0, 3);
      const iranCode = toAsciiDigits(String(parsed?.iranCode || '')).replace(/\D/g, '').slice(0, 2);
      const rawVehicleType = String(parsed?.vehicleType || '').trim();
      const vehicleType = PLATE_ALLOWED_VEHICLE_TYPES.includes(rawVehicleType) ? rawVehicleType : '';
      const colorDesc = String(parsed?.colorDesc || '').trim().slice(0, 24);
      const confidence = ['high', 'medium', 'low'].includes(String(parsed?.confidence || ''))
        ? String(parsed.confidence)
        : 'medium';

      const hasValidPlate = Boolean(parsed?.detected !== false && part1.length === 2 && part2.length === 3 && letter);
      if (!hasValidPlate) {
        return res.status(200).json({
          success: false,
          message: 'پلاک واضحی در عکس پیدا نشد. نزدیک‌تر و با نور بهتر دوباره عکس بگیرید یا دستی وارد کنید.',
        });
      }

      const plateParts = `پلاک: ${toPersianPlateDigits(part1)} ${letter} ${toPersianPlateDigits(part2)} ایران ${iranCode ? toPersianPlateDigits(iranCode) : '••'}`;
      const formattedVehicleInfo = [
        vehicleType && vehicleType !== 'سایر / دستی' ? vehicleType : '',
        colorDesc ? `(${colorDesc})` : '',
        plateParts,
      ]
        .filter(Boolean)
        .join(' - ');

      return res.json({
        success: true,
        plate: {
          part1,
          letter,
          part2,
          iranCode,
          vehicleType,
          colorDesc,
          confidence,
          formattedPlate: `${part1} ${letter} ${part2}${iranCode ? ` ایران ${iranCode}` : ''}`,
          formattedVehicleInfo,
        },
      });
    } catch (err: any) {
      console.error('[AI Plate OCR] Error:', err?.message || err);
      return res.status(502).json({
        success: false,
        message: 'خطا در خواندن پلاک با هوش مصنوعی. لطفاً دوباره امتحان کنید یا دستی وارد نمایید.',
      });
    }
  });

  // 12.4.1 Test AI Connection & API Key
  app.post('/api/ai/test-connection', requireAdmin, async (req, res) => {
    const startedAt = Date.now();
    try {
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};

      const provider = req.body?.provider || settings?.aiProvider || 'gemini';
      const submittedKey = String(req.body?.apiKey || '').trim();
      const storedKey = String(settings?.aiApiKey || '').trim();
      const serverGeminiKey = String(process.env.GEMINI_API_KEY || '').trim();
      const apiKey = submittedKey || storedKey || (provider === 'gemini' ? serverGeminiKey : '');
      const usedServerKey = provider === 'gemini' && !submittedKey && !storedKey && Boolean(serverGeminiKey);
      const rawModel = String(req.body?.model || settings?.aiModel || '').trim();
      const baseUrl = String(req.body?.baseUrl || settings?.aiBaseUrl || '').trim();

      if (!apiKey && provider !== 'custom') {
        return res.status(400).json({
          success: false,
          error: 'کلید API هوش مصنوعی یافت نشد. برای Gemini می‌توانید متغیر GEMINI_API_KEY روی سرور تنظیم کنید یا کلید را ثبت نمایید.',
        });
      }

      if (provider === 'gemini') {
        const aiClient = createGeminiClient(apiKey);
        const testModel = resolveGeminiExtractionModel(rawModel);
        const response = await withAiRetry(() =>
          aiClient.models.generateContent({
            model: testModel,
            contents: 'Return JSON: {"status": "ok", "provider": "gemini"}',
            config: {
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  status: { type: Type.STRING },
                  provider: { type: Type.STRING },
                },
                required: ['status', 'provider'],
              },
              ...(supportsThinkingConfig(testModel)
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          })
        );

        const latencyMs = Date.now() - startedAt;
        const responseText = (response.text || '').trim();
        return res.json({
          success: true,
          provider: 'gemini',
          model: testModel,
          transcriptionModel: GEMINI_TRANSCRIPTION_MODEL,
          usedServerKey,
          latencyMs,
          message: `اتصال به Gemini (${testModel} + ${GEMINI_TRANSCRIPTION_MODEL}) با موفقیت برقرار شد (${latencyMs}ms).`,
          rawResponse: responseText,
        });
      } else if (provider === 'openai' || provider === 'custom') {
        const targetUrl = await assertSafeOutboundUrlResolved(
          baseUrl ? `${baseUrl.replace(/\/$/, '')}/chat/completions` : 'https://api.openai.com/v1/chat/completions',
          { allowLocalProxy: false }
        );
        const targetModel = rawModel || (provider === 'openai' ? 'gpt-4o-mini' : 'custom-model');

        const response = await fetch(targetUrl, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          },
          body: JSON.stringify({
            model: targetModel,
            messages: [{ role: 'user', content: 'Respond strictly with JSON: {"status":"ok"}' }],
            max_tokens: 30,
          }),
          signal: AbortSignal.timeout(15000),
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          return res.status(400).json({
            success: false,
            error: data?.error?.message || `خطا در برقراری ارتباط با ${provider} (کد ${response.status})`,
          });
        }

        const latencyMs = Date.now() - startedAt;
        return res.json({
          success: true,
          provider,
          model: targetModel,
          latencyMs,
          message: `اتصال به سرویس ${provider} (${targetModel}) با موفقیت برقرار شد (${latencyMs}ms).`,
          data: data.choices?.[0]?.message?.content,
        });
      }

      return res.status(400).json({ success: false, error: 'ارائه‌دهنده هوش مصنوعی نامعتبر است.' });
    } catch (err: any) {
      console.error('[AI Test Connection] Error:', err);
      return res.status(500).json({
        success: false,
        error: formatAiErrorPersian(err),
      });
    }
  });

  // 12.4.2 Direct Voice / Text Analysis (for Live Test Studio in UI or direct audio upload)
  app.post('/api/ai/process-voice', requireAdminOrInventory, async (req, res) => {
    const startedAt = Date.now();
    let activeProvider = 'gemini';
    let activeModel = '-';
    try {
      const { audioBase64, mimeType, text } = req.body || {};
      const cleanText = String(text || '').trim();

      if (!audioBase64 && !cleanText) {
        return res.status(400).json({ success: false, error: 'فایل صوتی یا متن نمونه برای تحلیل ارسال نشده است.' });
      }

      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      activeProvider = String(settings?.aiProvider || 'gemini');
      activeModel = String(settings?.aiModel || '-');
      const products = Array.isArray(dbData?.products) ? dbData.products : [];

      let audioBuffer: Buffer | undefined;
      if (audioBase64) {
        const cleanBase64 = String(audioBase64).replace(/^data:[^,]*;base64,/i, '').trim();
        audioBuffer = Buffer.from(cleanBase64, 'base64');
        if (audioBuffer.length === 0) {
          return res.status(400).json({ success: false, error: 'فایل صوتی ارسالی خالی است.' });
        }
        if (audioBuffer.length > MAX_VOICE_AUDIO_BYTES) {
          return res.status(413).json({ success: false, error: 'حجم فایل صوتی بیش از حد مجاز (۱۵ مگابایت) است.' });
        }
      }

      const cleanMime = String(mimeType || 'audio/ogg').split(';')[0].trim() || 'audio/ogg';
      const result = await processVoiceWithAI(
        {
          audioBuffer,
          mimeType: cleanMime,
          textInput: cleanText || undefined,
        },
        settings,
        products
      );

      recordAiVoiceLog({
        source: 'studio_test',
        provider: activeProvider,
        model: result.engineUsed,
        transcriptionModel: result.transcriptionModel,
        durationMs: result.durationMs,
        status: 'success',
        itemCount: result.items.length,
        matchedCount: result.items.filter((i) => i.matchConfidence !== 'unmatched').length,
        sender: 'آزمایشگاه تست پنل مدیریت',
        transcriptPreview: result.transcript.slice(0, 120),
      });

      return res.json({ success: true, ...result });
    } catch (err: any) {
      console.error('[AI Process Voice] Error:', err);
      const friendlyError = formatAiErrorPersian(err);
      recordAiVoiceLog({
        source: 'studio_test',
        provider: activeProvider,
        model: activeModel,
        durationMs: Date.now() - startedAt,
        status: 'error',
        itemCount: 0,
        matchedCount: 0,
        sender: 'آزمایشگاه تست پنل مدیریت',
        error: friendlyError,
      });
      return res.status(500).json({ success: false, error: friendlyError });
    }
  });

  // 12.4.3 Local Telegram TinyASR (en-fa.tzf) Status, Model Download & Direct Test
  app.get('/api/ai/tinyasr/status', requireAdmin, async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const status = await getTinyAsrStatus();
      return res.json({ success: true, tinyAsr: status });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'خطا در بررسی وضعیت TinyASR' });
    }
  });

  app.post('/api/ai/tinyasr/download-models', requireAdmin, async (_req, res) => {
    try {
      setNoCacheHeaders(res);
      const status = await downloadTinyAsrModels();
      return res.json({
        success: true,
        tinyAsr: status,
        message: 'مدل‌های TinyASR (en-fa.tzf و silero_vad.onnx) با موفقیت دانلود و آماده شدند.',
      });
    } catch (err: any) {
      console.error('[TinyASR Download] Error:', err?.message || err);
      const currentStatus = await getTinyAsrStatus().catch(() => null);
      return res.status(500).json({
        success: false,
        tinyAsr: currentStatus,
        error: err?.message || 'خطا در دانلود مدل‌های TinyASR از Hugging Face.',
      });
    }
  });

  app.post('/api/ai/tinyasr/test', requireAdmin, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const { audioBase64, mimeType, lang, beam } = req.body || {};
      const status = await getTinyAsrStatus();
      if (!audioBase64) {
        return res.json({
          success: status.ready,
          tinyAsr: status,
          message: status.ready
            ? 'موتور محلی TinyASR (en-fa.tzf) کاملاً آماده اجرا است.'
            : 'موتور TinyASR هنوز آماده نیست؛ وضعیت باینری، ffmpeg و مدل‌ها را بررسی کنید.',
        });
      }
      const cleanBase64 = String(audioBase64).replace(/^data:[^,]*;base64,/i, '').trim();
      const audioBuffer = Buffer.from(cleanBase64, 'base64');
      if (audioBuffer.length === 0 || audioBuffer.length > MAX_VOICE_AUDIO_BYTES) {
        return res.status(400).json({ success: false, error: 'حجم فایل صوتی نامعتبر است.' });
      }
      const result = await transcribeAudioWithTinyAsr(audioBuffer, String(mimeType || 'audio/ogg'), {
        lang: lang === 'en' ? 'en' : 'fa',
        beam: Number(beam || 4),
      });
      return res.json({ success: true, ...result });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        error: err?.message || 'خطا در تست موتور TinyASR.',
      });
    }
  });
}
