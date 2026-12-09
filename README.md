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
npm run db:setup       # creates the tables (the server also does this when it starts)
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
- The plans, prices and features are edited in the admin panel (Subscription Plans; a plan is *All Access* or *Single test*). The price and the months are always the ones saved with the plan: the student site sends only the name of the plan. Payment is still in demo mode (`PAYMENT_MODE=demo`): no money is taken until a payment gateway is connected. Only one *Single test* plan can be active at a time (its price is what "unlock one test" charges).

Redis (optional): set `REDIS_URL` in `backend/.env` (for example `redis://localhost:6379`) and the backend uses Redis for
- the login and OTP **rate limits**, so they are shared by every copy of the server and survive a restart,
- a **cache** of question/module/topic pictures and of lists that every student sees the same (the test list and the custom-module options). The cache is made out of date at once by every successful change in the admin panel, and in any case after 1 to 2 minutes (pictures: they never change, 1 day).

Leave `REDIS_URL` empty to run without Redis: nothing is cached and each server counts its own limits. A Redis that is down never breaks the site (a cache lookup that fails is a miss, a limit that cannot be counted lets the request through, and the problem is written to the log). Check it at http://localhost:5000/api/health/redis. To get a Redis on your computer: `docker run -d --name neet-redis -p 127.0.0.1:6379:6379 --restart unless-stopped redis:7-alpine` (Docker Desktop must be running), or Memurai on Windows.

Payment through PayU:

- Set `PAYMENT_MODE=payu`, and from your own PayU dashboard (Payment Gateway > Key Salt) `PAYU_KEY` and `PAYU_SALT`. `PAYU_ENV=test` (the default) uses PayU's test pages and no real money moves; use the TEST key and salt with it. `PAYU_ENV=live` takes real money and needs the LIVE key and salt. Set `API_PUBLIC_URL` to the address of this backend on the internet: PayU sends the student back to `API_PUBLIC_URL/api/payments/payu/return`, and can call `API_PUBLIC_URL/api/payments/payu/webhook` (set that address in the PayU dashboard as the webhook).
- **How it works:** "Proceed to payment" (a plan) or "Pay and unlock" (one test) makes an **order** in the database with the price saved there (the browser sends only the name of the plan), signs the request to PayU with the salt (SHA-512 hash) and sends the student to PayU's page. This site never sees a card or a bank login.
- **What PayU sends back is not believed.** The hash on it is checked, and then this server asks PayU itself (`verify_payment`, signed with the salt) what happened to that transaction. Only PayU's answer decides, and the amount it reports must be the amount of the order (a mismatch gives nothing and is written in the log as `PAYMENT AMOUNT MISMATCH`).
- **Once only:** an order is finished in one database transaction together with giving the plan (or unlocking the test), however many times the return page, the webhook and the status page report the same payment. A renewal adds the months to the end of the current plan.
- **Nothing is lost:** the page the student lands on (`/dashboard/payment/result`) asks the backend what happened and, while PayU has not confirmed, asks again every few seconds. If the callback is lost, the backend asks PayU when that page (or the webhook) comes. A failed payment says why and changes nothing.
- `PAYMENT_MODE=demo` still activates plans at once without money (testing only). Try a new set-up with PayU's test mode and a test payment before using the live pair. Payment records go to `payment_orders` (and `plan_purchases` when paid). The admin Payments screen lists the latest 2000; its totals, and the revenue on the dashboard, count every payment.

Student OTP by SMS (MSG91):

- Set `OTP_MODE=msg91` and, from your own MSG91 account, `MSG91_AUTH_KEY` (dashboard > your name > Authkey) and `MSG91_TEMPLATE_ID` (the id of your OTP template). `MSG91_COUNTRY_CODE` is `91` by default.
- In India an SMS can only go out from a template approved under DLT, so the wording of the SMS is made in the MSG91 dashboard (the template holds `##OTP##`). This site makes and checks the OTP itself and hands it to MSG91 to deliver, so the OTP is never in the answer to the website and only its hash is stored.
- If MSG91 refuses, does not answer within 10 seconds or cannot be reached, the student sees "We could not send the OTP right now" (502); MSG91's own words (a wrong key, a wrong template) go to the backend log. The Authkey and the OTP are never logged. With `OTP_MODE=msg91` but no Authkey or template id, OTP requests answer 503 "OTP service is not set up yet".
- `OTP_MODE=demo` still shows the OTP on screen (testing only). Check a new set-up with a real phone number before you open the site to students.

