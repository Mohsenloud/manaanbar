import React, { useState } from 'react';
import { AppUser, UserMessage } from '../types';
import { toPersianDigits } from '../utils/jalali';
import {
  BellRing,
  Check,
  CheckCheck,
  Clock,
  Inbox,
  Loader2,
  Reply,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';

interface LoginMessagesModalProps {
  isOpen: boolean;
  currentUser: AppUser;
  messages: UserMessage[];
  canSend: boolean;
  onMarkRead: (messageId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onReply: (message: UserMessage) => void;
  onOpenMessagesCenter: () => void;
  onDismissForSession: () => void;
}

const PRIORITY_STYLES: Record<
  UserMessage['priority'],
  { label: string; badgeClass: string; borderClass: string }
> = {
  urgent: {
    label: 'فوری',
    badgeClass: 'bg-rose-100 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800/70',
    borderClass: 'border-rose-200 dark:border-rose-800/60 bg-rose-50/30 dark:bg-rose-950/30',
  },
  important: {
    label: 'مهم',
    badgeClass: 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70',
    borderClass: 'border-amber-200 dark:border-amber-800/60 bg-amber-50/25 dark:bg-amber-950/25',
  },
  normal: {
    label: 'عادی',
    badgeClass: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700',
    borderClass: 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900',
  },
};

export const LoginMessagesModal: React.FC<LoginMessagesModalProps> = ({
  isOpen,
  currentUser,
  messages,
  canSend,
  onMarkRead,
  onMarkAllRead,
  onReply,
  onOpenMessagesCenter,
  onDismissForSession,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  if (!isOpen || messages.length === 0) return null;

  const urgentCount = messages.filter((m) => m.priority === 'urgent').length;

  const handleMarkOne = async (id: string) => {
    setBusyId(id);
    try {
      await onMarkRead(id);
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAll = async () => {
    setIsMarkingAll(true);
    try {
      await onMarkAllRead();
    } finally {
      setIsMarkingAll(false);
    }
  };

  return (
    <div
      id="login-messages-modal"
      className="no-print fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-5 bg-slate-900/65 dark:bg-black/75 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-messages-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col max-h-[88vh] text-right">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                urgentCount > 0
                  ? 'bg-rose-600 text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {urgentCount > 0 ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <BellRing className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="login-messages-modal-title"
                className="text-sm sm:text-base font-black text-slate-900 dark:text-slate-100 truncate"
              >
                پیغام‌های جدید برای {currentUser.fullName}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                شما {toPersianDigits(messages.length)} پیغام خوانده‌نشده دارید که برای نمایش هنگام ورود ثبت شده است.
              </p>
            </div>
          </div>

          <button
            type="button"
            id="login-messages-close-x-btn"
            onClick={onDismissForSession}
            title="بستن موقت (در ورود بعدی دوباره نمایش داده می‌شود)"
            className="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Messages Scroll Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-slate-50/40 dark:bg-slate-950/50">
          {messages.map((msg) => {
            const priorityMeta = PRIORITY_STYLES[msg.priority || 'normal'];
            const isBusy = busyId === msg.id;

            return (
              <div
                key={msg.id}
                id={`login-message-card-${msg.id}`}
                className={`rounded-2xl border p-4 transition-colors ${priorityMeta.borderClass}`}
              >
                {/* Meta Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-slate-200/70 dark:border-slate-700/70">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                      {(msg.senderName || 'ک').slice(0, 1)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100">
                          {msg.senderName}
                        </span>
                        {msg.senderRoleTitle && (
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            · {msg.senderRoleTitle}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        <Clock className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                        <span>{toPersianDigits(msg.jalaliDate)}</span>
                        <span>·</span>
                        <span>ساعت {toPersianDigits(msg.jalaliTime)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {msg.recipientType === 'all' && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70">
                        <Users className="w-3 h-3" />
                        همگانی
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg border ${priorityMeta.badgeClass}`}
                    >
                      {msg.priority === 'urgent' && <ShieldAlert className="w-3 h-3" />}
                      {msg.priority === 'important' && <Sparkles className="w-3 h-3" />}
                      اولویت {priorityMeta.label}
                    </span>
                  </div>
                </div>

                {/* Title & Reply Reference */}
                {msg.replyToTitle && (
                  <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Reply className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">در پاسخ به: {msg.replyToTitle}</span>
                  </div>
                )}

                <h3 className="text-sm font-black text-slate-900 dark:text-slate-100 mb-1.5">
                  {msg.title}
                </h3>

                <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
                  {msg.body}
                </p>

                {/* Card Actions */}
                <div className="mt-3 pt-2.5 border-t border-slate-200/60 dark:border-slate-700/60 flex flex-wrap items-center justify-end gap-2">
                  {canSend && (
                    <button
                      type="button"
                      onClick={() => onReply(msg)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Reply className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                      <span>پاسخ</span>
                    </button>
                  )}
                  <button
                    type="button"
                    id={`login-msg-mark-read-${msg.id}`}
                    disabled={isBusy || isMarkingAll}
                    onClick={() => handleMarkOne(msg.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>خوانده شد</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              id="login-messages-open-inbox-btn"
              onClick={onOpenMessagesCenter}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Inbox className="w-3.5 h-3.5" />
              <span>صندوق پیام‌ها</span>
            </button>

            <button
              type="button"
              id="login-messages-remind-later-btn"
              onClick={onDismissForSession}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>یادآوری در ورود بعدی</span>
            </button>
          </div>

          <button
            type="button"
            id="login-messages-mark-all-btn"
            disabled={isMarkingAll}
            onClick={handleMarkAll}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer shadow-xs whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {isMarkingAll ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCheck className="w-4 h-4" />
            )}
            <span>متوجه شدم و تایید همه</span>
          </button>
        </div>
      </div>
    </div>
  );
};
