/* The company account, in the settings window. */
const { invoke } = window.__TAURI__.core;
const $ = (id) => document.getElementById(id);
let account = { available: false };
const tell = (text, bad = false) => { $("accountStatus").textContent = text; $("accountStatus").classList.toggle("bad", bad); };

function showAccount(next) {
  const before = account;
  account = next;
  $("account").hidden = !account.available;
  $("signedOut").hidden = account.signedIn; $("signedIn").hidden = !account.signedIn;
  if (!account.signedIn) {
    if (account.email && !$("email").value) $("email").value = account.email;
    if (account.problem) tell(account.problem, true);
    return;
  }
  $("who2").textContent = account.email;
  // Leave a name alone that is being typed
  if (document.activeElement !== $("memberName") || before.email !== account.email) $("memberName").value = account.name;
  $("onBoard").checked = account.onBoard;
  $("synced").textContent = account.problem || (account.synced ? `Đã đồng bộ lúc ${account.synced}.` : "Chưa đồng bộ lần nào.");
}
async function loadAccount() { showAccount((await invoke("get_settings")).account); }

/** Run one request with its button switched off. Returns whether it worked. */
async function attempt(button, busy, work) {
  button.disabled = true; tell(busy);
  try { await work(); tell(""); return true; }
  catch (error) { tell(String(error), true); return false; }
  finally { button.disabled = false; await loadAccount(); }
}
async function sendCode() {
  if (!$("email").value.trim()) return $("email").focus();
  if (!(await attempt($("sendCode"), "Đang gửi mã…", () => invoke("send_code", { email: $("email").value })))) return;
  tell(`Đã gửi mã đến ${$("email").value.trim()}. Không thấy thì xem trong thư rác.`);
  $("sendCode").textContent = "Gửi lại mã"; $("codeRow").hidden = false; $("code").value = ""; $("code").focus();
}
async function signIn() {
  if (!$("code").value.trim()) return $("code").focus();
  if (!(await attempt($("signIn"), "Đang đăng nhập…", () => invoke("sign_in", { email: $("email").value, code: $("code").value }))) && !account.signedIn) return;
  $("codeRow").hidden = true; $("code").value = ""; $("sendCode").textContent = "Gửi mã";
  if (!account.name) $("memberName").focus();
}
async function saveMember(e) {
  if (!$("memberName").value.trim()) {
    $("onBoard").checked = false;
    if (e.target === $("onBoard")) { tell("Nhập tên hiển thị trước đã.", true); $("memberName").focus(); }
    return;
  }
  const member = { name: $("memberName").value, onBoard: $("onBoard").checked };
  if (await attempt(e.target, "Đang lưu…", () => invoke("save_member", member))) tell("Đã lưu.");
}
$("account").addEventListener("submit", (e) => { e.preventDefault(); if (account.signedIn) return $("memberName").blur(); return $("codeRow").hidden ? sendCode() : signIn(); });
$("sendCode").onclick = sendCode;
$("memberName").onchange = $("onBoard").onchange = saveMember;
$("syncNow").onclick = () => attempt($("syncNow"), "Đang đồng bộ…", () => invoke("sync_now"));
$("signOut").onclick = () => attempt($("signOut"), "Đang đăng xuất…", () => invoke("sign_out"));
