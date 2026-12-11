// Renders resume/resume.html to public/resume.pdf (one A4 page).
// Usage: node resume/build.mjs
// Needs Playwright with Chromium; a global install works via NODE_PATH=$(npm root -g).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const loadModule = createRequire(import.meta.url);
const { chromium } = loadModule("playwright");
const here = dirname(fileURLToPath(import.meta.url));

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("file://" + join(here, "resume.html"), { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: join(here, "..", "public", "resume.pdf"), format: "A4", preferCSSPageSize: true, printBackground: true });
await browser.close();
console.log("Wrote public/resume.pdf");
