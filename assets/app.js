"use strict";
/* IELTS Practice — single-page frontend. No build step, no framework. */

const app = document.getElementById("app");
const state = {
  user: null, vocab: null, grammarQs: null, learned: new Set(),
  exam: null, lastResult: null, timerId: null,
};

/* ---------- icons (inline SVG line icons) ---------- */
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="m9 16 2 2 4-4"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  pen: '<path d="M17 3a2.8 2.8 0 1 1 4 4L8 20l-5 1 1-5z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5M15 12H3"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  flame: '<path d="M12 22c4 0 7-2.9 7-6.8 0-3-2-5.2-3.5-7C14 6.5 13 4.8 13 2c-3 2-5 4.6-5 7.5 0 1 .2 1.9.6 2.7C7.7 11.4 7 10.2 7 8.5 5.8 10 5 11.8 5 13.7 5 18.4 8 22 12 22z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  award: '<circle cx="12" cy="9" r="6"/><path d="m8.5 14-2 7 5.5-3 5.5 3-2-7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  play: '<path d="M6 4.5v15l13-7.5z"/>',
};
const icon = (name) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ""}</svg>`;

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function toast(msg, isError = false) {
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " error" : "");
  el.textContent = msg;
  document.getElementById("toastWrap").appendChild(el);
  setTimeout(() => el.remove(), 4200);
}
async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...options,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
function todayStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seedStr) {
  let a = hashSeed(seedStr);
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(arr, rand = Math.random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function sampleIndexes(n, count, rand) {
  const picked = new Set();
  while (picked.size < Math.min(count, n)) picked.add(Math.floor(rand() * n));
  return [...picked];
}
async function loadVocab() {
  if (!state.vocab) {
    const res = await fetch("data/vocab.json");
    if (!res.ok) throw new Error("Could not load vocabulary data.");
    state.vocab = await res.json(); // [word, meaning_bn, example_en, example_bn]
  }
  return state.vocab;
}
async function loadGrammarQs() {
  if (!state.grammarQs) {
    const res = await fetch("data/grammar-questions.json");
    if (!res.ok) throw new Error("Could not load grammar questions.");
    state.grammarQs = await res.json();
  }
  return state.grammarQs;
}
async function refreshLearned() {
  state.learned = new Set();
  if (!state.user) return;
  try {
    const { words } = await api("/api/words");
    state.learned = new Set(words.map((w) => w.word));
  } catch { /* non-fatal */ }
}
function requireLogin(nextRoute) {
  if (state.user) return true;
  sessionStorage.setItem("afterLogin", nextRoute);
  location.hash = "#/login";
  toast("Please log in first — your practice and results are saved to your profile.");
  return false;
}
function streakFromDays(days) {
  const active = new Set(days.filter((d) => d.done > 0).map((d) => d.date));
  let offset = active.has(todayStr()) ? 0 : -1;
  let streak = 0;
  while (active.has(todayStr(offset))) { streak++; offset--; }
  return streak;
}
const pct = (score, total) => (total ? Math.round((score / total) * 100) : 0);

/* ---------- chrome (nav / sidebar / theme) ---------- */
const NAV = [
  ["#/home", "home", "Home"],
  ["#/daily", "calendar", "Daily Practice"],
  ["#/vocabulary", "book", "Vocabulary"],
  ["#/lessons", "layers", "Lessons"],
  ["#/exams", "pen", "Exams"],
  ["#/results", "chart", "Results & Progress"],
  ["#/profile", "user", "My Profile"],
];
function renderChrome() {
  const route = location.hash || "#/home";
  document.getElementById("mainNav").innerHTML = NAV.map(([href, ic, label]) =>
    `<a href="${href}" class="${route.startsWith(href) ? "active" : ""}">${icon(ic)}${label}</a>`).join("");
  const foot = document.getElementById("sidebarFoot");
  if (state.user) {
    foot.innerHTML = `<div class="who">${esc(state.user.display_name)}</div>
      <div style="color:#a5b4fc">@${esc(state.user.username)}</div>
      <button class="btn-ghost-light" id="logoutBtn">Log out</button>`;
    document.getElementById("logoutBtn").onclick = async () => {
      await api("/api/auth/logout", { method: "POST" }).catch(() => {});
      state.user = null; state.learned = new Set();
      renderChrome(); location.hash = "#/home"; routeView();
      toast("Logged out. See you tomorrow.");
    };
    document.getElementById("topbarUser").innerHTML =
      `<span class="avatar" title="${esc(state.user.display_name)}">${esc((state.user.display_name || "?")[0].toUpperCase())}</span>`;
  } else {
    foot.innerHTML = `<a href="#/login" style="color:#fff;font-weight:700">Log in</a>
      <span style="color:#a5b4fc"> or </span>
      <a href="#/register" style="color:#5eead4;font-weight:700">Create account</a>`;
    document.getElementById("topbarUser").innerHTML =
      `<a class="btn btn-sm" href="#/login">${icon("login")} Log in</a>`;
  }
}
function setTitle(t) { document.getElementById("topbarTitle").textContent = t; }
function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
  document.getElementById("scrim").classList.remove("show");
}
document.getElementById("menuBtn").onclick = () => {
  document.getElementById("sidebar").classList.add("open");
  document.getElementById("scrim").classList.add("show");
};
document.getElementById("scrim").onclick = closeSidebar;
document.getElementById("themeBtn").onclick = () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("theme", next);
};
if (localStorage.getItem("theme") === "dark") document.documentElement.dataset.theme = "dark";

/* ---------- home / dashboard ---------- */
async function viewHome() {
  setTitle("Home");
  let dash = "";
  if (state.user) {
    try {
      const p = await api("/api/progress");
      const streak = streakFromDays(p.days);
      const learnedPct = Math.min(100, Math.round((p.words_learned / 9071) * 100));
      dash = `
      <h2>Welcome back, ${esc(state.user.display_name)}</h2>
      <div class="grid grid-4">
        <div class="card"><div class="stat-num">${streak}</div><div class="stat-label">day practice streak</div></div>
        <div class="card"><div class="stat-num">${p.words_learned.toLocaleString()}</div><div class="stat-label">words learned of 9,071</div>
          <div class="progress" style="margin-top:10px"><div style="width:${learnedPct}%"></div></div></div>
        <div class="card"><div class="stat-num">${p.exams.attempts}</div><div class="stat-label">exams taken</div></div>
        <div class="card"><div class="stat-num">${Math.round(p.exams.avg_ratio * 100)}%</div><div class="stat-label">average exam score</div></div>
      </div>
      <p style="margin-top:16px"><a class="btn btn-teal" href="#/daily">${icon("calendar")} Today's practice list</a>
      <a class="btn btn-secondary" href="#/results">${icon("chart")} My progress</a></p>`;
    } catch (e) { dash = `<p class="muted">${esc(e.message)}</p>`; }
  }
  app.innerHTML = `
    <section class="hero">
      <h1>Cross the sea, one day at a time.</h1>
      <p>English is the sea, your goal is the far shore, IELTS is the boat.
      Practise a little every day: 9,071 words with Bangla meanings, full grammar,
      pronunciation and sentence-structure lessons, timed exams, and a profile that
      tracks everything you do.</p>
      <div class="row">
        ${state.user
          ? `<a class="btn btn-white" href="#/daily">${icon("play")} Start today's practice</a>
             <a class="btn btn-outline" href="#/exams">Take an exam</a>`
          : `<a class="btn btn-white" href="#/register">${icon("play")} Create free account</a>
             <a class="btn btn-outline" href="#/vocabulary">Browse vocabulary</a>`}
      </div>
    </section>
    ${dash}
    <h2>Everything in one place</h2>
    <div class="grid grid-3">
      <div class="card"><div class="feature-icon fi-indigo">${icon("calendar")}</div>
        <h3>Daily practice list</h3><p class="muted">A fresh list every day — 15 words, one grammar topic, a quiz and writing practice. Tick tasks off; your streak grows.</p>
        <a href="#/daily">Open today's list</a></div>
      <div class="card"><div class="feature-icon fi-teal">${icon("book")}</div>
        <h3>Vocabulary — 9,071 words</h3><p class="muted">Search and browse A–Z. Every word has a Bangla meaning and an example sentence in English and Bangla.</p>
        <a href="#/vocabulary">Browse words</a></div>
      <div class="card"><div class="feature-icon fi-amber">${icon("layers")}</div>
        <h3>Lessons</h3><p class="muted">Complete Grammar, Pronunciation and Sentence Structure books, written in Bangla for Bangladeshi students.</p>
        <a href="#/lessons">Read lessons</a></div>
      <div class="card"><div class="feature-icon fi-rose">${icon("pen")}</div>
        <h3>In-site exams</h3><p class="muted">Timed vocabulary and grammar MCQ exams with instant results and a full answer review.</p>
        <a href="#/exams">Take an exam</a></div>
      <div class="card"><div class="feature-icon fi-blue">${icon("chart")}</div>
        <h3>Results &amp; progress</h3><p class="muted">Every score saved to your profile. Watch your average rise, your streak grow and your word count climb.</p>
        <a href="#/results">See progress</a></div>
      <div class="card"><div class="feature-icon fi-green">${icon("user")}</div>
        <h3>Your profile</h3><p class="muted">Set your target band and exam date, and keep all your practice in one account on any device.</p>
        <a href="#/profile">My profile</a></div>
    </div>`;
}

/* ---------- auth views ---------- */
function authForm(mode) {
  const isReg = mode === "register";
  setTitle(isReg ? "Create account" : "Log in");
  app.innerHTML = `
  <div class="card form-card">
    <h1 style="font-size:1.5rem">${isReg ? "Create your account" : "Welcome back"}</h1>
    <p class="muted">${isReg
      ? "Your daily lists, exam results and progress will be saved to this profile."
      : "Log in to continue your daily practice."}</p>
    <div id="authError"></div>
    <form id="authForm">
      ${isReg ? `<div class="field"><label for="display_name">Your name</label>
        <input id="display_name" autocomplete="name" maxlength="60" placeholder="e.g. Rahim Uddin"></div>
      <div class="field"><label for="username">Username</label>
        <input id="username" autocomplete="username" required pattern="[A-Za-z0-9_.-]{3,30}"
          title="3-30 characters: letters, numbers, dot, dash, underscore" placeholder="e.g. rahim2027"></div>
      <div class="field"><label for="email">Email</label>
        <input id="email" type="email" autocomplete="email" required placeholder="you@example.com"></div>`
      : `<div class="field"><label for="identifier">Username or email</label>
        <input id="identifier" autocomplete="username" required></div>`}
      <div class="field"><label for="password">Password</label>
        <input id="password" type="password" autocomplete="${isReg ? "new-password" : "current-password"}"
          required minlength="8" placeholder="At least 8 characters"></div>
      <button class="btn" style="width:100%;justify-content:center" type="submit">
        ${isReg ? "Create account" : "Log in"}</button>
    </form>
    <p class="muted" style="text-align:center;margin-top:16px">
      ${isReg ? `Already have an account? <a href="#/login">Log in</a>`
              : `New here? <a href="#/register">Create an account</a>`}</p>
  </div>`;
  document.getElementById("authForm").onsubmit = async (e) => {
    e.preventDefault();
    const errBox = document.getElementById("authError");
    errBox.innerHTML = "";
    const val = (id) => document.getElementById(id).value.trim();
    try {
      const data = isReg
        ? await api("/api/auth/register", { method: "POST", body: {
            display_name: val("display_name"), username: val("username"),
            email: val("email"), password: document.getElementById("password").value } })
        : await api("/api/auth/login", { method: "POST", body: {
            identifier: val("identifier"), password: document.getElementById("password").value } });
      state.user = data.user;
      await refreshLearned();
      renderChrome();
      toast(isReg ? "Account created. Welcome aboard." : `Welcome back, ${state.user.display_name}.`);
      const next = sessionStorage.getItem("afterLogin") || "#/daily";
      sessionStorage.removeItem("afterLogin");
      location.hash = next;
      routeView();
    } catch (err) {
      errBox.innerHTML = `<div class="form-error">${esc(err.message)}</div>`;
    }
  };
}

/* ---------- daily practice ---------- */
const GRAMMAR_TOPICS = [
  ["All 12 tenses", "grammar"], ["Passive voice", "grammar"], ["Conditionals", "grammar"],
  ["Relative clauses", "grammar"], ["Articles (a / an / the)", "grammar"],
  ["Prepositions", "grammar"], ["Subject-verb agreement", "grammar"],
  ["Modal verbs", "grammar"], ["Comparatives and superlatives", "grammar"],
  ["Reported speech", "grammar"], ["Gerund and infinitive", "grammar"],
  ["Sentence structure: S-V-O-C-A", "sentence"], ["Complex sentences", "sentence"],
  ["Compound sentences", "sentence"], ["Pronunciation: word stress", "pronunciation"],
  ["Pronunciation: sentence stress and linking", "pronunciation"],
];
async function viewDaily() {
  setTitle("Daily Practice");
  if (!requireLogin("#/daily")) return;
  app.innerHTML = `<div class="loading"><span class="spinner"></span> Preparing today's list…</div>`;
  const vocab = await loadVocab();
  const date = todayStr();
  let daily = null;
  try { daily = (await api(`/api/daily?date=${date}`)).daily; } catch (e) { toast(e.message, true); }
  if (!daily) {
    const rand = rng(`daily:${state.user.id}:${date}`);
    const wordIds = sampleIndexes(vocab.length, 15, rand);
    const dayNum = Math.floor(Date.parse(date) / 86400000);
    const [topic, lesson] = GRAMMAR_TOPICS[((dayNum % GRAMMAR_TOPICS.length) + GRAMMAR_TOPICS.length) % GRAMMAR_TOPICS.length];
    daily = {
      date, word_ids: wordIds, completed: [],
      items: [
        { id: "words", title: "Learn today's 15 words",
          desc: "Read each word, its Bangla meaning and the example sentence. Say each word out loud." },
        { id: "grammar", title: `Grammar topic: ${topic}`,
          desc: `Read this topic in the ${lesson === "grammar" ? "Grammar" : lesson === "sentence" ? "Sentence Structure" : "Pronunciation"} lesson.`,
          link: `#/lessons/${lesson}`, linkText: "Open lesson" },
        { id: "quiz", title: "Take a 10-question vocabulary quiz",
          desc: "Test yourself under time. Your score is saved to your profile.",
          link: "#/exams", linkText: "Go to exams" },
        { id: "writing", title: "Write 5 sentences",
          desc: "Write 5 sentences of your own using 5 of today's words. Writing fixes words in memory." },
        { id: "review", title: "Review yesterday's words",
          desc: "Look at yesterday's 15 words again. If you remember 12 or more, the system is working." },
      ],
    };
    await api("/api/daily", { method: "POST", body: daily }).catch((e) => toast(e.message, true));
  }
  const doneSet = new Set(daily.completed);
  const wordChips = daily.word_ids.map((i) => vocab[i]).filter(Boolean);
  const render = () => {
    const done = daily.items.filter((it) => doneSet.has(it.id)).length;
    const percent = Math.round((done / daily.items.length) * 100);
    app.innerHTML = `
      <h1>Today's practice</h1>
      <p class="muted">${new Date(date + "T00:00:00").toLocaleDateString(undefined,
        { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        · ${done} of ${daily.items.length} tasks done</p>
      <div class="progress" style="margin-bottom:18px"><div style="width:${percent}%"></div></div>
      ${percent === 100 ? `<div class="form-ok">All done for today. The boat moved. Come back tomorrow for a new list.</div>` : ""}
      <div class="grid" style="gap:12px">
        ${daily.items.map((it) => `
          <div class="task ${doneSet.has(it.id) ? "done" : ""}">
            <input type="checkbox" data-task="${esc(it.id)}" ${doneSet.has(it.id) ? "checked" : ""}
              aria-label="Mark done: ${esc(it.title)}">
            <div style="flex:1">
              <div class="task-title">${esc(it.title)}</div>
              <div class="task-desc">${esc(it.desc)}</div>
              ${it.id === "words" ? `<div class="chips">${wordChips.map((w) =>
                `<span class="chip" title="${esc(w[1])}">${esc(w[0])}</span>`).join("")}</div>
                <div style="margin-top:12px" class="grid grid-2">
                  ${wordChips.map((w) => `<div class="word-card" style="padding:12px 14px">
                    <div class="w" style="font-weight:800">${esc(w[0])}</div>
                    <div class="word-meaning">${esc(w[1])}</div>
                    <p class="word-ex">${esc(w[2])}</p><p class="word-exbn">${esc(w[3])}</p></div>`).join("")}
                </div>` : ""}
              ${it.link ? `<p style="margin:8px 0 0"><a href="${esc(it.link)}">${esc(it.linkText || "Open")}</a></p>` : ""}
            </div>
          </div>`).join("")}
      </div>`;
    app.querySelectorAll("[data-task]").forEach((box) => {
      box.onchange = async () => {
        if (box.checked) doneSet.add(box.dataset.task); else doneSet.delete(box.dataset.task);
        daily.completed = [...doneSet];
        render();
        try {
          await api("/api/daily", { method: "POST", body: daily });
          if (box.dataset.task === "words" && box.checked) {
            await api("/api/words", { method: "POST", body: {
              words: wordChips.map((w) => ({ word: w[0], status: "learned" })) } });
            wordChips.forEach((w) => state.learned.add(w[0].toLowerCase()));
            toast("15 words added to your learned list.");
          }
        } catch (e) { toast(e.message, true); }
      };
    });
  };
  render();
}

