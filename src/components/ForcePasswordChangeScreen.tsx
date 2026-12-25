import React, { useState } from 'react';
import { AppUser } from '../types';
import { changeOwnPassword } from '../utils/authClient';
import { toEnglishDigits } from '../utils/jalali';
import {
  ShieldAlert,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  LogOut,
} from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';

interface ForcePasswordChangeScreenProps {
  currentUser: AppUser;
  onPasswordChanged: (updatedUser: AppUser) => void;
  onLogout: () => void;
}

const WEAK_PASSWORDS = new Set([
  '1234', '12345', '123456', '0000', '1111', '111111', '000000',
  '1234567', '12345678', 'abcdef', 'password', 'admin', 'admin123',
]);

export const ForcePasswordChangeScreen: React.FC<ForcePasswordChangeScreenProps> = ({
  currentUser,
  onPasswordChanged,
  onLogout,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMessage('');

    const cur = currentPassword.trim();
    const next = newPassword.trim();
    const confirm = confirmPassword.trim();

    if (!cur || !next || !confirm) {
      setErrorMessage('لطفاً تمامی فیلدها را کامل نمایید.');
      return;
    }

    const normalizedNext = toEnglishDigits(next).toLowerCase();
    if (next.length < 8 || WEAK_PASSWORDS.has(normalizedNext)) {
      setErrorMessage('رمز عبور جدید باید حداقل ۸ کاراکتر باشد و از رمزهای ساده یا پیش‌فرض استفاده نشود.');
      return;
    }

    if (next !== confirm) {
      setErrorMessage('رمز عبور جدید و تکرار آن یکسان نیستند.');
      return;
    }

    if (toEnglishDigits(cur) === toEnglishDigits(next)) {
      setErrorMessage('رمز عبور جدید باید با رمز عبور فعلی متفاوت باشد.');
      return;
    }

    setIsSubmitting(true);
    const res = await changeOwnPassword(cur, next);
    setIsSubmitting(false);

    if (res.success && res.user) {
      onPasswordChanged(res.user);
      return;
    }

    setErrorMessage(res.message || 'تغییر رمز عبور با خطا مواجه شد.');
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-slate-900 via-slate-800 to-teal-950 flex flex-col justify-center items-center p-4 sm:p-6 text-right relative overflow-hidden">
      <div className="absolute top-4 left-4 z-20">
        <ThemeToggle variant="icon" className="!bg-slate-800/80 !border-slate-700/60 !text-slate-200 hover:!bg-slate-700/80" />
      </div>

      <main className="w-full max-w-md z-10">
        <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
          <div className="bg-gradient-to-r from-amber-600 via-orange-600 to-slate-800 p-6 text-white">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center border border-white/20 shrink-0">
                <ShieldAlert className="w-6 h-6 text-amber-100" />
              </div>
              <div>
                <h1 className="text-lg font-black">تغییر الزامی رمز عبور اولیه</h1>
                <p className="text-amber-100 text-xs mt-0.5">
                  کاربر «{currentUser.fullName || currentUser.username}» — پیش از ادامه، رمز جدید و امن تعیین کنید
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {errorMessage && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-2xl text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                رمز عبور فعلی (اولیه)
              </label>
              <div className="relative">
                <input
                  type={showPasswords ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                  dir="ltr"
                  placeholder="رمز عبور فعلی"
                  className="w-full pl-10 pr-10 py-3 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 font-mono text-slate-800 dark:text-slate-100"
                />
                <KeyRound className="w-4 h-4 text-slate-400 absolute right-3.5 top-3.5 pointer-events-none" />
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="absolute left-3 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1"
                >
                  {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                رمز عبور جدید (حداقل ۸ کاراکتر)
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                dir="ltr"
                placeholder="یک رمز عبور قوی وارد کنید"
                className="w-full px-3.5 py-3 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 font-mono text-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                تکرار رمز عبور جدید
              </label>
              <input
                type={showPasswords ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                dir="ltr"
                placeholder="تکرار رمز عبور جدید"
                className="w-full px-3.5 py-3 rounded-xl text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 font-mono text-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="pt-2 flex flex-col gap-2.5">
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-3 px-4 rounded-xl text-xs sm:text-sm font-bold shadow-lg shadow-emerald-600/20 transition-all cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isSubmitting ? 'در حال ثبت...' : 'ذخیره رمز جدید و ورود'}</span>
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center justify-center gap-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 py-2.5 px-4 rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>خروج از حساب کاربری</span>
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};
