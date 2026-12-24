// Signs the packages for the button in the app and writes the list it asks for:
//   node release/pack.mjs <version> <folder> <address of the folder> <private key file>
// The folder holds Catlish_<version>_x64-setup.exe, Catlish_<version>_aarch64.app.tar.gz or both.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [version, folder, address, key] = process.argv.slice(2);
const names = { "darwin-aarch64": `Catlish_${version}_aarch64.app.tar.gz`, "windows-x86_64": `Catlish_${version}_x64-setup.exe` };
const platforms = {};
for (const [platform, name] of Object.entries(names)) {
  const file = join(folder, name);
  if (!existsSync(file)) continue;
  const args = ["-y", "@tauri-apps/cli@2", "signer", "sign", "-f", key, "--app-version", version, file];
  execFileSync("npx", args, { stdio: ["ignore", "ignore", "inherit"], shell: process.platform === "win32", env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "" } });
  platforms[platform] = { url: `${address}/${name}`, signature: readFileSync(`${file}.sig`, "utf8") };
}
if (!Object.keys(platforms).length) throw new Error(`nothing to sign in ${folder}`);
writeFileSync(join(folder, "latest.json"), JSON.stringify({ version, pub_date: new Date().toISOString(), platforms }, null, 2));
console.log(`latest.json: ${version} for ${Object.keys(platforms).join(", ")}`);