/* ---------- vocabulary ---------- */
async function viewVocabulary() {
  setTitle("Vocabulary");
  app.innerHTML = `<div class="loading"><span class="spinner"></span> Loading 9,071 words…</div>`;
  const vocab = await loadVocab();
  let query = "", letter = "", page = 0;
  const PER_PAGE = 24;
  const filtered = () => vocab.filter((w) => {
    if (letter && !w[0].toLowerCase().startsWith(letter)) return false;
    if (query && !(w[0].toLowerCase().includes(query) || w[1].includes(query))) return false;
    return true;
  });
  const render = () => {
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    page = Math.min(page, pages - 1);
    const slice = list.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE);
    app.innerHTML = `
      <h1>Vocabulary</h1>
      <p class="muted">${vocab.length.toLocaleString()} words with Bangla meanings and examples.
        ${state.user ? `You have learned <strong>${state.learned.size.toLocaleString()}</strong> so far.` :
        `<a href="#/login">Log in</a> to mark words as learned and track your progress.`}</p>
      <div class="toolbar">
        <input type="search" id="vocabSearch" placeholder="Search a word or a Bangla meaning…"
          value="${esc(query)}" aria-label="Search vocabulary">
        <span class="badge badge-indigo">${list.length.toLocaleString()} words</span>
      </div>
      <div class="letters">
        <button data-letter="" class="${letter === "" ? "active" : ""}" style="width:auto;padding:0 12px">All</button>
        ${"abcdefghijklmnopqrstuvwxyz".split("").map((l) =>
          `<button data-letter="${l}" class="${letter === l ? "active" : ""}">${l.toUpperCase()}</button>`).join("")}
      </div>
      <div class="grid grid-2">
        ${slice.map((w) => {
          const learned = state.learned.has(w[0].toLowerCase());
          return `<div class="word-card">
            <div class="word-head"><span class="w">${esc(w[0])}</span>
              ${learned ? `<span class="badge badge-green">Learned</span>` : ""}
              <span class="spacer"></span>
              ${state.user ? `<button class="btn ${learned ? "btn-secondary" : "btn-teal"} btn-sm"
                data-learn="${esc(w[0])}">${learned ? "Unmark" : "I learned this"}</button>` : ""}
            </div>
            <div class="word-meaning">${esc(w[1])}</div>
            <p class="word-ex">${esc(w[2])}</p>
            <p class="word-exbn">${esc(w[3])}</p>
          </div>`;
        }).join("") || `<p class="muted">No words match. Try another search.</p>`}
      </div>
      <div class="pager">
        <button class="btn btn-secondary btn-sm" id="prevPage" ${page === 0 ? "disabled" : ""}>Previous</button>
        <span class="muted">Page ${page + 1} of ${pages}</span>
        <button class="btn btn-secondary btn-sm" id="nextPage" ${page >= pages - 1 ? "disabled" : ""}>Next</button>
      </div>`;
    const search = document.getElementById("vocabSearch");
    search.oninput = () => { query = search.value.trim().toLowerCase(); page = 0; render();
      const s2 = document.getElementById("vocabSearch"); s2.focus();
      s2.setSelectionRange(s2.value.length, s2.value.length); };
    app.querySelectorAll("[data-letter]").forEach((b) => b.onclick = () => {
      letter = b.dataset.letter; page = 0; render(); });
    const prev = document.getElementById("prevPage"), next = document.getElementById("nextPage");
    if (prev) prev.onclick = () => { page--; render(); window.scrollTo(0, 0); };
    if (next) next.onclick = () => { page++; render(); window.scrollTo(0, 0); };
    app.querySelectorAll("[data-learn]").forEach((b) => b.onclick = async () => {
      const word = b.dataset.learn, key = word.toLowerCase();
      const nowLearned = !state.learned.has(key);
      try {
        await api("/api/words", { method: "POST",
          body: { word, status: nowLearned ? "learned" : "none" } });
        if (nowLearned) state.learned.add(key); else state.learned.delete(key);
        render();
      } catch (e) { toast(e.message, true); }
    });
  };
  render();
}

