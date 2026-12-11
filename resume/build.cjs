// Renders resume/resume.html to public/resume.pdf (one A4 page).
// Usage: node resume/build.cjs   (needs Playwright with Chromium installed)
const { chromium } = require("playwright");
const { join } = require("node:path");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("file://" + join(__dirname, "resume.html"), { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: join(__dirname, "..", "public", "resume.pdf"), format: "A4", preferCSSPageSize: true, printBackground: true });
  await browser.close();
  console.log("Wrote public/resume.pdf");
})();
