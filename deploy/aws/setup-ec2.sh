#!/usr/bin/env bash
# One-time setup of LifeLink on a fresh Amazon Linux 2023 EC2 instance.
#
#   curl -fsSL https://raw.githubusercontent.com/Rachelle-youssef/webproj/main/deploy/aws/setup-ec2.sh -o setup-ec2.sh
#   bash setup-ec2.sh you@example.com
#
# The argument is the email of the first admin account. Run it again later to
# pull the latest code and rebuild (it never resets the database).
set -euo pipefail

ADMIN_EMAIL="${1:-}"
REPO_URL="${REPO_URL:-https://github.com/Rachelle-youssef/webproj.git}"
BRANCH="${BRANCH:-main}"
APP_DIR="$HOME/webproj"
COMPOSE="docker compose -f deploy/aws/compose.aws.yaml --env-file backend/.env"

random() { openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c "$1"; }

# ---- 1. Docker, Compose, Buildx and git ----
if ! command -v docker >/dev/null; then
  sudo dnf install -y docker git
  sudo systemctl enable --now docker
  sudo usermod -aG docker "$USER"
fi
ARCH="$(uname -m)"; [ "$ARCH" = "aarch64" ] && GOARCH=arm64 || GOARCH=amd64
PLUGINS=/usr/local/lib/docker/cli-plugins
if ! sudo docker compose version >/dev/null 2>&1; then
  sudo mkdir -p "$PLUGINS"
  sudo curl -fsSL "https://github.com/docker/compose/releases/latest/download/docker-compose-linux-$ARCH" -o "$PLUGINS/docker-compose"
  sudo chmod +x "$PLUGINS/docker-compose"
fi
# Amazon Linux's docker package ships a buildx too old for Compose (needs >= 0.17),
# so install the current release; /usr/local/lib takes precedence over the distro copy.
if [ ! -x "$PLUGINS/docker-buildx" ]; then
  BX="$(curl -fsSL https://api.github.com/repos/docker/buildx/releases/latest | grep -o '"tag_name": *"[^"]*"' | cut -d'"' -f4)"
  sudo mkdir -p "$PLUGINS"
  sudo curl -fsSL "https://github.com/docker/buildx/releases/download/$BX/buildx-$BX.linux-$GOARCH" -o "$PLUGINS/docker-buildx"
  sudo chmod +x "$PLUGINS/docker-buildx"
fi

# ---- 2. Swap, so MySQL and the Node build fit on a 1 GB free-tier instance ----
if ! swapon --show | grep -q /swapfile; then
  sudo dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  echo '/swapfile swap swap defaults 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

# ---- 3. Code ----
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" pull --ff-only
else
  git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
fi
cd "$APP_DIR"

# ---- 4. Private settings (created once, never committed) ----
# FIRST_RUN stays true until the database and admin exist, so a failed first run can be retried.
FIRST_RUN=false
[ -f backend/.setup-done ] || FIRST_RUN=true
if [ ! -f backend/.env ]; then
  [ -n "$ADMIN_EMAIL" ] || { echo "Usage: bash setup-ec2.sh admin@example.com"; exit 1; }
  TOKEN="$(curl -fsS -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')"
  PUBLIC_IP="$(curl -fsS -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4)"
  DOMAIN="${DOMAIN:-${PUBLIC_IP//./-}.sslip.io}"
  umask 077
  cat > backend/.env <<EOF
DOMAIN=$DOMAIN
PORT=3000
NODE_ENV=production
TRUST_PROXY=1
CORS_ORIGINS=
SESSION_SECRET=$(random 64)
SESSION_HOURS=8
DB_NAME=lifelink
DB_USER=lifelink_app
DB_PASSWORD=$(random 32)
DB_ROOT_USER=root
DB_ROOT_PASSWORD=$(random 32)
DB_APP_HOSTS=%
GEOCODING_URL=https://nominatim.openstreetmap.org/search
MAIL_MODE=off
APP_URL=https://$DOMAIN
MAIL_FROM="LifeLink <no-reply@$DOMAIN>"
ADMIN_NAME="LifeLink Admin"
ADMIN_EMAIL=$ADMIN_EMAIL
EOF
fi

# ---- 5. Build, create the database on first run, start ----
sudo $COMPOSE build app
sudo $COMPOSE up -d mysql
if [ "$FIRST_RUN" = true ]; then
  until sudo $COMPOSE ps mysql | grep -q healthy; do sleep 3; done
  sudo $COMPOSE run --rm app npm run db:setup
  ADMIN_PASSWORD="$(random 20)"
  sudo $COMPOSE run --rm -e ADMIN_PASSWORD="$ADMIN_PASSWORD" app npm run admin:create
  touch backend/.setup-done
fi
sudo $COMPOSE up -d

DOMAIN="$(grep '^DOMAIN=' backend/.env | cut -d= -f2)"
echo
echo "LifeLink is starting at https://$DOMAIN  (first HTTPS certificate can take ~1 minute)"
if [ "$FIRST_RUN" = true ]; then
  echo "Admin login: $ADMIN_EMAIL"
  echo "Admin password (shown once, change it after signing in): $ADMIN_PASSWORD"
fi
