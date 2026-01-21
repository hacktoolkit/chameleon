/**
 * Basic HTTP fetcher using node-fetch
 * Fastest option, works for sites without bot protection
 */

import fetch from 'node-fetch';
import { getBrowserHeaders } from '../utils/ua.js';
import { retry, isRetryableError } from '../utils/retry.js';

/**
 * Fetch a URL using basic HTTP
 * @param {string} url - URL to fetch
 * @param {Object} options - Fetch options
 * @param {Object} [options.headers] - Additional headers
 * @param {number} [options.timeout=30000] - Request timeout in ms
 * @param {boolean} [options.followRedirects=true] - Follow redirects
 * @param {number} [options.maxRetries=2] - Maximum retries
 * @returns {Promise<{content: string, status: number, headers: Object, url: string}>}
 */
export async function basicFetch(url, options = {}) {
  const {
    headers = {},
    timeout = 30000,
    followRedirects = true,
    maxRetries = 2,
  } = options;

  const fetchWithRetry = async (attempt) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          ...getBrowserHeaders(),
          ...headers,
        },
        redirect: followRedirects ? 'follow' : 'manual',
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      // Check for bot detection responses
      if (response.status === 403 || response.status === 401) {
        const text = await response.text();
        if (isBlockedResponse(text)) {
          const error = new Error('Bot detection triggered');
          error.blocked = true;
          error.status = response.status;
          throw error;
        }
      }

      if (!response.ok && response.status !== 304) {
        const error = new Error(`HTTP ${response.status}: ${response.statusText}`);
        error.status = response.status;
        throw error;
      }

      const content = await response.text();

      return {
        content,
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        url: response.url,
        method: 'basic',
      };
    } catch (error) {
      clearTimeout(timeoutId);

      if (error.name === 'AbortError') {
        const timeoutError = new Error(`Request timeout after ${timeout}ms`);
        timeoutError.code = 'ETIMEDOUT';
        throw timeoutError;
      }

      throw error;
    }
  };

  return retry(fetchWithRetry, {
    maxRetries,
    shouldRetry: (error) => {
      // Don't retry if we're blocked by bot detection
      if (error.blocked) return false;
      return isRetryableError(error);
    },
    onRetry: (error, attempt, delay) => {
      console.error(`Retry ${attempt + 1}/${maxRetries} after ${delay}ms: ${error.message}`);
    },
  });
}

/**
 * Check if a response indicates bot detection/blocking
 * @param {string} html - Response HTML
 * @returns {boolean} Whether the response indicates blocking
 */
function isBlockedResponse(html) {
  const blockIndicators = [
    'cloudflare',
    'cf-browser-verification',
    'challenge-platform',
    'just a moment',
    'checking your browser',
    'ddos-guard',
    'datadome',
    'captcha',
    'access denied',
    'blocked',
    'bot detection',
    'please verify',
    'security check',
  ];

  const lowerHtml = html.toLowerCase();
  return blockIndicators.some(indicator => lowerHtml.includes(indicator));
}

export default basicFetch;
