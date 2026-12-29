#!/usr/bin/env bash
# 双击本文件即可在本机一键启动：Docker 数据库 + 后端服务 + 管理后台网页
# 重复运行是安全的：已建好的库、已发布的原型内容、已有的管理员都不会被覆盖。
set -euo pipefail

# 补全 macOS 下双击 .command 时可能缺失的常用工具路径（Homebrew / Docker / nvm）
export PATH="/opt/homebrew/bin:/usr/local/bin:/Applications/Docker.app/Contents/Resources/bin:$PATH"
if [ -d "$HOME/.nvm/versions/node" ]; then
  LATEST_NODE="$(ls -1 "$HOME/.nvm/versions/node" | sort -V | tail -1 || true)"
  if [ -n "$LATEST_NODE" ]; then
    export PATH="$HOME/.nvm/versions/node/$LATEST_NODE/bin:$PATH"
  fi
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$ROOT/backend"
ADMIN_DIR="$ROOT/admin"
LOG_DIR="$ROOT/.local-logs"
mkdir -p "$LOG_DIR"

BACKEND_PID=""
ADMIN_PID=""

say() { printf '\n==> %s\n' "$1"; }
die() {
  printf '\n[失败] %s\n' "$1" >&2
  printf '\n按回车键关闭窗口...\n'
  read -r _ || true
  exit 1
}

cleanup() {
  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  if [ -n "$ADMIN_PID" ] && kill -0 "$ADMIN_PID" 2>/dev/null; then
    kill "$ADMIN_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

port_listening() {
  lsof -iTCP:"$1" -sTCP:LISTEN -t >/dev/null 2>&1
}

say "检查基础环境（Node / npm）"
command -v node >/dev/null || die "没找到 Node.js，请先安装 Node 22。"
command -v npm >/dev/null || die "没找到 npm。"

if [ "${SKIP_DOCKER:-0}" != "1" ]; then
  say "1/4 启动 Docker 数据库"
  command -v docker >/dev/null || die "没找到 Docker，请先安装 Docker Desktop。"

  if ! docker info >/dev/null 2>&1; then
    if [ -d "/Applications/Docker.app" ]; then
      echo "Docker 还没启动，正在帮你打开 Docker Desktop..."
      open -a Docker || true
      docker_ok=0
      for i in $(seq 1 30); do
        if docker info >/dev/null 2>&1; then
          docker_ok=1
          break
        fi
        echo "等待 Docker 启动中（$i/30）..."
        sleep 2
      done
      [ "$docker_ok" = "1" ] || die "Docker 等待超时，请等菜单栏 Docker 图标稳定运行后再双击重试。"
    else
      die "Docker 没有运行，请先打开 Docker Desktop 后再双击重试。"
    fi
  fi

  (cd "$BACKEND_DIR" && docker compose up -d)
else
  say "1/4 跳过 Docker（SKIP_DOCKER=1）"
fi

say "2/4 准备后端配置与数据库"
cd "$BACKEND_DIR"
if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  echo "已自动生成 backend/.env"
fi
if [ ! -d node_modules ]; then
  echo "首次运行，正在安装后端依赖..."
  npm ci --no-audit --no-fund
fi

db_ok=0
for i in $(seq 1 30); do
  if npm run --silent db:ensure >/dev/null 2>&1; then
    db_ok=1
    break
  fi
  echo "等待数据库就绪（$i/30）..."
  sleep 2
done
[ "$db_ok" = "1" ] || die "连不上数据库，请检查 Docker 里的 Postgres 是否正常启动，或 5432 端口是否被占用。"

npm run --silent db:migrate
npm run --silent db:seed-prototype

ADMIN_USERNAME="${ADMIN_USERNAME:-owner}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-xiuxian-local-1}"
export ADMIN_USERNAME ADMIN_PASSWORD
npm run --silent admin:ensure >/dev/null || true

say "3/4 启动后端服务（端口 8080）"
if port_listening 8080; then
  echo "后端已经在运行中（8080 端口），直接复用。"
else
  npm run dev >"$LOG_DIR/backend.log" 2>&1 &
  BACKEND_PID=$!
  api_ok=0
  for i in $(seq 1 30); do
    if curl -sf http://127.0.0.1:8080/healthz >/dev/null 2>&1; then
      api_ok=1
      break
    fi
    sleep 1
  done
  [ "$api_ok" = "1" ] || die "后端启动失败，请查看日志：$LOG_DIR/backend.log"
  echo "后端启动成功：http://127.0.0.1:8080"
fi

say "4/4 启动管理后台（端口 5173）"
cd "$ADMIN_DIR"
if [ ! -d node_modules ]; then
  echo "首次运行，正在安装管理后台依赖..."
  npm ci --no-audit --no-fund
fi

ADMIN_URL="http://127.0.0.1:5173"
if port_listening 5173; then
  echo "管理后台已经在运行中（5173 端口），直接复用。"
else
  npm run dev -- --host 127.0.0.1 --port 5173 >"$LOG_DIR/admin.log" 2>&1 &
  ADMIN_PID=$!
  web_ok=0
  for i in $(seq 1 30); do
    if curl -sf "$ADMIN_URL" >/dev/null 2>&1; then
      web_ok=1
      break
    fi
    sleep 1
  done
  [ "$web_ok" = "1" ] || die "管理后台启动失败，请查看日志：$LOG_DIR/admin.log"
  echo "管理后台启动成功：$ADMIN_URL"
fi

if command -v open >/dev/null; then
  open "$ADMIN_URL" || true
fi

cat <<MSG

==============================================
  全部启动完成！
  管理后台地址：$ADMIN_URL
  后端接口地址：http://127.0.0.1:8080
  默认登录账号：$ADMIN_USERNAME
  默认登录密码：$ADMIN_PASSWORD
----------------------------------------------
  提示：保持这个窗口开着就能一直使用。
  按 Ctrl+C 或直接关闭本窗口会停止本次启动的服务
  （Docker 里的数据库会继续保留运行）。
==============================================
MSG

if [ -n "$BACKEND_PID" ] || [ -n "$ADMIN_PID" ]; then
  wait
fi
