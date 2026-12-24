/* For admins: who may use the app, and who else is an admin. */
let people = [];

async function openPeople() {
  $("status").textContent = ""; $("peopleNote").textContent = "Đang tải…";
  $("peopleList").hidden = true; $("peopleFind").hidden = true;
  go("people");
  await loadPeople();
}
async function loadPeople() {
  try { people = await invoke("get_people"); }
  catch (error) { $("peopleNote").textContent = String(error); return false; }
  const joined = people.filter((p) => p.joined).length;
  $("peopleNote").textContent = `${people.filter((p) => p.entry.includes("@")).length} người trong danh sách, ${joined} người đã đăng nhập.`;
  $("peopleFind").hidden = people.length < 8;
  if (people.length < 8) $("peopleFind").value = "";
  showPeople();
  return true;
}
function showPeople() {
  const find = $("peopleFind").value.trim().toLowerCase(), place = $("peopleList").scrollTop;
  const found = people.filter((p) => `${p.entry} ${p.name || ""}`.toLowerCase().includes(find));
  $("peopleList").hidden = false;
  $("peopleList").replaceChildren(...found.map(personRow));
  if (!found.length) $("peopleList").append(Object.assign(document.createElement("li"), { textContent: "Không tìm thấy ai." }));
  $("peopleList").scrollTop = place;
}
function personRow(p) {
  const li = document.createElement("li"), who = document.createElement("span"), domain = !p.entry.includes("@");
  who.append(cell("strong", p.name || p.entry), cell("small", domain ? "Mọi email của tên miền này" : [p.name && p.entry, !p.joined && "Chưa đăng nhập", p.admin && "Quản lý", p.me && "Bạn"].filter(Boolean).join(", ")));
  li.append(who);
  if (p.me) return li;
  const act = (label, question, run) => {
    const b = button(li, "", () => change(run)); b.className = "text";
    confirmFirst(b, label, question); b.setAttribute("aria-label", `${label}: ${p.name || p.entry}`);
  };
  if (p.joined) act(p.admin ? "Bỏ quyền quản lý" : "Cho quản lý", p.admin ? "Bỏ quyền thật?" : "Cho quản lý thật?", () => invoke("set_admin", { email: p.entry, admin: !p.admin }));
  if (p.listed) act("Xóa", "Xóa thật?", () => invoke("remove_person", { entry: p.entry }));
  return li;
}
async function change(run) {
  $("status").textContent = "";
  let problem = "";
  try { await run(); } catch (error) { problem = String(error); }
  await loadPeople();
  $("status").textContent = problem;
  return !problem;
}
$("peopleAdd").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("peopleText").value, add = $("peopleSave");
  if (!text.trim()) return $("peopleText").focus();
  let count = 0;
  add.disabled = true;
  const good = await change(async () => { count = await invoke("add_people", { text }); });
  add.disabled = false;
  if (good) { $("peopleText").value = ""; $("status").textContent = `Đã cho phép ${count} email. Họ đăng nhập được ngay.`; }
};
// Enter adds; a list is pasted, so nobody needs it for a new line
$("peopleText").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("peopleAdd").requestSubmit(); } };
$("peopleFind").oninput = showPeople;
$("peopleOpen").onclick = openPeople;
$("peopleWords").onclick = () => openOwn("company");
$("peopleBack").onclick = home;
