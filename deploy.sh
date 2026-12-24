#!/usr/bin/env bash
set -euo pipefail

# فعال‌سازی BuildKit برای کش هوشمند لایه‌ها، اجرای موازی مراحل و کاهش چشمگیر زمان بیلد
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1

SKIP_PULL=0
LOCAL_BUILD=0
NO_CACHE_FLAG=""
CLI_REPO_URL=""
FORWARD_ARGS=()

while [ "$#" -gt 0 ]; do
  arg="$1"
  case "$arg" in
    --skip-pull)
      SKIP_PULL=1
      ;;
    --build|--local-build)
      LOCAL_BUILD=1
      FORWARD_ARGS+=("$arg")
      ;;
    --no-cache|--fresh)
      NO_CACHE_FLAG="--no-cache"
      LOCAL_BUILD=1
      FORWARD_ARGS+=("$arg")
      ;;
    --repo=*)
      CLI_REPO_URL="${arg#*=}"
      FORWARD_ARGS+=("$arg")
      ;;
    --repo)
      shift
      if [ "$#" -gt 0 ]; then
        CLI_REPO_URL="$1"
        FORWARD_ARGS+=("--repo=$1")
      fi
      ;;
    *)
      FORWARD_ARGS+=("$arg")
      ;;
  esac
  shift
done

