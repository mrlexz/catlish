const $ = (id) => document.getElementById(id);
const still = matchMedia("(prefers-reduced-motion:reduce)").matches;

/* A few of the app's words, from src-tauri/data */
const WORDS = [
  { level: "B2", w: "deadline", ipa: "/ˈded.laɪn/", mean: "hạn chót", ex: "We need to finish this before the deadline.", col: "meet a deadline, miss a deadline" },
  { level: "B2", w: "reluctant", ipa: "/rɪˈlʌk.tənt/", mean: "miễn cưỡng, ngần ngại", ex: "She was reluctant to talk about the problem.", col: "reluctant to do something, a reluctant hero" },
  { level: "C1", w: "postpone", ipa: "/poʊstˈpoʊn/", mean: "hoãn lại", ex: "We had to postpone the meeting.", col: "postpone a meeting, postpone until next week" },
  { level: "C2", w: "meticulous", ipa: "/məˈtɪk.jə.ləs/", mean: "tỉ mỉ, kỹ lưỡng", ex: "He keeps meticulous records of every sale.", col: "meticulous planning, meticulous about details" },
];
const DEFAULT = { character: "boss", name: "Anh Hồ", mood: 1 };
let host = DEFAULT, lesson = null, turn = 0;

function visit(next = host) {
  if (lesson) { lesson.run++; lesson.hideCard(); lesson.cat.stop(); }
  const changed = next.character !== host.character || !lesson;
  host = next;
  if (changed) dress();
  $("stage").replaceChildren();
  $("stage").className = "";
  lesson = new Lesson($("stage"), { host, width: host.character === "boss" ? 262 : 240 });
  const word = WORDS[turn++ % WORDS.length];
  // Every other word comes back as a question, as it would in the app
  lesson.start(turn % 2 ? word : { ...word, review: true });
}
function dress() {
  const time = Room.timeOfDay(new Date().getHours());
  $("hero").dataset.time = time;
  $("hero").dataset.host = host.character;
  $("scene").innerHTML = Room.view(time) + Room.front(time, host);
  $("again").textContent = host.character === "boss" ? "Gọi Anh Hồ vào lại" : "Gọi mèo vào lại";
}
$("again").onclick = () => visit();

/* The line-up only moves while somebody can see it */
const seen = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
  if (isIntersecting) target.puppet.loop(target.dataset.act); else target.puppet.stop();
}));
document.querySelectorAll(".lineup button").forEach((b) => {
  const box = b.querySelector(".puppet"), inner = document.createElement("span"), width = box.clientWidth;
  inner.style.display = "block";
  box.append(inner);
  const p = (b.puppet = new (b.dataset.host === "boss" ? Boss : Cat)(inner, { width }));
  p.place((180 * width) / 360);
  if (still) { p.name = b.dataset.act; for (let i = 0; i < 30; i++) p.tick(0.05); } else seen.observe(b);
  b.onclick = () => {
    $("stage").scrollIntoView({ block: innerWidth > 1080 ? "start" : "center" });
    visit(b.dataset.host === "boss" ? { ...DEFAULT, mood: +b.dataset.mood } : { character: "cat" });
  };
});

document.querySelectorAll("#trail li").forEach((li) => li.insertAdjacentHTML("afterbegin", Room.PAW));

/* Straight to the newest installer; without an answer the links open the release page */
fetch("https://api.github.com/repos/mrlexz/catlish/releases/latest").then((r) => r.json()).then(({ assets }) => {
  for (const [system, end] of [["mac", ".dmg"], ["windows", ".exe"]]) {
    const file = assets.find((a) => a.name.endsWith(end));
    if (file) document.querySelectorAll(`[data-get=${system}]`).forEach((a) => (a.href = file.browser_download_url));
  }
}).catch(() => {});
if (navigator.userAgent.includes("Windows")) {
  const [mac, windows] = document.querySelectorAll(".get a");
  mac.before(windows); windows.classList.add("main"); mac.classList.remove("main");
}

visit();
