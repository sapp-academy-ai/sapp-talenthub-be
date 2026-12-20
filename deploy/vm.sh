#!/usr/bin/env bash
# Deploy tay sapp-talenthub-be trên một máy chủ Ubuntu, từ thư mục git clone của repo này.
# Chạy bằng tài khoản giữ thư mục repo (thuộc nhóm docker), không dùng root/sudo.
#
#   deploy/vm.sh deploy [phiên bản]   build và chạy một phiên bản (mặc định: main mới nhất), rồi kiểm tra /healthz
#   deploy/vm.sh rollback             quay về bản chạy tốt trước lần deploy gần nhất
#   deploy/vm.sh status               phiên bản, trạng thái container, /healthz
#   deploy/vm.sh logs [số dòng]       các dòng log cuối (mặc định 100)
#   deploy/vm.sh stop                 dừng container
#
# Không bao giờ in giá trị trong deploy/.env: thiếu biến nào thì chỉ nêu tên biến.
# Làm theo deploy/vm.sh của sapp-mcp-hub để IT dùng hai repo cùng một cách.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT/deploy/.env"
SERVICE="talenthub-be"
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yaml")
STATE_DIR="$ROOT/.deploy"
GOOD_FILE="$STATE_DIR/good"         # bản gần nhất đã qua kiểm tra /healthz
PREVIOUS_FILE="$STATE_DIR/previous" # bản để rollback về
START_FILE="$STATE_DIR/start"       # thư mục repo đang ở đâu trước lần deploy đầu tiên
LOCK_DIR="$STATE_DIR/lock"
WAIT_SECONDS="${BE_DEPLOY_WAIT_SECONDS:-60}"
POLL_SECONDS="${BE_DEPLOY_POLL_SECONDS:-2}"
ROLLBACK_HINT="Quay lại bản trước: deploy/vm.sh rollback"

# Biến bắt buộc của BE (BE cũng tự kiểm lại khi khởi động).
REQUIRED_SETTINGS=(
  GOOGLE_OAUTH_CLIENT_ID
  GOOGLE_OAUTH_CLIENT_SECRET
  GOOGLE_OAUTH_REFRESH_TOKEN
  ATS_DATA_SPREADSHEET_ID
  CV_APPLY_FOLDER_ID
)

say() { printf '%s\n' "$*"; }
warn() { printf 'CẢNH BÁO: %s\n' "$*" >&2; }
fail() {
  printf 'LỖI: %s\n' "$*" >&2
  exit 1
}

[[ "$WAIT_SECONDS" =~ ^[0-9]{1,4}$ && "$POLL_SECONDS" =~ ^[0-9]{1,3}$ ]] ||
  fail "BE_DEPLOY_WAIT_SECONDS và BE_DEPLOY_POLL_SECONDS phải là số giây."

