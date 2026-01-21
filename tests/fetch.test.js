/**
 * Basic fetch tests for Chameleon
 * Run with: npm test
 */

import { basicFetch } from '../src/fetchers/basic.js';
import { extractText, extractMetadata, extractLinks } from '../src/extractors/text.js';

const TEST_URL = 'https://example.com';

async function runTests() {
  console.log('Chameleon Fetch Tests\n');
  console.log('='.repeat(50));

  let passed = 0;
  let failed = 0;

  // Test 1: Basic fetch
  console.log('\n1. Testing basic fetch...');
  try {
    const result = await basicFetch(TEST_URL, { timeout: 10000 });
    if (result.content && result.content.includes('Example Domain')) {
      console.log('   ✓ Basic fetch succeeded');
      passed++;
    } else {
      console.log('   ✗ Basic fetch returned unexpected content');
      failed++;
    }
  } catch (error) {
    console.log(`   ✗ Basic fetch failed: ${error.message}`);
    failed++;
  }

  // Test 2: Text extraction
  console.log('\n2. Testing text extraction...');
  try {
    const html = `
      <html>
        <head><title>Test Page</title></head>
        <body>
          <nav>Navigation</nav>
          <main>
            <h1>Hello World</h1>
            <p>This is a test paragraph.</p>
          </main>
          <footer>Footer</footer>
        </body>
      </html>
    `;
    const text = extractText(html);
    if (text.includes('Hello World') && text.includes('test paragraph')) {
      console.log('   ✓ Text extraction succeeded');
      passed++;
    } else {
      console.log('   ✗ Text extraction missing expected content');
      failed++;
    }
  } catch (error) {
    console.log(`   ✗ Text extraction failed: ${error.message}`);
    failed++;
  }

  // Test 3: Metadata extraction
  console.log('\n3. Testing metadata extraction...');
  try {
    const html = `
      <html>
        <head>
          <title>Test Title</title>
          <meta name="description" content="Test description">
          <meta property="og:title" content="OG Title">
        </head>
        <body></body>
      </html>
    `;
    const meta = extractMetadata(html);
    if (meta.title === 'Test Title' && meta.description === 'Test description') {
      console.log('   ✓ Metadata extraction succeeded');
      passed++;
    } else {
      console.log('   ✗ Metadata extraction missing expected values');
      failed++;
    }
  } catch (error) {
    console.log(`   ✗ Metadata extraction failed: ${error.message}`);
    failed++;
  }

  // Test 4: Link extraction
  console.log('\n4. Testing link extraction...');
  try {
    const html = `
      <html>
        <body>
          <a href="https://example.com/page1">Page 1</a>
          <a href="/page2">Page 2</a>
          <a href="#section">Section</a>
          <a href="javascript:void(0)">JS Link</a>
        </body>
      </html>
    `;
    const links = extractLinks(html, { baseUrl: 'https://example.com' });
    if (links.length === 2 && links[0].href === 'https://example.com/page1') {
      console.log('   ✓ Link extraction succeeded');
      passed++;
    } else {
      console.log(`   ✗ Link extraction returned ${links.length} links, expected 2`);
      failed++;
    }
  } catch (error) {
    console.log(`   ✗ Link extraction failed: ${error.message}`);
    failed++;
  }

  // Test 5: User agent rotation
  console.log('\n5. Testing user agent utilities...');
  try {
    const { getRandomUserAgent, getBrowserHeaders } = await import('../src/utils/ua.js');
    const ua = getRandomUserAgent();
    const headers = getBrowserHeaders();
    if (ua && ua.includes('Mozilla') && headers['User-Agent']) {
      console.log('   ✓ User agent utilities work');
      passed++;
    } else {
      console.log('   ✗ User agent utilities returned invalid data');
      failed++;
    }
  } catch (error) {
    console.log(`   ✗ User agent utilities failed: ${error.message}`);
    failed++;
  }

  // Test 6: Retry utilities
  console.log('\n6. Testing retry utilities...');
  try {
    const { retry, sleep } = await import('../src/utils/retry.js');

    // Test sleep
    const start = Date.now();
    await sleep(100);
    const elapsed = Date.now() - start;
    if (elapsed < 90 || elapsed > 150) {
      throw new Error(`Sleep took ${elapsed}ms, expected ~100ms`);
    }

    // Test retry success
    let attempts = 0;
    const result = await retry(async () => {
      attempts++;
      if (attempts < 2) throw new Error('Not yet');
      return 'success';
    }, { maxRetries: 3, initialDelay: 50 });

    if (result === 'success' && attempts === 2) {
      console.log('   ✓ Retry utilities work');
      passed++;
    } else {
      console.log('   ✗ Retry returned unexpected result');
      failed++;
    }
  } catch (error) {
    console.log(`   ✗ Retry utilities failed: ${error.message}`);
    failed++;
  }

  // Summary
  console.log('\n' + '='.repeat(50));
  console.log(`\nResults: ${passed} passed, ${failed} failed`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(error => {
  console.error('Test runner error:', error);
  process.exit(1);
});
