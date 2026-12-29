import { chromium } from "playwright-core";
const f = "file://" + (process.env.PROTO ?? process.cwd()) + "/skills-prototype.html";
const b = await chromium.launch({ channel: "chrome" });
const rows = [["A list", "v=A", "#/skills", 390], ["B", "v=B", "#/skills", 390], ["C closed", "v=C", "#/machines/desk/users", 390], ["C skills open", "v=C&open=skill", "#/machines/desk/users", 390], ["A", "v=A", "#/skills", 1440], ["B", "v=B", "#/skills", 1440], ["C closed", "v=C&open=none", "#/machines/desk/users", 1440], ["C default", "v=C", "#/machines/desk/users", 1440], ["C all", "v=C&open=skill,tool,agent,app", "#/machines/desk/users", 1440]];
await Promise.all(rows.map(async ([n, q, h, w]) => { const p = await b.newPage({ viewport: { width: w, height: w === 390 ? 844 : 900 } }); await p.goto(`${f}?bare&${q}${h}`, { timeout: 30000 }); await p.waitForTimeout(1500); console.log(w, n, await p.evaluate(() => document.documentElement.scrollHeight)); await p.close(); }));
await b.close();