/* ---------- lessons ---------- */
const LESSONS = {
  grammar: ["Grammar", "All grammar for Band 7.5–9: tenses, passive, conditionals, relative clauses, articles, prepositions and more — explained in Bangla."],
  pronunciation: ["Pronunciation", "Sounds, word stress, sentence stress and linking — how to be understood clearly in Speaking and to catch words in Listening."],
  sentence: ["Sentence Structure", "Simple, compound and complex sentences: build long, correct, natural sentences for Writing and Speaking."],
};
function viewLessons() {
  setTitle("Lessons");
  app.innerHTML = `<h1>Lessons</h1>
    <p class="muted">Three complete books, written in Bangla for Bangladeshi IELTS students. Read one topic a day from your daily list.</p>
    <div class="grid grid-3">
      ${Object.entries(LESSONS).map(([key, [title, desc]], i) => `
        <div class="card"><div class="feature-icon ${["fi-violet fi-indigo", "fi-teal", "fi-amber"][i]}">${icon("layers")}</div>
          <h3>${title}</h3><p class="muted">${desc}</p>
          <a class="btn btn-sm" href="#/lessons/${key}">Read ${title}</a></div>`).join("")}
    </div>`;
}
async function viewLesson(key) {
  const meta = LESSONS[key];
  if (!meta) { location.hash = "#/lessons"; return; }
  setTitle(meta[0]);
  app.innerHTML = `<div class="loading"><span class="spinner"></span> Loading ${meta[0]}…</div>`;
  let html;
  try {
    const res = await fetch(`lessons/${key}.html`);
    if (!res.ok) throw new Error("Lesson file not found.");
    html = await res.text();
  } catch (e) { app.innerHTML = `<div class="form-error">${esc(e.message)}</div>`; return; }
  app.innerHTML = `
    <p><a href="#/lessons">← All lessons</a></p>
    <div class="lesson-layout">
      <nav class="toc" id="lessonToc" aria-label="Chapters"><strong>Chapters</strong></nav>
      <article class="lesson-body" id="lessonBody"></article>
    </div>`;
  // Lesson files are this site's own trusted content (no scripts inside).
  const body = document.getElementById("lessonBody");
  body.innerHTML = html;
  const toc = document.getElementById("lessonToc");
  body.querySelectorAll("h1.chapter").forEach((h, i) => {
    h.id = `chapter-${i}`;
    const a = document.createElement("a");
    a.href = "javascript:void(0)";
    a.textContent = h.textContent;
    a.onclick = () => h.scrollIntoView({ behavior: "smooth" });
    toc.appendChild(a);
  });
}

