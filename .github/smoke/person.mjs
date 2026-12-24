// Uses the app on Windows like a person: finds things on the screen and clicks them.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

export const nap = (ms) => new Promise((r) => setTimeout(r, ms));
export const win = (...args) => execFileSync("powershell", ["-ExecutionPolicy", "Bypass", "-File", ".github/smoke/win.ps1", ...args.map(String)], { encoding: "utf8" }).trim();
export const shot = (name) => win("shot", resolve("shots", `${name}.png`));
const failures = [];
export const check = (name, ok, detail = "") => { console.log(ok ? "ok  " : "FAIL", name, detail); if (!ok) failures.push(name); };
export async function until(what, test, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end; await nap(200)) { const got = await test().catch(() => null); if (got) return got; }
  throw new Error(`timed out waiting for ${what}`);
}

/** Everything readable in the app's windows, with its place on the screen. */
export const tree = () => { const list = JSON.parse(win("tree") || "[]"); return Array.isArray(list) ? list : [list]; };
export const find = (name, type = "") => until(`"${name}"`, async () => tree().find((e) => e.name.includes(name) && e.type.includes(type) && +e.w > 0), 40000);
export const click = (e) => win("click", Math.round(+e.x + +e.w / 2), Math.round(+e.y + +e.h / 2));

/** Installs the app from a folder that holds its installer. */
export const install = (folder) => execFileSync(resolve(folder, readdirSync(folder).find((f) => f.endsWith(".exe"))), ["/S"]);
export const open = () => spawn(resolve(process.env.LOCALAPPDATA, "Catlish", "catlish.exe"), { detached: true, stdio: "ignore" }).unref();

/** Runs the steps, keeps a picture when they fail and ends with the outcome. */
export async function run(steps) {
  mkdirSync("shots", { recursive: true });
  try { await steps(); }
  catch (error) {
    check("the whole run", false, String(error));
    try { shot("error"); console.log(JSON.stringify(tree().map((e) => [e.type.replace("ControlType.", ""), e.name]))); } catch (e) { console.log(String(e)); }
  }
  if (failures.length) { console.error("Failed:", failures.join("; ")); process.exit(1); }
  process.exit(0);
}
