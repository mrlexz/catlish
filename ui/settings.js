// Every change is saved at once. If it is refused, the form goes back to what is stored.
const windows = document.documentElement.dataset.os === "windows";
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

for (let m = 5 * 60; m <= 24 * 60; m += 30) {
  if (m < 24 * 60) $("start").add(new Option(clock(m), m));
  if (m > 5 * 60) $("end").add(new Option(clock(m), m));
}

function read() {
  return {
    level: document.querySelector("[name=level]:checked").value,
    new_per_day: +$("count").value,
    topics: [...document.querySelectorAll("#topics :checked")].map((n) => n.value),
    start: +$("start").value, end: +$("end").value, interval: +$("interval").value,
    character: document.querySelector("[name=character]:checked").value,
    boss_name: $("bossName").value.trim(), mood: +document.querySelector("[name=mood]:checked").value,
  };
}

function describe() {
  const s = read(), visits = Math.max(0, Math.floor((s.end - s.start) / s.interval));
  document.querySelectorAll(".bossOnly").forEach((n) => (n.hidden = s.character !== "boss"));
  $("countText").textContent = `${s.new_per_day} từ`;
  $("summary").textContent = s.new_per_day < visits
    ? `Khoảng ${visits} lượt mỗi ngày, mỗi lượt một từ: tối đa ${s.new_per_day} từ mới, còn lại để ôn.`
    : `Khoảng ${visits} lượt mỗi ngày. Từ mới có thể chiếm hết các lượt, nên giảm bớt để có chỗ ôn lại.`;
}

function say(text, bad = false) {
  $("status").textContent = text;
  $("status").classList.toggle("bad", bad);
}

async function load() {
  const { settings: s, topics, login, account: mine, version, newVersion } = await invoke("get_settings");
  showAccount(mine);
  $("version").textContent = `Catlish ${version}`;
  if (newVersion) offer(newVersion);
  $("topics").replaceChildren(...topics.map(({ id, name }) => {
    const label = document.createElement("label"), box = document.createElement("input"), text = document.createElement("span");
    box.type = "checkbox"; box.value = id; box.checked = s.topics.includes(id); text.textContent = name;
    label.append(box, text);
    return label;
  }));
  document.querySelector(`[name=level][value="${s.level}"]`).checked = true;
  document.querySelector(`[name=character][value="${s.character}"]`).checked = true;
  document.querySelector(`[name=mood][value="${s.mood}"]`).checked = true;
  $("bossName").value = s.boss_name;
  $("count").value = s.new_per_day;
  $("start").value = s.start; $("end").value = s.end; $("interval").value = s.interval;
  $("login").checked = login === "on";
  $("loginNote").hidden = login !== "blocked";
  $("loginNote").textContent = windows
    ? "Windows đang chặn. Bật Catlish trong Settings, mục Apps, Startup."
    : "macOS đang chặn. Bật Catlish trong Cài đặt hệ thống, mục Cài đặt chung, Mục đăng nhập.";
  describe();
}

$("form").addEventListener("submit", (e) => e.preventDefault());
$("count").addEventListener("input", describe);
$("form").addEventListener("change", async (e) => {
  try {
    if (e.target === $("login")) await invoke("set_login", { enabled: e.target.checked });
    else await invoke("save_settings", { settings: read() });
    say("Đã lưu.");
  } catch (error) { say(String(error), true); await load(); return; }
  if (e.target === $("login")) await load(); else describe();
});
let offered = false;
function offer(version) {
  if ($("updateGo").disabled || offered) return;
  offered = true;
  $("updateText").textContent = `Có bản ${version}. Từ bạn đã học vẫn được giữ.`; $("updateGo").textContent = "Cập nhật";
}
$("updateGo").onclick = async () => {
  if (offered) return installUpdate($("updateGo"), $("updateText"));
  $("updateGo").disabled = true; $("updateText").textContent = "Đang hỏi…";
  let found = null, answer = "Bạn đang dùng bản mới nhất.";
  try { found = await invoke("check_update"); } catch (error) { answer = String(error); }
  $("updateGo").disabled = false; $("updateText").textContent = answer;
  if (found) offer(found);
};
// Windows only brings voices for its own language, and another one would misread the words
function checkVoices() { $("voiceNote").hidden = !windows || speechSynthesis.getVoices().some((v) => v.lang.startsWith("en")); }
if (windows) { speechSynthesis.addEventListener("voiceschanged", checkVoices); setTimeout(checkVoices, 1500); }
// The level can also change from the menu bar
addEventListener("focus", () => { if (!document.activeElement || document.activeElement === document.body) load(); });
load();
