// Installs an old version, presses its update button and waits for the new one.
import { execFileSync } from "node:child_process";
import { createReadStream, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { check, click, find, install, open, run, shot, win } from "./person.mjs";

const asked = [];
const server = createServer((request, response) => {
  asked.push(request.url);
  createReadStream(join("installer", request.url)).on("error", () => response.writeHead(404).end()).pipe(response);
});
// Really listening before the app starts: it asks once, right away
await new Promise((ready) => server.listen(4192, "127.0.0.1", ready));

await run(async () => {
  const version = readdirSync("installer").find((f) => f.endsWith(".exe")).split("_")[1];
  install("old");
  open();
  click(await find("client, honest", "Button"));
  await find(`Có Catlish bản ${version}`);
  shot("1-offer");
  // The app may end while the button is still being pressed
  try { win("press", "Cập nhật"); } catch (error) { console.log(String(error)); }
  await find(`Đã cập nhật lên bản ${version}`);
  shot("2-updated");
  check("the new version opened by itself", true, version);
  await find("Học từ đầu tiên", "Button");
  check("the chosen level is still there", true);
  const app = resolve(process.env.LOCALAPPDATA, "Catlish", "catlish.exe");
  const installed = execFileSync("powershell", ["-Command", `(Get-Item '${app}').VersionInfo.ProductVersion`], { encoding: "utf8" }).trim();
  check("the new version is installed", installed === version, installed);
  console.log(asked.join(" "));
});