Admin sign-in (sessions):

- **Short token:** the admin panel holds an access token that lives 15 minutes (`ADMIN_ACCESS_TOKEN_EXPIRES_IN`) and keeps it only in the memory of the page, never in localStorage or sessionStorage.
- **HttpOnly cookie:** what keeps the admin signed in is a cookie that JavaScript cannot read (`hn_admin_refresh`, sent only to `/api/auth/admin/*`). After a reload, or when the access token runs out, the panel gets a new access token with it. Its secret changes with every use, only its hash is stored, and the calls that use it must come from the admin panel (a custom header and the `ADMIN_ORIGIN` origin, so another website cannot trigger them). "Remember me" keeps the cookie 7 days; without it the cookie ends with the browser.
- **Sign out on the server:** every sign-in is a row in `admin_sessions`, and every admin API call checks that its sign-in is still open. Logout, "Sign out of all devices" (Admin settings), a password change and a password reset end sign-ins at once, so a copied token stops working immediately, not 15 minutes (or a day) later. A sign-in that is idle for 12 hours (7 days with "Remember me") ends, and none lives longer than 30 days.
- The cookie works when the admin panel and the API are on the same site (`admin-hn.example.com` and `api-hn.example.com` are). For two different sites set `ADMIN_COOKIE_SAMESITE=none` (it needs https). `CORS` answers only `FRONTEND_ORIGIN` and `ADMIN_ORIGIN`.

Admin password:

- **Change password** (signed in): Admin settings > Change password. The current password is asked again. A new password must be 8 to 72 characters with a letter and a number, and not a common one (like `12345678` or the sample passwords of this project). Changing it ends every other sign-in of that admin: a token issued before the change stops working, and the page gets a fresh token.
- **Forgot password**: the "Forgot password?" link on the login page emails a link to the admin (it works once, for 30 minutes, and only the hash of its secret is stored). The link opens `ADMIN_ORIGIN/reset-password`. The answer is the same for every email, so nobody can find out which emails are admins. Resetting also ends every sign-in of that admin.
- The email needs a mail server: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `MAIL_FROM` in `backend/.env` (for example the mailbox of your own domain in hPanel). Without `SMTP_HOST` nothing is sent and the link is written to the backend's log, which is enough to try it on your own computer.
- The tables for this (`admin_password_resets` and the `admins.password_changed_at` column) are made by the backend when it starts, also on an older database.

Admin accounts:

- Admin settings > Admin accounts adds another admin, who gets an email with a link to set a password. **It asks for your own current password** (only wrong passwords count against the limit, 5 in 15 minutes). If the email cannot be sent, the panel says so; the new admin can then use "Forgot password" once email works.

Activity log (who changed what):

- **Activity Log** in the admin menu (System) lists every change an admin made in the panel that worked, newest first: when, who (name and email), what was done (created, updated, deleted, published, unpublished, reordered, imported), to which kind of item (subject, module, topic, question, test, a question or part of a test, plan, student, admin) and its name. It can be searched, filtered by kind of item, action and admin, and is paged by the server.
- It is written by one middleware (`src/middleware/activity.middleware.ts`) that sits behind the admin login, so every change route is covered without each screen doing anything. Reading, a refused change (an error answer) and picture uploads leave no line.
- **Details:** for an update the names of the fields that were changed ("fields: name, description"), and a change of status ("status: active to inactive"). A test that goes from draft to published (or back) is logged as "published" / "unpublished", only when its status really changed. **What was typed is never kept**, so no password, OTP or token can end up in the log (the fields whose name looks like one are left out too).
- The admin's name and email are copied into the line, so it still reads well after that admin is removed (the filter then calls them "Removed admins"). The table is `admin_activity`, made by the backend when it starts. Old lines are not deleted by themselves.
- A change made by a student or by the server itself (a payment, a reminder email) is not an admin change and is not in this log. Signing in and out is not in it either.

