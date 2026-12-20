#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# اسکریپت بازیابی اضطراری رمز عبور ادمین روی سرور VPS
# نحوه استفاده:
#   ./reset-admin.sh
#   ./reset-admin.sh "NewStrongPassword"
#   ./reset-admin.sh "NewStrongPassword" "admin"
# ==============================================================================

NEW_PASS="${1:-}"
ADMIN_USER="${2:-admin}"

if [ -z "$NEW_PASS" ]; then
  read -rsp "🔑 رمز عبور جدید برای کاربر «${ADMIN_USER}» را وارد کنید (حداقل ۶ کاراکتر): " NEW_PASS
  echo ""
  read -rsp "🔁 تکرار رمز عبور جدید: " CONFIRM_PASS
  echo ""
  if [ "$NEW_PASS" != "$CONFIRM_PASS" ]; then
    echo "❌ رمز عبور و تکرار آن یکسان نیستند."
    exit 1
  fi
fi

if [ "${#NEW_PASS}" -lt 6 ]; then
  echo "❌ رمز عبور باید حداقل ۶ کاراکتر باشد."
  exit 1
fi

echo "🔐 در حال بازنشانی امن رمز عبور ادمین (با الگوریتم scrypt در فایل محلی و PostgreSQL)..."

if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' | grep -qx 'mana_factor_app'; then
  # اجرای مستقیم داخل کانتینر فعال (ارسال امن رمز از طریق متغیر محیطی به‌جای آرگومان خط فرمان)
  docker exec -i -e ADMIN_RESET_PASSWORD="$NEW_PASS" mana_factor_app node --input-type=module - --username "$ADMIN_USER" < ./scripts/reset-admin-password.mjs
  echo "🔄 در حال ریستارت سریع کانتینر اپلیکیشن برای پاکسازی قفل ورود و بارگذاری فوری..."
  docker compose restart app >/dev/null 2>&1 || docker restart mana_factor_app >/dev/null 2>&1 || true
else
  # اجرای مستقیم روی هاست در صورت نبود داکر
  if ! command -v node >/dev/null 2>&1; then
    echo "❌ نه کانتینر mana_factor_app در حال اجراست و نه Node.js روی هاست نصب است."
    exit 1
  fi
  ADMIN_RESET_PASSWORD="$NEW_PASS" node ./scripts/reset-admin-password.mjs --username "$ADMIN_USER"
fi

echo "====================================================="
echo "✅ بازنشانی رمز عبور با موفقیت انجام شد!"
echo "👤 نام کاربری: ${ADMIN_USER}"
echo "🌐 اکنون می‌توانید با رمز جدید وارد سامانه شوید."
echo "====================================================="