/* ---------- exams ---------- */
function viewExams() {
  setTitle("Exams");
  if (!requireLogin("#/exams")) return;
  app.innerHTML = `
    <h1>Exams</h1>
    <p class="muted">Timed multiple-choice exams. You get your result and a full answer
    review instantly, and every attempt is saved to your profile.</p>
    <div class="grid grid-3">
      <div class="card"><div class="feature-icon fi-teal">${icon("book")}</div>
        <h3>Vocabulary exam</h3>
        <p class="muted">Random words from the 9,071-word list. Choose the correct Bangla meaning — or the correct English word.</p>
        <div class="field"><label>Questions</label>
          <select id="vocabCount"><option>10</option><option selected>20</option><option>30</option><option>50</option></select></div>
        <div class="field"><label>Direction</label>
          <select id="vocabDir">
            <option value="en-bn">English word → Bangla meaning</option>
            <option value="bn-en">Bangla meaning → English word</option>
          </select></div>
        <button class="btn btn-teal" id="startVocab">${icon("play")} Start vocabulary exam</button></div>
      <div class="card"><div class="feature-icon fi-indigo">${icon("pen")}</div>
        <h3>Grammar exam</h3>
        <p class="muted">Tenses, passive voice, conditionals, articles, prepositions and more, with an explanation for every answer.</p>
        <div class="field"><label>Questions</label>
          <select id="grammarCount"><option>10</option><option selected>20</option><option>30</option></select></div>
        <button class="btn" id="startGrammar">${icon("play")} Start grammar exam</button></div>
      <div class="card"><div class="feature-icon fi-rose">${icon("target")}</div>
        <h3>Mixed exam</h3>
        <p class="muted">Half vocabulary, half grammar — the closest thing to a real test of your daily work.</p>
        <div class="field"><label>Questions</label>
          <select id="mixedCount"><option>20</option><option selected>30</option><option>40</option></select></div>
        <button class="btn btn-rose" id="startMixed">${icon("play")} Start mixed exam</button></div>
    </div>
    <p class="muted small" style="margin-top:14px">Time limit: 30 seconds per question. The exam submits itself when time runs out.</p>`;
  document.getElementById("startVocab").onclick = () =>
    startExam("vocabulary", +document.getElementById("vocabCount").value,
      document.getElementById("vocabDir").value);
  document.getElementById("startGrammar").onclick = () =>
    startExam("grammar", +document.getElementById("grammarCount").value);
  document.getElementById("startMixed").onclick = () =>
    startExam("mixed", +document.getElementById("mixedCount").value);
}

