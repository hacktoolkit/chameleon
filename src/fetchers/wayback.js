/**
 * Wayback Machine fetcher
 * Fallback for heavily protected sites - fetches cached versions
 */

import fetch from 'node-fetch';
import { getBrowserHeaders } from '../utils/ua.js';

const WAYBACK_API = 'https://archive.org/wayback/available';
const WAYBACK_CDX_API = 'https://web.archive.org/cdx/search/cdx';

/**
 * Fetch a URL from the Wayback Machine
 * @param {string} url - URL to fetch
 * @param {Object} options - Fetch options
 * @param {string} [options.timestamp] - Preferred timestamp (YYYYMMDD or YYYYMMDDHHMMSS)
 * @param {boolean} [options.closest=true] - Get closest snapshot to timestamp
 * @param {number} [options.timeout=30000] - Request timeout
 * @returns {Promise<{content: string, timestamp: string, originalUrl: string, archivedUrl: string}>}
 */
export async function waybackFetch(url, options = {}) {
  const {
    timestamp,
    closest = true,
    timeout = 30000,
  } = options;

  // First, check if a snapshot exists
  const snapshot = await findSnapshot(url, { timestamp, closest, timeout });

  if (!snapshot) {
    const error = new Error(`No Wayback Machine snapshot found for ${url}`);
    error.code = 'NO_SNAPSHOT';
    throw error;
  }

  // Fetch the archived page
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(snapshot.archivedUrl, {
      headers: getBrowserHeaders(),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`Failed to fetch archived page: HTTP ${response.status}`);
    }

    const content = await response.text();

    return {
      content,
      timestamp: snapshot.timestamp,
      originalUrl: snapshot.originalUrl,
      archivedUrl: snapshot.archivedUrl,
      method: 'wayback',
    };
  } catch (error) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      throw new Error(`Wayback Machine request timeout after ${timeout}ms`);
    }
    throw error;
  }
}

/**
 * Find a snapshot in the Wayback Machine
 * @param {string} url - URL to look up
 * @param {Object} options - Options
 * @returns {Promise<{archivedUrl: string, timestamp: string, originalUrl: string}|null>}
 */
async function findSnapshot(url, options = {}) {
  const { timestamp, closest, timeout = 30000 } = options;

  // Try the availability API first
  const availabilityUrl = new URL(WAYBACK_API);
  availabilityUrl.searchParams.set('url', url);
  if (timestamp) {
    availabilityUrl.searchParams.set('timestamp', timestamp);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(availabilityUrl.toString(), {
      headers: getBrowserHeaders(),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      return null;
    }

    const data = await response.json();

    if (data.archived_snapshots?.closest) {
      const snap = data.archived_snapshots.closest;
      return {
        archivedUrl: snap.url.replace('http://', 'https://'),
        timestamp: snap.timestamp,
        originalUrl: url,
        available: snap.available,
      };
    }

    // If no result from availability API, try CDX API for more options
    return await findSnapshotCDX(url, { timestamp, timeout });
  } catch (error) {
    clearTimeout(timeoutId);
    // Fall back to CDX API
    return await findSnapshotCDX(url, { timestamp, timeout });
  }
}

/**
 * Find snapshots using the CDX API (more detailed)
 * @param {string} url - URL to look up
 * @param {Object} options - Options
 * @returns {Promise<{archivedUrl: string, timestamp: string, originalUrl: string}|null>}
 */
async function findSnapshotCDX(url, options = {}) {
  const { timestamp, timeout = 30000 } = options;

  const cdxUrl = new URL(WAYBACK_CDX_API);
  cdxUrl.searchParams.set('url', url);
  cdxUrl.searchParams.set('output', 'json');
  cdxUrl.searchParams.set('limit', '5');
  cdxUrl.searchParams.set('fl', 'timestamp,original,statuscode');
  cdxUrl.searchParams.set('filter', 'statuscode:200');

  // Sort by closest to timestamp or most recent
  if (timestamp) {
    cdxUrl.searchParams.set('closest', timestamp);
    cdxUrl.searchParams.set('sort', 'closest');
  } else {
    cdxUrl.searchParams.set('sort', 'timestamp:desc');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(cdxUrl.toString(), {
      headers: getBrowserHeaders(),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      return null;
    }

    const data = await response.json();

    // CDX API returns array of arrays, first row is headers
    if (!data || data.length < 2) {
      return null;
    }

    // Get the first result (most relevant)
    const [, firstResult] = data;
    if (!firstResult) return null;

    const [ts, original] = firstResult;
    const archivedUrl = `https://web.archive.org/web/${ts}/${original}`;

    return {
      archivedUrl,
      timestamp: ts,
      originalUrl: original,
    };
  } catch (error) {
    clearTimeout(timeoutId);
    return null;
  }
}

/**
 * List all available snapshots for a URL
 * @param {string} url - URL to look up
 * @param {Object} options - Options
 * @param {number} [options.limit=20] - Maximum snapshots to return
 * @param {string} [options.from] - Start date (YYYYMMDD)
 * @param {string} [options.to] - End date (YYYYMMDD)
 * @returns {Promise<Array<{timestamp: string, archivedUrl: string}>>}
 */
export async function listSnapshots(url, options = {}) {
  const { limit = 20, from, to, timeout = 30000 } = options;

  const cdxUrl = new URL(WAYBACK_CDX_API);
  cdxUrl.searchParams.set('url', url);
  cdxUrl.searchParams.set('output', 'json');
  cdxUrl.searchParams.set('limit', String(limit));
  cdxUrl.searchParams.set('fl', 'timestamp,original,statuscode');
  cdxUrl.searchParams.set('filter', 'statuscode:200');
  cdxUrl.searchParams.set('sort', 'timestamp:desc');

  if (from) cdxUrl.searchParams.set('from', from);
  if (to) cdxUrl.searchParams.set('to', to);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(cdxUrl.toString(), {
      headers: getBrowserHeaders(),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`CDX API error: HTTP ${response.status}`);
    }

    const data = await response.json();

    if (!data || data.length < 2) {
      return [];
    }

    // Skip header row
    return data.slice(1).map(([ts, original]) => ({
      timestamp: ts,
      archivedUrl: `https://web.archive.org/web/${ts}/${original}`,
      date: formatTimestamp(ts),
    }));
  } catch (error) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      throw new Error('Wayback Machine request timeout');
    }
    throw error;
  }
}

/**
 * Format Wayback timestamp to readable date
 * @param {string} timestamp - Wayback timestamp (YYYYMMDDHHMMSS)
 * @returns {string} Formatted date
 */
function formatTimestamp(timestamp) {
  if (!timestamp || timestamp.length < 8) return timestamp;

  const year = timestamp.slice(0, 4);
  const month = timestamp.slice(4, 6);
  const day = timestamp.slice(6, 8);

  return `${year}-${month}-${day}`;
}

export default waybackFetch;
