# NEET PG Practice Portal

One repository with three separate applications:

```
neet-practice-portal/
├── frontend/   Student website (Next.js, React, TypeScript, Tailwind CSS)
├── admin/      Admin panel (Next.js, TypeScript, Tailwind CSS)
├── backend/    API server (Node.js, Express, TypeScript, MySQL)
├── .gitignore
└── README.md
```

Each folder has its own `package.json` and `package-lock.json`. They are installed, started and built independently.

## Requirements

Node.js 20.9 or newer (22 is recommended) and npm.

## Frontend (http://localhost:3000)

```bash
cd frontend
npm install        # first time only (use "npm ci" to install exactly what package-lock.json says)
npm run dev        # development server
```

Other commands: `npm run lint`, `npx tsc --noEmit`, `npm run build`, `npm start`.

`frontend/AGENTS.md` is created and kept up to date by Next.js itself. Leave it where it is.

## Admin panel (http://localhost:3001)

```bash
cd admin
npm install        # first time only
npm run dev        # development server
```

Other commands: `npm run lint`, `npm run typecheck`, `npm run build`, `npm start`. The admin panel signs in and works with the backend (start the backend first). See [admin/README.md](admin/README.md) for the folder structure and how to add a page.

## Backend (http://localhost:5000)

The backend needs MySQL (for example XAMPP) running. First-time setup:

```bash
cd backend
npm install
cp .env.example .env   # then edit it: JWT_SECRET must be a long random string (the file shows how to make one)
# create an empty database called neet_pg_portal (same as DB_NAME in .env), for example in phpMyAdmin, then:
npm run db:setup       # creates the tables
npm run seed:admin     # creates the first admin from INITIAL_ADMIN_* in .env; remove INITIAL_ADMIN_PASSWORD afterwards
npm run dev            # development server with auto-restart
```

Optional sample data for trying the sites: `npm run seed:subjects`, `npm run seed:plans`, `npm run seed:demo` (`npm run seed:demo -- --remove` takes the demo data out again).

Other commands: `npm run typecheck`, `npm run build`, `npm start` (runs the built code from `dist/`).

Check that it works: open http://localhost:5000/api/health. You should see:

```json
{ "success": true, "message": "NEET PG backend is running" }
```

Plans and access:
- **Free:** the Grand tests, and the modules the admin marks "Free for every student" (Subjects → a subject → Edit module; the first module of each subject starts as free).
- **Not free:** Mini and Subject tests, and the modules that are not marked free.
- **Single Test** (₹29): unlocks ONE test that is not free; the student taps *Unlock* on the test in the Test Series.
- **All Access** (1, 3 or 6 months): full access to the whole QBank and to every test while the plan lasts.
- The plans, prices and features are edited in the admin panel (Subscription Plans; a plan is *All Access* or *Single test*). The price and the months are always the ones saved with the plan: the student site sends only the name of the plan. Payment is still in demo mode (`PAYMENT_MODE=demo`): no money is taken until a payment gateway is connected.

Redis (optional): set `REDIS_URL` in `backend/.env` (for example `redis://localhost:6379`) and the backend uses Redis for
- the login and OTP **rate limits**, so they are shared by every copy of the server and survive a restart,
- a **cache** of question/module/topic pictures and of lists that every student sees the same (the test list and the custom-module options). The cache is made out of date at once by every successful change in the admin panel, and in any case after 1 to 2 minutes (pictures: they never change, 1 day).

Leave `REDIS_URL` empty to run without Redis: nothing is cached and each server counts its own limits. A Redis that is down never breaks the site (a cache lookup that fails is a miss, a limit that cannot be counted lets the request through, and the problem is written to the log). Check it at http://localhost:5000/api/health/redis. To get a Redis on your computer: `docker run -d --name neet-redis -p 127.0.0.1:6379:6379 --restart unless-stopped redis:7-alpine` (Docker Desktop must be running), or Memurai on Windows.

Going live:

- Set `NODE_ENV=production`. The server then refuses to start while `OTP_MODE` or `PAYMENT_MODE` is `demo`: demo OTP lets anybody log in as any phone number, and demo payment gives plans for free. Connect an SMS provider and a payment gateway first (see `src/services/sms.service.ts`).
- Set `TRUST_PROXY` (usually `1`) when the server sits behind a proxy or load balancer, so the login and OTP rate limits count each visitor and not the proxy.
- With more than one server copy, set `REDIS_URL` (see above): without it each copy counts its own rate limits, so the limits are weaker and a restart resets them.

## Environment files

- Real `.env` files hold secrets. They are ignored by Git and must never be committed.
- `backend/.env.example` and `admin/.env.example` show the names of the settings with placeholder values. They are safe to commit.

## How the two apps will talk to each other

The browser loads the student website from the frontend (port 3000) and the admin panel from the admin app (port 3001). When they need data, they send a request to the backend (port 5000), for example `fetch("http://localhost:5000/api/health")`. The backend only accepts browser requests from the address in `FRONTEND_ORIGIN` (CORS). When the admin panel starts calling the API, its address (`http://localhost:3001`) must be allowed there too. Each application can be started, tested and deployed on its own.

## Deploying the frontend

The frontend is a normal Next.js app, so `frontend/` is the folder to upload or connect to a host. When you make a zip for a host, zip the contents of `frontend/` and leave out `node_modules`, `.next` and `.git`.