Admin profile:

- Admin settings > Admin profile saves the admin's name, email, mobile number and a short "About" text (`PATCH /api/admin/profile`; the `admins.phone` and `admins.about` columns are made by the backend when it starts). The name in the top bar changes at once.
- **Changing the email also asks for the current password**: the email is where "Forgot password" links go, so a stolen login must not be able to move the account to another email. Only wrong passwords count against the limit (5 in 15 minutes). A "Forgot password" link sent to the old email stops working after the change.

Student accounts (profile):

- Students log in with their mobile number and an **OTP**. The student website has no password screens: `/login/forgot-password` just opens the login page.
- **Profile** (`/dashboard/profile`, opened from the name at the bottom of the sidebar): the student changes the name and email. The mobile number is the login, so it cannot be changed there.
- The backend still has the password routes (`/api/auth/student/login/password`, `/api/auth/student/password/request-otp` and `/reset`, `/api/student/change-password`), but no screen uses them. Their screen components are also still in `frontend/components/auth/` (`LoginSwitcher`, `PasswordLoginForm`, `PasswordOtpForm`, `ForgotPasswordForm`), unused.

Emails to students:

- **Welcome email**: sent once when a student has signed up (not on a login). Subject "Welcome to HN QBank, {name}!"; it says what QBank, Test Series and Custom Module are, has an "Open my dashboard" button (to `FRONTEND_ORIGIN/dashboard`) and the support address. It is built in `src/services/student-email.service.ts` (plain text and HTML; the student's name is escaped in the HTML and cleaned of line breaks in the subject).
- It uses the same mail server as the admin's "Forgot password" email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`. **`SUPPORT_EMAIL`** is the address students are told to write to; without it the email simply has no support line.
- It is sent after the signup answer and never waits for the mail server: a slow or broken mail server cannot hold up or break a signup (the failure is written to the log, without the student's address). Without `SMTP_HOST` nothing is sent and the log only says so (no name, no address).
- **Payment receipt**: sent once when a PayU payment has been confirmed and the plan (or the test) has been given. Subject "Payment received: {plan or test}, Rs {amount}". It shows a receipt number (`HN-<year>-<order number>`, the same every time for one order), the date, the item, the amount paid (the price saved in the database with the order), the validity (the plan's end date, or "yours to keep" for a test unlocked on its own), PayU's payment ID and the order ID. It is not a tax invoice and does not say so.
  - Only the one request that finishes the order sends it (`completeOrder` in `src/services/payu.service.ts`): the return page, the webhook and the status page can all report the same payment and still send one email. A failed, forged, still-open or wrong-amount payment sends nothing, and neither does a payment that was taken but could not be applied (that one is flagged for support in the log).
  - In `PAYMENT_MODE=demo` nothing is paid, so no receipt is sent. A failure to send is written to the log (no address) and never undoes the payment. There is no second try: if the mail server was down, that receipt is not sent again.
- **Payment did not go through / payment pending**: two more emails from the same place (`settleOrder` in `src/services/payu.service.ts`), each sent once per order.
  - **Failed**: the first time PayU says the payment failed. Subject "Your payment of Rs {amount} did not go through"; it names the plan or test, says it was not started / unlocked, gives PayU's reason when PayU gave a real one, and has a "Try again" link (to the plans, or to the test list) and the support address, with a line for a student whose money was deducted (quote the order ID).
  - **Pending**: only when PayU itself knows the payment and holds it as pending (a bank or UPI delay); sent once (`payment_orders.pending_notified_at`, added by the backend when it starts). It says PayU has not confirmed yet, that a receipt follows, and not to pay again. If PayU later confirms the payment the receipt follows; if it later fails, the "did not go through" email follows.
  - **No email** for a student who left the PayU page without paying (PayU has no record: nothing failed), for a forged callback, or for a payment whose amount does not match the order (money may have been taken, so "did not go through" would be wrong: it stays flagged for support in the log).
  - Same safety as the others: nothing waits for the mail server, a failure only goes to the log, and the PayU reason is escaped in the HTML.
- **Plan activated**: sent when a student's plan starts or is made longer. Subject "Your {plan} plan is active till {date}" (without "till ..." for a plan with no end date). It has the plan name, the start date (for a plan that has just started), the end date, **the plan's own features** (the list saved on the plan, the same as on the Plans page, so changing a plan's features changes the email), a "Start practising" button and the support address.
  - It is sent from three places: a **PayU payment** (right after the receipt), the **demo purchase** (no receipt in demo mode, only this email), and an **admin** in the Students screen.
  - Buying the plan the student already has while it still runs says "has been extended" (and has no start date); buying another plan says "is now active". For an admin: giving another plan, or a later end date, sends it; **taking a plan away, shortening it, changing only the name or email, giving a single-test plan, or an end date that has already passed sends nothing**. Only an All Access plan that is running gets the email (a single-test plan is not "a plan the student has").
  - A paid plan therefore sends two emails one after the other: the receipt (the money) and this one (what the student now has). Unlocking a single test sends only the receipt.
- **Plan expiring soon**: a student with a paid plan that ends within 7 days gets "Your plan ends in {n} days", and another one when it ends within 3 days ("ends today" on the last day). It has the plan, the time left, the last day, what closes when the plan ends and what stays, and a "Renew my plan" link.
  - Nothing happens when a plan is about to end, so a job in the backend (`src/services/plan-reminder.service.ts`) looks: a minute after the server starts, then every hour. `PLAN_REMINDERS=off` switches it off.
  - Each student gets each reminder once for each end date (the `plan_reminders` table is written before the email goes out), also after a restart or with two servers. A failed send is taken back and tried again. A renewed plan (new end date) is reminded again.
  - Only active accounts with a paid PRO plan: no free trial, no single-test plan, no plan without an end date. Without `SMTP_HOST` the job does not run.
  - The same job also sends "Your plan has ended: renew to keep access" within a day of the end.
- **Test unlocked** (a single test bought) has its own email too.
- The other planned emails (test result and so on) are not built yet.

Results, answer review, rank and leaderboard (student site):

- After a student hands in a test, the result pop-up shows the marks, the **rank** ("#2 of 3": 1 + the number of students with more marks; students with equal marks share a rank, the same rank the admin Results screen shows) and three buttons: **Review answer**, **Leaderboard**, and back to the list.
- The **leaderboard** (`GET /api/student/tests/:id/leaderboard`) lists the best 10 students (rank, name, marks, correct, time; the faster one first among equal marks) and the student's own line, also when it is not in the top 10. Other students are shown by first name and one letter ("Rahul S."); no phone number, no email. It is given only to a student who has handed in that test.
- Who may use the review, the leaderboard and the test's questions in a custom module (the same rule everywhere, `canUseTest` in `src/services/student-plan.service.ts`):
  - **Free**: a Grand test (and a free QBank module): after the attempt the student always has the review (and, in the QBank, retake). A test has no retake: it is taken once.
  - **During a subscription** (an All Access plan that has not run out): the same for Mini and Subject tests and for paid QBank modules.
  - **After the subscription ends**: a Mini / Subject test cannot be opened, reviewed or ranked any more (the server answers 402 and the page offers "View plans"), and a paid QBank module cannot be practised or revealed. Free tests and free modules stay as they are. A test that was **unlocked on its own** stays open: it was bought for itself, not as a subscription.
  - Analytics still lists such a test, but without its score, answers or rank, and leaves it out of the average.
  - Renewing the plan brings everything back at once.

Text editor with pictures:

- In the admin panel the **question text**, the four **options** and the **explanation** (Question Bank, and the questions of a test) are written in the same editor: bold, italic, underline, sub/superscript, lists, links, tables and **pictures**. Press the picture button in the bar, or paste a screenshot / drop a picture file into the text. PNG, JPG, WebP or GIF, up to 2 MB each; the picture is uploaded at once and shown in the text. To take one out, click it and press Delete.
- The text is saved as HTML. A picture is saved as `/api/images/<token>` (no server address, so it keeps working when the API moves). The backend cleans the HTML on every save (`src/services/rich-text.service.ts`): only the formatting above survives, and **only pictures uploaded to this server** are kept. A picture from another website, a `data:` picture, scripts and event handlers are removed. Plain-text questions (older ones and imported ones) stay as they are and are shown as text.
- The limit of 1000 characters for a question text counts the words, not the tags. Search in the Question Bank looks at the words only (the database needs `REGEXP_REPLACE`: MySQL 8 or MariaDB 10.0.5+; on an older one it searches the raw text).
- Pictures nobody uses and that are more than a week old are deleted (checked at most once an hour, when a picture is uploaded). A picture is "in use" when a question names it as its separate image, or when its address is inside a question text, option or explanation. When the backend starts it also cleans older rows that contain tags.
- Deploy the backend, the admin panel and the student website together: an older student website shows a question text that holds HTML as raw tags.

Going live:

- Set `NODE_ENV=production`. The server then refuses to start while `OTP_MODE` or `PAYMENT_MODE` is `demo`: demo OTP lets anybody log in as any phone number, and demo payment gives plans for free. Connect an SMS provider and a payment gateway first (see `src/services/sms.service.ts`).
- `TEST_DURATION_SECONDS` is only for trying out the end of a test on your own computer: it cuts every timer to that many seconds. It is ignored with `NODE_ENV=production`, and the server warns at start when it is in use.
- Set `TRUST_PROXY` (usually `1`) when the server sits behind a proxy or load balancer, so the login and OTP rate limits count each visitor and not the proxy.
- With more than one server copy, set `REDIS_URL` (see above): without it each copy counts its own rate limits, so the limits are weaker and a restart resets them.

## Environment files

- Real `.env` files hold secrets. They are ignored by Git and must never be committed.
- `backend/.env.example` and `admin/.env.example` show the names of the settings with placeholder values. They are safe to commit.

## Automatic checks on GitHub (GitHub Actions)

The file [.github/workflows/ci.yml](.github/workflows/ci.yml) is a **workflow**: GitHub runs it by itself on every push to `main` and on every Pull Request (and by hand: GitHub > Actions > CI > Run workflow). The file has comments that explain every line.

- It starts three jobs side by side, one per app: **backend** (`npm ci`, typecheck, build), **admin** and **frontend** (`npm ci`, lint, build, then typecheck: Next.js makes some of its type files while it builds, so a fresh computer needs the build first). These are the same commands you run on your own computer.
- Where to look: your repository on GitHub > the **Actions** tab > **CI** > a run > a job > a step (the log of that step). A green tick ✅ on a commit means all three jobs passed; a red cross ❌ means one failed: open it, find the step with the red mark, and read the error at the end of its log.
- It only **checks** the code. It does not upload anything to Hostinger. It does not run the database tests (there are no automated tests in the repository yet).
- To make a red cross block a bad merge: GitHub > Settings > Branches > add a rule for `main` > "Require status checks to pass" and choose the three jobs.
- To change something (for example the Node version), edit `ci.yml`; the next push uses the new file.

## How the two apps will talk to each other

The browser loads the student website from the frontend (port 3000) and the admin panel from the admin app (port 3001). When they need data, they send a request to the backend (port 5000), for example `fetch("http://localhost:5000/api/health")`. The backend only accepts browser requests from the address in `FRONTEND_ORIGIN` (CORS). When the admin panel starts calling the API, its address (`http://localhost:3001`) must be allowed there too. Each application can be started, tested and deployed on its own.

## Deploying the frontend

The frontend is a normal Next.js app, so `frontend/` is the folder to upload or connect to a host. When you make a zip for a host, zip the contents of `frontend/` and leave out `node_modules`, `.next` and `.git`.
