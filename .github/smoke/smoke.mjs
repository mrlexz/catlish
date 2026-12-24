// Installs the app and uses it like a person: finds things on the screen and clicks them.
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

/** Everything readable in the app's windows, with its place on the screen. */
const tree = () => { const list = JSON.parse(win("tree") || "[]"); return Array.isArray(list) ? list : [list]; };
const find = (name, type = "") => until(`"${name}"`, async () => tree().find((e) => e.name.includes(name) && e.type.includes(type) && +e.w > 0), 40000);
const click = (e) => win("click", Math.round(+e.x + +e.w / 2), Math.round(+e.y + +e.h / 2));
const runKey = () => { try { return execFileSync("reg", ["query", String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, "/v", "Catlish"], { encoding: "utf8", stdio: "pipe" }); } catch { return ""; } };

mkdirSync("shots", { recursive: true });
execFileSync(resolve("installer", readdirSync("installer").find((f) => f.endsWith(".exe"))), ["/S"]);
const open = () => spawn(resolve(process.env.LOCALAPPDATA, "Catlish", "catlish.exe"), { detached: true, stdio: "ignore" }).unref();

try {
  open();
  const level = await find("client, honest", "Button");
  shot("1-first-open");
  check("home greets with the boss", tree().some((e) => e.name.includes("Anh Hồ")));
  click(level);
  const LEARN = "Học từ đầu tiên";
  await find(LEARN, "Button");
  await nap(1500);
  shot("2-home");

  click(await find("Cài đặt", "Button"));
  await find("Độ khó tính");
  await nap(1000);
  shot("3-settings");
  const LOGIN = "Mở Catlish khi bật máy";
  win("press", LOGIN); await nap(1000);
  check("launch at sign-in can be switched on", runKey().includes("--login"), runKey().trim());
  win("press", LOGIN); await nap(1000);
  check("and off again", runKey() === "");

  open();
  await nap(3000);
  const copies = execFileSync("tasklist", ["/fi", "imagename eq catlish.exe", "/fo", "csv", "/nh"], { encoding: "utf8" }).trim().split("\n").length;
  check("opening again does not start a second copy", copies === 1, copies);

  win("press", LEARN);
  await nap(300);
  spawn("notepad", { detached: true, stdio: "ignore" }).unref();
  await nap(1500);
  shot("4-walking");
  const yes = await find("Đã nhớ", "Button");
  const before = win("front");
  shot("5-card");
  check("the character does not take the keyboard", /notepad/i.test(before), before);
  click(yes);
  await nap(200);
  shot("6-answered");
  const after = win("front");
  check("a click on the card does not take the keyboard", after === before, `${before} / ${after}`);
  await find("1 từ mới");
  check("the click was saved as an answer", true);
  await until("the character to leave", async () => !tree().some((e) => e.name.includes("đang ở ngoài")), 40000);
  shot("7-gone");
} catch (error) {
  check("the whole run", false, String(error));
  try { shot("error"); console.log(JSON.stringify(tree().map((e) => [e.type.replace("ControlType.", ""), e.name]))); } catch (e) { console.log(String(e)); }
}
if (failures.length) { console.error("Failed:", failures.join("; ")); process.exit(1); }
process.exit(0);