# Giá trị một biến trong deploy/.env, đọc như docker compose đọc, chỉ để script dùng. File được đọc như văn bản,
# không bao giờ chạy: cho phép "export " ở đầu, một cặp nháy bao ngoài, chú thích chỉ sau khoảng trắng.
setting() {
  local name="$1" line raw="" value
  while IFS= read -r line || [[ -n "$line" ]]; do
    line="${line%$'\r'}"
    if [[ "$line" =~ ^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=(.*)$ && "${BASH_REMATCH[2]}" == "$name" ]]; then
      raw="${BASH_REMATCH[3]}"
    fi
  done <"$ENV_FILE"
  value="${raw#"${raw%%[![:space:]]*}"}"
  if [[ "$value" =~ ^\"([^\"]*)\"[[:space:]]*(#.*)?$ || "$value" =~ ^\'([^\']*)\'[[:space:]]*(#.*)?$ ]]; then
    value="${BASH_REMATCH[1]}"
  elif [[ "$raw" =~ ^[[:space:]]+# ]]; then
    value=""
  else
    value="${value%%[[:space:]]#*}"
    value="${value%"${value##*[![:space:]]}"}"
  fi
  printf '%s' "$value"
}

has_setting() {
  local value
  value="$(setting "$1")"
  [[ -n "${value//[[:space:]]/}" ]]
}

# Cổng BE mở trên máy chủ: BE_PUBLISH_PORT có thể là "8080" hoặc "127.0.0.1:8080".
published_port() {
  local port=""
  [[ -r "$ENV_FILE" ]] && port="$(setting BE_PUBLISH_PORT)"
  port="${port##*:}"
  [[ "$port" =~ ^[0-9]{1,5}$ ]] || port=8080
  printf '%s' "$port"
}

# Quyền của file dạng số (644, 600…), chạy được trên cả Linux và macOS.
file_mode() { stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"; }

check_tools() {
  local tool
  for tool in git docker curl; do
    command -v "$tool" >/dev/null 2>&1 || fail "thiếu lệnh $tool trên máy chủ (xem mục Deploy trên Ubuntu trong README)."
  done
  docker compose version >/dev/null 2>&1 || fail "thiếu Docker Compose plugin (lệnh 'docker compose')."
  [[ "$(id -u)" != "0" ]] || fail "đừng chạy bằng root hay sudo; dùng tài khoản giữ thư mục repo (thuộc nhóm docker)."
  docker info >/dev/null 2>&1 ||
    fail "không gọi được Docker (Docker chưa chạy, hoặc tài khoản chưa thuộc nhóm docker: đăng xuất rồi vào lại sau khi thêm)."
}

check_settings() {
  [[ -f "$ENV_FILE" ]] || fail "chưa có deploy/.env (chép từ .env.example: cp .env.example deploy/.env, điền giá trị, chmod 600 deploy/.env)."
  [[ -r "$ENV_FILE" ]] || fail "không đọc được deploy/.env bằng tài khoản này (file thuộc người khác?)."
  local mode
  mode="$(file_mode "$ENV_FILE")"
  [[ "$mode" =~ ^[0-7]*[0-7]00$ ]] || fail "deploy/.env đang để người khác đọc được (quyền $mode); chạy: chmod 600 deploy/.env"
  local missing=() name
  for name in "${REQUIRED_SETTINGS[@]}"; do
    has_setting "$name" || missing+=("$name")
  done
  ((${#missing[@]} == 0)) || fail "deploy/.env thiếu hoặc để trống: ${missing[*]}"
  has_setting CORS_ALLOWED_ORIGINS ||
    warn "CORS_ALLOWED_ORIGINS đang trống: trình duyệt ở trang tuyển dụng sẽ không gửi form tới BE được."
}

check_clean() {
  local changes
  changes="$(git -C "$ROOT" status --porcelain --untracked-files=no)" ||
    fail "git không đọc được thư mục repo (xem lỗi ở trên; thư mục có thể thuộc tài khoản khác)."
  [[ -z "$changes" ]] || fail "thư mục repo có file đã sửa tại chỗ; xem 'git status', bỏ thay đổi rồi chạy lại."
}

take_lock() {
  mkdir -p "$STATE_DIR"
  mkdir "$LOCK_DIR" 2>/dev/null || fail "đang có một lần deploy khác chạy (xóa $LOCK_DIR nếu chắc chắn là không)."
  trap 'rmdir "$LOCK_DIR" 2>/dev/null || true' EXIT
}

# Commit của một tên phiên bản: nhánh trên GitHub, tag hoặc commit.
resolve() {
  local version="$1" commit ref
  [[ "$version" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ && "$version" != *..* ]] || fail "tên phiên bản không hợp lệ: chỉ chữ, số, . _ / -"
  for ref in "origin/$version" "refs/tags/$version" "$version"; do
    if commit="$(git -C "$ROOT" rev-parse --verify --quiet "$ref^{commit}")"; then
      printf '%s' "$commit"
      return 0
    fi
  done
  fail "không tìm thấy phiên bản '$version' (nhánh, tag hay commit)."
}

describe() { git -C "$ROOT" log -1 --format='%h %s' "$1"; }
read_record() { [[ -s "$1" ]] && tr -d '[:space:]' <"$1" || true; }

# Chờ tới khi /healthz trả {"ok":true}. 0 = healthy, 1 = không trả lời trong WAIT_SECONDS.
wait_healthy() {
  local port body waited=0
  port="$(published_port)"
  while ((waited <= WAIT_SECONDS)); do
    if body="$(curl -fsS --max-time 5 "http://127.0.0.1:$port/healthz" 2>/dev/null)" && [[ "$body" == *'"ok":true'* ]]; then
      say "BE healthy tại cổng $port."
      return 0
    fi
    sleep "$POLL_SECONDS"
    waited=$((waited + (POLL_SECONDS > 0 ? POLL_SECONDS : 1)))
  done
  return 1
}

# Chuyển sang một commit, build, chạy rồi kiểm tra. Checkout hay build hỏng thì container đang chạy giữ nguyên.
# previous: bản để ghi lại cho rollback (ghi sau khi build xong); rỗng = giữ nguyên bản đã ghi.
run_version() {
  local target="$1" current="$2" previous="$3" hint="$4"
  git -C "$ROOT" cat-file -e "$target:deploy/vm.sh" 2>/dev/null ||
    fail "phiên bản $(describe "$target") chưa có deploy/vm.sh; hãy deploy bản mới hơn."
  git -C "$ROOT" checkout --quiet --detach "$target" ||
    fail "git không chuyển được sang $(describe "$target") (xem lỗi ở trên); container đang chạy vẫn giữ nguyên."
  say "Đang build $(describe "$target") ..."
  if ! "${COMPOSE[@]}" build; then
    git -C "$ROOT" checkout --quiet --detach "$current" ||
      fail "build thất bại và không trả được thư mục repo về $(describe "$current"); container đang chạy vẫn giữ nguyên."
    fail "build thất bại; container đang chạy vẫn giữ nguyên, thư mục repo đã trả về $(describe "$current")."
  fi
  if [[ -n "$previous" && "$previous" != "$target" ]]; then printf '%s\n' "$previous" >"$PREVIOUS_FILE"; fi
  "${COMPOSE[@]}" up -d --remove-orphans || fail "không khởi động được container (xem lỗi ở trên). $hint"
  if ! wait_healthy; then
    "${COMPOSE[@]}" logs --tail 50 "$SERVICE" || true
    fail "BE không healthy sau ${WAIT_SECONDS} giây (log ở trên). $hint"
  fi
  printf '%s\n' "$target" >"$GOOD_FILE"
  say "Đang chạy: $(describe "$target")"
}

cmd_deploy() {
  local version="${1:-main}" target current previous
  check_tools
  check_settings
  check_clean
  take_lock
  git -C "$ROOT" fetch --quiet --prune origin || fail "không tải được code từ GitHub (mạng hoặc deploy key); chưa thay đổi gì."
  git -C "$ROOT" fetch --quiet --force --tags origin || fail "không tải được tag từ GitHub; chưa thay đổi gì."
  target="$(resolve "$version")"
  current="$(git -C "$ROOT" rev-parse HEAD)"
  # Rollback về bản gần nhất đã healthy; trước khi có bản nào healthy thì giữ bản đã ghi,
  # và ở lần deploy đầu tiên thì về chỗ thư mục repo đang đứng.
  [[ -s "$GOOD_FILE" || -s "$START_FILE" ]] || printf '%s\n' "$current" >"$START_FILE"
  previous="$(read_record "$GOOD_FILE")"
  [[ -n "$previous" ]] || previous="$(read_record "$PREVIOUS_FILE")"
  [[ -n "$previous" ]] || previous="$(read_record "$START_FILE")"
  run_version "$target" "$current" "${previous:-$current}" "$ROLLBACK_HINT"
}

cmd_rollback() {
  local previous current
  check_tools
  check_settings
  check_clean
  take_lock
  previous="$(read_record "$PREVIOUS_FILE")"
  [[ -n "$previous" ]] || fail "chưa có lần deploy nào được ghi lại; không có bản trước để quay về."
  [[ "$previous" =~ ^[0-9a-f]{7,40}$ ]] || fail "file ghi bản trước bị hỏng: $PREVIOUS_FILE"
  current="$(git -C "$ROOT" rev-parse HEAD)"
  if [[ "$previous" == "$current" && "$previous" == "$(read_record "$GOOD_FILE")" ]]; then
    fail "bản trước được ghi lại chính là bản đang chạy tốt ($(describe "$previous")); không cần rollback."
  fi
  say "Quay về bản trước: $(describe "$previous")"
  run_version "$previous" "$current" "" "Bản trước cũng không chạy được; deploy một phiên bản cụ thể: deploy/vm.sh deploy <phiên bản>"
  rm -f "$PREVIOUS_FILE"
}

cmd_status() {
  check_tools
  say "Phiên bản: $(describe HEAD)"
  local good
  good="$(read_record "$GOOD_FILE")"
  [[ -n "$good" ]] && say "Bản healthy gần nhất: $(describe "$good")"
  "${COMPOSE[@]}" ps || say "Không đọc được trạng thái container."
  local port body
  port="$(published_port)"
  if body="$(curl -fsS --max-time 5 "http://127.0.0.1:$port/healthz" 2>/dev/null)"; then
    say "Healthz (cổng $port): $body"
  else
    say "Healthz (cổng $port): không trả lời"
  fi
}

cmd_logs() {
  local lines="${1:-100}"
  [[ "$lines" =~ ^[0-9]{1,5}$ ]] || fail "số dòng log không hợp lệ: $lines"
  check_tools
  "${COMPOSE[@]}" logs --tail "$lines" "$SERVICE"
}

cmd_stop() {
  check_tools
  "${COMPOSE[@]}" down
  say "Đã dừng BE."
}

case "${1:-}" in
  deploy) shift; cmd_deploy "$@" ;;
  rollback) cmd_rollback ;;
  status) cmd_status ;;
  logs) shift; cmd_logs "$@" ;;
  stop) cmd_stop ;;
  *)
    say "Cách dùng: deploy/vm.sh deploy [phiên bản] | rollback | status | logs [số dòng] | stop"
    exit 2
    ;;
esac
