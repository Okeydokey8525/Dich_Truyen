import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer";
import puppeteerCore from "puppeteer-core";
import type { Browser } from "puppeteer-core";
import path from "node:path";
import { existsSync } from "node:fs";

const getLocalBrowserPath = () => {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) return process.env.PUPPETEER_EXECUTABLE_PATH;
  if (process.platform !== "win32") return undefined;

  return [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  ].find((candidate) => existsSync(candidate));
};

export async function launchBrowser(): Promise<Browser> {
  if (process.env.VERCEL) {
    return puppeteerCore.launch({
      args: [...chromium.args, "--disable-http2", "--disable-quic"],
      executablePath: await chromium.executablePath(
        path.join(
          process.cwd(),
          "node_modules",
          "@sparticuz",
          "chromium",
          "bin",
        ),
      ),
      headless: true,
    });
  }

  return (await puppeteer.launch({
    headless: true,
    executablePath: getLocalBrowserPath(),
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-blink-features=AutomationControlled",
      "--disable-dev-shm-usage",
      "--disable-web-security",
      "--disable-http2",
      "--disable-quic",
      "--window-size=1920,1080",
    ],
  })) as unknown as Browser;
}
