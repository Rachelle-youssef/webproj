# Deploy LifeLink on AWS (EC2 + Docker)

One EC2 virtual machine runs three containers:

```
Internet ──HTTPS 443──▶ Caddy (free Let's Encrypt certificate) ──▶ LifeLink app :3000 ──▶ MySQL 8.4
```

Only Caddy is public. The app and MySQL are reachable only inside Docker. The site gets a free
HTTPS address like `https://3-120-45-67.sslip.io` (sslip.io maps that name to your instance's IP),
so no domain purchase is needed. HTTPS is required: in production the app sends secure cookies only.

Files: [`deploy/aws/compose.aws.yaml`](../deploy/aws/compose.aws.yaml),
[`deploy/aws/Caddyfile`](../deploy/aws/Caddyfile), [`deploy/aws/setup-ec2.sh`](../deploy/aws/setup-ec2.sh).

## 1. Launch the EC2 instance (AWS Console)

1. Sign in to the [AWS Console](https://console.aws.amazon.com/), pick a region (e.g. *eu-central-1 Frankfurt*), open **EC2 → Launch instance**.
2. **Name:** `lifelink`
3. **AMI:** *Amazon Linux 2023* (64-bit x86).
4. **Instance type:** `t3.micro` or `t2.micro` (free-tier eligible; 1 GB RAM is enough because the script adds swap). `t3.small` is smoother if budget allows.
5. **Key pair:** create one (`lifelink-key`, `.pem`) and keep the downloaded file.
6. **Network settings → Edit → Security group** rules:
   - SSH, port 22, source **My IP**
   - HTTP, port 80, source Anywhere (needed for the certificate)
   - HTTPS, port 443, source Anywhere
7. **Storage:** 20 GB gp3.
8. **Launch instance.**
9. Optional but recommended: **EC2 → Elastic IPs → Allocate → Associate** with the instance, so the IP (and therefore the site address) never changes after a stop/start.

## 2. Connect to the instance

Easiest: select the instance → **Connect → EC2 Instance Connect → Connect** (browser terminal).

Or from Windows PowerShell:

```powershell
ssh -i "$HOME\Downloads\lifelink-key.pem" ec2-user@<PUBLIC-IP>
```

## 3. Install and start LifeLink

In the instance terminal (replace the email with the admin email you want):

```bash
curl -fsSL https://raw.githubusercontent.com/Rachelle-youssef/webproj/main/deploy/aws/setup-ec2.sh -o setup-ec2.sh
bash setup-ec2.sh admin@example.com
```

(If these files are not merged into `main` yet, run `BRANCH=deploy/aws-ec2 bash setup-ec2.sh admin@example.com`
and download the script from that branch instead of `main`.)

The script installs Docker, adds 2 GB swap, clones the repo, writes a private `backend/.env` with random
secrets, creates the database and the first admin, and starts everything. It takes ~5–10 minutes on a
micro instance. At the end it prints:

```
LifeLink is starting at https://3-120-45-67.sslip.io
Admin login: admin@example.com
Admin password (shown once, change it after signing in): ...
```

Save the password, open the address, sign in, and change the password.

## 4. Day-to-day commands (on the instance, in `~/webproj`)

```bash
cd ~/webproj
C="sudo docker compose -f deploy/aws/compose.aws.yaml --env-file backend/.env"
$C ps                       # status
$C logs --tail=50 app       # app logs
$C logs --tail=50 caddy     # HTTPS / certificate logs
bash ~/setup-ec2.sh         # pull latest code from GitHub and rebuild (keeps data)
$C run --rm app npm run db:migrate:screening   # run a migration if a change needs one
```

Never run `docker compose ... down -v` (deletes the database volume) or `npm run db:reset`.

## 5. Optional

- **Own domain:** point an A record at the Elastic IP, set `DOMAIN=` and `APP_URL=https://...` in `backend/.env`, then `$C up -d`.
- **Real email:** set `MAIL_MODE=smtp` and the `SMTP_*` values in `backend/.env` (e.g. Amazon SES SMTP credentials), then `$C up -d`.
- **Backup:** `$C exec mysql sh -c 'mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" lifelink' > backup.sql`

## Troubleshooting

| Symptom | Fix |
|---|---|
| Browser can't reach the site | Security group must allow 80 and 443 from Anywhere. |
| Certificate error for a few minutes | Normal on first start; check `$C logs caddy`. Port 80 must be open. |
| Can sign in but get logged out instantly | Visit with `https://`, not the raw IP. |
| Build killed / out of memory | Check swap with `free -h`; or use `t3.small`. |
| Site address changed | The instance got a new IP after stop/start; use an Elastic IP, update `DOMAIN` and `APP_URL`. |

## Cost

`t3.micro`/`t2.micro` + 20 GB disk is covered by the AWS Free Tier for new accounts (12 months / credits);
otherwise roughly US$10–12 per month. An Elastic IP attached to a running instance has a small hourly
charge for public IPv4. **Stop or terminate the instance when you no longer need it.**
