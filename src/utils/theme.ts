import { useEffect, useState, useCallback } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';

export const THEME_STORAGE_KEY = 'sepehr_theme_mode';
const THEME_CHANGE_EVENT = 'sepehr-theme-change';

const LIGHT_META_COLOR = '#059669';
const DARK_META_COLOR = '#0f172a';

export function isValidThemeMode(val: unknown): val is ThemeMode {
  return val === 'light' || val === 'dark' || val === 'system';
}

export function getStoredThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeMode(saved)) return saved;
  } catch {}
  return 'light';
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveIsDark(mode: ThemeMode = getStoredThemeMode()): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return getSystemPrefersDark();
}

export function applyThemeToDom(mode: ThemeMode = getStoredThemeMode()): boolean {
  if (typeof document === 'undefined') return false;
  const isDark = resolveIsDark(mode);
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);
  root.dataset.themeMode = mode;
  root.style.colorScheme = isDark ? 'dark' : 'light';

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', isDark ? DARK_META_COLOR : LIGHT_META_COLOR);
  }

  return isDark;
}

export function setThemeMode(mode: ThemeMode): boolean {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {}
  }
  const isDark = applyThemeToDom(mode);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { mode, isDark } }));
  }
  return isDark;
}

export function toggleDarkLightTheme(): ThemeMode {
  const currentlyDark = resolveIsDark(getStoredThemeMode());
  const next: ThemeMode = currentlyDark ? 'light' : 'dark';
  setThemeMode(next);
  return next;
}

export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(() => getStoredThemeMode());
  const [isDark, setIsDark] = useState<boolean>(() => applyThemeToDom(getStoredThemeMode()));

  useEffect(() => {
    const sync = () => {
      const current = getStoredThemeMode();
      setModeState(current);
      setIsDark(applyThemeToDom(current));
    };

    sync();

    const handleStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY || e.key === null) {
        sync();
      }
    };

    const handleCustom = () => sync();

    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;

    const handleMediaChange = () => {
      if (getStoredThemeMode() === 'system') {
        sync();
      }
    };

    window.addEventListener('storage', handleStorage);
    window.addEventListener(THEME_CHANGE_EVENT, handleCustom);
    mediaQuery?.addEventListener?.('change', handleMediaChange);

    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener(THEME_CHANGE_EVENT, handleCustom);
      mediaQuery?.removeEventListener?.('change', handleMediaChange);
    };
  }, []);

  const setMode = useCallback((nextMode: ThemeMode) => {
    setModeState(nextMode);
    setIsDark(setThemeMode(nextMode));
  }, []);

  const toggleTheme = useCallback(() => {
    const next = toggleDarkLightTheme();
    setModeState(next);
    setIsDark(resolveIsDark(next));
  }, []);

  const cycleTheme = useCallback(() => {
    const current = getStoredThemeMode();
    const order: ThemeMode[] = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(current) + 1) % order.length];
    setMode(next);
  }, [setMode]);

  return {
    mode,
    isDark,
    setMode,
    toggleTheme,
    cycleTheme,
  };
}
