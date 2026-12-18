// IELTS Practice API — Cloudflare Pages Function (single router).
// Requires: D1 binding named "DB" and environment variable "SESSION_SECRET".
// All SQL uses prepared statements with bound parameters.

const SESSION_COOKIE = "ielts_session";
const SESSION_DAYS = 30;
const PBKDF2_ITERATIONS = 100000;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}
const bad = (msg) => json({ error: msg }, 400);
const unauthorized = () => json({ error: "Please log in first." }, 401);

// ---------- encoding helpers ----------
const enc = new TextEncoder();
const dec = new TextDecoder();
function b64url(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function b64urlDecode(str) {
  const pad = str.length % 4 ? "=".repeat(4 - (str.length % 4)) : "";
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function b64(bytes) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s);
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ---------- passwords (PBKDF2-SHA256 via WebCrypto) ----------
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" }, key, 256);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(bits)}`;
}
async function verifyPassword(password, stored) {
  try {
    const [scheme, iterStr, saltB64, hashB64] = String(stored).split("$");
    if (scheme !== "pbkdf2") return false;
    const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
    const expected = Uint8Array.from(atob(hashB64), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt, iterations: parseInt(iterStr, 10), hash: "SHA-256" }, key, 256);
    return timingSafeEqual(new Uint8Array(bits), expected);
  } catch { return false; }
}

