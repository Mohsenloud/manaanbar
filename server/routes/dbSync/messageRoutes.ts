import crypto from 'crypto';
import express from 'express';
import { getPostgresStatus, saveStateToPostgres } from '../../db';
import {
  enqueueDbWrite,
  getLatestConvergedDatabase,
  writeDatabaseAsync,
} from '../../persistence';
import { appendLogToDbObject } from '../../audit';
import {
  AuthenticatedRequest,
  buildSafeMessageRecipients,
  canUserSendMessagesServer,
  dbWriteLimiter,
  filterUserMessagesForClient,
  getSafeUserRoleTitleServer,
  isAdminUser,
} from '../../security';
import {
  getRequestClientIp,
  getTehranJalaliDateTime,
  parseUserAgentSummary,
  setNoCacheHeaders,
} from '../../utils/netAndDates';

export function registerMessageRoutes(app: express.Express): void {
  // -------------------------------------------------------------
  // 3.4 INTERNAL USER MESSAGING & LOGIN NOTICE ENDPOINTS
  // -------------------------------------------------------------
  app.get('/api/messages', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }
      const { data: dbData } = await getLatestConvergedDatabase();
      const settings = dbData?.settings || {};
      if (settings.enableUserMessaging === false) {
        return res.json({
          success: true,
          enabled: false,
          canSend: false,
          messages: [],
          recipients: [],
          unreadCount: 0,
        });
      }
      const messages = filterUserMessagesForClient(dbData?.userMessages, authUser.userId, settings);
      const recipients = buildSafeMessageRecipients(dbData?.users || [], authUser, settings);
      const canSend = canUserSendMessagesServer(authUser, settings);
      const unreadCount = messages.filter(
        (m: any) => m.senderId !== authUser.userId && (!m.readBy || !m.readBy[authUser.userId])
      ).length;

      return res.json({
        success: true,
        enabled: true,
        canSend,
        messages,
        recipients,
        unreadCount,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post('/api/messages', dbWriteLimiter, async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }

      const { title, body, recipientType, recipientIds, priority, showOnLogin, replyToMessageId } = req.body || {};
      const cleanBody = String(body || '').trim();
      const cleanTitle = String(title || '').trim();

      if (!cleanBody) {
        return res.status(400).json({ success: false, message: 'متن پیام نمی‌تواند خالی باشد.' });
      }
      if (cleanBody.length > 4000) {
        return res.status(400).json({ success: false, message: 'طول متن پیام نباید بیشتر از ۴۰۰۰ کاراکتر باشد.' });
      }
      if (cleanTitle.length > 160) {
        return res.status(400).json({ success: false, message: 'موضوع پیام نباید بیشتر از ۱۶۰ کاراکتر باشد.' });
      }

      const mode: 'all' | 'specific' = recipientType === 'all' ? 'all' : 'specific';
      const safePriority: 'normal' | 'important' | 'urgent' =
        priority === 'urgent' ? 'urgent' : priority === 'important' ? 'important' : 'normal';
      const shouldShowOnLogin = showOnLogin !== false;

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const settings = currentDb?.settings || {};
        if (settings.enableUserMessaging === false) {
          const err: any = new Error('ماژول پیام‌رسان داخلی توسط مدیر غیرفعال شده است.');
          err.statusCode = 403;
          throw err;
        }

        const usersList = Array.isArray(currentDb?.users) ? currentDb.users : [];
        const senderUser = usersList.find((u: any) => u?.id === authUser.userId);
        if (!canUserSendMessagesServer(senderUser || authUser, settings)) {
          const err: any = new Error('ارسال پیام جدید در حال حاضر فقط برای مدیران و سرپرستان مجاز است.');
          err.statusCode = 403;
          throw err;
        }

        const activeUsers = usersList.filter((u: any) => u && u.id && u.isActive !== false);
        let finalRecipientIds: string[] = [];
        let finalRecipientNames: string[] = [];

        if (mode === 'all') {
          const otherActive = activeUsers.filter((u: any) => u.id !== authUser.userId);
          if (otherActive.length === 0) {
            const err: any = new Error('هیچ کاربر فعال دیگری برای دریافت پیام یافت نشد.');
            err.statusCode = 400;
            throw err;
          }
          finalRecipientIds = otherActive.map((u: any) => String(u.id));
          finalRecipientNames = ['همه کاربران سیستم'];
        } else {
          const requestedIds = Array.isArray(recipientIds)
            ? Array.from(new Set(recipientIds.map((id: any) => String(id || '').trim()).filter(Boolean)))
            : [];
          const validTargets = activeUsers.filter(
            (u: any) => u.id !== authUser.userId && requestedIds.includes(String(u.id))
          );
          if (validTargets.length === 0) {
            const err: any = new Error('لطفاً حداقل یک کاربر فعال را به‌عنوان گیرنده پیام انتخاب کنید.');
            err.statusCode = 400;
            throw err;
          }
          finalRecipientIds = validTargets.map((u: any) => String(u.id));
          finalRecipientNames = validTargets.map((u: any) => String(u.fullName || u.name || 'کاربر'));
        }

        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        let replyToTitle: string | undefined;
        if (replyToMessageId) {
          const parentMsg = existingMessages.find((m: any) => m?.id === replyToMessageId);
          if (parentMsg) {
            replyToTitle = String(parentMsg.title || parentMsg.body || '').slice(0, 80);
          }
        }

        const now = new Date();
        const dt = getTehranJalaliDateTime(now);
        const newMessage = {
          id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          senderId: authUser.userId,
          senderName: String(senderUser?.fullName || senderUser?.name || authUser.username || 'کاربر'),
          senderRoleTitle: getSafeUserRoleTitleServer(senderUser || authUser),
          senderAvatarColor: senderUser?.avatarColor || 'emerald',
          recipientType: mode,
          recipientIds: finalRecipientIds,
          recipientNames: finalRecipientNames,
          title: cleanTitle || (mode === 'all' ? 'اطلاعیه عمومی' : 'پیام جدید'),
          body: cleanBody,
          priority: safePriority,
          showOnLogin: shouldShowOnLogin,
          readBy: {},
          readByJalali: {},
          deletedFor: [],
          ...(replyToMessageId ? { replyToMessageId: String(replyToMessageId), replyToTitle } : {}),
          createdAt: now.toISOString(),
          jalaliDate: dt.dateOnly,
          jalaliTime: dt.time.slice(0, 5),
        };

        const nextMessages = [newMessage, ...existingMessages].slice(0, 500);
        currentDb.userMessages = nextMessages;
        appendLogToDbObject(currentDb, req, {
          userId: authUser.userId,
          userName: newMessage.senderName,
          userRole: senderUser?.role || authUser.role,
          userRoleTitle: newMessage.senderRoleTitle,
          category: 'users',
          actionType: 'send_user_message',
          actionTitle: mode === 'all' ? 'ارسال اطلاعیه همگانی به کاربران' : 'ارسال پیام داخلی به کاربر',
          details: `ارسال پیام «${newMessage.title}» به ${finalRecipientNames.join('، ')}`,
          severity: safePriority === 'urgent' ? 'warning' : 'info',
          entityType: 'user_message',
          entityId: newMessage.id,
          entityLabel: newMessage.title,
        });

        currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
        currentDb.updatedAt = now.toISOString();

        const successLocal = await writeDatabaseAsync(currentDb, true, false);
        let pgSaved = false;
        if (getPostgresStatus().connected) {
          try {
            pgSaved = await saveStateToPostgres(currentDb);
          } catch {}
        }
        if (!successLocal && !pgSaved) {
          throw new Error('خطا در ذخیره‌سازی پیام در سرور.');
        }
        return {
          message: newMessage,
          messages: filterUserMessagesForClient(currentDb.userMessages, authUser.userId, settings),
        };
      });

      return res.json({
        success: true,
        messageData: result.message,
        messages: result.messages,
      });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      return res.status(status).json({ success: false, message: err.message });
    }
  });

  app.post('/api/messages/read-all', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        const now = new Date();
        const dt = getTehranJalaliDateTime(now);
        const jalaliStamp = `${dt.dateOnly} - ${dt.time.slice(0, 5)}`;
        let changed = false;

        currentDb.userMessages = existingMessages.map((m: any) => {
          if (!m || m.senderId === authUser.userId) return m;
          const isRecipient =
            m.recipientType === 'all' ||
            (Array.isArray(m.recipientIds) && m.recipientIds.includes(authUser.userId));
          if (!isRecipient) return m;
          if (m.readBy && m.readBy[authUser.userId]) return m;
          changed = true;
          return {
            ...m,
            readBy: { ...(m.readBy || {}), [authUser.userId]: now.toISOString() },
            readByJalali: { ...(m.readByJalali || {}), [authUser.userId]: jalaliStamp },
          };
        });

        if (changed) {
          currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
          currentDb.updatedAt = now.toISOString();
          await writeDatabaseAsync(currentDb, true, false);
          if (getPostgresStatus().connected) {
            saveStateToPostgres(currentDb).catch(() => {});
          }
        }

        return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
      });

      return res.json({ success: true, messages: result });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post('/api/messages/:id/read', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }
      const targetId = String(req.params.id || '').trim();
      if (!targetId) {
        return res.status(400).json({ success: false, message: 'شناسه پیام نامعتبر است.' });
      }

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        const now = new Date();
        const dt = getTehranJalaliDateTime(now);
        const jalaliStamp = `${dt.dateOnly} - ${dt.time.slice(0, 5)}`;
        let found = false;
        let changed = false;

        currentDb.userMessages = existingMessages.map((m: any) => {
          if (!m || m.id !== targetId) return m;
          const isRecipient =
            m.recipientType === 'all' ||
            (Array.isArray(m.recipientIds) && m.recipientIds.includes(authUser.userId));
          if (!isRecipient && m.senderId !== authUser.userId) return m;
          found = true;
          if (m.senderId === authUser.userId || (m.readBy && m.readBy[authUser.userId])) return m;
          changed = true;
          return {
            ...m,
            readBy: { ...(m.readBy || {}), [authUser.userId]: now.toISOString() },
            readByJalali: { ...(m.readByJalali || {}), [authUser.userId]: jalaliStamp },
          };
        });

        if (!found) {
          const err: any = new Error('پیام مورد نظر یافت نشد.');
          err.statusCode = 404;
          throw err;
        }

        if (changed) {
          currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
          currentDb.updatedAt = now.toISOString();
          await writeDatabaseAsync(currentDb, true, false);
          if (getPostgresStatus().connected) {
            saveStateToPostgres(currentDb).catch(() => {});
          }
        }

        return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
      });

      return res.json({ success: true, messages: result });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      return res.status(status).json({ success: false, message: err.message });
    }
  });

  app.delete('/api/messages/:id', async (req, res) => {
    try {
      setNoCacheHeaders(res);
      const authUser = (req as AuthenticatedRequest).authUser;
      if (!authUser) {
        return res.status(401).json({ success: false, message: 'احراز هویت الزامی است.' });
      }
      const targetId = String(req.params.id || '').trim();
      const deleteAllScope = req.query?.scope === 'all';

      const result = await enqueueDbWrite(async () => {
        const { data: currentDb } = await getLatestConvergedDatabase(true);
        const existingMessages = Array.isArray(currentDb.userMessages) ? currentDb.userMessages : [];
        const targetMsg = existingMessages.find((m: any) => m?.id === targetId);
        if (!targetMsg) {
          const err: any = new Error('پیام مورد نظر یافت نشد.');
          err.statusCode = 404;
          throw err;
        }

        const isOwnerOrAdmin = isAdminUser(authUser) || targetMsg.senderId === authUser.userId;
        const isRecipient =
          targetMsg.recipientType === 'all' ||
          (Array.isArray(targetMsg.recipientIds) && targetMsg.recipientIds.includes(authUser.userId));

        if (!isOwnerOrAdmin && !isRecipient) {
          const err: any = new Error('شما مجاز به حذف این پیام نیستید.');
          err.statusCode = 403;
          throw err;
        }

        if (deleteAllScope && isOwnerOrAdmin) {
          currentDb.userMessages = existingMessages.filter((m: any) => m?.id !== targetId);
        } else {
          currentDb.userMessages = existingMessages.map((m: any) => {
            if (!m || m.id !== targetId) return m;
            const prevDel = Array.isArray(m.deletedFor) ? m.deletedFor : [];
            if (prevDel.includes(authUser.userId)) return m;
            return { ...m, deletedFor: [...prevDel, authUser.userId] };
          });
        }

        currentDb.revision = (typeof currentDb.revision === 'number' ? currentDb.revision : 1) + 1;
        currentDb.updatedAt = new Date().toISOString();
        await writeDatabaseAsync(currentDb, true, false);
        if (getPostgresStatus().connected) {
          saveStateToPostgres(currentDb).catch(() => {});
        }

        return filterUserMessagesForClient(currentDb.userMessages, authUser.userId, currentDb.settings);
      });

      return res.json({ success: true, messages: result });
    } catch (err: any) {
      const status = typeof err?.statusCode === 'number' ? err.statusCode : 500;
      return res.status(status).json({ success: false, message: err.message });
    }
  });

}
