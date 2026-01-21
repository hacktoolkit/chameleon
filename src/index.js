#!/usr/bin/env node

/**
 * Chameleon - Adaptive Web Crawler
 * CLI entry point
 */

import { Command } from 'commander';
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

import basicFetch from './fetchers/basic.js';
import stealthFetch from './fetchers/stealth.js';
import waybackFetch, { listSnapshots } from './fetchers/wayback.js';
import { extractText, extractBySelector, extractMetadata, extractLinks } from './extractors/text.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const packageJson = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf-8'));

const program = new Command();

program
  .name('chameleon')
  .description('Adaptive web crawler that bypasses bot detection')
  .version(packageJson.version);

// Main fetch command
program
  .command('fetch <url>')
  .description('Fetch a URL and extract content')
  .option('-o, --output <file>', 'Save output to file')
  .option('-f, --format <format>', 'Output format: text, html, json', 'text')
  .option('-s, --stealth', 'Force stealth mode (Playwright)')
  .option('-w, --wayback', 'Use Wayback Machine')
  .option('-b, --basic', 'Force basic HTTP fetch')
  .option('-e, --extract <selector>', 'CSS selector to extract')
  .option('--wait <ms>', 'Wait time after page load (stealth mode)', '2000')
  .option('--timeout <ms>', 'Request timeout', '30000')
  .option('--no-retry', 'Disable automatic method fallback')
  .option('--metadata', 'Include page metadata in output')
  .option('--links', 'Extract all links from page')
  .option('--headful', 'Run browser in visible mode (debugging)')
  .option('--screenshot <file>', 'Save screenshot (stealth mode only)')
  .action(async (url, options) => {
    try {
      const result = await fetchUrl(url, options);
      await outputResult(result, options);
    } catch (error) {
      console.error(`Error: ${error.message}`);
      process.exit(1);
    }
  });

// List Wayback snapshots command
program
  .command('snapshots <url>')
  .description('List available Wayback Machine snapshots')
  .option('-l, --limit <n>', 'Maximum snapshots to show', '10')
  .option('--from <date>', 'Start date (YYYYMMDD)')
  .option('--to <date>', 'End date (YYYYMMDD)')
  .action(async (url, options) => {
    try {
      const snapshots = await listSnapshots(url, {
        limit: parseInt(options.limit),
        from: options.from,
        to: options.to,
      });

      if (snapshots.length === 0) {
        console.log('No snapshots found for this URL');
        return;
      }

      console.log(`Found ${snapshots.length} snapshot(s):\n`);
      snapshots.forEach(snap => {
        console.log(`  ${snap.date}  ${snap.archivedUrl}`);
      });
    } catch (error) {
      console.error(`Error: ${error.message}`);
      process.exit(1);
    }
  });

// Test connection command
program
  .command('test <url>')
  .description('Test which fetch method works for a URL')
  .action(async (url) => {
    console.log(`Testing fetch methods for: ${url}\n`);

    const methods = [
      { name: 'basic', fn: () => basicFetch(url, { timeout: 15000, maxRetries: 0 }) },
      { name: 'stealth', fn: () => stealthFetch(url, { timeout: 30000, maxRetries: 0 }) },
      { name: 'wayback', fn: () => waybackFetch(url, { timeout: 15000 }) },
    ];

    for (const method of methods) {
      process.stdout.write(`  ${method.name.padEnd(10)} `);
      try {
        const start = Date.now();
        const result = await method.fn();
        const duration = Date.now() - start;
        const contentLength = result.content?.length || 0;
        console.log(`✓ Success (${duration}ms, ${contentLength} bytes)`);
      } catch (error) {
        if (error.blocked) {
          console.log(`✗ Blocked (bot detection)`);
        } else if (error.code === 'NO_SNAPSHOT') {
          console.log(`✗ No snapshot available`);
        } else {
          console.log(`✗ Failed: ${error.message}`);
        }
      }
    }
  });

/**
 * Fetch URL using appropriate method
 * @param {string} url - URL to fetch
 * @param {Object} options - CLI options
 * @returns {Promise<Object>} Fetch result
 */
async function fetchUrl(url, options) {
  const timeout = parseInt(options.timeout);
  const waitAfterLoad = parseInt(options.wait);

  // Determine which method(s) to use
  let methods = [];

  if (options.basic) {
    methods = ['basic'];
  } else if (options.stealth) {
    methods = ['stealth'];
  } else if (options.wayback) {
    methods = ['wayback'];
  } else if (options.retry === false) {
    methods = ['basic'];
  } else {
    // Default: try methods in order
    methods = ['basic', 'stealth', 'wayback'];
  }

  let lastError;
  let result;

  for (const method of methods) {
    try {
      console.error(`Trying ${method} fetch...`);

      switch (method) {
        case 'basic':
          result = await basicFetch(url, { timeout });
          break;
        case 'stealth':
          result = await stealthFetch(url, {
            timeout,
            waitAfterLoad,
            headless: !options.headful,
            screenshot: options.screenshot,
          });
          break;
        case 'wayback':
          result = await waybackFetch(url, { timeout });
          break;
      }

      console.error(`Success with ${method} method`);
      break;
    } catch (error) {
      lastError = error;
      console.error(`${method} failed: ${error.message}`);

      // If we're blocked and have more methods, continue
      if (!error.blocked && methods.length === 1) {
        throw error;
      }
    }
  }

  if (!result) {
    throw lastError || new Error('All fetch methods failed');
  }

  return result;
}

/**
 * Process and output the fetch result
 * @param {Object} result - Fetch result
 * @param {Object} options - CLI options
 */
async function outputResult(result, options) {
  let output;

  if (options.format === 'html') {
    output = result.content;
  } else if (options.format === 'json') {
    const data = {
      url: result.url,
      status: result.status,
      method: result.method,
      timestamp: result.timestamp,
    };

    if (options.extract) {
      data.extracted = extractBySelector(result.content, options.extract);
    } else {
      data.text = extractText(result.content);
    }

    if (options.metadata) {
      data.metadata = extractMetadata(result.content);
    }

    if (options.links) {
      data.links = extractLinks(result.content, { baseUrl: result.url });
    }

    output = JSON.stringify(data, null, 2);
  } else {
    // Text format
    if (options.extract) {
      const extracted = extractBySelector(result.content, options.extract);
      output = Array.isArray(extracted) ? extracted.join('\n\n---\n\n') : extracted;
    } else {
      output = extractText(result.content);
    }

    if (options.metadata) {
      const meta = extractMetadata(result.content);
      const metaStr = Object.entries(meta)
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n');
      output = `--- Metadata ---\n${metaStr}\n\n--- Content ---\n${output}`;
    }

    if (options.links) {
      const links = extractLinks(result.content, { baseUrl: result.url });
      const linksStr = links.map(l => `${l.text}: ${l.href}`).join('\n');
      output = `${output}\n\n--- Links ---\n${linksStr}`;
    }
  }

  if (options.output) {
    writeFileSync(options.output, output);
    console.error(`Output saved to: ${options.output}`);
  } else {
    console.log(output);
  }
}

program.parse();
