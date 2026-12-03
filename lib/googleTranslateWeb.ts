import type { Browser } from "puppeteer-core";
import { launchBrowser } from "@/lib/launchBrowser";

let browserPromise: Promise<Browser> | null = null;
let translationQueue = Promise.resolve();
let lastTranslationStartedAt = 0;
const MIN_REQUEST_INTERVAL_MS = 2500;
const GOOGLE_WEB_TIMEOUT_MS = 3000;

const getBrowser = async () => {
  if (!browserPromise) {
    browserPromise = launchBrowser().catch((error) => {
      browserPromise = null;
      throw error;
    });
  }
  return browserPromise;
};

const translateOnPage = async (text: string, from: string, to: string) => {
  const wait = Math.max(0, MIN_REQUEST_INTERVAL_MS - (Date.now() - lastTranslationStartedAt));
  if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  lastTranslationStartedAt = Date.now();
  const browser = await getBrowser();
  const page = await browser.newPage();

  try {
    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
    );
    const url = `https://translate.google.com/?sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}`;
    console.log("[Puppeteer] Request:", { url, text });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: GOOGLE_WEB_TIMEOUT_MS });

    const textareaSelector = 'textarea[aria-label="Source text"]';
    await page.waitForSelector(textareaSelector, { timeout: GOOGLE_WEB_TIMEOUT_MS });
    const textarea = await page.$(textareaSelector);
    if (!textarea) throw new Error("Google Translate textarea was not found");

    // Google re-renders the textarea while typing. Sending characters one by
    // one can drop the first word, so set its native value and fire the same
    // input/change events produced by a paste into the visible control.
    await page.$eval(textareaSelector, (element, value) => {
      const textareaElement = element as HTMLTextAreaElement;
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      setter?.call(textareaElement, value);
      textareaElement.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        inputType: "insertFromPaste",
        data: value,
      }));
      textareaElement.dispatchEvent(new Event("change", { bubbles: true }));
    }, text);

    const resultSelector = `span.HwtZe[lang="${to}"] span.ryNqvb`;
    await page.waitForFunction(
      (selector) => {
        const result = document.querySelector(selector);
        return Boolean(result && result.textContent?.trim());
      },
      { timeout: GOOGLE_WEB_TIMEOUT_MS },
      resultSelector,
    );

    // Google Translate thường render bản dịch tạm thời trước, rồi mới thay
    // bằng toàn bộ câu. Không lấy kết quả ngay ở lần đầu vì có thể chỉ là một
    // từ như "Này!" thay cho cả câu.
    const stable = await page.waitForFunction(
      async (selector) => {
        let previous = '';
        let stableReads = 0;
        for (let attempt = 0; attempt < 4; attempt += 1) {
          const current = Array.from(document.querySelectorAll(selector))
            .map((element) => element.textContent?.trim() || '')
            .filter(Boolean)
            .join(' ')
            .trim();
          if (current && current === previous) {
            stableReads += 1;
            if (stableReads >= 3) return true;
          } else {
            previous = current;
            stableReads = 0;
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        return false;
      },
      { timeout: 1_200 },
      resultSelector,
    );
    if (!(await stable.jsonValue())) {
      throw new Error('Google Translate web result did not stabilize');
    }

    const translated = await page.$$eval(
      resultSelector,
      (elements) => elements
        .map((element) => element.textContent?.trim() || '')
        .filter(Boolean)
        .join(' ')
        .trim(),
    );

    if (!translated) throw new Error("Google Translate web returned an empty result");
    console.log("[Puppeteer] Raw response:", translated);
    return translated;
  } catch (error) {
    console.warn("[Puppeteer] Translation failed:", {
      message: error instanceof Error ? error.message : String(error),
      url: page.url(),
      title: await page.title().catch(() => ""),
    });
    throw error;
  } finally {
    await page.close();
  }
};

export function translateViaGoogleWeb(text: string, from = "auto", to = "vi") {
  const task = translationQueue.then(() => translateOnPage(text, from, to));
  translationQueue = task.then(() => undefined, () => undefined);
  return task;
}
