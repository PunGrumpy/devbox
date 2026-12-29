import { chromium } from "playwright-core";
const f = "file://" + (process.env.PROTO ?? process.cwd()) + "/skills-prototype.html"; const b = await chromium.launch({ channel: "chrome" });
await Promise.all([["A", "v=A", "#/skills"], ["B", "v=B", "#/skills"], ["C closed", "v=C&open=none", "#/machines/desk/users"], ["C skills", "v=C&open=skill", "#/machines/desk/users"]].map(async ([n, q, h]) => { const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }); await p.goto(`${f}?bare&${q}${h}`, { timeout: 30000 }); await p.waitForTimeout(1500); console.log(n, await p.evaluate(() => document.documentElement.scrollHeight)); }));
await b.close();
