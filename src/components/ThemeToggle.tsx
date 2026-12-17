import React from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import { useTheme, ThemeMode } from '../utils/theme';

interface ThemeToggleProps {
  variant?: 'icon' | 'pill' | 'segmented';
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  variant = 'icon',
  className = '',
}) => {
  const { mode, isDark, setMode, toggleTheme } = useTheme();

  if (variant === 'segmented') {
    const options: Array<{
      id: ThemeMode;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
    }> = [
      { id: 'light', label: 'روشن', icon: Sun },
      { id: 'dark', label: 'تاریک', icon: Moon },
      { id: 'system', label: 'خودکار سیستم', icon: Monitor },
    ];

    return (
      <div
        className={`grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 ${className}`}
        role="radiogroup"
        aria-label="انتخاب تم ظاهری"
      >
        {options.map((opt) => {
          const Icon = opt.icon;
          const active = mode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              id={`theme-mode-btn-${opt.id}`}
              onClick={() => setMode(opt.id)}
              aria-checked={active}
              role="radio"
              className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                active
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs border border-slate-200/80 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === 'pill') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        title={isDark ? 'تغییر به تم روشن' : 'تغییر به تم تاریک'}
        aria-label={isDark ? 'تغییر به تم روشن' : 'تغییر به تم تاریک'}
        className={`flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700 ${className}`}
      >
        {isDark ? (
          <>
            <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>تم روشن</span>
          </>
        ) : (
          <>
            <Moon className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span>تم تاریک</span>
          </>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isDark ? 'تغییر به تم روشن' : 'تغییر به تم تاریک'}
      aria-label={isDark ? 'تغییر به تم روشن' : 'تغییر به تم تاریک'}
      className={`flex items-center justify-center w-9 h-9 rounded-xl border transition-all cursor-pointer shrink-0 bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 border-slate-200/90 dark:border-slate-700 text-slate-700 dark:text-amber-300 ${className}`}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-amber-400" />
      ) : (
        <Moon className="w-4 h-4 text-slate-700" />
      )}
    </button>
  );
};
