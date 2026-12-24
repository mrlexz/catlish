const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);
const PER_SESSION = 20, DAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

let cat = null, host = { character: "cat", name: "mèo", mood: 1 };
const isBoss = () => host.character === "boss";
const Name = () => host.name[0].toUpperCase() + host.name.slice(1);
/** Put the chosen character in the window. */
function cast(next) {
  if (cat && JSON.stringify(next) === JSON.stringify(host)) return;
  const first = !cat;
  if (cat) cat.stop();
  host = next;
  cat = isBoss() ? new Boss($("cat"), { width: 224 }) : new Cat($("cat"), { width: 172 });
  cat.place(170);
  document.documentElement.dataset.host = host.character;
  document.querySelectorAll("[data-who]").forEach((n) => (n.textContent = n.closest("#away") ? Name() : host.name));
  $("says").hidden = true;
  time = ""; light(!first);
  if (!first) react("wave");
}
let quiet = 0;
/** The boss comments; the cat has nothing to add. */
function speak(kind, n) {
  if (!isBoss() || away) return;
  $("says").textContent = Boss.line(kind, host.mood, n); $("says").hidden = false;
  clearTimeout(quiet); quiet = setTimeout(() => ($("says").hidden = true), 5000);
}
let account = { available: false };
let info = null, words = [], away = false, time = "";
let queue = [], card = null, deck = null, total = 0, done = 0, missed = new Set(), flipped = false;

const due = () => words.filter((w) => w.due);
const SCREENS = ["welcome", "home", "session", "quiz", "done", "stats", "own", "board", "people"];
const screen = () => SCREENS.find((id) => !$(id).hidden);
function go(id) {
  for (const s of SCREENS) $(s).hidden = s !== id;
  if (id !== "session") card = null;
  if (id !== "quiz") question = null;
}

/* The room */
function light(still) {
  const now = window.CATLISH_HOUR ?? new Date().getHours(), next = Room.timeOfDay(now);
  if (next === time) { if (isBoss()) $("shutters").innerHTML = Room.front(time, host); return; } // keep the wall clock right
  const first = !time && !still;
  time = document.documentElement.dataset.time = next;
  $("view").innerHTML = Room.view(time); $("shutters").innerHTML = Room.front(time, host);
  if (!first) $("shutters").querySelectorAll(".shutter").forEach((n) => (n.style.animation = "none"));
}
function idle() { if (!cat) return; if (!away && document.hasFocus()) cat.loop("idle"); else cat.stop(); }
async function react(name) { if (cat && !away && (await cat.play(name))) idle(); }
// Called by the app when the cat goes out to the desktop and when it returns
window.catAway = async (value) => {
  setAway(value);
  if (!value) await refresh(); // even if this page missed that it was out
};
function setAway(value) {
  if (value === away) return;
  away = value;
  $("cat").hidden = away; $("away").hidden = !away;
  if (away) $("says").hidden = true;
  if (away) cat.stop(); else react("wave");
}

