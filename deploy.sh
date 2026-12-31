#!/usr/bin/env bash
set -Eeuo pipefail

# فعال‌سازی BuildKit برای کش هوشمند لایه‌ها و بیلد سریع‌تر
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1

on_error() {
  local exit_code="$?"
  local line_no="${1:-?}"
  echo "❌ خطا در اجرای deploy.sh (خط ${line_no}، کد خروج ${exit_code})." >&2
  exit "$exit_code"
}
trap 'on_error "$LINENO"' ERR

SKIP_PULL=0
LOCAL_BUILD=0
PULL_LATEST=0
NO_BACKUP=0
SKIP_PRUNE=0
GEN_INIT_PASSWORDS=0
NO_CACHE_FLAG=""
CLI_REPO_URL=""
FORWARD_ARGS=()

print_help() {
  cat <<'EOF'
استفاده: ./deploy.sh [گزینه‌ها]

گزینه‌ها:
  --skip-pull                    عدم دریافت تغییرات جدید از Git
  --build, --local-build         بیلد محلی روی VPS به‌جای دریافت ایمیج آماده از GHCR
  --no-cache, --fresh            بیلد محلی بدون استفاده از کش Docker
  --pull-latest                  در صورت نبود ایمیج با تگ commit، تلاش برای دریافت تگ latest
  --repo <URL>                   تنظیم/تغییر آدرس مخزن GitHub
  --generate-initial-passwords   ساخت تصادفی INITIAL_ADMIN_PASSWORD و INITIAL_USER_PASSWORD در نصب اول
                                 (به‌صورت پیش‌فرض خالی می‌ماند تا صفحه راه‌اندازی اولیه ادمین فعال شود)
  --no-backup                    رد کردن بکاپ اضطراری قبل از دیپلوی
  --skip-prune                   عدم پاکسازی ایمیج‌ها و کش قدیمی Docker پس از دیپلوی
  -h, --help                     نمایش همین راهنما
EOF
}

while [ "$#" -gt 0 ]; do
  arg="$1"
  case "$arg" in
    -h|--help)
      print_help
      exit 0
      ;;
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
    --pull-latest)
      PULL_LATEST=1
      FORWARD_ARGS+=("$arg")
      ;;
    --no-backup)
      NO_BACKUP=1
      FORWARD_ARGS+=("$arg")
      ;;
    --skip-prune)
      SKIP_PRUNE=1
      FORWARD_ARGS+=("$arg")
      ;;
    --generate-initial-passwords)
      GEN_INIT_PASSWORDS=1
      FORWARD_ARGS+=("$arg")
      ;;
    --repo=*)
      CLI_REPO_URL="${arg#*=}"
      if [ -z "$CLI_REPO_URL" ]; then
        echo "❌ خطا: مقدار --repo نباید خالی باشد." >&2
        exit 1
      fi
      FORWARD_ARGS+=("--repo=${CLI_REPO_URL}")
      ;;
    --repo)
      shift
      if [ "$#" -eq 0 ] || [ -z "$1" ]; then
        echo "❌ خطا: پس از --repo باید آدرس مخزن Git را وارد کنید." >&2
        exit 1
      fi
      CLI_REPO_URL="$1"
      FORWARD_ARGS+=("--repo=${CLI_REPO_URL}")
      ;;
    *)
      echo "⚠️ گزینه ناشناخته نادیده گرفته شد: ${arg} (برای راهنما: ./deploy.sh --help)" >&2
      FORWARD_ARGS+=("$arg")
      ;;
  esac
  shift
done

