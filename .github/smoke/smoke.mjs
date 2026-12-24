// Installs the app, opens it, calls the character in and answers with a real mouse click.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const win = (...args) => execFileSync("powershell", ["-ExecutionPolicy", "Bypass", "-File", ".github/smoke/win.ps1", ...args.map(String)], { encoding: "utf8" }).trim();
const shot = (name) => win("shot", resolve("shots", `${name}.png`));
const failures = [];
const check = (name, ok, detail = "") => { console.log(ok ? "ok  " : "FAIL", name, detail); if (!ok) failures.push(name); };
async function until(what, test, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await nap(200)) { const got = await test().catch(() => null); if (got) return got; }
  throw new Error(`timed out waiting for ${what}`);
}

const PORT = 9222;
async function page(name) {
  const target = await until(name, async () => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.url.includes(name)));
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, no) => { socket.onopen = r; socket.onerror = no; });
  let id = 0;
  return (expression) => new Promise((done, fail) => {
    const mine = ++id;
    socket.addEventListener("message", function hear(e) {
      const m = JSON.parse(e.data);
      if (m.id !== mine) return;
      socket.removeEventListener("message", hear);
      m.result?.exceptionDetails ? fail(new Error(JSON.stringify(m.result.exceptionDetails))) : done(m.result?.result?.value);
    });
    socket.send(JSON.stringify({ id: mine, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
  });
}
const isOpen = async (name) => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).some((t) => t.url.includes(name));

mkdirSync("shots", { recursive: true });
const folder = "src-tauri/target/release/bundle/nsis";
execFileSync(resolve(folder, readdirSync(folder).find((f) => f.endsWith(".exe"))), ["/S"]);
const exe = resolve(process.env.LOCALAPPDATA, "Catlish", "catlish.exe");
const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` };
const open = () => spawn(exe, { env, detached: true, stdio: "ignore" }).unref();

try {
  open();
  const home = await page("home.html");
  await nap(3000);
  shot("1-first-open");
  check("home greets with the boss", (await home("document.body.innerText")).includes("Anh Hồ"));
  await home(`document.querySelector('[data-level="B1"]').click()`);
  await nap(2000);
  shot("2-home");
  await home(`window.__TAURI__.core.invoke("show_settings")`);
  const settings = await page("settings.html");
  await nap(2500);
  shot("3-settings");
  check("launch at sign-in can be switched on and off", await settings(`(async () => {
    const { invoke } = window.__TAURI__.core, login = async () => (await invoke("get_settings")).login;
    await invoke("set_login", { enabled: true }); const on = await login();
    await invoke("set_login", { enabled: false }); return on === "on" && (await login()) === "off"; })()`));
  console.log("English voice:", await settings("speechSynthesis.getVoices().map((v) => v.lang).join()"));

  open();
  await nap(3000);
  const copies = execFileSync("tasklist", ["/fi", "imagename eq catlish.exe", "/fo", "csv", "/nh"], { encoding: "utf8" }).trim().split("\n").length;
  check("opening again does not start a second copy", copies === 1, copies);

  spawn("notepad", { detached: true, stdio: "ignore" }).unref();
  await nap(3000);
  const before = win("front");
  await home(`window.__TAURI__.core.invoke("call_cat")`);
  const overlay = await page("overlay.html");
  await nap(700);
  shot("4-walking");
  const button = await until("the card", () => overlay(`(() => { const b = document.querySelector(".card:not([hidden]) [data-a=yes]"); if (!b) return null;
    const r = b.getBoundingClientRect(); return r.width && { x: (r.x + r.width / 2) * devicePixelRatio, y: (r.y + r.height / 2) * devicePixelRatio }; })()`), 40000);
  await nap(800);
  shot("5-card");
  check("the character does not take the keyboard", win("front") === before, `${before} / ${win("front")}`);
  const corner = await overlay(`window.__TAURI__.window.getCurrentWindow().outerPosition().then((p) => ({ x: p.x, y: p.y })).catch(() => ({ x: screenX * devicePixelRatio, y: screenY * devicePixelRatio }))`);
  win("click", Math.round(corner.x + button.x), Math.round(corner.y + button.y));
  await nap(500);
  shot("6-answered");
  check("a click on the card does not take the keyboard", win("front") === before, `${before} / ${win("front")}`);
  await until("the character to leave", async () => !(await isOpen("overlay.html")), 40000);
  const { overview } = await home(`window.__TAURI__.core.invoke("get_home")`);
  check("the click was saved as an answer", overview.week.at(-1) > 0, JSON.stringify(overview.week));
  shot("7-gone");
} catch (error) {
  check("the whole run", false, String(error));
  try { shot("error"); } catch {}
}
if (failures.length) { console.error("Failed:", failures.join("; ")); process.exit(1); }
process.exit(0);
