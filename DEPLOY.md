# Putting AsSK-Tec online

Three free services, one for each part:

| Part | Service | What you get |
|---|---|---|
| Database | **Neon** (neon.tech) | PostgreSQL, free with no expiry date |
| Backend (this repo) | **Render** (render.com) | `https://<name>.onrender.com` |
| Frontend (school-management repo) | **Vercel** (vercel.com) | `https://<name>.vercel.app` |

Sign up for all three with your **GitHub account** — it makes connecting the repos one click.

> **Render free plan:** the backend "sleeps" after 15 minutes with no visitors, so
> the first visit after a quiet spell takes about 50 seconds. Upgrade the service
> (about $7/month) when the school starts using it every day.

---

## 1. Database — Neon

1. On neon.tech → **New project**. Name: `assk-tec`. Region: the closest to Ghana
   (usually **Europe (Frankfurt)** or **Europe (London)**).
2. Open the project → **Connect** → copy the **connection string**. It looks like
   `postgresql://neondb_owner:xxxx@ep-xxxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`
   Keep it secret — it contains the database password.

## 2. Build the tables and your admin account (from your laptop)

In `school-backend/.env`, add this line at the top (paste your Neon link):

```
DATABASE_URL=postgresql://...your Neon link...
```

Then in a terminal in `school-backend`:

```
npm run migrate
npm run create-admin
```

- `migrate` builds every table, the classes (KG 1 … JHS 3) and the standard subjects.
- `create-admin` asks for your name, email and a password (8+ characters).

**Then delete the `DATABASE_URL` line from `.env`** so your laptop goes back to the
laptop database.

## 3. Backend — Render

1. render.com → **New** → **Web Service** → pick the `school-management-app-backend` repo.
2. Settings:
   - **Branch:** `main`
   - **Build command:** `npm install`
   - **Start command:** `npm start` (this also runs any new migrations first)
   - **Instance type:** Free
3. **Environment** → add:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | your Neon link |
   | `JWT_SECRET` | a NEW long random text (not the laptop one) — see below |
   | `CORS_ORIGINS` | leave empty for now (filled in step 5) |

   To make a random secret, run this on your laptop and copy the result:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
4. **Create Web Service**. When it says *Live*, open `https://<name>.onrender.com` —
   you should see `AsSK-Tec School Management API is running!`

## 4. Frontend — Vercel

1. vercel.com → **Add New** → **Project** → import the `school-management-app` repo.
2. Framework: **Vite** (detected automatically).
3. **Environment Variables** → add:

   | Name | Value |
   |---|---|
   | `VITE_API_URL` | `https://<name>.onrender.com/api` (your Render address + `/api`) |

4. **Deploy**. You'll get an address like `https://assk-tec.vercel.app`.

## 5. Connect them

Back on Render → your service → **Environment** → set
`CORS_ORIGINS` = your Vercel address, e.g. `https://assk-tec.vercel.app`
(no slash at the end). Save — Render restarts by itself.

Open your Vercel address and log in with the admin you created in step 2. 🎉

---

## Updating the app later

Push to `main` on GitHub. Render and Vercel rebuild by themselves within a few
minutes. New migrations run automatically when Render restarts the backend.

> If you change `VITE_API_URL` on Vercel, click **Redeploy** — Vite reads it only
> when the site is built.

## Backups (do this regularly!)

Free plans can change and mistakes happen, so keep your own copies.
With PostgreSQL installed on your laptop (it is — version 18), run in PowerShell:

```
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" "PASTE-NEON-LINK-HERE" -F c -f "assk-backup-2026-12-20.dump"
```

That saves the whole online database into one file. Keep a few, e.g. one a week,
somewhere safe (Google Drive, a flash drive).

To restore a backup into an empty database:

```
& "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" --no-owner -d "PASTE-DATABASE-LINK-HERE" "assk-backup-2026-12-20.dump"
```

## If something goes wrong

| Problem | Fix |
|---|---|
| Login page says "Cannot reach the server" | Check `VITE_API_URL` on Vercel (must end in `/api`), then Redeploy. On the free plan, wait ~50 s for Render to wake up. |
| Browser console says "CORS" | `CORS_ORIGINS` on Render must be exactly your Vercel address, `https://…`, no slash at the end. |
| Render log: "JWT_SECRET is missing or too short" | Add `JWT_SECRET` (16+ characters) under Render → Environment. |
| Render log: certificate / SSL error | Add `DB_SSL_NO_VERIFY` = `true` under Render → Environment. |
| "Invalid email or password" for the new admin | Run `npm run create-admin` again with `DATABASE_URL` set to the Neon link. |
