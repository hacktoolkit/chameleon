/**
 * Stealth fetcher using Playwright with anti-detection measures
 * For sites with bot protection that block basic fetch
 */

import { chromium } from 'playwright';
import { getRandomUserAgent, getRandomViewport } from '../utils/ua.js';
import { retry } from '../utils/retry.js';

/**
 * Fetch a URL using Playwright with stealth measures
 * @param {string} url - URL to fetch
 * @param {Object} options - Fetch options
 * @param {number} [options.timeout=60000] - Navigation timeout in ms
 * @param {number} [options.waitAfterLoad=2000] - Wait time after page load
 * @param {string} [options.waitForSelector] - CSS selector to wait for
 * @param {boolean} [options.headless=true] - Run in headless mode
 * @param {number} [options.maxRetries=1] - Maximum retries
 * @param {boolean} [options.screenshot] - Take screenshot (for debugging)
 * @returns {Promise<{content: string, status: number, url: string}>}
 */
export async function stealthFetch(url, options = {}) {
  const {
    timeout = 60000,
    waitAfterLoad = 2000,
    waitForSelector,
    headless = true,
    maxRetries = 1,
    screenshot,
  } = options;

  const fetchWithRetry = async () => {
    const viewport = getRandomViewport();
    const userAgent = getRandomUserAgent();

    // Launch browser with stealth settings
    const browser = await chromium.launch({
      headless,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-features=IsolateOrigins,site-per-process',
        '--disable-site-isolation-trials',
        '--disable-web-security',
        '--disable-features=CrossSiteDocumentBlockingIfIsolating',
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu',
        `--window-size=${viewport.width},${viewport.height}`,
      ],
    });

    try {
      const context = await browser.newContext({
        userAgent,
        viewport,
        locale: 'en-US',
        timezoneId: 'America/New_York',
        permissions: ['geolocation'],
        geolocation: { latitude: 40.7128, longitude: -74.0060 },
        colorScheme: 'light',
        deviceScaleFactor: 1,
        hasTouch: false,
        javaScriptEnabled: true,
      });

      const page = await context.newPage();

      // Apply stealth scripts before navigation
      await applyStealthScripts(page);

      // Navigate to URL
      const response = await page.goto(url, {
        waitUntil: 'networkidle',
        timeout,
      });

      // Wait additional time for JS content to render
      if (waitAfterLoad > 0) {
        await page.waitForTimeout(waitAfterLoad);
      }

      // Wait for specific selector if provided
      if (waitForSelector) {
        try {
          await page.waitForSelector(waitForSelector, { timeout: 10000 });
        } catch {
          // Selector not found, continue anyway
        }
      }

      // Take screenshot if requested
      if (screenshot) {
        await page.screenshot({ path: screenshot, fullPage: true });
      }

      // Get page content
      const content = await page.content();
      const status = response?.status() || 200;
      const finalUrl = page.url();

      // Check if we hit a block page
      const bodyText = await page.textContent('body').catch(() => '');
      if (isBlockedPage(bodyText)) {
        const error = new Error('Bot detection triggered (stealth mode)');
        error.blocked = true;
        throw error;
      }

      return {
        content,
        status,
        url: finalUrl,
        method: 'stealth',
      };
    } finally {
      await browser.close();
    }
  };

  return retry(fetchWithRetry, {
    maxRetries,
    initialDelay: 5000,
    onRetry: (error, attempt) => {
      console.error(`Stealth retry ${attempt + 1}/${maxRetries}: ${error.message}`);
    },
  });
}

/**
 * Apply stealth scripts to bypass bot detection
 * @param {import('playwright').Page} page - Playwright page
 */
async function applyStealthScripts(page) {
  // Override navigator.webdriver
  await page.addInitScript(() => {
    // Remove webdriver property
    Object.defineProperty(navigator, 'webdriver', {
      get: () => undefined,
    });

    // Override plugins to look more realistic
    Object.defineProperty(navigator, 'plugins', {
      get: () => [
        { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer' },
        { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai' },
        { name: 'Native Client', filename: 'internal-nacl-plugin' },
      ],
    });

    // Override languages
    Object.defineProperty(navigator, 'languages', {
      get: () => ['en-US', 'en'],
    });

    // Override hardware concurrency
    Object.defineProperty(navigator, 'hardwareConcurrency', {
      get: () => 8,
    });

    // Override device memory
    Object.defineProperty(navigator, 'deviceMemory', {
      get: () => 8,
    });

    // Override Chrome runtime
    window.chrome = {
      runtime: {},
      loadTimes: function() {},
      csi: function() {},
      app: {},
    };

    // Override permissions query
    const originalQuery = window.navigator.permissions.query;
    window.navigator.permissions.query = (parameters) => {
      if (parameters.name === 'notifications') {
        return Promise.resolve({ state: Notification.permission });
      }
      return originalQuery(parameters);
    };

    // Override console.debug to prevent detection scripts
    const originalDebug = console.debug;
    console.debug = function(...args) {
      if (args[0]?.includes?.('automation')) return;
      return originalDebug.apply(console, args);
    };
  });
}

/**
 * Check if we landed on a block/challenge page
 * @param {string} text - Page body text
 * @returns {boolean} Whether the page is a block page
 */
function isBlockedPage(text) {
  const blockIndicators = [
    'please verify you are a human',
    'checking your browser',
    'just a moment',
    'enable javascript and cookies',
    'access denied',
    'please complete the security check',
    'unusual traffic',
    'captcha',
  ];

  const lowerText = text.toLowerCase();
  return blockIndicators.some(indicator => lowerText.includes(indicator));
}

export default stealthFetch;
