import React, { useEffect, useMemo, useState } from 'react';
import {
  AppUser,
  MessageRecipientOption,
  StoreSettings,
  UserMessage,
  UserMessagePriority,
} from '../types';
import { toPersianDigits } from '../utils/jalali';
import { confirmAction } from '../utils/confirmDialog';
import {
  canCurrentUserSendMessages,
  deleteUserMessage,
  fetchUserMessages,
  getUnreadMessagesForUser,
  markAllUserMessagesRead,
  markUserMessageRead,
  sendUserMessage,
} from '../utils/messagesClient';
import {
  BellRing,
  Check,
  CheckCheck,
  Clock,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  MessageSquarePlus,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';

export interface ComposeRequestState {
  recipientIds?: string[];
  recipientType?: 'specific' | 'all';
  title?: string;
  replyToMessageId?: string;
  replyToTitle?: string;
  nonce: number;
}

interface MessagesCenterProps {
  currentUser: AppUser;
  settings?: StoreSettings;
  messages: UserMessage[];
  recipients: MessageRecipientOption[];
  composeRequest?: ComposeRequestState | null;
  onClearComposeRequest?: () => void;
  onToast?: (msg: string) => void;
}

type BoxFilter = 'inbox' | 'unread' | 'sent';
type PriorityFilter = 'all' | UserMessagePriority;

const PRIORITY_META: Record<
  UserMessagePriority,
  { label: string; pillClass: string }
> = {
  normal: {
    label: 'عادی',
    pillClass: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80',
  },
  important: {
    label: 'مهم',
    pillClass: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
  },
  urgent: {
    label: 'فوری',
    pillClass: 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/70',
  },
};

export const MessagesCenter: React.FC<MessagesCenterProps> = ({
  currentUser,
  settings,
  messages,
  recipients,
  composeRequest,
  onClearComposeRequest,
  onToast,
}) => {
  const [boxFilter, setBoxFilter] = useState<BoxFilter>('inbox');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  // Compose modal states
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [recipientType, setRecipientType] = useState<'specific' | 'all'>('specific');
  const [selectedRecipientIds, setSelectedRecipientIds] = useState<string[]>([]);
  const [recipientSearch, setRecipientSearch] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState<UserMessagePriority>('normal');
  const [showOnLogin, setShowOnLogin] = useState(true);
  const [replyToMessageId, setReplyToMessageId] = useState<string | undefined>(undefined);
  const [replyToTitle, setReplyToTitle] = useState<string | undefined>(undefined);
  const [composeError, setComposeError] = useState('');
  const [isSending, setIsSending] = useState(false);

  const canSend = canCurrentUserSendMessages(currentUser, settings);

  // Initial refresh when opening Messages tab
  useEffect(() => {
    setIsRefreshing(true);
    fetchUserMessages().finally(() => setIsRefreshing(false));
  }, [currentUser.id]);

  // Handle external compose/reply request (e.g., from LoginMessagesModal or UsersManager)
  useEffect(() => {
    if (!composeRequest) return;
    if (!canSend) {
      onToast?.('ارسال پیام جدید در حال حاضر فقط برای مدیران و سرپرستان مجاز است.');
      onClearComposeRequest?.();
      return;
    }
    setRecipientType(composeRequest.recipientType || 'specific');
    setSelectedRecipientIds(
      Array.isArray(composeRequest.recipientIds) ? composeRequest.recipientIds : []
    );
    setTitle(composeRequest.title || '');
    setBody('');
    setPriority('normal');
    setShowOnLogin(true);
    setReplyToMessageId(composeRequest.replyToMessageId);
    setReplyToTitle(composeRequest.replyToTitle);
    setComposeError('');
    setRecipientSearch('');
    setIsComposeOpen(true);
    onClearComposeRequest?.();
  }, [composeRequest?.nonce]);

  const activeRecipients = useMemo(
    () =>
      recipients.filter(
        (r) => r && r.id && r.id !== currentUser.id && r.isActive !== false
      ),
    [recipients, currentUser.id]
  );

  const recipientMap = useMemo(() => {
    const map = new Map<string, MessageRecipientOption>();
    recipients.forEach((r) => map.set(r.id, r));
    return map;
  }, [recipients]);

  const incomingMessages = useMemo(
    () =>
      messages.filter((m) => {
        if (!m || m.senderId === currentUser.id) return false;
        if (Array.isArray(m.deletedFor) && m.deletedFor.includes(currentUser.id)) return false;
        return (
          m.recipientType === 'all' ||
          (Array.isArray(m.recipientIds) && m.recipientIds.includes(currentUser.id))
        );
      }),
    [messages, currentUser.id]
  );

  const unreadMessages = useMemo(
    () => getUnreadMessagesForUser(messages, currentUser.id),
    [messages, currentUser.id]
  );

  const sentMessages = useMemo(
    () =>
      messages.filter(
        (m) =>
          m &&
          m.senderId === currentUser.id &&
          !(Array.isArray(m.deletedFor) && m.deletedFor.includes(currentUser.id))
      ),
    [messages, currentUser.id]
  );

  const filteredMessages = useMemo(() => {
    const baseList =
      boxFilter === 'sent'
        ? sentMessages
        : boxFilter === 'unread'
        ? unreadMessages
        : incomingMessages;

    const q = searchQuery.trim().toLowerCase();
    return baseList.filter((m) => {
      if (priorityFilter !== 'all' && m.priority !== priorityFilter) {
        return false;
      }
      if (!q) return true;
      const recipientText = Array.isArray(m.recipientNames) ? m.recipientNames.join(' ') : '';
      return (
        (m.title || '').toLowerCase().includes(q) ||
        (m.body || '').toLowerCase().includes(q) ||
        (m.senderName || '').toLowerCase().includes(q) ||
        recipientText.toLowerCase().includes(q)
      );
    });
  }, [boxFilter, incomingMessages, unreadMessages, sentMessages, priorityFilter, searchQuery]);

  // Keep selected message synced cleanly
  const selectedMessage = useMemo(() => {
    if (selectedMessageId) {
      const exact = filteredMessages.find((m) => m.id === selectedMessageId);
      if (exact) return exact;
    }
    return filteredMessages[0] || null;
  }, [filteredMessages, selectedMessageId]);

  const filteredComposeRecipients = useMemo(() => {
    const q = recipientSearch.trim().toLowerCase();
    if (!q) return activeRecipients;
    return activeRecipients.filter(
      (r) =>
        (r.fullName || '').toLowerCase().includes(q) ||
        (r.roleTitle || '').toLowerCase().includes(q)
    );
  }, [activeRecipients, recipientSearch]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    const res = await fetchUserMessages();
    setIsRefreshing(false);
    if (!res.success && res.message) {
      onToast?.(res.message);
    }
  };

  const handleOpenComposeNew = () => {
    setRecipientType('specific');
    setSelectedRecipientIds([]);
    setRecipientSearch('');
    setTitle('');
    setBody('');
    setPriority('normal');
    setShowOnLogin(true);
    setReplyToMessageId(undefined);
    setReplyToTitle(undefined);
    setComposeError('');
    setIsComposeOpen(true);
  };

  const handleOpenReply = (msg: UserMessage) => {
    setRecipientType('specific');
    setSelectedRecipientIds(msg.senderId ? [msg.senderId] : []);
    setRecipientSearch('');
    const baseTitle = msg.title?.startsWith('پاسخ:') ? msg.title : `پاسخ: ${msg.title || 'پیام'}`;
    setTitle(baseTitle.slice(0, 160));
    setBody('');
    setPriority(msg.priority === 'urgent' ? 'important' : 'normal');
    setShowOnLogin(true);
    setReplyToMessageId(msg.id);
    setReplyToTitle(msg.title || msg.body.slice(0, 60));
    setComposeError('');
    setIsComposeOpen(true);
  };

  const handleToggleRecipient = (id: string) => {
    setSelectedRecipientIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setComposeError('');

    if (recipientType === 'specific' && selectedRecipientIds.length === 0) {
      setComposeError('لطفاً حداقل یک کاربر را به‌عنوان گیرنده پیام انتخاب کنید.');
      return;
    }
    if (!body.trim()) {
      setComposeError('متن پیام نمی‌تواند خالی باشد.');
      return;
    }

    setIsSending(true);
    const res = await sendUserMessage({
      title: title.trim(),
      body: body.trim(),
      recipientType,
      recipientIds: recipientType === 'specific' ? selectedRecipientIds : [],
      priority,
      showOnLogin,
      replyToMessageId,
    });
    setIsSending(false);

    if (!res.success) {
      setComposeError(res.message || 'خطا در ارسال پیام.');
      return;
    }

    setIsComposeOpen(false);
    setBoxFilter('sent');
    if (res.messageData?.id) {
      setSelectedMessageId(res.messageData.id);
    }
    onToast?.('پیام با موفقیت ارسال شد و برای گیرندگان ثبت گردید.');
  };

  const handleSelectMessage = async (msg: UserMessage) => {
    setSelectedMessageId(msg.id);
    const isIncoming = msg.senderId !== currentUser.id;
    const isUnread = isIncoming && !(msg.readBy && msg.readBy[currentUser.id]);
    if (isUnread) {
      await markUserMessageRead(msg.id);
    }
  };

  const handleMarkSingleRead = async (msgId: string) => {
    setBusyActionId(msgId);
    const res = await markUserMessageRead(msgId);
    setBusyActionId(null);
    if (!res.success && res.message) {
      onToast?.(res.message);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadMessages.length === 0) return;
    setIsMarkingAll(true);
    const res = await markAllUserMessagesRead();
    setIsMarkingAll(false);
    if (res.success) {
      onToast?.('همه پیام‌های دریافتی به‌عنوان خوانده‌شده ثبت شدند.');
    } else if (res.message) {
      onToast?.(res.message);
    }
  };

  const handleDeleteMessage = async (msg: UserMessage) => {
    const canDeleteForAll =
      msg.senderId === currentUser.id || currentUser.role === 'admin';

    const confirmed = await confirmAction(
      canDeleteForAll
        ? `آیا مطمئن هستید که پیام «${msg.title}» به‌صورت کامل از صندوق شما و تمام گیرندگان حذف شود؟`
        : `آیا پیام «${msg.title}» از صندوق پیام شما حذف شود؟`,
      {
        title: canDeleteForAll ? 'حذف پیام برای همه کاربران' : 'حذف پیام از صندوق شما',
        confirmLabel: canDeleteForAll ? 'حذف کامل پیام' : 'حذف از صندوق من',
        cancelLabel: 'انصراف',
        variant: 'danger',
      }
    );

    if (!confirmed) return;

    setBusyActionId(msg.id);
    const res = await deleteUserMessage(msg.id, canDeleteForAll ? 'all' : 'self');
    setBusyActionId(null);

    if (res.success) {
      if (selectedMessageId === msg.id) {
        setSelectedMessageId(null);
      }
      onToast?.('پیام با موفقیت حذف شد.');
    } else if (res.message) {
      onToast?.(res.message);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Header & KPI Strip */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100">
                پیام‌رسان داخلی کاربران و اعلانات ورود
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                ارسال پیام متنی به یک یا چند کاربر (یا همه پرسنل) با قابلیت نمایش خودکار در زمان ورود کاربر به سامانه
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              id="messages-refresh-btn"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>بروزرسانی</span>
            </button>

            {unreadMessages.length > 0 && (
              <button
                type="button"
                id="messages-mark-all-read-btn"
                onClick={handleMarkAllRead}
                disabled={isMarkingAll}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {isMarkingAll ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCheck className="w-3.5 h-3.5" />
                )}
                <span>تایید مطالعه همه ({toPersianDigits(unreadMessages.length)})</span>
              </button>
            )}

            {canSend && (
              <button
                type="button"
                id="messages-compose-open-btn"
                onClick={handleOpenComposeNew}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>ارسال پیام جدید</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics Row (Clean tabular-nums, single elevation) */}
        <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3 sm:gap-6 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-2 tabular-nums">
            <Inbox className="w-4 h-4 text-slate-400" />
            <span>دریافتی‌ها:</span>
            <strong className="font-black text-slate-900 dark:text-slate-100">
              {toPersianDigits(incomingMessages.length)}
            </strong>
          </div>
          <span className="text-slate-300 hidden sm:inline">·</span>
          <div className="flex items-center gap-2 tabular-nums">
            <Mail className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>خوانده‌نشده:</span>
            <strong
              className={`font-black ${
                unreadMessages.length > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {toPersianDigits(unreadMessages.length)}
            </strong>
          </div>
          <span className="text-slate-300 hidden sm:inline">·</span>
          <div className="flex items-center gap-2 tabular-nums">
            <Send className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>ارسالی‌های شما:</span>
            <strong className="font-black text-slate-900 dark:text-slate-100">
              {toPersianDigits(sentMessages.length)}
            </strong>
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-3 sm:p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* Box Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'inbox' as BoxFilter, label: 'صندوق دریافتی', count: incomingMessages.length },
            { id: 'unread' as BoxFilter, label: 'خوانده‌نشده', count: unreadMessages.length },
            { id: 'sent' as BoxFilter, label: 'پیام‌های ارسالی', count: sentMessages.length },
          ].map((tab) => {
            const active = boxFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                id={`messages-tab-${tab.id}`}
                onClick={() => {
                  setBoxFilter(tab.id);
                  setSelectedMessageId(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-md text-[10px] font-mono tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {toPersianDigits(tab.count)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search + Priority Filter */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              id="messages-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو در عنوان، متن یا کاربر..."
              className="w-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl pr-9 pl-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <select
            id="messages-priority-filter"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as PriorityFilter)}
            className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 cursor-pointer"
          >
            <option value="all">همه اولویت‌ها</option>
            <option value="urgent">فقط فوری</option>
            <option value="important">فقط مهم</option>
            <option value="normal">فقط عادی</option>
          </select>
        </div>
      </div>

      {/* Main Content Split View: List + Detail */}
      {filteredMessages.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <MailOpen className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 mb-1">
            {searchQuery || priorityFilter !== 'all'
              ? 'پیامی مطابق فیلترهای انتخابی یافت نشد'
              : boxFilter === 'unread'
              ? 'همه پیام‌های شما خوانده شده است'
              : boxFilter === 'sent'
              ? 'هنوز پیامی ارسال نکرده‌اید'
              : 'صندوق پیام‌های دریافتی خالی است'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed mb-4">
            {canSend
              ? 'می‌توانید برای همکاران یا همه کاربران سیستم پیام متنی بفرستید تا بلافاصله یا در زمان ورود به سیستم به آن‌ها نمایش داده شود.'
              : 'پیام‌ها و اطلاعیه‌های ارسال‌شده از سوی مدیران و همکاران در این بخش نمایش داده می‌شوند.'}
          </p>
          {canSend && (
            <button
              type="button"
              onClick={handleOpenComposeNew}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <MessageSquarePlus className="w-4 h-4" />
              <span>ارسال اولین پیام</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Messages List Column */}
          <div className="lg:col-span-5 space-y-2">
            {filteredMessages.map((msg) => {
              const isSelected = selectedMessage?.id === msg.id;
              const isSentByMe = msg.senderId === currentUser.id;
              const isUnread = !isSentByMe && !(msg.readBy && msg.readBy[currentUser.id]);
              const pMeta = PRIORITY_META[msg.priority || 'normal'];
              const targetCount = Array.isArray(msg.recipientIds) ? msg.recipientIds.length : 0;
              const readCount = msg.readBy ? Object.keys(msg.readBy).length : 0;

              return (
                <button
                  key={msg.id}
                  type="button"
                  id={`message-list-item-${msg.id}`}
                  onClick={() => handleSelectMessage(msg)}
                  className={`w-full text-right rounded-2xl border p-3.5 transition-colors cursor-pointer block ${
                    isSelected
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/50 border-emerald-400'
                      : isUnread
                      ? 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700/80 hover:bg-amber-50/30'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 ${
                          isSentByMe
                            ? 'bg-slate-700 text-white'
                            : isUnread
                            ? 'bg-amber-500 text-white'
                            : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {(isSentByMe
                          ? msg.recipientType === 'all'
                            ? 'هم'
                            : (msg.recipientNames?.[0] || 'ک').slice(0, 1)
                          : (msg.senderName || 'ک').slice(0, 1))}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 truncate">
                            {isSentByMe
                              ? msg.recipientType === 'all'
                                ? 'به: همه کاربران'
                                : `به: ${(msg.recipientNames || []).join('، ')}`
                              : msg.senderName}
                          </span>
                          {isUnread && (
                            <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 shrink-0">
                              جدید
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400 tabular-nums block">
                          {toPersianDigits(msg.jalaliDate)} · {toPersianDigits(msg.jalaliTime)}
                        </span>
                      </div>
                    </div>

                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border shrink-0 ${pMeta.pillClass}`}
                    >
                      {pMeta.label}
                    </span>
                  </div>

                  <div className="text-xs font-black text-slate-800 dark:text-slate-100 truncate mb-1">
                    {msg.title}
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {msg.body}
                  </p>

                  <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                    <span>
                      {msg.showOnLogin
                        ? 'نمایش هنگام ورود: فعال'
                        : 'فقط در صندوق پیام'}
                    </span>
                    {isSentByMe ? (
                      <span className="tabular-nums font-bold text-emerald-700 dark:text-emerald-300">
                        خوانده شده: {toPersianDigits(readCount)} از {toPersianDigits(targetCount)}
                      </span>
                    ) : (
                      <span className={isUnread ? 'text-amber-700 dark:text-amber-300 font-bold' : 'text-slate-400'}>
                        {isUnread ? 'خوانده‌نشده' : 'مطالعه‌شده'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected Message Reader Column */}
          <div className="lg:col-span-7">
            {selectedMessage && (
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4">
                {/* Reader Top Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                      {(selectedMessage.senderName || 'ک').slice(0, 1)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-black text-slate-900 dark:text-slate-100">
                          {selectedMessage.senderName}
                        </span>
                        {selectedMessage.senderRoleTitle && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            · {selectedMessage.senderRoleTitle}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-2 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          {toPersianDigits(selectedMessage.jalaliDate)} ساعت{' '}
                          {toPersianDigits(selectedMessage.jalaliTime)}
                        </span>
                        <span>·</span>
                        <span>
                          گیرنده:{' '}
                          <strong className="text-slate-700 dark:text-slate-200">
                            {selectedMessage.recipientType === 'all'
                              ? 'همه کاربران سیستم'
                              : (selectedMessage.recipientNames || []).join('، ')}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                        PRIORITY_META[selectedMessage.priority || 'normal'].pillClass
                      }`}
                    >
                      اولویت {PRIORITY_META[selectedMessage.priority || 'normal'].label}
                    </span>
                    {selectedMessage.showOnLogin && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70">
                        <BellRing className="w-3 h-3" />
                        پاپ‌آپ هنگام ورود
                      </span>
                    )}
                  </div>
                </div>

                {/* Reply Reference */}
                {selectedMessage.replyToTitle && (
                  <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                    <Reply className="w-4 h-4 text-slate-400 shrink-0" />
                    <span>در پاسخ به پیام: «{selectedMessage.replyToTitle}»</span>
                  </div>
                )}

                {/* Subject & Body */}
                <div className="space-y-2.5">
                  <h3 className="text-base font-black text-slate-900 dark:text-slate-100">
                    {selectedMessage.title}
                  </h3>
                  <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-7 whitespace-pre-wrap break-words bg-slate-50/60 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 rounded-xl p-4">
                    {selectedMessage.body}
                  </div>
                </div>

                {/* Read Receipts (for Sender) */}
                {selectedMessage.senderId === currentUser.id && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 p-3.5 bg-slate-50/50 dark:bg-slate-800/40 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                        <CheckCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        وضعیت مشاهده و تایید توسط گیرندگان
                      </span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {toPersianDigits(Object.keys(selectedMessage.readBy || {}).length)} از{' '}
                        {toPersianDigits((selectedMessage.recipientIds || []).length)} نفر
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {(selectedMessage.recipientIds || []).map((rid, idx) => {
                        const recInfo = recipientMap.get(rid);
                        const displayName =
                          recInfo?.fullName ||
                          (selectedMessage.recipientType !== 'all'
                            ? selectedMessage.recipientNames?.[idx]
                            : undefined) ||
                          'کاربر';
                        const readJalali = selectedMessage.readByJalali?.[rid];
                        const isRead = Boolean(selectedMessage.readBy?.[rid]);

                        return (
                          <div
                            key={rid}
                            className={`px-2.5 py-1.5 rounded-xl border text-[11px] flex items-center gap-1.5 ${
                              isRead
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {isRead ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            ) : (
                              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                            <span className="font-bold">{displayName}</span>
                            {isRead && readJalali && (
                              <span className="text-[10px] text-emerald-700 dark:text-emerald-300 tabular-nums">
                                ({toPersianDigits(readJalali)})
                              </span>
                            )}
                            {!isRead && (
                              <span className="text-[10px] text-slate-400">(در انتظار ورود/مشاهده)</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Action Footer */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedMessage.senderId !== currentUser.id &&
                      !(selectedMessage.readBy && selectedMessage.readBy[currentUser.id]) && (
                        <button
                          type="button"
                          disabled={busyActionId === selectedMessage.id}
                          onClick={() => handleMarkSingleRead(selectedMessage.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                        >
                          <Check className="w-4 h-4" />
                          <span>تایید مطالعه</span>
                        </button>
                      )}

                    {canSend && selectedMessage.senderId !== currentUser.id && (
                      <button
                        type="button"
                        id="message-reader-reply-btn"
                        onClick={() => handleOpenReply(selectedMessage)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Reply className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                        <span>پاسخ به فرستنده</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    id="message-reader-delete-btn"
                    disabled={busyActionId === selectedMessage.id}
                    onClick={() => handleDeleteMessage(selectedMessage)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/70 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>
                      {selectedMessage.senderId === currentUser.id || currentUser.role === 'admin'
                        ? 'حذف کامل پیام'
                        : 'حذف از صندوق من'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Compose / Send Message Modal */}
      {isComposeOpen && (
        <div
          id="compose-message-modal"
          className="fixed inset-0 z-[75] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="compose-message-modal-title"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700/80 text-right my-auto max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 dark:border-slate-800 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                  <Send className="w-4 h-4" />
                </div>
                <div>
                  <h3
                    id="compose-message-modal-title"
                    className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100"
                  >
                    {replyToMessageId ? 'ارسال پاسخ به پیام' : 'ارسال پیام جدید به کاربران'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    گیرنده بلافاصله یا به محض ورود به سیستم پیغام را مشاهده خواهد کرد.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsComposeOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSendSubmit} className="space-y-4">
              {replyToTitle && (
                <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                  <Reply className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="truncate">در پاسخ به: {replyToTitle}</span>
                </div>
              )}

              {/* Recipient Mode */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                  گیرنده پیام
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    id="compose-mode-specific-btn"
                    onClick={() => setRecipientType('specific')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                      recipientType === 'specific'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span>کاربران مشخص</span>
                  </button>
                  <button
                    type="button"
                    id="compose-mode-all-btn"
                    onClick={() => setRecipientType('all')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                      recipientType === 'all'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>همه کاربران ({toPersianDigits(activeRecipients.length)})</span>
                  </button>
                </div>
              </div>

              {/* Specific Recipients Picker */}
              {recipientType === 'specific' && (
                <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl p-3 bg-slate-50/60 dark:bg-slate-800/50 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[180px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={recipientSearch}
                        onChange={(e) => setRecipientSearch(e.target.value)}
                        placeholder="جستجوی نام یا سمت کاربر..."
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg pr-8 pl-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedRecipientIds(activeRecipients.map((r) => r.id))
                        }
                        className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold cursor-pointer"
                      >
                        انتخاب همه
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedRecipientIds([])}
                        className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold cursor-pointer"
                      >
                        پاک کردن
                      </button>
                    </div>
                  </div>

                  {filteredComposeRecipients.length === 0 ? (
                    <div className="py-4 text-center text-xs text-slate-400">
                      کاربر فعالی برای انتخاب یافت نشد.
                    </div>
                  ) : (
                    <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {filteredComposeRecipients.map((r) => {
                        const checked = selectedRecipientIds.includes(r.id);
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => handleToggleRecipient(r.id)}
                            className={`flex items-center justify-between gap-2 p-2 rounded-xl border text-right transition-colors cursor-pointer ${
                              checked
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 text-emerald-900 dark:text-emerald-200'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="text-xs font-bold block truncate">
                                {r.fullName}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                                {r.roleTitle}
                              </span>
                            </div>
                            <span
                              className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Subject & Priority */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    موضوع پیام
                  </label>
                  <input
                    type="text"
                    id="compose-message-title-input"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={160}
                    placeholder="مثلاً: هماهنگی ارسال سفارش یا یادآوری انبار"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                    اولویت پیام
                  </label>
                  <select
                    id="compose-message-priority-select"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as UserMessagePriority)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                  >
                    <option value="normal">عادی</option>
                    <option value="important">مهم</option>
                    <option value="urgent">فوری</option>
                  </select>
                </div>
              </div>

              {/* Body */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-200">متن پیام</label>
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {toPersianDigits(body.length)} / {toPersianDigits(4000)}
                  </span>
                </div>
                <textarea
                  id="compose-message-body-input"
                  rows={4}
                  maxLength={4000}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="متن پیغام خود را بنویسید..."
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2.5 text-xs text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Show on Login Toggle */}
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/45 border border-emerald-200 dark:border-emerald-800/70 cursor-pointer">
                <input
                  type="checkbox"
                  id="compose-message-show-on-login-checkbox"
                  checked={showOnLogin}
                  onChange={(e) => setShowOnLogin(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                />
                <div className="text-xs">
                  <span className="font-bold text-emerald-950 dark:text-emerald-200 block">
                    نمایش خودکار پیغام در زمان ورود کاربر گیرنده
                  </span>
                  <span className="text-[11px] text-emerald-800/80 block mt-0.5">
                    در صورت فعال بودن، به محض ورود کاربر به برنامه پنجره اعلان این پیام روی صفحه نمایش داده می‌شود.
                  </span>
                </div>
              </label>

              {composeError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{composeError}</span>
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsComposeOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  id="compose-message-submit-btn"
                  disabled={isSending}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isSending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>ارسال پیام</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
