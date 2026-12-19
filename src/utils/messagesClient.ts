import {
  AppUser,
  MessageRecipientOption,
  StoreSettings,
  UserMessage,
  UserMessagePriority,
} from '../types';
import { apiFetch } from './authClient';
import { StorageService } from './storage';

export interface MessagesApiResult {
  success: boolean;
  message?: string;
  enabled?: boolean;
  canSend?: boolean;
  messages?: UserMessage[];
  messageData?: UserMessage;
  recipients?: MessageRecipientOption[];
  unreadCount?: number;
  networkError?: boolean;
}

export interface SendUserMessagePayload {
  title: string;
  body: string;
  recipientType: 'specific' | 'all';
  recipientIds?: string[];
  priority: UserMessagePriority;
  showOnLogin: boolean;
  replyToMessageId?: string;
}

export function canCurrentUserSendMessages(
  user?: AppUser | null,
  settings?: StoreSettings | null
): boolean {
  if (!user) return false;
  if (settings?.enableUserMessaging === false) return false;
  if (settings?.allowAllUsersToSendMessages !== false) return true;
  return (
    user.role === 'admin' ||
    user.role === 'supervisor' ||
    Boolean(user.permissions?.canAccessAdmin) ||
    Boolean(user.permissions?.canManageUsers)
  );
}

export function getUnreadMessagesForUser(
  messages: UserMessage[],
  userId?: string | null
): UserMessage[] {
  if (!userId || !Array.isArray(messages)) return [];
  return messages.filter((m) => {
    if (!m || m.senderId === userId) return false;
    const isRecipient =
      m.recipientType === 'all' ||
      (Array.isArray(m.recipientIds) && m.recipientIds.includes(userId));
    if (!isRecipient) return false;
    if (Array.isArray(m.deletedFor) && m.deletedFor.includes(userId)) return false;
    return !(m.readBy && m.readBy[userId]);
  });
}

export async function fetchUserMessages(): Promise<MessagesApiResult> {
  const requestEpoch = StorageService.getSessionEpoch();
  try {
    const res = await apiFetch(`/api/messages?_t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
    });
    const json = await res.json().catch(() => null);
    if (requestEpoch !== StorageService.getSessionEpoch()) {
      return { success: false };
    }
    if (!res.ok || !json?.success) {
      return {
        success: false,
        message: json?.message || 'خطا در دریافت پیام‌ها از سرور.',
      };
    }
    const messages = Array.isArray(json.messages) ? json.messages : [];
    const recipients = Array.isArray(json.recipients) ? json.recipients : [];
    StorageService.saveUserMessages(messages);
    StorageService.saveMessageRecipients(recipients);
    return {
      success: true,
      enabled: json.enabled !== false,
      canSend: Boolean(json.canSend),
      messages,
      recipients,
      unreadCount: typeof json.unreadCount === 'number' ? json.unreadCount : 0,
    };
  } catch {
    return {
      success: false,
      networkError: true,
      message: 'ارتباط با سرور برای دریافت پیام‌ها برقرار نشد.',
    };
  }
}

export async function sendUserMessage(
  payload: SendUserMessagePayload
): Promise<MessagesApiResult> {
  try {
    const res = await apiFetch('/api/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return {
        success: false,
        message: json?.message || 'ارسال پیام با خطا مواجه شد.',
      };
    }
    if (Array.isArray(json.messages)) {
      StorageService.saveUserMessages(json.messages);
    }
    return {
      success: true,
      messageData: json.messageData,
      messages: Array.isArray(json.messages) ? json.messages : undefined,
    };
  } catch {
    return {
      success: false,
      networkError: true,
      message: 'ارتباط با سرور برای ارسال پیام برقرار نشد.',
    };
  }
}

export async function markUserMessageRead(id: string): Promise<MessagesApiResult> {
  try {
    const res = await apiFetch(`/api/messages/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      headers: { 'Cache-Control': 'no-cache' },
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return {
        success: false,
        message: json?.message || 'ثبت وضعیت مطالعه پیام انجام نشد.',
      };
    }
    if (Array.isArray(json.messages)) {
      StorageService.saveUserMessages(json.messages);
    }
    return {
      success: true,
      messages: Array.isArray(json.messages) ? json.messages : undefined,
    };
  } catch {
    return {
      success: false,
      networkError: true,
      message: 'ارتباط با سرور برقرار نشد.',
    };
  }
}

export async function markAllUserMessagesRead(): Promise<MessagesApiResult> {
  try {
    const res = await apiFetch('/api/messages/read-all', {
      method: 'POST',
      headers: { 'Cache-Control': 'no-cache' },
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return {
        success: false,
        message: json?.message || 'تایید مطالعه پیام‌ها با خطا مواجه شد.',
      };
    }
    if (Array.isArray(json.messages)) {
      StorageService.saveUserMessages(json.messages);
    }
    return {
      success: true,
      messages: Array.isArray(json.messages) ? json.messages : undefined,
    };
  } catch {
    return {
      success: false,
      networkError: true,
      message: 'ارتباط با سرور برقرار نشد.',
    };
  }
}

export async function deleteUserMessage(
  id: string,
  scope: 'self' | 'all' = 'self'
): Promise<MessagesApiResult> {
  try {
    const query = scope === 'all' ? '?scope=all' : '';
    const res = await apiFetch(`/api/messages/${encodeURIComponent(id)}${query}`, {
      method: 'DELETE',
      headers: { 'Cache-Control': 'no-cache' },
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return {
        success: false,
        message: json?.message || 'حذف پیام با خطا مواجه شد.',
      };
    }
    if (Array.isArray(json.messages)) {
      StorageService.saveUserMessages(json.messages);
    }
    return {
      success: true,
      messages: Array.isArray(json.messages) ? json.messages : undefined,
    };
  } catch {
    return {
      success: false,
      networkError: true,
      message: 'ارتباط با سرور برقرار نشد.',
    };
  }
}