async function buildQuestions(type, count, direction) {
  const questions = [];
  const vocabCount = type === "vocabulary" ? count : type === "mixed" ? Math.ceil(count / 2) : 0;
  const grammarCount = type === "grammar" ? count : type === "mixed" ? count - vocabCount : 0;
  if (vocabCount) {
    const vocab = await loadVocab();
    const chosen = sampleIndexes(vocab.length, vocabCount, Math.random);
    for (const idx of chosen) {
      const w = vocab[idx];
      const distractors = [];
      const seen = new Set([direction === "bn-en" ? w[0].toLowerCase() : w[1]]);
      while (distractors.length < 3) {
        const cand = vocab[Math.floor(Math.random() * vocab.length)];
        const val = direction === "bn-en" ? cand[0] : cand[1];
        if (!seen.has(val.toLowerCase())) { seen.add(val.toLowerCase()); distractors.push(val); }
      }
      const correct = direction === "bn-en" ? w[0] : w[1];
      const options = shuffle([correct, ...distractors]);
      questions.push({
        topic: "Vocabulary",
        question: direction === "bn-en"
          ? `Which English word means “${w[1]}”?`
          : `What is the Bangla meaning of “${w[0]}”?`,
        options, answer: options.indexOf(correct),
        explanation: `${w[0]} — ${w[1]}. ${w[2]} (${w[3]})`,
      });
    }
  }
  if (grammarCount) {
    const bank = await loadGrammarQs();
    for (const q of shuffle(bank).slice(0, grammarCount)) {
      // Shuffle options so the correct answer is not always in the same place.
      const order = shuffle(q.options.map((_, i) => i));
      questions.push({
        topic: q.topic, question: q.question,
        options: order.map((i) => q.options[i]),
        answer: order.indexOf(q.answer),
        explanation: q.explanation,
      });
    }
  }
  return shuffle(questions);
}

