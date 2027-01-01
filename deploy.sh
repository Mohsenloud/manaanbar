#!/usr/bin/env bash
set -Eeuo pipefail

# فعال‌سازی BuildKit برای کش هوشمند لایه‌ها و بیلد سریع‌تر
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1

APP_CONTAINER="mana_factor_app"
PG_CONTAINER="mana_postgres_db"
NGINX_CONTAINER="mana_nginx_proxy"
LOCAL_APP_IMAGE="mana-factor-app:latest"
ROLLBACK_IMAGE_TAG="mana-factor-app:rollback"
START_TS=$(date +%s)
LOCK_FD=""

cleanup_temp() {
  if [ -n "${LOCK_FD:-}" ]; then
    flock -u "$LOCK_FD" 2>/dev/null || true
  fi
}

on_error() {
  local exit_code="$?"
  local line_no="${1:-?}"
  echo "❌ خطا در اجرای deploy.sh (خط ${line_no}، کد خروج ${exit_code})." >&2
  exit "$exit_code"
}
trap 'on_error "$LINENO"' ERR
trap 'cleanup_temp' EXIT

SKIP_PULL=0
LOCAL_BUILD=0
PULL_LATEST=0
NO_BACKUP=0
SKIP_PRUNE=0
GEN_INIT_PASSWORDS=0
AUTO_ROLLBACK=0
DO_ROLLBACK=0
DOWNLOAD_MODEL=0
NO_CACHE_FLAG=""
CLI_REPO_URL=""
FORWARD_ARGS=()
LAST_HEALTH_STATUS="unknown"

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
  --download-model               دانلود خودکار مدل محلی TinyASR (en-fa) و VAD در صورت نبود
  --auto-rollback                بازگردانی خودکار به نسخه قبلی در صورت ناموفق بودن بررسی سلامت
  --rollback                     بازگردانی فوری اپلیکیشن به آخرین ایمیج rollback ذخیره‌شده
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
    --download-model)
      DOWNLOAD_MODEL=1
      FORWARD_ARGS+=("$arg")
      ;;
    --auto-rollback)
      AUTO_ROLLBACK=1
      FORWARD_ARGS+=("$arg")
      ;;
    --rollback)
      DO_ROLLBACK=1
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
    [[ -z "$line" || "$line" =~ ^[[:space:]]*# ]] && continue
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

  raw="${raw#"${raw%%[![:space:]]*}"}"
  raw="${raw%"${raw##*[![:space:]]}"}"

  if [[ "$raw" == \"*\" ]] && [ "${#raw}" -ge 2 ]; then
    raw="${raw:1:${#raw}-2}"
    raw="${raw//\\\"/\"}"
    raw="${raw//\\\$/\$}"
    raw="${raw//\\\`/\`}"
    raw="${raw//\\\\/\\}"
  elif [[ "$raw" == \'*\' ]] && [ "${#raw}" -ge 2 ]; then
    raw="${raw:1:${#raw}-2}"
  else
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

is_container_running() {
  local name="$1"
  docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$name"
}

wait_for_container_health() {
  local container="$1"
  local timeout_sec="$2"
  local status="starting"
  local elapsed

  LAST_HEALTH_STATUS="starting"
  for elapsed in $(seq 1 "$timeout_sec"); do
    status=$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || echo "starting")
    LAST_HEALTH_STATUS="$status"
    if [ "$status" = "healthy" ]; then
      return 0
    fi
    if [ "$status" = "unhealthy" ] || [ "$status" = "exited" ] || [ "$status" = "dead" ]; then
      return 1
    fi
    sleep 1
  done
  return 1
}

is_retryable_docker_error() {
  local log_file="$1"
  grep -iqE 'EOF|i/o timeout|TLS handshake timeout|connection reset|temporary failure|no such host|Bad Gateway|Service Unavailable|Gateway Time-out|HTTP/[0-9.]+ 50[234]|status 50[234]|toomanyrequests|context deadline exceeded|net/http|registry-1\.docker\.io|ghcr\.io' "$log_file"
}

diagnose_docker_network_error() {
  local log_file="$1"
  if grep -iqE 'EOF|i/o timeout|TLS handshake timeout|connection reset|registry-1\.docker\.io|ghcr\.io' "$log_file"; then
    cat >&2 <<'EOF'
💡 راهنمای رفع خطای شبکه/EOF هنگام ارتباط با Docker Registry:
   ۱) اتصال سرور به registry-1.docker.io یا ghcr.io ممکن است ناپایدار یا محدود باشد.
   ۲) در /etc/docker/daemon.json یک registry-mirrors معتبر اضافه و Docker را ری‌استارت کنید (systemctl restart docker).
   ۳) اگر ایمیج آماده در GHCR موجود است، از گزینه بدون --build یا میرور/پروکسی Docker استفاده کنید.
EOF
  fi
}

retry_docker_cmd() {
  local max_attempts="$1"
  local delay_sec="$2"
  local label="$3"
  shift 3

  local attempt=1
  local rc=1
  local tmp_log
  tmp_log=$(mktemp /tmp/mana-deploy-cmd.XXXXXX)

  while [ "$attempt" -le "$max_attempts" ]; do
    : > "$tmp_log"
    if "$@" 2>&1 | tee "$tmp_log"; then
      rm -f "$tmp_log"
      return 0
    else
      rc=$?
    fi

    if [ "$attempt" -lt "$max_attempts" ] && is_retryable_docker_error "$tmp_log"; then
      echo "⚠️ ${label} ناموفق بود (تلاش ${attempt}/${max_attempts} — خطای موقت شبکه/رجیستری)؛ تلاش مجدد تا ${delay_sec} ثانیه دیگر..." >&2
      sleep "$delay_sec"
      delay_sec=$((delay_sec * 2))
      attempt=$((attempt + 1))
      continue
    fi

    diagnose_docker_network_error "$tmp_log"
    rm -f "$tmp_log"
    return "$rc"
  done

  diagnose_docker_network_error "$tmp_log"
  rm -f "$tmp_log"
  return "$rc"
}

reload_nginx_safe() {
  if is_container_running "$NGINX_CONTAINER"; then
    docker exec "$NGINX_CONTAINER" sh -c 'rm -rf /tmp/nginx_static_cache/* && nginx -t && nginx -s reload' >/dev/null 2>&1 \
      || echo "⚠️ هشدار: ریلود Nginx انجام نشد (تنظیمات فعلی یا کانتینر را بررسی کنید)."
  fi
}

fix_data_ownership() {
  if [ "$(id -u)" = "0" ] && [ -d "./data" ]; then
    find ./data \( ! -user 1000 -o ! -group 1000 \) -exec chown 1000:1000 {} + 2>/dev/null || true
  fi
}

perform_rollback() {
  if ! docker image inspect "$ROLLBACK_IMAGE_TAG" >/dev/null 2>&1; then
    echo "❌ خطا: ایمیج بازگردانی (${ROLLBACK_IMAGE_TAG}) برای rollback پیدا نشد." >&2
    return 1
  fi
  echo "↩️ در حال بازگردانی اپلیکیشن به نسخه قبلی (${ROLLBACK_IMAGE_TAG})..."
  docker tag "$ROLLBACK_IMAGE_TAG" "$LOCAL_APP_IMAGE"
  if ! APP_IMAGE="$LOCAL_APP_IMAGE" docker compose up -d --force-recreate --no-deps app; then
    echo "❌ خطا در اجرای کانتینر نسخه قبلی." >&2
    return 1
  fi
  if ! wait_for_container_health "$APP_CONTAINER" 60; then
    echo "❌ خطا: نسخه بازگردانی‌شده نیز سالم نشد (وضعیت: ${LAST_HEALTH_STATUS})." >&2
    docker compose logs --tail=40 app >&2 || true
    return 1
  fi
  reload_nginx_safe
  echo "✅ بازگردانی به نسخه قبلی با موفقیت انجام شد."
  return 0
}

print_rollback_hint() {
  if docker image inspect "$ROLLBACK_IMAGE_TAG" >/dev/null 2>&1; then
    echo "↩️ برای بازگردانی فوری به نسخه قبلی اجرا کنید: ./deploy.sh --rollback" >&2
  elif [ -n "${PREV_APP_IMAGE:-}" ]; then
    echo "ℹ️ شناسه ایمیج قبلی برای بررسی/بازگردانی: ${PREV_APP_IMAGE}" >&2
  fi
}

acquire_deploy_lock() {
  if ! command -v flock >/dev/null 2>&1; then
    return 0
  fi
  local dir_hash lock_file
  dir_hash=$(printf '%s' "$(pwd)" | cksum | awk '{print $1}')
  lock_file="/tmp/mana-deploy-${dir_hash}.lock"
  exec 9>"$lock_file"
  if ! flock -n 9; then
    echo "❌ خطا: یک اجرای هم‌زمان دیگر از deploy.sh برای همین پروژه در حال اجرا است." >&2
    exit 1
  fi
  LOCK_FD=9
}

echo "====================================================="
echo "🚀 شروع فرآیند نصب / بروزرسانی ایمن سامانه فاکتور و انبارداری..."
echo "====================================================="

# ۰. جلوگیری از اجرای هم‌زمان و بررسی پیش‌نیازهای Docker و فضای دیسک
acquire_deploy_lock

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

if [ "$DO_ROLLBACK" -eq 1 ]; then
  perform_rollback
  exit $?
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

    chmod +x deploy.sh reset-admin.sh scripts/download-tinyasr-model.sh 2>/dev/null || true
    AFTER_DEPLOY_HASH=$(sha256sum deploy.sh 2>/dev/null | awk '{print $1}' || true)

    if [ -n "$BEFORE_DEPLOY_HASH" ] && [ -n "$AFTER_DEPLOY_HASH" ] && [ "$BEFORE_DEPLOY_HASH" != "$AFTER_DEPLOY_HASH" ]; then
      echo "🔄 اسکریپت deploy.sh در مخزن بروزرسانی شد؛ در حال اجرای نسخه جدید اسکریپت..."
      cleanup_temp
      exec "$0" --skip-pull "${FORWARD_ARGS[@]}"
    fi
  fi
fi

# ۲. اطمینان از وجود پوشه دیتابیس و مدل‌ها روی هاست و اصلاح هوشمند مجوز کاربر node (UID 1000)
mkdir -p ./data/backups ./data/models
fix_data_ownership

if [ "$DOWNLOAD_MODEL" -eq 1 ]; then
  if [ ! -s "./data/models/en-fa.tzf" ] || [ ! -s "./data/models/silero_vad.onnx" ]; then
    if [ -f "./scripts/download-tinyasr-model.sh" ]; then
      echo "🎙️ در حال دانلود مدل محلی TinyASR (en-fa) و VAD (--download-model)..."
      bash ./scripts/download-tinyasr-model.sh || echo "⚠️ دانلود مدل TinyASR با خطا مواجه شد (دیپلوی ادامه می‌یابد)." >&2
      fix_data_ownership
    else
      echo "⚠️ اسکریپت ./scripts/download-tinyasr-model.sh پیدا نشد." >&2
    fi
  else
    echo "✅ مدل محلی TinyASR (en-fa) و VAD از قبل موجود است."
  fi
fi

# ۳. راه‌اندازی هوشمند فایل .env (نصب جدید یا بازیابی ایمن در آپدیت)
IS_FRESH_INSTALL=0

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  EXISTING_PG=$(docker ps -a --format '{{.Names}}' | grep -x "$PG_CONTAINER" || true)
  EXISTING_APP=$(docker ps -a --format '{{.Names}}' | grep -x "$APP_CONTAINER" || true)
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
      RECOVERED_PG_PASS=$(get_container_env_var "$PG_CONTAINER" "POSTGRES_PASSWORD")
      RECOVERED_PG_USER=$(get_container_env_var "$PG_CONTAINER" "POSTGRES_USER")
      RECOVERED_PG_DB=$(get_container_env_var "$PG_CONTAINER" "POSTGRES_DB")
    fi
    if [ -z "$RECOVERED_PG_PASS" ] && [ -n "$EXISTING_APP" ]; then
      RECOVERED_PG_PASS=$(get_container_env_var "$APP_CONTAINER" "PGPASSWORD")
      RECOVERED_PG_USER=$(get_container_env_var "$APP_CONTAINER" "PGUSER")
      RECOVERED_PG_DB=$(get_container_env_var "$APP_CONTAINER" "PGDATABASE")
    fi
    if [ -n "$EXISTING_APP" ]; then
      RECOVERED_SESSION_SECRET=$(get_container_env_var "$APP_CONTAINER" "SESSION_SECRET")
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

if [ "$APP_PORT_VAL" = "$NGINX_HTTP_PORT_VAL" ]; then
  echo "❌ خطا: APP_PORT و NGINX_HTTP_PORT نباید برابر باشند (هر دو ${APP_PORT_VAL} هستند)." >&2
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

  if is_container_running "$PG_CONTAINER"; then
    PG_DUMP_FILE="./data/backups/pre_deploy_pg_${TIMESTAMP}.sql.gz"
    if docker exec "$PG_CONTAINER" pg_dump -U "${PG_USER_VAL}" -d "${PG_DB_VAL}" 2>/dev/null | gzip > "$PG_DUMP_FILE" \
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
retry_docker_cmd 3 3 "راه‌اندازی PostgreSQL" docker compose up -d postgres

if ! wait_for_container_health "$PG_CONTAINER" 45; then
  echo "❌ خطا: کانتینر PostgreSQL در زمان مقرر آماده نشد (آخرین وضعیت: ${LAST_HEALTH_STATUS})." >&2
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
  if retry_docker_cmd 3 3 "دریافت ایمیج از GHCR" docker pull "$TARGET_IMAGE"; then
    export APP_IMAGE="$TARGET_IMAGE"
    PULLED_OK=1
    echo "✅ ایمیج آماده با موفقیت دریافت شد (بدون نیاز به بیلد سنگین روی VPS)."
  elif [ "$PULL_LATEST" -eq 1 ] && [ -n "$FALLBACK_LATEST_IMAGE" ] && [ "$FALLBACK_LATEST_IMAGE" != "$TARGET_IMAGE" ]; then
    echo "⚠️ ایمیج این commit پیدا نشد؛ تلاش برای دریافت ${FALLBACK_LATEST_IMAGE} (--pull-latest)..."
    if retry_docker_cmd 2 3 "دریافت ایمیج latest از GHCR" docker pull "$FALLBACK_LATEST_IMAGE"; then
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
    retry_docker_cmd 3 4 "بیلد محلی بدون کش" docker compose build --no-cache app
  else
    retry_docker_cmd 3 4 "بیلد محلی" docker compose build app
  fi
fi

# ذخیره ایمیج فعلی برای بازگردانی سریع در صورت بروز خطا
PREV_APP_IMAGE=$(docker inspect -f '{{.Image}}' "$APP_CONTAINER" 2>/dev/null || true)
if [ -n "$PREV_APP_IMAGE" ] && docker image inspect "$PREV_APP_IMAGE" >/dev/null 2>&1; then
  docker tag "$PREV_APP_IMAGE" "$ROLLBACK_IMAGE_TAG" >/dev/null 2>&1 || true
fi

echo "⚡ در حال جایگزینی و اجرای کانتینر جدید اپلیکیشن..."
docker compose up -d --force-recreate --no-deps app

# ۸. انتظار تا آماده شدن کانتینر app (حداکثر ۶۰ ثانیه)
echo "⏳ در حال بررسی آماده‌شدن سرویس اپلیکیشن..."
if ! wait_for_container_health "$APP_CONTAINER" 60; then
  echo "❌ خطا: کانتینر اپلیکیشن سالم نشد (آخرین وضعیت: ${LAST_HEALTH_STATUS})." >&2
  docker compose logs --tail=60 app >&2 || true
  if [ "$AUTO_ROLLBACK" -eq 1 ]; then
    perform_rollback || true
  else
    print_rollback_hint
  fi
  exit 1
fi

echo "🌐 در حال بروزرسانی، پاکسازی کش استاتیک و ریلود Nginx..."
retry_docker_cmd 2 3 "راه‌اندازی Nginx" docker compose up -d --remove-orphans nginx
reload_nginx_safe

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
  else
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
  if [ "$AUTO_ROLLBACK" -eq 1 ]; then
    perform_rollback || true
  else
    print_rollback_hint
  fi
  echo "=====================================================" >&2
  exit 1
fi

# ۱۰. پاکسازی ایمیج‌های بلااستفاده و محدودسازی کش بیلد جهت حفظ فضای دیسک VPS
if [ "$SKIP_PRUNE" -eq 0 ]; then
  docker image prune -f >/dev/null 2>&1 || true
  docker builder prune --keep-storage=1500MB -f >/dev/null 2>&1 \
    || docker builder prune -f --filter "until=168h" >/dev/null 2>&1 \
    || true
fi

ELAPSED_SEC=$(( $(date +%s) - START_TS ))

echo "====================================================="
echo "✅ نصب / بروزرسانی با موفقیت انجام شد و سرور کاملاً سالم است! (زمان: ${ELAPSED_SEC} ثانیه)"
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
  echo "🎙️ نکته اختیاری: برای فعال‌سازی رونویسی محلی TinyASR (en-fa)، از پنل مدیریت › هوش مصنوعی دکمه دانلود را بزنید یا ./scripts/download-tinyasr-model.sh (یا --download-model) را اجرا کنید."
fi
echo "💡 نکته: در صورت نصب PWA روی مرورگر/موبایل، یک بار صفحه را رفرش کنید تا آخرین نسخه بارگذاری شود."
echo "====================================================="