read_env_var() {
  local key="$1"
  local fallback="$2"
  if [ -f ".env" ]; then
    local val
    val=$(grep -E "^${key}=" .env | tail -n1 | cut -d'=' -f2- | tr -d '\r' || true)
    # Trim leading/trailing whitespace safely without mangling quotes or # inside values
    val="${val#"${val%%[![:space:]]*}"}"
    val="${val%"${val##*[![:space:]]}"}"
    if [[ "$val" == \"*\" ]] && [ "${#val}" -ge 2 ]; then
      val="${val:1:${#val}-2}"
    elif [[ "$val" == \'*\' ]] && [ "${#val}" -ge 2 ]; then
      val="${val:1:${#val}-2}"
    else
      # Unquoted value: strip only whitespace-preceded inline comments
      val=$(printf '%s' "$val" | sed -E 's/[[:space:]]+#.*$//')
      val="${val%"${val##*[![:space:]]}"}"
    fi
    if [ -n "$val" ]; then
      printf '%s\n' "$val"
      return
    fi
  fi
  printf '%s\n' "$fallback"
}

url_encode() {
  local raw="$1"
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1], safe=""))' "$raw"
    return
  fi
  local LC_ALL=C i char out=""
  for (( i = 0; i < ${#raw}; i++ )); do
    char="${raw:i:1}"
    case "$char" in
      [a-zA-Z0-9._~-]) out+="$char" ;;
      *) printf -v char '%%%02X' "'$char"; out+="$char" ;;
    esac
  done
  printf '%s' "$out"
}

set_env_var_in_file() {
  local file="$1"
  local key="$2"
  local val="$3"
  local tmp_file="${file}.tmp.$$"
  local found=0
  : > "$tmp_file"
  while IFS= read -r line || [ -n "$line" ]; do
    if printf '%s' "$line" | grep -qE "^${key}="; then
      if [ "$found" -eq 0 ]; then
        printf '%s="%s"\n' "$key" "$val" >> "$tmp_file"
        found=1
      fi
    else
      printf '%s\n' "$line" >> "$tmp_file"
    fi
  done < "$file"
  if [ "$found" -eq 0 ]; then
    printf '%s="%s"\n' "$key" "$val" >> "$tmp_file"
  fi
  mv "$tmp_file" "$file"
}

echo "====================================================="
echo "🚀 شروع فرآیند نصب / بروزرسانی ایمن سامانه فاکتور و انبارداری..."
echo "====================================================="

# ۰. بررسی پیش‌نیازهای Docker و Docker Compose
if ! command -v docker >/dev/null 2>&1; then
  echo "❌ خطا: Docker روی این سرور نصب نیست. ابتدا Docker را نصب کنید."
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "❌ خطا: پلاگین docker compose نصب نیست (apt install -y docker-compose-plugin)."
  exit 1
fi

# ۱. دریافت آخرین تغییرات کد از گیت قبل از ساخت کانتینر (با پشتیبانی از تغییر نام یا آدرس مخزن گیت‌هاب)
# برای تغییر نام ریپازیتوری می‌توانید:
#   الف) مقدار DEFAULT_REPO_URL زیر را ویرایش کنید، یا
#   ب) در فایل .env متغیر GIT_REPO_URL="https://github.com/USER/REPO.git" را بگذارید، یا
#   ج) دستور ./deploy.sh --repo https://github.com/USER/REPO.git را اجرا کنید.
DEFAULT_REPO_URL="https://github.com/Mohsenloud/manaanbar.git"
ENV_REPO_URL=$(read_env_var "GIT_REPO_URL" "")
EXPLICIT_REPO_URL="${CLI_REPO_URL:-${GIT_REPO_URL:-${ENV_REPO_URL}}}"
TARGET_REPO_URL="${EXPLICIT_REPO_URL:-${DEFAULT_REPO_URL}}"

if [ -n "$CLI_REPO_URL" ] && [ -n "$ENV_REPO_URL" ] && [ "$CLI_REPO_URL" != "$ENV_REPO_URL" ] && [ -f ".env" ]; then
  set_env_var_in_file ".env" "GIT_REPO_URL" "$CLI_REPO_URL"
fi

if [ "$SKIP_PULL" -eq 0 ] && [ -d ".git" ]; then
  git config core.filemode false || true
  CURRENT_ORIGIN=$(git remote get-url origin 2>/dev/null || true)
  NORM_CURRENT=$(printf '%s' "$CURRENT_ORIGIN" | sed -E 's#/*$##; s#\.git$##' | tr '[:upper:]' '[:lower:]')
  NORM_EXPLICIT=$(printf '%s' "$EXPLICIT_REPO_URL" | sed -E 's#/*$##; s#\.git$##' | tr '[:upper:]' '[:lower:]')
  ORIGIN_CHANGED=0

  if [ -z "$CURRENT_ORIGIN" ]; then
    echo "🔗 تنظیم آدرس مخزن Git روی: ${TARGET_REPO_URL}"
    git remote add origin "${TARGET_REPO_URL}"
    ORIGIN_CHANGED=1
  elif [ -n "$EXPLICIT_REPO_URL" ] && [ "$NORM_CURRENT" != "$NORM_EXPLICIT" ]; then
    echo "🔄 تغییر آدرس مخزن از (${CURRENT_ORIGIN}) به (${EXPLICIT_REPO_URL})..."
    git remote set-url origin "${EXPLICIT_REPO_URL}"
    ORIGIN_CHANGED=1
  elif printf '%s' "$CURRENT_ORIGIN" | grep -iqE 'anbardarinew1?(\.git)?/?$'; then
    echo "🔄 تغییر آدرس مخزن قدیمی (${CURRENT_ORIGIN}) به مخزن جدید (${TARGET_REPO_URL})..."
    git remote set-url origin "${TARGET_REPO_URL}"
    ORIGIN_CHANGED=1
  fi

  CURRENT_BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo "main")
  BEFORE_DEPLOY_HASH=$(sha256sum deploy.sh 2>/dev/null | awk '{print $1}' || true)

  echo "📥 دریافت آخرین تغییرات از مخزن Git (شاخه: ${CURRENT_BRANCH})..."
  if ! git pull --ff-only origin "${CURRENT_BRANCH}"; then
    if [ "$ORIGIN_CHANGED" -eq 1 ] && git diff --quiet && git diff --cached --quiet; then
      echo "🔄 همگام‌سازی تاریخچه گیت با مخزن جدید (بدون تغییر در .env و پوشه data/)..."
      if ! git fetch origin "${CURRENT_BRANCH}" || ! git reset --hard "origin/${CURRENT_BRANCH}"; then
        echo "❌ خطا در همگام‌سازی خودکار با مخزن جدید (${TARGET_REPO_URL})."
        exit 1
      fi
    else
      echo "❌ خطا در دریافت تغییرات از گیت (ممکن است فایل‌های لوکال تغییر کرده یا تاریخچه مخزن جدید متفاوت باشد)."
      echo "💡 در صورت تغییر مخزن یا تداخل، برای همگام‌سازی کامل با مخزن جدید اجرا کنید:"
      echo "   git fetch origin && git reset --hard origin/${CURRENT_BRANCH} && ./deploy.sh"
      echo "🔎 وضعیت فعلی گیت:"
      git status -s || true
      exit 1
    fi
  fi

  chmod +x deploy.sh reset-admin.sh 2>/dev/null || true
  AFTER_DEPLOY_HASH=$(sha256sum deploy.sh 2>/dev/null | awk '{print $1}' || true)

  if [ -n "$BEFORE_DEPLOY_HASH" ] && [ -n "$AFTER_DEPLOY_HASH" ] && [ "$BEFORE_DEPLOY_HASH" != "$AFTER_DEPLOY_HASH" ]; then
    echo "🔄 اسکریپت deploy.sh در مخزن بروزرسانی شد؛ در حال اجرای نسخه جدید اسکریپت..."
    exec "$0" --skip-pull "${FORWARD_ARGS[@]}"
  fi
fi

# ۲. اطمینان از وجود پوشه دیتابیس و بکاپ روی هاست و مجوز نوشتن برای کاربر node (UID 1000) در کانتینر
mkdir -p ./data/backups
if [ "$(id -u)" = "0" ]; then
  chown -R 1000:1000 ./data 2>/dev/null || true
fi

# ۳. راه‌اندازی هوشمند فایل .env (ساخت در نصب جدید یا بازیابی ایمن از کانتینر قبلی در آپدیت)
get_container_env_var() {
  local container="$1"
  local key="$2"
  docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$container" 2>/dev/null \
    | grep -E "^${key}=" | head -n1 | cut -d'=' -f2- | tr -d '\r' || true
}

generate_random_hex() {
  local bytes="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes"
  else
    tr -dc 'A-Za-z0-9' </dev/urandom | head -c "$((bytes * 2))" || echo "Secret_$(date +%s)"
  fi
}

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  EXISTING_PG=$(docker ps -a --format '{{.Names}}' | grep -x 'mana_postgres_db' || true)
  EXISTING_APP=$(docker ps -a --format '{{.Names}}' | grep -x 'mana_factor_app' || true)
  EXISTING_VOL=$(docker volume ls --format '{{.Name}}' | grep 'postgres_data$' || true)

  if [ -z "$EXISTING_PG" ] && [ -z "$EXISTING_VOL" ]; then
    echo "🔐 نصب اولیه شناسایی شد: ساخت خودکار فایل .env با رمزهای تصادفی امن..."
    cp .env.example .env

    RAND_DB_PASS=$(generate_random_hex 20)
    RAND_SESSION_SECRET=$(generate_random_hex 32)
    RAND_ADMIN_PASS=$(generate_random_hex 8)
    RAND_USER_PASS=$(generate_random_hex 8)

    ENC_DB_PASS=$(url_encode "$RAND_DB_PASS")
    set_env_var_in_file ".env" "POSTGRES_PASSWORD" "$RAND_DB_PASS"
    set_env_var_in_file ".env" "DATABASE_URL" "postgresql://mana_user:${ENC_DB_PASS}@localhost:5432/mana_db"
    set_env_var_in_file ".env" "SESSION_SECRET" "$RAND_SESSION_SECRET"
    set_env_var_in_file ".env" "INITIAL_ADMIN_PASSWORD" "$RAND_ADMIN_PASS"
    set_env_var_in_file ".env" "INITIAL_USER_PASSWORD" "$RAND_USER_PASS"
    chmod 600 .env
    echo "✅ فایل .env امن ساخته شد (مجوز 600)."
    echo "🔑 رمزهای اولیه کاربران به‌صورت تصادفی در فایل .env ذخیره شدند (برای مشاهده: grep '^INITIAL_' .env)."
    echo "💡 در صورت نیاز مقادیر APP_URL و BIND_IP را نیز در .env ویرایش کنید."
  else
    RECOVERED_PG_PASS=""
    RECOVERED_PG_USER=""
    RECOVERED_PG_DB=""
    RECOVERED_SESSION_SECRET=""

    if [ -n "$EXISTING_PG" ]; then
      RECOVERED_PG_PASS=$(get_container_env_var "mana_postgres_db" "POSTGRES_PASSWORD")
      RECOVERED_PG_USER=$(get_container_env_var "mana_postgres_db" "POSTGRES_USER")
      RECOVERED_PG_DB=$(get_container_env_var "mana_postgres_db" "POSTGRES_DB")
    fi
    if [ -z "$RECOVERED_PG_PASS" ] && [ -n "$EXISTING_APP" ]; then
      RECOVERED_PG_PASS=$(get_container_env_var "mana_factor_app" "PGPASSWORD")
      RECOVERED_PG_USER=$(get_container_env_var "mana_factor_app" "PGUSER")
      RECOVERED_PG_DB=$(get_container_env_var "mana_factor_app" "PGDATABASE")
    fi
    if [ -n "$EXISTING_APP" ]; then
      RECOVERED_SESSION_SECRET=$(get_container_env_var "mana_factor_app" "SESSION_SECRET")
    fi

    if [ -n "$RECOVERED_PG_PASS" ]; then
      echo "🔐 بازیابی ایمن اطلاعات دیتابیس قبلی و ساخت خودکار فایل .env (بدون تغییر رمز دیتابیس)..."
      cp .env.example .env
      FINAL_PG_USER="${RECOVERED_PG_USER:-mana_user}"
      FINAL_PG_DB="${RECOVERED_PG_DB:-mana_db}"
      FINAL_SESSION_SECRET="${RECOVERED_SESSION_SECRET:-$(generate_random_hex 32)}"

      ENC_PG_USER=$(url_encode "$FINAL_PG_USER")
      ENC_PG_PASS=$(url_encode "$RECOVERED_PG_PASS")
      ENC_PG_DB=$(url_encode "$FINAL_PG_DB")
      set_env_var_in_file ".env" "POSTGRES_USER" "$FINAL_PG_USER"
      set_env_var_in_file ".env" "POSTGRES_DB" "$FINAL_PG_DB"
      set_env_var_in_file ".env" "POSTGRES_PASSWORD" "$RECOVERED_PG_PASS"
      set_env_var_in_file ".env" "DATABASE_URL" "postgresql://${ENC_PG_USER}:${ENC_PG_PASS}@localhost:5432/${ENC_PG_DB}"
      set_env_var_in_file ".env" "SESSION_SECRET" "$FINAL_SESSION_SECRET"
      chmod 600 .env
      echo "✅ فایل .env با مشخصات دیتابیس فعلی شما ساخته شد (مجوز 600)."
    else
      echo "⚠️ توجه: دیتابیس PostgreSQL قبلی بدون فایل .env شناسایی شد و استخراج خودکار رمز ممکن نبود."
      if [ -z "${POSTGRES_PASSWORD:-}" ]; then
        echo "❌ لطفاً فایل .env را ایجاد کرده و مقدار POSTGRES_PASSWORD قبلی را در آن قرار دهید:"
        echo "   cp .env.example .env && nano .env"
        exit 1
      fi
    fi
  fi
fi

if [ -f ".env" ]; then
  chmod 600 .env 2>/dev/null || true
  if [ -z "$(read_env_var "SESSION_SECRET" "")" ] && [ ! -f "./data/.session_secret" ]; then
    set_env_var_in_file ".env" "SESSION_SECRET" "$(generate_random_hex 32)"
    echo "🔐 مقدار SESSION_SECRET در فایل .env به‌صورت تصادفی تنظیم شد."
  fi
fi

# ۴. بارگذاری ایمن متغیرهای .env برای بررسی پورت، آدرس، رمز دیتابیس و نام دیتابیس
APP_PORT_VAL=$(read_env_var "APP_PORT" "3000")
BIND_IP_VAL=$(read_env_var "BIND_IP" "0.0.0.0")
PG_USER_VAL=$(read_env_var "POSTGRES_USER" "mana_user")
PG_DB_VAL=$(read_env_var "POSTGRES_DB" "mana_db")
PG_PASS_VAL=$(read_env_var "POSTGRES_PASSWORD" "${POSTGRES_PASSWORD:-}")

if [ -z "$PG_PASS_VAL" ]; then
  echo "❌ خطا: مقدار POSTGRES_PASSWORD در فایل .env تنظیم نشده است."
  echo "💡 دستور زیر رمز فعلی دیتابیس را در .env قرار می‌دهد یا خودتان فایل .env را ویرایش کنید:"
  echo "   cp -n .env.example .env && nano .env"
  exit 1
fi

CHECK_HOST="127.0.0.1"
if [ "$BIND_IP_VAL" != "0.0.0.0" ] && [ "$BIND_IP_VAL" != "::" ] && [ -n "$BIND_IP_VAL" ]; then
  CHECK_HOST="$BIND_IP_VAL"
fi

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")

# ۵. ایجاد کپی پشتیبان اضطراری قبل از آپدیت (JSON + PostgreSQL SQL Dump)
if [ -f "./data/database.json" ]; then
  cp ./data/database.json "./data/backups/pre_deploy_${TIMESTAMP}.json"
  echo "✅ پشتیبان اضطراری فایل JSON ساخته شد: pre_deploy_${TIMESTAMP}.json"
fi

if docker ps --format '{{.Names}}' | grep -qx 'mana_postgres_db'; then
  if docker exec mana_postgres_db pg_dump -U "${PG_USER_VAL}" -d "${PG_DB_VAL}" 2>/dev/null | gzip > "./data/backups/pre_deploy_pg_${TIMESTAMP}.sql.gz"; then
    echo "✅ پشتیبان اضطراری PostgreSQL ساخته شد: pre_deploy_pg_${TIMESTAMP}.sql.gz"
  else
    rm -f "./data/backups/pre_deploy_pg_${TIMESTAMP}.sql.gz"
    echo "⚠️ امکان گرفتن pg_dump قبل از آپدیت نبود (فایل JSON محفوظ است)."
  fi
fi

# نگهداری حداکثر ۱۰ بکاپ اضطراری اخیر جهت جلوگیری از پر شدن دیسک
ls -1t ./data/backups/pre_deploy_*.json 2>/dev/null | tail -n +11 | xargs -r rm -f || true
ls -1t ./data/backups/pre_deploy_pg_*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm -f || true

# ۶. اطمینان از همگام‌سازی تنظیمات و آماده بودن PostgreSQL و دریافت ایمیج آماده از گیت‌هاب (یا بیلد محلی در صورت نیاز)
echo "🐘 در حال بررسی و همگام‌سازی کانتینر پایگاه‌داده PostgreSQL..."
docker compose up -d postgres
for i in $(seq 1 45); do
  PG_HEALTH=$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' mana_postgres_db 2>/dev/null || echo "starting")
  if [ "$PG_HEALTH" = "healthy" ]; then
    break
  fi
  sleep 1
done

APP_IMAGE_ENV=$(read_env_var "APP_IMAGE" "")
TARGET_IMAGE=""

if [ "$LOCAL_BUILD" -eq 0 ]; then
  if [ -n "$APP_IMAGE_ENV" ]; then
    TARGET_IMAGE="$APP_IMAGE_ENV"
  elif [ -d ".git" ]; then
    ORIGIN_URL=$(git config --get remote.origin.url 2>/dev/null || true)
    REPO_SLUG=$(printf '%s\n' "$ORIGIN_URL" | sed -E 's#/*$##; s#\.git$##' | sed -nE 's#^.*github\.com[:/]([^/]+/[^/]+)$#\1#p' | tr '[:upper:]' '[:lower:]' || true)
    if echo "$REPO_SLUG" | grep -Eq '^[^/]+/[^/]+$'; then
      HEAD_SHA7=$(git rev-parse HEAD 2>/dev/null | cut -c1-7 || true)
      if [ -n "$HEAD_SHA7" ]; then
        TARGET_IMAGE="ghcr.io/${REPO_SLUG}:${HEAD_SHA7}"
      else
        TARGET_IMAGE="ghcr.io/${REPO_SLUG}:latest"
      fi
    fi
  fi
fi

PULLED_OK=0
if [ "$LOCAL_BUILD" -eq 0 ] && [ -n "$TARGET_IMAGE" ]; then
  echo "📦 در حال دریافت ایمیج آماده از GitHub Registry (${TARGET_IMAGE})..."
  if docker pull "$TARGET_IMAGE"; then
    export APP_IMAGE="$TARGET_IMAGE"
    PULLED_OK=1
    echo "✅ ایمیج آماده با موفقیت دریافت شد (بدون نیاز به بیلد سنگین روی VPS)."
  fi
fi

if [ "$PULLED_OK" -eq 0 ]; then
  unset APP_IMAGE || true
  if [ "$LOCAL_BUILD" -eq 0 ] && [ -n "$TARGET_IMAGE" ]; then
    echo "⚠️ دریافت ایمیج آماده از گیت‌هاب انجام نشد (احتمالاً مخزن Private است و نیاز به docker login ghcr.io دارد یا بیلد GitHub Actions هنوز تمام نشده است)."
  fi
  echo "🔨 در حال بیلد محلی نسخه جدید سامانه (فرانت‌اند + سرور)..."
  if [ -n "$NO_CACHE_FLAG" ]; then
    docker compose build --no-cache app
  else
    docker compose build app
  fi
fi

echo "⚡ در حال جایگزینی و اجرای کانتینر جدید اپلیکیشن..."
docker compose up -d --force-recreate --no-deps app

# ۷. انتظار سریع تا آماده شدن کانتینر app و سپس ریلود Nginx + پاکسازی کش استاتیک
echo "⏳ در حال بررسی آماده‌شدن سرویس اپلیکیشن..."
APP_READY=0
for i in $(seq 1 45); do
  APP_HEALTH=$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' mana_factor_app 2>/dev/null || echo "starting")
  if [ "$APP_HEALTH" = "healthy" ]; then
    APP_READY=1
    break
  fi
  sleep 1
done

echo "🌐 در حال بروزرسانی و ریلود Nginx و پاکسازی کش استاتیک..."
docker compose up -d --remove-orphans nginx
docker exec mana_nginx_proxy sh -c "rm -rf /tmp/nginx_static_cache/* && nginx -s reload" 2>/dev/null || true

# ۸. بررسی سلامت نهایی سرویس از طریق Nginx روی پورت هاست (حداکثر ۱۵ ثانیه)
echo "🩺 در حال بررسی سلامت سرویس روی http://${CHECK_HOST}:${APP_PORT_VAL}..."
HEALTH_OK=0
for i in $(seq 1 15); do
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS "http://${CHECK_HOST}:${APP_PORT_VAL}/api/health" >/dev/null 2>&1; then
      HEALTH_OK=1
      break
    fi
  elif command -v wget >/dev/null 2>&1; then
    if wget -qO- "http://${CHECK_HOST}:${APP_PORT_VAL}/api/health" >/dev/null 2>&1; then
      HEALTH_OK=1
      break
    fi
  elif [ "$APP_READY" -eq 1 ]; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

# ۹. پاکسازی ایمیج‌های بلااستفاده قدیمی و محدودسازی کش بیلد جهت حفظ فضای دیسک ۲۰ گیگابایتی VPS
docker image prune -f >/dev/null 2>&1 || true
docker builder prune --keep-storage=1500MB -f >/dev/null 2>&1 || true

echo "====================================================="
if [ "$HEALTH_OK" -eq 1 ]; then
  echo "✅ نصب / بروزرسانی با موفقیت انجام شد و سرور کاملاً سالم است!"
  echo "🌐 آدرس محلی: http://${CHECK_HOST}:${APP_PORT_VAL}"
  echo "💡 نکته: در صورت نصب PWA روی مرورگر، یک بار صفحه را رفرش (Ctrl+F5) کنید تا آخرین تغییرات فوراً بارگذاری شود."
else
  echo "⚠️ کانتینرها اجرا شدند اما پاسخ سلامت روی پورت ${APP_PORT_VAL} هنوز آماده نیست."
  echo "🔎 برای بررسی لاگ‌ها اجرا کنید: docker compose logs -f --tail=100 app nginx"
fi
echo "====================================================="