async function startExam(type, count, direction = "en-bn") {
  app.innerHTML = `<div class="loading"><span class="spinner"></span> Preparing your exam…</div>`;
  let questions;
  try { questions = await buildQuestions(type, count, direction); }
  catch (e) { toast(e.message, true); viewExams(); return; }
  state.exam = {
    type, questions, selected: new Array(questions.length).fill(null),
    startedAt: Date.now(), secondsLeft: questions.length * 30,
  };
  setTitle("Exam in progress");
  const render = () => {
    const ex = state.exam;
    const answered = ex.selected.filter((s) => s !== null).length;
    const mm = String(Math.floor(ex.secondsLeft / 60)).padStart(2, "0");
    const ss = String(ex.secondsLeft % 60).padStart(2, "0");
    app.innerHTML = `
      <div class="exam-head">
        <h1 style="margin:0">${type[0].toUpperCase() + type.slice(1)} exam</h1>
        <span class="badge badge-indigo">${answered} / ${ex.questions.length} answered</span>
        <span style="flex:1"></span>
        <span class="timer ${ex.secondsLeft <= 30 ? "low" : ""}" id="examTimer">${mm}:${ss}</span>
      </div>
      <div class="progress" style="margin:14px 0 20px">
        <div style="width:${Math.round((answered / ex.questions.length) * 100)}%"></div></div>
      ${ex.questions.map((q, qi) => `
        <div class="q-card">
          <p class="q-text">${qi + 1}. ${esc(q.question)}
            <span class="badge badge-amber" style="margin-left:6px">${esc(q.topic)}</span></p>
          ${q.options.map((opt, oi) => `
            <button class="opt ${ex.selected[qi] === oi ? "selected" : ""}"
              data-q="${qi}" data-o="${oi}">
              <span class="letter">${"ABCD"[oi]}</span> ${esc(opt)}</button>`).join("")}
        </div>`).join("")}
      <p style="text-align:center;margin:24px 0">
        <button class="btn btn-teal" id="submitExam" style="font-size:1.05rem;padding:14px 34px">
          ${icon("check")} Submit exam</button></p>`;
    app.querySelectorAll(".opt").forEach((b) => b.onclick = () => {
      ex.selected[+b.dataset.q] = +b.dataset.o;
      render();
    });
    document.getElementById("submitExam").onclick = () => finishExam(false);
  };
  render();
  clearInterval(state.timerId);
  state.timerId = setInterval(() => {
    if (!state.exam) { clearInterval(state.timerId); return; }
    state.exam.secondsLeft--;
    const t = document.getElementById("examTimer");
    if (t) {
      const s = Math.max(0, state.exam.secondsLeft);
      t.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
      t.classList.toggle("low", s <= 30);
    }
    if (state.exam.secondsLeft <= 0) finishExam(true);
  }, 1000);
}

async function finishExam(timedOut) {
  const ex = state.exam;
  if (!ex) return;
  clearInterval(state.timerId);
  state.exam = null;
  const score = ex.questions.reduce((n, q, i) => n + (ex.selected[i] === q.answer ? 1 : 0), 0);
  const duration = Math.round((Date.now() - ex.startedAt) / 1000);
  const answers = ex.questions.map((q, i) => ({
    question: q.question, topic: q.topic, options: q.options,
    selected: ex.selected[i], answer: q.answer, explanation: q.explanation,
  }));
  state.lastResult = { type: ex.type, score, total: ex.questions.length, answers, duration, timedOut };
  try {
    await api("/api/exams", { method: "POST", body: {
      exam_type: ex.type, score, total: ex.questions.length, answers, duration_sec: duration } });
  } catch (e) { toast("Result could not be saved: " + e.message, true); }
  location.hash = "#/exam-result";
  routeView();
}

function reviewHtml(answers) {
  const rightCount = answers.filter((a) => a.selected === a.answer).length;
  const wrongCount = answers.length - rightCount;
  const summary = `<div class="review-summary">
      <span class="sum right">${rightCount} correct</span>
      <span class="sum missed">${wrongCount} wrong</span>
    </div>`;
  return summary + answers.map((a, i) => {
    const right = a.selected === a.answer;
    return `<div class="q-card ${right ? "is-correct" : "is-wrong"}">
      <p class="q-text">${i + 1}. ${esc(a.question)}
        <span class="badge ${right ? "badge-green" : "badge-rose"}">${right ? "Correct" : "Wrong"}</span>
        ${a.topic ? `<span class="badge badge-amber">${esc(a.topic)}</span>` : ""}</p>
      ${a.options.map((opt, oi) => `
        <div class="opt ${oi === a.answer ? "correct" : oi === a.selected ? "wrong" : ""}" style="cursor:default">
          <span class="letter">${"ABCD"[oi]}</span> ${esc(opt)}
          ${oi === a.answer ? `<span class="mark">Correct answer</span>`
            : oi === a.selected ? `<span class="mark">Your answer — wrong</span>` : ""}
        </div>`).join("")}
      ${a.selected === null || a.selected === undefined
        ? `<p class="no-answer">You did not answer this question.</p>` : ""}
      ${a.explanation ? `<p class="muted" style="margin:6px 0 0">${esc(a.explanation)}</p>` : ""}
    </div>`;
  }).join("");
}

