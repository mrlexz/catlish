// Installs the app and lets the character come in once.
import { execFileSync, spawn } from "node:child_process";
import { check, click, find, install, nap, open, run, shot, tree, until, win } from "./person.mjs";

const runKey = () => { try { return execFileSync("reg", ["query", String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, "/v", "Catlish"], { encoding: "utf8", stdio: "pipe" }); } catch { return ""; } };

await run(async () => {
  install("installer");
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
});
