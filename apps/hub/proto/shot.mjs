// usage: node-ish via bun: shot.mjs name|query#hash|w|h|full [...]; steps by file
import { chromium } from "playwright-core";
const b = await chromium.launch({ channel: "chrome" }); const S = (process.env.PROTO ?? process.cwd());
await Promise.all(process.argv.slice(2).map(async (a) => { const [name, at, w = "1440", h = "900", full = ""] = a.split("|"); const p = await b.newPage({ viewport: { width: +w, height: +h }, colorScheme: "light" });
  const out = []; p.on("pageerror", (e) => out.push("ERR " + e.message.slice(0, 300))); p.on("console", (m) => m.type() === "error" && out.push("console " + m.text().slice(0, 300))); p.on("request", (r) => /^https?:/.test(r.url()) && out.push("REQ " + r.url()));
  await p.goto(`file://${S}/skills-prototype.html${at}`); await p.waitForTimeout(900); await p.screenshot({ path: `${S}/shots/${name}.png`, fullPage: full === "full" }); console.log(name, await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight].join("x")), [...new Set(out)].join(" | ")); await p.close(); }));
await b.close();