read_env_var() {
  local key="$1"
  local fallback="$2"
  local file="${3:-.env}"
  if [ ! -f "$file" ]; then
    printf '%s\n' "$fallback"
    return
  fi

  local line raw="" found=0
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    # Skip comments/empty lines
    [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
    # Support optional leading "export "
    if [[ "$line" == export\ * ]]; then
      line="${line#export }"
      line="${line#"${line%%[![:space:]]*}"}"
    fi
    if [[ "$line" == "${key}="* ]]; then
      raw="${line#*=}"
      found=1
    fi
  done < "$file"

  if [ "$found" -eq 0 ]; then
    printf '%s\n' "$fallback"
    return
  fi

  # Trim leading/trailing whitespace safely
  raw="${raw#"${raw%%[![:space:]]*}"}"
  raw="${raw%"${raw##*[![:space:]]}"}"

  if [[ "$raw" == \"*\" ]] && [ "${#raw}" -ge 2 ]; then
    raw="${raw:1:${#raw}-2}"
    # Unescape characters inside double-quoted values
    raw="${raw//\\\"/\"}"
    raw="${raw//\\\$/\$}"
    raw="${raw//\\\`/\`}"
    raw="${raw//\\\\/\\}"
  elif [[ "$raw" == \'*\' ]] && [ "${#raw}" -ge 2 ]; then
    raw="${raw:1:${#raw}-2}"
  else
    # Unquoted value: strip only whitespace-preceded inline comments
    raw=$(printf '%s' "$raw" | sed -E 's/[[:space:]]+#.*$//')
    raw="${raw%"${raw##*[![:space:]]}"}"
  fi

  if [ -n "$raw" ]; then
    printf '%s\n' "$raw"
  else
    printf '%s\n' "$fallback"
  fi
}

escape_env_double_quoted() {
  local val="$1"
  val="${val//\\/\\\\}"
  val="${val//\"/\\\"}"
  val="${val//\$/\\\$}"
  val="${val//\`/\\\`}"
  printf '%s' "$val"
}

set_env_var_in_file() {
  local file="$1"
  local key="$2"
  local val="$3"
  local dir tmp_file line trimmed found=0 escaped

  dir=$(dirname "$file")
  tmp_file=$(mktemp "${dir}/.env.tmp.XXXXXX")
  escaped=$(escape_env_double_quoted "$val")

  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    trimmed="$line"
    if [[ "$trimmed" == export\ * ]]; then
      trimmed="${trimmed#export }"
      trimmed="${trimmed#"${trimmed%%[![:space:]]*}"}"
    fi
    if [[ "$trimmed" == "${key}="* ]]; then
      if [ "$found" -eq 0 ]; then
        printf '%s="%s"\n' "$key" "$escaped" >> "$tmp_file"
        found=1
      fi
    else
      printf '%s\n' "$line" >> "$tmp_file"
    fi
  done < "$file"

  if [ "$found" -eq 0 ]; then
    printf '%s="%s"\n' "$key" "$escaped" >> "$tmp_file"
  fi

  chmod 600 "$tmp_file"
  mv "$tmp_file" "$file"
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

is_valid_port() {
  local p="$1"
  [[ "$p" =~ ^[0-9]+$ ]] && [ "$p" -ge 1 ] && [ "$p" -le 65535 ]
}

is_valid_repo_url() {
  local u="$1"
  [[ -n "$u" && ! "$u" =~ [[:space:]\;\&\|\`\$\(\)] ]]
}

get_container_env_var() {
  local container="$1"
  local key="$2"
  local line
  while IFS= read -r line; do
    line="${line%$'\r'}"
    if [[ "$line" == "${key}="* ]]; then
      printf '%s\n' "${line#*=}"
      return
    fi
  done < <(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$container" 2>/dev/null || true)
}

generate_random_hex() {
  local bytes="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes"
  else
    LC_ALL=C tr -dc 'a-f0-9' </dev/urandom | head -c "$((bytes * 2))"
  fi
}

echo "====================================================="
echo "🚀 شروع فرآیند نصب / بروزرسانی ایمن سامانه فاکتور و انبارداری..."
echo "====================================================="

# ۰. بررسی پیش‌نیازهای Docker و Docker Compose و فضای دیسک
if ! command -v docker >/dev/null 2>&1; then
  echo "❌ خطا: Docker روی این سرور نصب نیست. ابتدا Docker را نصب کنید." >&2
  exit 1
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "❌ خطا: پلاگین docker compose نصب نیست (apt install -y docker-compose-plugin)." >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "❌ خطا: سرویس Docker در حال اجرا نیست یا کاربر فعلی دسترسی به آن ندارد." >&2
  exit 1
fi

if command -v df >/dev/null 2>&1; then
  FREE_MB=$(df -Pm . 2>/dev/null | awk 'NR==2 {print $4}' || true)
  if [[ "${FREE_MB:-}" =~ ^[0-9]+$ ]] && [ "$FREE_MB" -lt 1536 ]; then
    echo "⚠️ هشدار: فضای آزاد دیسک کمتر از ۱.۵ گیگابایت است (${FREE_MB} MB). توصیه می‌شود قبل از بیلد/آپدیت فضا آزاد کنید."
  fi
fi

# ۱. دریافت آخرین تغییرات کد از گیت (قبل از ساخت یا دریافت کانتینر)
DEFAULT_REPO_URL="https://github.com/Mohsenloud/manaanbar.git"
ENV_REPO_URL=$(read_env_var "GIT_REPO_URL" "")
EXPLICIT_REPO_URL="${CLI_REPO_URL:-${GIT_REPO_URL:-${ENV_REPO_URL}}}"
TARGET_REPO_URL="${EXPLICIT_REPO_URL:-${DEFAULT_REPO_URL}}"

if ! is_valid_repo_url "$TARGET_REPO_URL"; then
  echo "❌ خطا: آدرس مخزن Git نامعتبر است." >&2
  exit 1
fi

if [ -n "$CLI_REPO_URL" ] && [ "$CLI_REPO_URL" != "$ENV_REPO_URL" ] && [ -f ".env" ]; then
  set_env_var_in_file ".env" "GIT_REPO_URL" "$CLI_REPO_URL"
fi

if [ "$SKIP_PULL" -eq 0 ] && [ -d ".git" ]; then
  if ! command -v git >/dev/null 2>&1; then
    echo "❌ خطا: git روی سرور نصب نیست. از --skip-pull استفاده کنید یا git را نصب کنید." >&2
    exit 1
  fi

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
  if [ "$CURRENT_BRANCH" = "HEAD" ]; then
    echo "⚠️ توجه: مخزن در حالت detached HEAD است؛ رد کردن git pull."
  else
    BEFORE_DEPLOY_HASH=$(sha256sum deploy.sh 2>/dev/null | awk '{print $1}' || true)
    echo "📥 دریافت آخرین تغییرات از مخزن Git (شاخه: ${CURRENT_BRANCH})..."
    if ! git pull --ff-only origin "${CURRENT_BRANCH}"; then
      if [ "$ORIGIN_CHANGED" -eq 1 ] && git diff --quiet && git diff --cached --quiet; then
        echo "🔄 همگام‌سازی تاریخچه گیت با مخزن جدید (بدون تغییر در .env و پوشه data/)..."
        if ! git fetch origin "${CURRENT_BRANCH}" || ! git reset --hard "origin/${CURRENT_BRANCH}"; then
          echo "❌ خطا در همگام‌سازی خودکار با مخزن جدید (${TARGET_REPO_URL})." >&2
          exit 1
        fi
      else
        echo "❌ خطا در دریافت تغییرات از گیت (ممکن است فایل‌های لوکال تغییر کرده یا تاریخچه متفاوت باشد)." >&2
        echo "💡 در صورت تداخل، برای همگام‌سازی کامل با مخزن اجرا کنید:" >&2
        echo "   git fetch origin && git reset --hard origin/${CURRENT_BRANCH} && ./deploy.sh" >&2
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
fi

# ۲. اطمینان از وجود پوشه دیتابیس و بکاپ روی هاست و مجوز نوشتن برای کاربر node (UID 1000)
mkdir -p ./data/backups ./data/models
if [ "$(id -u)" = "0" ]; then
  chown -R 1000:1000 ./data 2>/dev/null || true
fi

# ۳. راه‌اندازی هوشمند فایل .env (نصب جدید یا بازیابی ایمن در آپدیت)
IS_FRESH_INSTALL=0

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  EXISTING_PG=$(docker ps -a --format '{{.Names}}' | grep -x 'mana_postgres_db' || true)
  EXISTING_APP=$(docker ps -a --format '{{.Names}}' | grep -x 'mana_factor_app' || true)
  EXISTING_VOL=$(docker volume ls --format '{{.Name}}' | grep 'postgres_data$' || true)

  if [ -z "$EXISTING_PG" ] && [ -z "$EXISTING_VOL" ]; then
    IS_FRESH_INSTALL=1
    echo "🔐 نصب اولیه شناسایی شد: ساخت خودکار فایل .env با رمزهای تصادفی امن..."
    cp .env.example .env

    RAND_DB_PASS=$(generate_random_hex 20)
    RAND_SESSION_SECRET=$(generate_random_hex 32)
    ENC_DB_PASS=$(url_encode "$RAND_DB_PASS")

    set_env_var_in_file ".env" "POSTGRES_PASSWORD" "$RAND_DB_PASS"
    set_env_var_in_file ".env" "DATABASE_URL" "postgresql://mana_user:${ENC_DB_PASS}@localhost:5432/mana_db"
    set_env_var_in_file ".env" "SESSION_SECRET" "$RAND_SESSION_SECRET"

    if [ "$GEN_INIT_PASSWORDS" -eq 1 ]; then
      RAND_ADMIN_PASS=$(generate_random_hex 8)
      RAND_USER_PASS=$(generate_random_hex 8)
      set_env_var_in_file ".env" "INITIAL_ADMIN_PASSWORD" "$RAND_ADMIN_PASS"
      set_env_var_in_file ".env" "INITIAL_USER_PASSWORD" "$RAND_USER_PASS"
      echo "🔑 رمزهای اولیه تصادفی در .env ذخیره شدند (برای مشاهده: grep '^INITIAL_' .env)."
    else
      set_env_var_in_file ".env" "INITIAL_ADMIN_PASSWORD" ""
      set_env_var_in_file ".env" "INITIAL_USER_PASSWORD" ""
    fi

    chmod 600 .env
    echo "✅ فایل .env امن ساخته شد (مجوز 600)."
    echo "💡 در صورت نیاز مقادیر APP_URL، BIND_IP، SYNC_SECRET و ALLOWED_ORIGINS را در .env تنظیم کنید."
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
      echo "🔐 بازیابی ایمن اطلاعات دیتابیس قبلی و ساخت خودکار فایل .env..."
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
      echo "⚠️ توجه: دیتابیس PostgreSQL قبلی بدون فایل .env شناسایی شد و استخراج خودکار رمز ممکن نبود." >&2
      if [ -z "${POSTGRES_PASSWORD:-}" ]; then
        echo "❌ لطفاً فایل .env را ایجاد کرده و مقدار POSTGRES_PASSWORD قبلی را در آن قرار دهید:" >&2
        echo "   cp .env.example .env && nano .env" >&2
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

# ۴. بارگذاری و اعتبارسنجی متغیرهای حیاتی .env
APP_PORT_VAL=$(read_env_var "APP_PORT" "3000")
NGINX_HTTP_PORT_VAL=$(read_env_var "NGINX_HTTP_PORT" "8080")
BIND_IP_VAL=$(read_env_var "BIND_IP" "0.0.0.0")
APP_URL_VAL=$(read_env_var "APP_URL" "")
INIT_ADMIN_PASS_VAL=$(read_env_var "INITIAL_ADMIN_PASSWORD" "")
PG_USER_VAL=$(read_env_var "POSTGRES_USER" "mana_user")
PG_DB_VAL=$(read_env_var "POSTGRES_DB" "mana_db")
PG_PASS_VAL=$(read_env_var "POSTGRES_PASSWORD" "${POSTGRES_PASSWORD:-}")

if [ -z "$PG_PASS_VAL" ]; then
  echo "❌ خطا: مقدار POSTGRES_PASSWORD در فایل .env تنظیم نشده است." >&2
  echo "💡 دستور: cp -n .env.example .env && nano .env" >&2
  exit 1
fi

UPPER_PG_PASS=$(printf '%s' "$PG_PASS_VAL" | tr '[:lower:]' '[:upper:]')
if [ "$UPPER_PG_PASS" = "CHANGE_ME_STRONG_DB_PASSWORD" ]; then
  echo "❌ خطا: مقدار POSTGRES_PASSWORD هنوز روی مقدار پیش‌فرض نمونه (CHANGE_ME_STRONG_DB_PASSWORD) قرار دارد." >&2
  echo "💡 لطفاً یک رمز تصادفی قوی در .env قرار دهید (مثلاً: openssl rand -hex 20)." >&2
  exit 1
fi

if ! is_valid_port "$APP_PORT_VAL"; then
  echo "❌ خطا: مقدار APP_PORT نامعتبر است (${APP_PORT_VAL})." >&2
  exit 1
fi

if ! is_valid_port "$NGINX_HTTP_PORT_VAL"; then
  echo "❌ خطا: مقدار NGINX_HTTP_PORT نامعتبر است (${NGINX_HTTP_PORT_VAL})." >&2
  exit 1
fi

CHECK_HOST="127.0.0.1"
if [ "$BIND_IP_VAL" != "0.0.0.0" ] && [ "$BIND_IP_VAL" != "::" ] && [ -n "$BIND_IP_VAL" ]; then
  CHECK_HOST="$BIND_IP_VAL"
fi

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")

# ۵. پشتیبان اضطراری قبل از آپدیت (JSON + PostgreSQL SQL Dump) همراه با بررسی سلامت فایل
if [ "$NO_BACKUP" -eq 0 ]; then
  if [ -f "./data/database.json" ] && [ -s "./data/database.json" ]; then
    cp ./data/database.json "./data/backups/pre_deploy_${TIMESTAMP}.json"
    echo "✅ پشتیبان اضطراری فایل JSON ساخته شد: pre_deploy_${TIMESTAMP}.json"
  fi

  if docker ps --format '{{.Names}}' | grep -qx 'mana_postgres_db'; then
    PG_DUMP_FILE="./data/backups/pre_deploy_pg_${TIMESTAMP}.sql.gz"
    if docker exec mana_postgres_db pg_dump -U "${PG_USER_VAL}" -d "${PG_DB_VAL}" 2>/dev/null | gzip > "$PG_DUMP_FILE" \
      && [ -s "$PG_DUMP_FILE" ] \
      && gzip -t "$PG_DUMP_FILE" >/dev/null 2>&1; then
      echo "✅ پشتیبان اضطراری PostgreSQL ساخته شد: pre_deploy_pg_${TIMESTAMP}.sql.gz"
    else
      rm -f "$PG_DUMP_FILE"
      echo "⚠️ امکان گرفتن pg_dump سالم قبل از آپدیت نبود (فایل JSON محفوظ است)."
    fi
  fi

  # نگهداری حداکثر ۱۰ بکاپ اضطراری اخیر جهت حفظ فضای دیسک
  ls -1t ./data/backups/pre_deploy_*.json 2>/dev/null | tail -n +11 | xargs -r rm -f || true
  ls -1t ./data/backups/pre_deploy_pg_*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm -f || true
else
  echo "⏭️ پشتیبان‌گیری اضطراری به درخواست کاربر (--no-backup) رد شد."
fi

# ۶. راه‌اندازی و بررسی سلامت PostgreSQL (توقف فوری در صورت ناسالم بودن)
echo "🐘 در حال بررسی و همگام‌سازی کانتینر پایگاه‌داده PostgreSQL..."
docker compose up -d postgres

PG_READY=0
for _ in $(seq 1 45); do
  PG_HEALTH=$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' mana_postgres_db 2>/dev/null || echo "starting")
  if [ "$PG_HEALTH" = "healthy" ]; then
    PG_READY=1
    break
  fi
  if [ "$PG_HEALTH" = "exited" ] || [ "$PG_HEALTH" = "dead" ]; then
    break
  fi
  sleep 1
done

if [ "$PG_READY" -ne 1 ]; then
  echo "❌ خطا: کانتینر PostgreSQL در زمان مقرر آماده نشد (آخرین وضعیت: ${PG_HEALTH:-unknown})." >&2
  docker compose logs --tail=50 postgres >&2 || true
  exit 1
fi

# ۷. دریافت ایمیج آماده از GHCR (مطابق دقیق commit) یا بیلد محلی روی VPS
APP_IMAGE_ENV=$(read_env_var "APP_IMAGE" "")
TARGET_IMAGE=""
FALLBACK_LATEST_IMAGE=""

if [ "$LOCAL_BUILD" -eq 0 ]; then
  if [ -n "$APP_IMAGE_ENV" ]; then
    TARGET_IMAGE="$APP_IMAGE_ENV"
  elif [ -d ".git" ]; then
    ORIGIN_URL=$(git config --get remote.origin.url 2>/dev/null || true)
    REPO_SLUG=$(printf '%s\n' "$ORIGIN_URL" \
      | sed -E 's#/*$##; s#\.git$##' \
      | sed -nE 's#^.*github\.com[:/]([^/]+/[^/]+)$#\1#p' \
      | tr '[:upper:]' '[:lower:]' || true)
    if [[ "$REPO_SLUG" =~ ^[^/]+/[^/]+$ ]]; then
      HEAD_SHA7=$(git rev-parse HEAD 2>/dev/null | cut -c1-7 || true)
      if [ -n "$HEAD_SHA7" ]; then
        TARGET_IMAGE="ghcr.io/${REPO_SLUG}:${HEAD_SHA7}"
        FALLBACK_LATEST_IMAGE="ghcr.io/${REPO_SLUG}:latest"
      else
        TARGET_IMAGE="ghcr.io/${REPO_SLUG}:latest"
      fi
    fi
  fi
fi

if [ -n "$TARGET_IMAGE" ] && [[ "$TARGET_IMAGE" =~ [[:space:]] ]]; then
  echo "❌ خطا: مقدار APP_IMAGE نامعتبر است (نباید فاصله داشته باشد)." >&2
  exit 1
fi

PULLED_OK=0
if [ "$LOCAL_BUILD" -eq 0 ] && [ -n "$TARGET_IMAGE" ]; then
  echo "📦 در حال دریافت ایمیج آماده از GitHub Registry (${TARGET_IMAGE})..."
  if docker pull "$TARGET_IMAGE"; then
    export APP_IMAGE="$TARGET_IMAGE"
    PULLED_OK=1
    echo "✅ ایمیج آماده با موفقیت دریافت شد (بدون نیاز به بیلد سنگین روی VPS)."
  elif [ "$PULL_LATEST" -eq 1 ] && [ -n "$FALLBACK_LATEST_IMAGE" ] && [ "$FALLBACK_LATEST_IMAGE" != "$TARGET_IMAGE" ]; then
    echo "⚠️ ایمیج این commit پیدا نشد؛ تلاش برای دریافت ${FALLBACK_LATEST_IMAGE} (--pull-latest)..."
    if docker pull "$FALLBACK_LATEST_IMAGE"; then
      export APP_IMAGE="$FALLBACK_LATEST_IMAGE"
      PULLED_OK=1
      echo "✅ ایمیج latest دریافت شد (ممکن است با آخرین commit دقیقاً یکی نباشد)."
    fi
  fi
fi

if [ "$PULLED_OK" -eq 0 ]; then
  unset APP_IMAGE || true
  if [ "$LOCAL_BUILD" -eq 0 ] && [ -n "$TARGET_IMAGE" ]; then
    echo "⚠️ دریافت ایمیج آماده انجام نشد (احتمالاً بیلد GitHub Actions هنوز تمام نشده یا مخزن Private است)."
  fi
  echo "🔨 در حال بیلد محلی نسخه جدید سامانه (فرانت‌اند + سرور)..."
  if [ -n "$NO_CACHE_FLAG" ]; then
    docker compose build --no-cache app
  else
    docker compose build app
  fi
fi

PREV_APP_IMAGE=$(docker inspect -f '{{.Image}}' mana_factor_app 2>/dev/null || true)

echo "⚡ در حال جایگزینی و اجرای کانتینر جدید اپلیکیشن..."
docker compose up -d --force-recreate --no-deps app

# ۸. انتظار تا آماده شدن کانتینر app (حداکثر ۶۰ ثانیه)
echo "⏳ در حال بررسی آماده‌شدن سرویس اپلیکیشن..."
APP_READY=0
APP_HEALTH="starting"
for _ in $(seq 1 60); do
  APP_HEALTH=$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' mana_factor_app 2>/dev/null || echo "starting")
  if [ "$APP_HEALTH" = "healthy" ]; then
    APP_READY=1
    break
  fi
  if [ "$APP_HEALTH" = "unhealthy" ] || [ "$APP_HEALTH" = "exited" ] || [ "$APP_HEALTH" = "dead" ]; then
    break
  fi
  sleep 1
done

if [ "$APP_READY" -ne 1 ]; then
  echo "❌ خطا: کانتینر اپلیکیشن سالم نشد (آخرین وضعیت: ${APP_HEALTH})." >&2
  docker compose logs --tail=60 app >&2 || true
  if [ -n "$PREV_APP_IMAGE" ]; then
    echo "ℹ️ شناسه ایمیج قبلی برای بررسی/بازگردانی: ${PREV_APP_IMAGE}" >&2
  fi
  exit 1
fi

echo "🌐 در حال بروزرسانی، پاکسازی کش استاتیک و ریلود Nginx..."
docker compose up -d --remove-orphans nginx
if docker ps --format '{{.Names}}' | grep -qx 'mana_nginx_proxy'; then
  docker exec mana_nginx_proxy sh -c 'rm -rf /tmp/nginx_static_cache/* && nginx -t && nginx -s reload' >/dev/null 2>&1 \
    || echo "⚠️ هشدار: ریلود Nginx انجام نشد (تنظیمات فعلی یا کانتینر را بررسی کنید)."
fi

# ۹. بررسی سلامت نهایی سرویس از طریق Nginx روی پورت هاست (حداکثر ۲۰ ثانیه)
echo "🩺 در حال بررسی سلامت سرویس روی http://${CHECK_HOST}:${APP_PORT_VAL}..."
HEALTH_OK=0
for _ in $(seq 1 20); do
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS --max-time 3 "http://${CHECK_HOST}:${APP_PORT_VAL}/api/health" >/dev/null 2>&1; then
      HEALTH_OK=1
      break
    fi
  elif command -v wget >/dev/null 2>&1; then
    if wget -qT 3 -O /dev/null "http://${CHECK_HOST}:${APP_PORT_VAL}/api/health" >/dev/null 2>&1; then
      HEALTH_OK=1
      break
    fi
  elif [ "$APP_READY" -eq 1 ]; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [ "$HEALTH_OK" -ne 1 ]; then
  echo "=====================================================" >&2
  echo "❌ کانتینرها اجرا شدند اما /api/health روی پورت ${APP_PORT_VAL} پاسخ سالم نداد." >&2
  docker compose ps >&2 || true
  docker compose logs --tail=60 app nginx >&2 || true
  if [ -n "$PREV_APP_IMAGE" ]; then
    echo "ℹ️ شناسه ایمیج قبلی: ${PREV_APP_IMAGE}" >&2
  fi
  echo "=====================================================" >&2
  exit 1
fi

# ۱۰. پاکسازی ایمیج‌های بلااستفاده و محدودسازی کش بیلد جهت حفظ فضای دیسک VPS
if [ "$SKIP_PRUNE" -eq 0 ]; then
  docker image prune -f >/dev/null 2>&1 || true
  docker builder prune --keep-storage=1500MB -f >/dev/null 2>&1 || true
fi

echo "====================================================="
echo "✅ نصب / بروزرسانی با موفقیت انجام شد و سرور کاملاً سالم است!"
echo "🌐 آدرس محلی: http://${CHECK_HOST}:${APP_PORT_VAL}"
if [ "$NGINX_HTTP_PORT_VAL" != "$APP_PORT_VAL" ]; then
  echo "🌐 پورت جایگزین HTTP: http://${CHECK_HOST}:${NGINX_HTTP_PORT_VAL}"
fi
if [ -n "$APP_URL_VAL" ] && [[ "$APP_URL_VAL" != *"factor.yourdomain.com"* ]]; then
  echo "🔗 آدرس عمومی: ${APP_URL_VAL}"
fi
if [ "$IS_FRESH_INSTALL" -eq 1 ] && [ -z "$INIT_ADMIN_PASS_VAL" ]; then
  echo "👤 نصب جدید: برای ساخت حساب مدیر، یک‌بار وارد برنامه شوید و فرم راه‌اندازی اولیه ادمین را تکمیل کنید."
fi
if [ ! -s "./data/models/en-fa.tzf" ] || [ ! -s "./data/models/silero_vad.onnx" ]; then
  echo "🎙️ نکته اختیاری: برای فعال‌سازی رونویسی محلی TinyASR (en-fa)، از پنل مدیریت › هوش مصنوعی دکمه دانلود را بزنید یا ./scripts/download-tinyasr-model.sh را اجرا کنید."
fi
echo "💡 نکته: در صورت نصب PWA روی مرورگر/موبایل، یک بار صفحه را رفرش کنید تا آخرین نسخه بارگذاری شود."
echo "====================================================="