function viewExamResult() {
  setTitle("Exam result");
  const r = state.lastResult;
  if (!r) { location.hash = "#/exams"; return; }
  const percent = pct(r.score, r.total);
  const verdict = percent >= 90 ? "Excellent — Band 8 territory. Keep going."
    : percent >= 75 ? "Very good. Review the few you missed."
    : percent >= 50 ? "Good progress. The review below is where the learning is."
    : "Every expert started here. Read the review, then try again tomorrow.";
  app.innerHTML = `
    <h1 style="text-align:center">${r.type[0].toUpperCase() + r.type.slice(1)} exam result</h1>
    ${r.timedOut ? `<p style="text-align:center" class="muted">Time ran out, so the exam submitted itself.</p>` : ""}
    <div class="score-ring" style="--pct:${percent}"><div>
      <div><div class="big">${r.score}/${r.total}</div><div class="muted">${percent}%</div></div>
    </div></div>
    <p style="text-align:center;font-weight:700;margin:16px 0">${verdict}</p>
    <p style="text-align:center">
      <a class="btn" href="#/exams">${icon("play")} Another exam</a>
      <a class="btn btn-secondary" href="#/results">${icon("chart")} My results</a>
      <a class="btn btn-secondary" href="#/daily">${icon("calendar")} Daily practice</a></p>
    <h2>Answer review</h2>
    ${reviewHtml(r.answers)}`;
}

/* ---------- results & progress ---------- */
async function viewResults() {
  setTitle("Results & Progress");
  if (!requireLogin("#/results")) return;
  app.innerHTML = `<div class="loading"><span class="spinner"></span> Loading your progress…</div>`;
  let p, exams;
  try {
    p = await api("/api/progress");
    exams = (await api("/api/exams")).exams;
  } catch (e) { app.innerHTML = `<div class="form-error">${esc(e.message)}</div>`; return; }
  const streak = streakFromDays(p.days);
  const practiceDays = p.days.filter((d) => d.done > 0).length;
  const learnedPct = Math.min(100, Math.round((p.words_learned / 9071) * 100));
  const chartData = [...exams].slice(0, 14).reverse();
  app.innerHTML = `
    <h1>Results &amp; progress</h1>
    <div class="grid grid-4">
      <div class="card"><div class="stat-num">${streak}</div><div class="stat-label">day streak</div></div>
      <div class="card"><div class="stat-num">${practiceDays}</div><div class="stat-label">practice days total</div></div>
      <div class="card"><div class="stat-num">${p.words_learned.toLocaleString()}</div>
        <div class="stat-label">words learned of 9,071 (${learnedPct}%)</div>
        <div class="progress" style="margin-top:10px"><div style="width:${learnedPct}%"></div></div></div>
      <div class="card"><div class="stat-num">${Math.round(p.exams.avg_ratio * 100)}%</div>
        <div class="stat-label">average score · best ${Math.round(p.exams.best_ratio * 100)}% · ${p.exams.attempts} exams</div></div>
    </div>
    ${chartData.length ? `<h2>Recent exam scores</h2>
      <div class="card"><div class="chart">
        ${chartData.map((e) => `<div class="bar" style="height:${Math.max(4, pct(e.score, e.total))}%"
          title="${esc(e.exam_type)}: ${e.score}/${e.total}"><span>${pct(e.score, e.total)}%</span></div>`).join("")}
      </div><p class="muted small" style="text-align:center">Oldest → newest (last ${chartData.length} exams)</p></div>` : ""}
    <h2>Exam history</h2>
    ${exams.length ? `<div style="overflow-x:auto"><table class="data">
      <thead><tr><th>Date</th><th>Exam</th><th>Score</th><th>Result</th><th>Time</th><th></th></tr></thead>
      <tbody>${exams.map((e, i) => `<tr>
        <td>${esc(new Date(e.created_at.replace(" ", "T") + "Z").toLocaleString())}</td>
        <td style="text-transform:capitalize">${esc(e.exam_type)}</td>
        <td><strong>${e.score}/${e.total}</strong></td>
        <td><span class="badge ${pct(e.score, e.total) >= 75 ? "badge-green" : pct(e.score, e.total) >= 50 ? "badge-amber" : "badge-rose"}">${pct(e.score, e.total)}%</span></td>
        <td>${Math.floor(e.duration_sec / 60)}m ${e.duration_sec % 60}s</td>
        <td><button class="btn btn-secondary btn-sm" data-review="${i}">Review</button></td>
      </tr>`).join("")}</tbody></table></div>
      <div id="reviewBox"></div>`
    : `<div class="card"><p class="muted">No exams yet. Your first result will appear here.</p>
       <a class="btn" href="#/exams">${icon("play")} Take your first exam</a></div>`}
    <h2>Daily practice history</h2>
    ${p.days.length ? `<div style="overflow-x:auto"><table class="data">
      <thead><tr><th>Date</th><th>Tasks done</th><th>Status</th></tr></thead>
      <tbody>${p.days.slice(0, 30).map((d) => `<tr><td>${esc(d.date)}</td>
        <td>${d.done} / ${d.total}</td>
        <td>${d.total && d.done >= d.total ? '<span class="badge badge-green">Complete</span>'
          : d.done > 0 ? '<span class="badge badge-amber">In progress</span>'
          : '<span class="badge badge-rose">Not started</span>'}</td></tr>`).join("")}
      </tbody></table></div>`
    : `<p class="muted">No daily practice yet. <a href="#/daily">Open today's list</a>.</p>`}`;
  app.querySelectorAll("[data-review]").forEach((b) => b.onclick = () => {
    const e = exams[+b.dataset.review];
    document.getElementById("reviewBox").innerHTML =
      `<h2>Review — ${esc(e.exam_type)} exam, ${e.score}/${e.total}</h2>${reviewHtml(e.answers)}`;
    document.getElementById("reviewBox").scrollIntoView({ behavior: "smooth" });
  });
}

