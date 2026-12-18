# IELTS Practice Website

A full-functional IELTS practice site for a small group of students (built for
10–15 users, works for more). Full-colour, responsive (PC + mobile), no build
step, no framework — plain HTML/CSS/JavaScript on **Cloudflare Pages**, with
**Cloudflare D1** (SQLite) storing users, daily practice, exam results and
word progress.

## Features

- **Accounts & profiles** — register / log in / log out, display name, target
  band, exam date, change password. Passwords are hashed with PBKDF2-SHA256
  (100,000 iterations, per-user salt) — never stored in plain text. Sessions
  are HMAC-signed, HttpOnly cookies.
- **Daily practice list** — a fresh list every day per student: 15 words
  (seeded so the same day always shows the same words), one rotating grammar /
  pronunciation / sentence topic, a quiz task, writing practice and review.
  Tick tasks off; everything is saved and a practice streak is tracked.
- **Vocabulary** — 9,071 words with Bangla meanings and English + Bangla
  example sentences. Search, A–Z filter, pagination, "I learned this" marking.
- **Lessons** — complete Grammar, Pronunciation and Sentence Structure books
  (written in Bangla), with chapter navigation.
- **In-site exams** — timed vocabulary MCQ (English→Bangla or Bangla→English),
  grammar MCQ (60-question bank with explanations) and mixed exams. Instant
  result, full answer review, auto-submit when time runs out.
- **Results & progress dashboard** — exam history with per-exam review, score
  chart, average/best score, words learned, streak, daily practice history.
- Light theme by default, dark-mode toggle. English UI, Bangla where the
  content needs it. SVG line icons, no emoji icons.

> Note: vocabulary meanings/examples were AI-generated and checked in bulk,
> not one by one. The site says so in its footer.

## Project structure

```
index.html                  Single-page app shell
assets/style.css            All styling (responsive, dark mode)
assets/app.js               All frontend logic (router, views, exams)
data/vocab.json             9,071 words [word, meaning_bn, example_en, example_bn]
data/grammar-questions.json Grammar MCQ bank (60 questions)
lessons/grammar.html        Grammar book (HTML fragment)
lessons/pronunciation.html  Pronunciation book
lessons/sentence.html       Sentence Structure book
functions/api/[[route]].js  API: auth, profile, daily, exams, words, progress
functions/_middleware.js    Security headers
schema.sql                  D1 database schema (run once)
scripts/build-data.py       Regenerates data/vocab.json from the source TSVs
wrangler.toml.example       Optional Wrangler config template
```

## Deploy on Cloudflare Pages (step by step)

You need a free Cloudflare account. No card is required for Pages or D1 free
tiers.

### 1. Fork / copy this repository

Fork this repo to the GitHub account you want to deploy from (or push the code
to a new repo of your own).

### 2. Create the D1 database

1. Cloudflare dashboard → **Storage & Databases → D1 SQL Database** →
   **Create database**.
2. Name it e.g. `ielts-practice-db` → **Create**.
3. Open the database → **Console** tab → paste the entire contents of
   [`schema.sql`](schema.sql) → **Execute**.
   (Or with Wrangler: `wrangler d1 execute ielts-practice-db --remote --file=schema.sql`)

### 3. Create the Pages project

1. Cloudflare dashboard → **Workers & Pages → Create → Pages →
   Connect to Git** → choose your forked repository.
2. Build settings:
   - **Framework preset:** None
   - **Build command:** *(leave empty)*
   - **Build output directory:** `.` *(a single dot = the repository root)*
3. **Save and Deploy.** The first deploy will succeed, but login will not work
   until steps 4–5 are done.

### 4. Bind the database

1. Your Pages project → **Settings → Bindings → Add → D1 database**.
2. **Variable name:** `DB`  ← must be exactly `DB`
3. **D1 database:** the database from step 2 → **Save**.

### 5. Set the session secret

1. Pages project → **Settings → Variables and Secrets → Add**.
2. **Variable name:** `SESSION_SECRET`
3. **Value:** a long random string (at least 32 characters). Generate one
   anywhere, e.g. mash the keyboard or use a password generator. Never commit
   it to GitHub.
4. Type: **Secret** if offered. **Save.**

### 6. Redeploy

Pages project → **Deployments** → latest deployment → **Retry deployment**
(or push any small commit). Bindings and variables only apply to deployments
made after they were added.

### 7. Test

Open your `*.pages.dev` URL → **Create account** → register → you should land
on **Daily Practice**. Take a 10-question exam and check **Results & Progress**.

## Custom domain (optional)

Pages project → **Custom domains → Set up a custom domain**, then follow the
DNS instructions. HTTPS is automatic.

## Local development (optional)

```bash
npm install -g wrangler        # once
cp wrangler.toml.example wrangler.toml   # fill in your D1 database id
wrangler d1 execute ielts-practice-db --local --file=schema.sql
echo 'SESSION_SECRET=local-dev-secret-change-me' > .dev.vars
wrangler pages dev .
```

## Security notes — what is and is not protected

Protected:

- Passwords: PBKDF2-SHA256, 100k iterations, unique salt per user.
- Sessions: HMAC-SHA256-signed cookie, `HttpOnly`, `SameSite=Lax`, `Secure`
  on HTTPS, 30-day expiry.
- SQL: prepared statements with bound parameters everywhere (no string-built
  queries), so SQL injection through inputs is not possible.
- Input validation on every endpoint; request size capped.
- Security headers on all responses (CSP, `X-Frame-Options: DENY`, nosniff).

Not included (fine for 10–15 known students; add before opening to the public):

- No email verification and no password-reset-by-email. A student who forgets
  their password needs the site owner to reset it in the D1 console:
  register a throwaway account, copy its `password_hash`, and
  `UPDATE users SET password_hash='...' WHERE username='...';`
- No rate limiting / CAPTCHA on login and registration. Cloudflare's free
  Bot Fight Mode and rate-limiting rules can be switched on in the dashboard
  if the site ever gets abused.
- Exam scores are computed in the browser and then saved — a determined
  student could fake a score. This is a practice tool, not a proctored test.
- Changing `SESSION_SECRET` logs everyone out (by design).

## Regenerating the vocabulary data

`data/vocab.json` was generated from six TSV files
(`vocab_A-F.tsv` … `vocab_extra2.tsv`, columns: word, Bangla meaning, English
example, Bangla example). To rebuild after editing them:

```bash
python3 scripts/build-data.py /path/to/folder-with-tsvs
```
