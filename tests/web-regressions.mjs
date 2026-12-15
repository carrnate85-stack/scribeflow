import { chromium } from "playwright";
import { preview } from "vite";
import { testEncounter } from "./web-encounter.browser.mjs";
import { testParsing } from "./web-parsing.browser.mjs";
import { testLibrary, testKeylessTemplateEditing } from "./web-library-regressions.browser.mjs";

const site = process.env.SCRIBEFLOW_TEST_SITE;
const server = site ? null : await preview({
  configFile: "vite.github-pages.config.ts",
  preview: { host: "127.0.0.1", port: 0 },
});
try {
  const url = site ?? server.resolvedUrls.local[0];
  const browser = await chromium.launch({ channel: process.env.SCRIBEFLOW_TEST_BROWSER });
  try {
    for (const test of [testEncounter, testParsing, testLibrary, testKeylessTemplateEditing]) {
      await test(browser, url);
      console.log(test.name + " passed");
    }
  } finally {
    await browser.close();
  }
} finally {
  if (server) await server.close();
}
