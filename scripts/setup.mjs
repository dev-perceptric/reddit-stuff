// Makes .env.local with a password and the extension's token. Run again any time: it only fills in what's missing.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const file = ".env.local";
let text = readFileSync(existsSync(file) ? file : ".env.example", "utf8");
const made = {};
for (const [key, bytes] of [["APP_PASSWORD", 12], ["EXTENSION_TOKEN", 24]]) {
  const line = new RegExp(`^${key}=(.*)$`, "m");
  if (line.exec(text)?.[1].trim()) continue;
  made[key] = randomBytes(bytes).toString("base64url");
  text = line.test(text) ? text.replace(line, `${key}=${made[key]}`) : `${text}\n${key}=${made[key]}\n`;
}
writeFileSync(file, text, { mode: 0o600 });
console.log(made.APP_PASSWORD ? `Your password: ${made.APP_PASSWORD}` : "Your password is already in .env.local.");
console.log("Next: add your Claude and DataForSEO keys to .env.local, then npm run build and npm start.");