// ---------- sessions (HMAC-signed cookie, no server-side session table) ----------
async function signSession(env, userId) {
  const payload = b64url(enc.encode(JSON.stringify({
    uid: userId, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400,
  })));
  const key = await crypto.subtle.importKey("raw", enc.encode(env.SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return `${payload}.${b64url(sig)}`;
}
async function readSession(env, request) {
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  if (!match) return null;
  const [payload, sig] = match[1].split(".");
  if (!payload || !sig) return null;
  try {
    const key = await crypto.subtle.importKey("raw", enc.encode(env.SESSION_SECRET),
      { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("HMAC", key, b64urlDecode(sig), enc.encode(payload));
    if (!ok) return null;
    const data = JSON.parse(dec.decode(b64urlDecode(payload)));
    if (!data.uid || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data.uid;
  } catch { return null; }
}
function sessionCookie(request, value, maxAge) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

// ---------- validation ----------
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,30}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
async function readBody(request) {
  const text = await request.text();
  if (text.length > 200000) throw new Error("Request too large.");
  return text ? JSON.parse(text) : {};
}
function publicUser(u) {
  return {
    id: u.id, username: u.username, email: u.email,
    display_name: u.display_name, target_band: u.target_band,
    exam_date: u.exam_date, created_at: u.created_at,
  };
}
async function requireUser(env, request) {
  const uid = await readSession(env, request);
  if (!uid) return null;
  const user = await env.DB.prepare(
    "SELECT id, username, email, display_name, target_band, exam_date, created_at FROM users WHERE id = ?"
  ).bind(uid).first();
  return user || null;
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const route = (params.route || []).join("/");
  const method = request.method;
  const url = new URL(request.url);

  if (!env.DB) return json({ error: "Database binding DB is not configured." }, 500);
  if (!env.SESSION_SECRET) return json({ error: "SESSION_SECRET environment variable is not set." }, 500);

  try {
    // ---------------- auth ----------------
    if (route === "auth/register" && method === "POST") {
      const b = await readBody(request);
      const username = String(b.username || "").trim().toLowerCase();
      const email = String(b.email || "").trim().toLowerCase();
      const password = String(b.password || "");
      const displayName = String(b.display_name || "").trim().slice(0, 60) || username;
      if (!USERNAME_RE.test(username)) return bad("Username must be 3-30 characters: letters, numbers, dot, dash or underscore.");
      if (!EMAIL_RE.test(email) || email.length > 120) return bad("Please enter a valid email address.");
      if (password.length < 8 || password.length > 128) return bad("Password must be at least 8 characters.");
      const existing = await env.DB.prepare(
        "SELECT id FROM users WHERE username = ? OR email = ?").bind(username, email).first();
      if (existing) return json({ error: "That username or email is already registered. Try logging in." }, 409);
      const hash = await hashPassword(password);
      const res = await env.DB.prepare(
        "INSERT INTO users (username, email, display_name, password_hash) VALUES (?, ?, ?, ?)"
      ).bind(username, email, displayName, hash).run();
      const user = await env.DB.prepare(
        "SELECT id, username, email, display_name, target_band, exam_date, created_at FROM users WHERE id = ?"
      ).bind(res.meta.last_row_id).first();
      const token = await signSession(env, user.id);
      return json({ user: publicUser(user) }, 201,
        { "set-cookie": sessionCookie(request, token, SESSION_DAYS * 86400) });
    }

    if (route === "auth/login" && method === "POST") {
      const b = await readBody(request);
      const identifier = String(b.identifier || "").trim().toLowerCase();
      const password = String(b.password || "");
      if (!identifier || !password) return bad("Enter your username/email and password.");
      const user = await env.DB.prepare(
        "SELECT * FROM users WHERE username = ? OR email = ?").bind(identifier, identifier).first();
      // Always run a verification so unknown users take similar time.
      const ok = await verifyPassword(password,
        user ? user.password_hash : "pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
      if (!user || !ok) return json({ error: "Wrong username/email or password." }, 401);
      const token = await signSession(env, user.id);
      return json({ user: publicUser(user) }, 200,
        { "set-cookie": sessionCookie(request, token, SESSION_DAYS * 86400) });
    }

    if (route === "auth/logout" && method === "POST") {
      return json({ ok: true }, 200, { "set-cookie": sessionCookie(request, "", 0) });
    }

    if (route === "auth/change-password" && method === "POST") {
      const user = await requireUser(env, request);
      if (!user) return unauthorized();
      const b = await readBody(request);
      const current = String(b.current_password || "");
      const next = String(b.new_password || "");
      if (next.length < 8 || next.length > 128) return bad("New password must be at least 8 characters.");
      const row = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(user.id).first();
      if (!(await verifyPassword(current, row.password_hash)))
        return json({ error: "Current password is wrong." }, 401);
      await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
        .bind(await hashPassword(next), user.id).run();
      return json({ ok: true });
    }

    // ---------------- profile ----------------
    if (route === "me" && method === "GET") {
      const user = await requireUser(env, request);
      return json({ user: user ? publicUser(user) : null });
    }
    if (route === "profile" && method === "PUT") {
      const user = await requireUser(env, request);
      if (!user) return unauthorized();
      const b = await readBody(request);
      const displayName = String(b.display_name || "").trim().slice(0, 60);
      let targetBand = b.target_band === null || b.target_band === "" ? null : Number(b.target_band);
      if (targetBand !== null && !(targetBand >= 1 && targetBand <= 9)) return bad("Target band must be between 1 and 9.");
      const examDate = b.exam_date ? String(b.exam_date) : null;
      if (examDate && !DATE_RE.test(examDate)) return bad("Exam date must be YYYY-MM-DD.");
      if (!displayName) return bad("Display name cannot be empty.");
      await env.DB.prepare("UPDATE users SET display_name = ?, target_band = ?, exam_date = ? WHERE id = ?")
        .bind(displayName, targetBand, examDate, user.id).run();
      const updated = await requireUser(env, request);
      return json({ user: publicUser(updated) });
    }

    // ---------------- daily practice ----------------
    if (route === "daily" && method === "GET") {
      const user = await requireUser(env, request);
      if (!user) return unauthorized();
      const date = url.searchParams.get("date") || "";
      if (!DATE_RE.test(date)) return bad("date must be YYYY-MM-DD.");
      const row = await env.DB.prepare(
        "SELECT date, items, completed, word_ids FROM daily_practice WHERE user_id = ? AND date = ?"
      ).bind(user.id, date).first();
      if (!row) return json({ daily: null });
      return json({ daily: {
        date: row.date,
        items: JSON.parse(row.items),
        completed: JSON.parse(row.completed),
        word_ids: JSON.parse(row.word_ids),
      }});
    }
    if (route === "daily" && method === "POST") {
      const user = await requireUser(env, request);
      if (!user) return unauthorized();
      const b = await readBody(request);
      const date = String(b.date || "");
      if (!DATE_RE.test(date)) return bad("date must be YYYY-MM-DD.");
      const items = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
      const completed = Array.isArray(b.completed)
        ? b.completed.filter((x) => typeof x === "string").slice(0, 50) : [];
      const wordIds = Array.isArray(b.word_ids)
        ? b.word_ids.filter((x) => Number.isInteger(x) && x >= 0).slice(0, 100) : [];
      await env.DB.prepare(
        `INSERT INTO daily_practice (user_id, date, items, completed, word_ids, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, date) DO UPDATE SET
           items = excluded.items, completed = excluded.completed,
           word_ids = excluded.word_ids, updated_at = datetime('now')`
      ).bind(user.id, date, JSON.stringify(items), JSON.stringify(completed),
             JSON.stringify(wordIds)).run();
      return json({ ok: true });
    }

    // ---------------- exams ----------------
    if (route === "exams" && method === "POST") {
      const user = await requireUser(env, request);
      if (!user) return unauthorized();
      const b = await readBody(request);
      const type = String(b.exam_type || "");
      if (!["vocabulary", "grammar", "mixed"].includes(type)) return bad("Unknown exam type.");
      const total = Number(b.total), score = Number(b.score);
      if (!Number.isInteger(total) || total < 1 || total > 100) return bad("Invalid total.");
      if (!Number.isInteger(score) || score < 0 || score > total) return bad("Invalid score.");
      const answers = Array.isArray(b.answers) ? b.answers.slice(0, 100) : [];
      const duration = Math.max(0, Math.min(86400, Number(b.duration_sec) || 0));
      const res = await env.DB.prepare(
        "INSERT INTO exam_attempts (user_id, exam_type, score, total, answers, duration_sec) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(user.id, type, score, total, JSON.stringify(answers), duration).run();
      return json({ ok: true, id: res.meta.last_row_id }, 201);
    }
    if (route === "exams" && method === "GET") {
      const user = await requireUser(env, request);
      if (!user) return unauthorized();
      const { results } = await env.DB.prepare(
        `SELECT id, exam_type, score, total, answers, duration_sec, created_at
         FROM exam_attempts WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100`
      ).bind(user.id).all();
      return json({ exams: results.map((r) => ({ ...r, answers: JSON.parse(r.answers) })) });
    }

    // ---------------- word progress ----------------
    if (route === "words" && method === "GET") {
      const user = await requireUser(env, request);
      if (!user) return unauthorized();
      const { results } = await env.DB.prepare(
        "SELECT word, status FROM word_progress WHERE user_id = ?").bind(user.id).all();
      return json({ words: results });
    }
    if (route === "words" && method === "POST") {
      const user = await requireUser(env, request);
      if (!user) return unauthorized();
      const b = await readBody(request);
      const list = Array.isArray(b.words) ? b.words.slice(0, 200) : [b];
      const stmts = [];
      for (const entry of list) {
        const word = String(entry.word || "").trim().toLowerCase().slice(0, 80);
        const status = String(entry.status || "learned");
        if (!word) continue;
        if (status === "none") {
          stmts.push(env.DB.prepare("DELETE FROM word_progress WHERE user_id = ? AND word = ?")
            .bind(user.id, word));
        } else if (["learned", "known"].includes(status)) {
          stmts.push(env.DB.prepare(
            `INSERT INTO word_progress (user_id, word, status, updated_at)
             VALUES (?, ?, ?, datetime('now'))
             ON CONFLICT(user_id, word) DO UPDATE SET status = excluded.status, updated_at = datetime('now')`
          ).bind(user.id, word, status));
        }
      }
      if (stmts.length) await env.DB.batch(stmts);
      return json({ ok: true, updated: stmts.length });
    }

    // ---------------- progress dashboard ----------------
    if (route === "progress" && method === "GET") {
      const user = await requireUser(env, request);
      if (!user) return unauthorized();
      const examAgg = await env.DB.prepare(
        `SELECT COUNT(*) AS attempts,
                COALESCE(AVG(CAST(score AS REAL) / total), 0) AS avg_ratio,
                COALESCE(MAX(CAST(score AS REAL) / total), 0) AS best_ratio
         FROM exam_attempts WHERE user_id = ?`).bind(user.id).first();
      const wordsAgg = await env.DB.prepare(
        "SELECT COUNT(*) AS learned FROM word_progress WHERE user_id = ?").bind(user.id).first();
      const { results: dailyRows } = await env.DB.prepare(
        "SELECT date, items, completed FROM daily_practice WHERE user_id = ? ORDER BY date DESC LIMIT 400"
      ).bind(user.id).all();
      const days = dailyRows.map((r) => {
        let total = 0, done = 0;
        try { total = JSON.parse(r.items).length; done = JSON.parse(r.completed).length; } catch {}
        return { date: r.date, total, done };
      });
      const { results: recent } = await env.DB.prepare(
        `SELECT id, exam_type, score, total, duration_sec, created_at
         FROM exam_attempts WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 10`
      ).bind(user.id).all();
      return json({
        exams: examAgg, words_learned: wordsAgg.learned, days, recent_exams: recent,
      });
    }

    return json({ error: "Not found." }, 404);
  } catch (err) {
    return json({ error: "Server error: " + (err && err.message ? err.message : "unknown") }, 500);
  }
}