/* Home */
function button(parent, html, onclick) {
  const b = document.createElement("button");
  b.innerHTML = html; b.onclick = onclick;
  parent.append(b);
  return b;
}
async function refresh() {
  const data = await invoke("get_home");
  cast(data.host);
  account = data.account;
  info = data.overview; words = data.words;
  setAway(data.catAway);
  if (screen() && !["home", "welcome"].includes(screen())) return;
  if (info.needs_welcome) return go("welcome");
  const h = window.CATLISH_HOUR ?? new Date().getHours();
  $("greeting").textContent = h < 5 || h >= 18 ? "Chào buổi tối" : h < 11 ? "Chào buổi sáng" : h < 14 ? "Chào buổi trưa" : "Chào buổi chiều";
  const did = info.new_today + info.reviews_today
    ? `Bạn đã học ${info.new_today} từ mới và ôn ${info.reviews_today} lượt.`
    : "Bạn chưa học từ nào hôm nay.";
  $("today").textContent = `Hôm nay ${host.name} dạy chủ đề ${info.topic.toLowerCase()}, cấp ${info.level}. ${did}`;
  const n = due().length, hard = words.filter((w) => w.hard);
  $("review").textContent = n ? `Ôn ${n} từ đến hạn` : "Lật lại từ đã học";
  $("review").hidden = !words.length;
  $("call").className = words.length ? "" : "primary";
  $("call").textContent = words.length ? "Học từ mới" : "Học từ đầu tiên";
  $("quizStart").hidden = !words.length;
  $("quizStart").disabled = words.length < QUIZ_FROM;
  $("quizStart").title = words.length < QUIZ_FROM ? `Cần học ít nhất ${QUIZ_FROM} từ để làm quiz` : "Tối đa 10 câu về các từ đã học";
  $("statsOpen").hidden = !words.length; $("boardOpen").hidden = !account.available; $("peopleOpen").hidden = !account.admin;
  $("hard").hidden = !hard.length;
  $("hard").textContent = `Ôn ${hard.length} từ hay quên`;
  const today = new Date().getDay();
  $("week").replaceChildren(...info.week.map((count, i) => {
    const li = document.createElement("li"), day = DAYS[(today + 1 + i) % 7];
    li.className = `${count ? "on" : ""} ${i === 6 ? "now" : ""}`;
    li.innerHTML = Room.PAW + day; li.title = `${count} lượt học`;
    return li;
  }));
  $("shelf").replaceChildren();
  for (const t of info.topics) {
    const b = button($("shelf"), `${Room.OBJECTS[t.id]}<span class="name"></span><span class="fill"><i style="width:${(100 * t.met) / t.total}%"></i></span><small>${t.met}/${t.total} từ</small>`,
      () => start(() => words.filter((w) => w.topic === t.name)));
    b.querySelector(".name").textContent = t.name;
    b.disabled = !words.some((w) => w.topic === t.name);
    if (t.id === "company" && account.admin) { b.onclick = () => openOwn("company"); b.disabled = false; b.title = "Xem và sửa bộ từ của công ty"; continue; }
    if (t.id === "own") { b.onclick = () => openOwn("own"); b.disabled = false; b.title = "Xem và thêm từ của bạn"; continue; }
    b.title = b.disabled ? "Chưa học từ nào thuộc chủ đề này" : `Ôn chủ đề ${t.name.toLowerCase()}`;
  }
  if (!info.topics.some((t) => t.id === "own")) {
    button($("shelf"), `${Room.OBJECTS.own}<span class="name">Từ của bạn</span><u>Thêm từ</u>`, () => openOwn("own")).title = "Thêm từ của bạn bằng file CSV";
  }
  showUpdate(data);
  $("shelf").style.setProperty("--items", $("shelf").children.length);
  go("home");
}

/** On the floor below the shelf: a new version, or the one that just came. */
function showUpdate({ newVersion, updatedTo }) {
  if ($("updateGo").disabled) return; // busy downloading
  $("update").hidden = !newVersion && !updatedTo;
  $("updateGo").hidden = !newVersion;
  $("updateGo").textContent = "Cập nhật";
  $("updateText").textContent = newVersion ? `Có Catlish bản ${newVersion}` : `Đã cập nhật lên bản ${updatedTo}`;
}

/** On opening: the boss looks at the last seven days first. */
function greet() {
  if (!isBoss() || info.needs_welcome) return react("wave");
  let run = 0;
  const past = [...info.week].reverse();
  if (!past[0]) past.shift(); // today may still come
  while (past[run]) run++;
  if (run >= 3) { react("proud"); speak("streak", run >= 6 ? `Hơn ${run}` : run); }
  else if (words.length && !info.week.some(Boolean)) { react("stern"); speak("absent"); }
  else { react("wave"); speak("home"); }
}