/* ---------- profile ---------- */
function viewProfile() {
  setTitle("My Profile");
  if (!requireLogin("#/profile")) return;
  const u = state.user;
  app.innerHTML = `
    <h1>My profile</h1>
    <div class="grid grid-2">
      <div class="card">
        <h3>Account</h3>
        <p><span class="avatar" style="display:inline-grid;vertical-align:middle;margin-right:10px">${esc((u.display_name || "?")[0].toUpperCase())}</span>
          <strong>${esc(u.display_name)}</strong></p>
        <p class="muted">Username: @${esc(u.username)}<br>Email: ${esc(u.email)}<br>
          Member since: ${esc(new Date(String(u.created_at).replace(" ", "T") + "Z").toLocaleDateString())}</p>
        <div id="profileMsg"></div>
        <form id="profileForm">
          <div class="field"><label for="pfName">Display name</label>
            <input id="pfName" maxlength="60" value="${esc(u.display_name)}" required></div>
          <div class="field"><label for="pfBand">Target band</label>
            <select id="pfBand">
              <option value="">Not set</option>
              ${[5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9].map((b) =>
                `<option value="${b}" ${Number(u.target_band) === b ? "selected" : ""}>Band ${b}</option>`).join("")}
            </select></div>
          <div class="field"><label for="pfDate">IELTS exam date</label>
            <input id="pfDate" type="date" value="${esc(u.exam_date || "")}"></div>
          <button class="btn" type="submit">Save profile</button>
        </form>
      </div>
      <div class="card">
        <h3>Change password</h3>
        <div id="pwMsg"></div>
        <form id="pwForm">
          <div class="field"><label for="pwCurrent">Current password</label>
            <input id="pwCurrent" type="password" autocomplete="current-password" required></div>
          <div class="field"><label for="pwNew">New password</label>
            <input id="pwNew" type="password" autocomplete="new-password" required minlength="8"
              placeholder="At least 8 characters"></div>
          <button class="btn btn-secondary" type="submit">Change password</button>
        </form>
        <h3 style="margin-top:26px">Your journey</h3>
        <p class="muted">Daily list, words learned, exam scores and streak — all saved to this
        account. Log in on any phone or computer and everything is here.</p>
        <p><a class="btn btn-teal btn-sm" href="#/daily">${icon("calendar")} Today's practice</a>
           <a class="btn btn-secondary btn-sm" href="#/results">${icon("chart")} Progress</a></p>
      </div>
    </div>`;
  document.getElementById("profileForm").onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById("profileMsg");
    try {
      const data = await api("/api/profile", { method: "PUT", body: {
        display_name: document.getElementById("pfName").value.trim(),
        target_band: document.getElementById("pfBand").value || null,
        exam_date: document.getElementById("pfDate").value || null,
      }});
      state.user = data.user; renderChrome();
      msg.innerHTML = `<div class="form-ok">Profile saved.</div>`;
    } catch (err) { msg.innerHTML = `<div class="form-error">${esc(err.message)}</div>`; }
  };
  document.getElementById("pwForm").onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById("pwMsg");
    try {
      await api("/api/auth/change-password", { method: "POST", body: {
        current_password: document.getElementById("pwCurrent").value,
        new_password: document.getElementById("pwNew").value,
      }});
      msg.innerHTML = `<div class="form-ok">Password changed.</div>`;
      e.target.reset();
    } catch (err) { msg.innerHTML = `<div class="form-error">${esc(err.message)}</div>`; }
  };
}

/* ---------- router ---------- */
function routeView() {
  clearInterval(state.timerId);
  if (state.exam) state.exam = null; // leaving mid-exam abandons it
  closeSidebar();
  renderChrome();
  const route = (location.hash || "#/home").replace(/^#\//, "");
  const [page, arg] = route.split("/");
  window.scrollTo(0, 0);
  const run = (fn) => Promise.resolve().then(fn).catch((e) => {
    app.innerHTML = `<div class="form-error">${esc(e.message || "Something went wrong.")}</div>`;
  });
  switch (page) {
    case "": case "home": run(viewHome); break;
    case "daily": run(viewDaily); break;
    case "vocabulary": run(viewVocabulary); break;
    case "lessons": run(() => (arg ? viewLesson(arg) : viewLessons())); break;
    case "exams": run(viewExams); break;
    case "exam-result": run(viewExamResult); break;
    case "results": run(viewResults); break;
    case "profile": run(viewProfile); break;
    case "login": run(() => authForm("login")); break;
    case "register": run(() => authForm("register")); break;
    default: run(viewHome);
  }
}
window.addEventListener("hashchange", routeView);

(async function init() {
  try {
    const { user } = await api("/api/me");
    state.user = user;
    if (user) await refreshLearned();
  } catch { state.user = null; }
  routeView();
})();
