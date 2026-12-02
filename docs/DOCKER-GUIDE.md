# Run LifeLink with the team's Docker setup

This uses the supplied `compose.yaml` unchanged: MySQL 8.4 and the LifeLink application, available on port 3000. The missing `Dockerfile` builds the existing Node backend and serves the existing frontend. Application source and the backend/frontend layout are unchanged.

## Start on this laptop

Open Docker Desktop and wait for its engine to start. In a terminal at the repository root:

```powershell
docker compose --env-file backend/.env up -d
docker compose --env-file backend/.env ps
```

Open the [website](http://localhost:3000) or [Swagger](http://localhost:3000/api/docs/). Log in with your existing account. Do not also run `npm start` on port 3000 while the Docker app is running.

If PowerShell cannot find `docker`, reopen the terminal. For the per-user Docker Desktop installation on this laptop, this equivalent command also works:

```powershell
& "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin\docker.exe" compose --env-file backend/.env up -d
```

The explicit `--env-file backend/.env` matters: Compose needs it to substitute `${DB_ROOT_PASSWORD}` into the MySQL service. The app's `env_file` setting separately supplies its runtime settings. See [Docker's environment-variable documentation](https://docs.docker.com/compose/how-tos/environment-variables/envvars-precedence/).

## Stop, update and inspect

Stop the app and MySQL without removing containers or stored data:

```powershell
docker compose --env-file backend/.env stop
```

After changing project code, rebuild and start:

```powershell
docker compose --env-file backend/.env up -d --build
```

Then press Ctrl+F5 in your browser. Source files are copied into the image at build time; this Compose setup does not live-mount your code.

Inspect application logs:

```powershell
docker compose --env-file backend/.env logs --tail=50 app
```

## Database and private settings

Docker uses its own MySQL database in the named `lifelink_data` volume. On this laptop its initial data was copied from the existing local LifeLink database. Accounts keep their existing passwords. Blood requests, donations, stock, medicine records and notifications are copied. Old sessions, account tokens and the original email outbox are not copied. Email preference cutover IDs in the Docker copy are advanced to the newest copied notification, so only future notifications generate new email jobs. No pending historical jobs remain.

The original local MySQL database remains separate. After this initial copy, changes in Docker and local MySQL do **not** synchronize automatically. Git does not include either database or transfer these records to teammates.

Normal `stop` and `up` retain the Docker data. Do not run `docker compose down -v` unless you intentionally want to delete the Docker database volume. Do not run `db:reset` to update an existing database.

`backend/.env` remains private and is passed at runtime. It is excluded from Git and the image. The Dockerfile copies only application files; generated email previews and database exports are not copied. The supplied Git ignore rules are merged into the existing, stronger `.gitignore` instead of replacing its private-file exclusions.

## A teammate's first installation with no existing Docker data

Each teammate needs their own private `backend/.env`, including a nonempty `DB_ROOT_PASSWORD`, an application `DB_PASSWORD` of at least 12 characters, `DB_ROOT_USER=root`, `PORT=3000` and a session secret. The team Compose file supplies the container database hostname and port.

From the repository root:

```powershell
docker compose --env-file backend/.env up -d mysql
docker compose --env-file backend/.env build app
docker compose --env-file backend/.env run --rm app npm run db:setup
docker compose --env-file backend/.env run --rm app npm run admin:create
docker compose --env-file backend/.env up -d
```

For `admin:create`, set `ADMIN_NAME`, `ADMIN_EMAIL` and a temporary `ADMIN_PASSWORD` of at least 12 characters in the private environment file first. Remove `ADMIN_PASSWORD` afterward and recreate the app with `up -d`. This creates a fresh database and admin; it does not copy another teammate's data.

Compose waits for the configured MySQL health check before starting dependent app containers. Initial schema/account creation is a separate command in this supplied setup. See [Docker's startup-order documentation](https://docs.docker.com/compose/how-tos/startup-order/).

For future database upgrades, use the project's additive migration command inside the container, for example:

```powershell
docker compose --env-file backend/.env run --rm app npm run db:migrate:screening
```

This runtime image omits development dependencies. Run lint and the automated test suite from the host `backend/` installation as before; do not point host tests at the application database.