/* Review session */
function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
function start(choose) {
  deck = choose;
  // Due words come sorted by urgency; keep the most urgent ones, then mix
  const found = deck();
  queue = shuffle((deck === due ? found : shuffle(found)).slice(0, PER_SESSION));
  if (!queue.length) return refresh();
  total = queue.length; done = 0; missed = new Set();
  $("status").textContent = "";
  go("session");
  show();
}
function show() {
  card = queue[0];
  flipped = false;
  // Swap the texts without letting the old meaning turn past
  const inner = document.querySelector(".inner");
  inner.style.transition = "none";
  $("flip").classList.remove("flipped"); $("session").classList.remove("answering");
  $("level").textContent = card.level; $("level").hidden = !card.level; $("topicName").textContent = card.topic;
  $("word").textContent = card.w; $("ipa").textContent = card.ipa;
  $("mean").textContent = card.mean; $("ex").textContent = card.ex; $("col").textContent = card.col;
  document.querySelector(".back").setAttribute("aria-hidden", "true");
  void inner.offsetWidth;
  inner.style.transition = "";
  $("count").textContent = `${done}/${total} từ`; $("bar").style.width = `${(100 * done) / total}%`;
}
function flip() {
  if (!card) return;
  flipped = !flipped;
  $("flip").classList.toggle("flipped", flipped);
  document.querySelector(".back").setAttribute("aria-hidden", String(!flipped));
  $("session").classList.add("answering");
}
async function answer(remembered) {
  if (!card || !$("session").classList.contains("answering")) return;
  const { w } = card;
  card = null; // ignore a second press while saving
  speechSynthesis.cancel();
  try { await invoke("practise", { word: w, remembered }); $("status").textContent = ""; }
  catch (error) { card = queue[0]; $("status").textContent = `Chưa lưu được: ${error}`; return; }
  if (screen() !== "session") return; // stopped while saving
  const item = queue.shift();
  if (remembered) done++;
  else { missed.add(w); queue.push(item); } // comes back until remembered
  react(remembered ? "celebrate" : "encourage"); speak(remembered ? "yes" : "forgot");
  if (queue.length) return show();
  go("done");
  await refresh();
  finish("Xong lượt này!", missed.size
    ? `Bạn nhớ ngay ${total - missed.size} trên ${total} từ. ${Name()} sẽ nhắc lại ${missed.size} từ còn quên.`
    : `Bạn nhớ ngay cả ${total} từ.`,
    due().length ? `Ôn tiếp ${due().length} từ đến hạn` : "Ôn thêm lượt nữa", review);
}
/** The closing screen of a review or a quiz. */
function finish(title, result, again, repeat, list = []) {
  $("doneTitle").textContent = title; $("result").textContent = result;
  $("missedList").hidden = !list.length;
  $("missedList").replaceChildren(...list.map((w) => {
    const li = document.createElement("li");
    li.innerHTML = `<strong lang="en"></strong><span></span>`;
    li.firstChild.textContent = w.w; li.lastChild.textContent = w.mean;
    return li;
  }));
  $("again").textContent = again; $("again").onclick = repeat;
}
const review = () => start(due().length ? due : () => [...words]);
function pronounce(text) {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US"; u.rate = 0.85;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
function say() { if (card) { pronounce(card.w); react("speak"); } }
function home() { speechSynthesis.cancel(); go("home"); return refresh(); }

document.querySelectorAll("[data-level]").forEach((b) => (b.onclick = async () => {
  try {
    const { settings } = await invoke("get_settings");
    await invoke("save_settings", { settings: { ...settings, level: b.dataset.level } });
    react("celebrate");
    await refresh();
  } catch (error) { $("status").textContent = String(error); }
}));
$("updateGo").onclick = () => installUpdate($("updateGo"), $("updateText"));
$("settings").onclick = () => invoke("show_settings");
$("review").onclick = review;
$("hard").onclick = () => start(() => words.filter((w) => w.hard));
$("call").onclick = () => invoke("call_cat");
$("back").onclick = home; $("leave").onclick = home;
$("flip").onclick = flip; $("show").onclick = flip; $("say").onclick = say;
$("yes").onclick = () => answer(true); $("no").onclick = () => answer(false);
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.repeat || !card) return;
  const act = { " ": flip, ArrowLeft: () => answer(false), ArrowRight: () => answer(true), s: say, S: say, Escape: home }[e.key];
  if (act) { e.preventDefault(); act(); }
});
// Keep the cat still, and the CPU idle, while the window is in the background
addEventListener("blur", () => cat?.stop());
addEventListener("focus", () => { light(); idle(); refresh(); });

// The other scripts of this page have to be loaded first
addEventListener("DOMContentLoaded", async () => {
  await refresh();
  setTimeout(greet, 900);
});
