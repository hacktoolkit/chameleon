/**
 * Text extraction utilities
 * Extract clean text content from HTML
 */

import * as cheerio from 'cheerio';

/**
 * Extract text content from HTML
 * @param {string} html - HTML content
 * @param {Object} options - Extraction options
 * @param {string} [options.selector] - CSS selector to extract from
 * @param {boolean} [options.preserveLinks=false] - Keep link URLs in output
 * @param {boolean} [options.preserveStructure=false] - Keep basic structure (headings, lists)
 * @returns {string} Extracted text
 */
export function extractText(html, options = {}) {
  const { selector, preserveLinks = false, preserveStructure = false } = options;

  const $ = cheerio.load(html);

  // Remove non-content elements
  $('script, style, noscript, iframe, svg, nav, footer, header, aside, [role="navigation"], [role="banner"], [aria-hidden="true"]').remove();

  // Remove hidden elements
  $('[style*="display: none"], [style*="display:none"], [hidden]').remove();

  // Get target element(s)
  const target = selector ? $(selector) : $('body');

  if (preserveStructure) {
    return extractStructuredText($, target, preserveLinks);
  }

  if (preserveLinks) {
    // Replace links with text + URL
    target.find('a[href]').each((_, el) => {
      const $el = $(el);
      const href = $el.attr('href');
      const text = $el.text().trim();
      if (href && text && !href.startsWith('#') && !href.startsWith('javascript:')) {
        $el.replaceWith(`${text} (${href})`);
      }
    });
  }

  // Get text and clean up whitespace
  let text = target.text();
  text = cleanText(text);

  return text;
}

/**
 * Extract text while preserving some structure
 * @param {import('cheerio').CheerioAPI} $ - Cheerio instance
 * @param {import('cheerio').Cheerio} target - Target element
 * @param {boolean} preserveLinks - Whether to preserve links
 * @returns {string} Structured text
 */
function extractStructuredText($, target, preserveLinks) {
  const lines = [];

  // Process headings
  target.find('h1, h2, h3, h4, h5, h6').each((_, el) => {
    const $el = $(el);
    const level = parseInt(el.tagName[1]);
    const prefix = '#'.repeat(level) + ' ';
    lines.push({ order: getElementOrder($, el), text: prefix + $el.text().trim(), type: 'heading' });
  });

  // Process paragraphs
  target.find('p').each((_, el) => {
    const text = $(el).text().trim();
    if (text) {
      lines.push({ order: getElementOrder($, el), text: text + '\n', type: 'paragraph' });
    }
  });

  // Process list items
  target.find('li').each((_, el) => {
    const text = $(el).text().trim();
    if (text) {
      lines.push({ order: getElementOrder($, el), text: '- ' + text, type: 'list' });
    }
  });

  // Process blockquotes
  target.find('blockquote').each((_, el) => {
    const text = $(el).text().trim();
    if (text) {
      lines.push({ order: getElementOrder($, el), text: '> ' + text, type: 'quote' });
    }
  });

  // Process links if preserving
  if (preserveLinks) {
    target.find('a[href]').each((_, el) => {
      const $el = $(el);
      const href = $el.attr('href');
      const text = $el.text().trim();
      if (href && text && !href.startsWith('#') && !href.startsWith('javascript:')) {
        lines.push({ order: getElementOrder($, el), text: `[${text}](${href})`, type: 'link' });
      }
    });
  }

  // Sort by document order and join
  lines.sort((a, b) => a.order - b.order);

  let result = lines.map(l => l.text).join('\n');
  result = cleanText(result, { preserveNewlines: true });

  return result;
}

/**
 * Get approximate document order of an element
 * @param {import('cheerio').CheerioAPI} $ - Cheerio instance
 * @param {import('cheerio').Element} el - Element
 * @returns {number} Order index
 */
function getElementOrder($, el) {
  // Simple approximation using source index
  const html = $.html();
  const elHtml = $(el).toString();
  return html.indexOf(elHtml);
}

/**
 * Clean up extracted text
 * @param {string} text - Raw text
 * @param {Object} options - Cleaning options
 * @param {boolean} [options.preserveNewlines=false] - Keep intentional newlines
 * @returns {string} Cleaned text
 */
export function cleanText(text, options = {}) {
  const { preserveNewlines = false } = options;

  if (!text) return '';

  // Normalize unicode spaces
  text = text.replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000]/g, ' ');

  // Remove zero-width characters
  text = text.replace(/[\u200B-\u200D\uFEFF]/g, '');

  if (preserveNewlines) {
    // Collapse multiple newlines to double newline
    text = text.replace(/\n{3,}/g, '\n\n');
    // Collapse multiple spaces (but not newlines)
    text = text.replace(/[^\S\n]+/g, ' ');
  } else {
    // Collapse all whitespace to single space
    text = text.replace(/\s+/g, ' ');
  }

  // Trim each line
  text = text.split('\n').map(line => line.trim()).join('\n');

  // Final trim
  text = text.trim();

  return text;
}

/**
 * Extract specific elements by CSS selector
 * @param {string} html - HTML content
 * @param {string} selector - CSS selector
 * @param {Object} options - Options
 * @param {string} [options.attribute] - Extract specific attribute instead of text
 * @param {boolean} [options.all=true] - Extract all matches or just first
 * @returns {string|string[]} Extracted content
 */
export function extractBySelector(html, selector, options = {}) {
  const { attribute, all = true } = options;

  const $ = cheerio.load(html);
  const elements = $(selector);

  const extract = (el) => {
    if (attribute) {
      return $(el).attr(attribute);
    }
    return cleanText($(el).text());
  };

  if (all) {
    const results = [];
    elements.each((_, el) => {
      const value = extract(el);
      if (value) results.push(value);
    });
    return results;
  }

  return extract(elements.first());
}

/**
 * Extract all links from HTML
 * @param {string} html - HTML content
 * @param {Object} options - Options
 * @param {string} [options.baseUrl] - Base URL for resolving relative links
 * @param {boolean} [options.external=false] - Only external links
 * @returns {Array<{text: string, href: string}>} Array of links
 */
export function extractLinks(html, options = {}) {
  const { baseUrl, external = false } = options;

  const $ = cheerio.load(html);
  const links = [];

  $('a[href]').each((_, el) => {
    const $el = $(el);
    let href = $el.attr('href');
    const text = cleanText($el.text());

    if (!href || href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:')) {
      return;
    }

    // Resolve relative URLs
    if (baseUrl && !href.startsWith('http')) {
      try {
        href = new URL(href, baseUrl).toString();
      } catch {
        return;
      }
    }

    // Filter external only
    if (external && baseUrl) {
      try {
        const baseHost = new URL(baseUrl).hostname;
        const linkHost = new URL(href).hostname;
        if (baseHost === linkHost) return;
      } catch {
        return;
      }
    }

    links.push({ text: text || href, href });
  });

  return links;
}

/**
 * Extract metadata from HTML
 * @param {string} html - HTML content
 * @returns {Object} Metadata object
 */
export function extractMetadata(html) {
  const $ = cheerio.load(html);
  const metadata = {};

  // Title
  metadata.title = $('title').text().trim() ||
                   $('meta[property="og:title"]').attr('content') ||
                   $('meta[name="twitter:title"]').attr('content');

  // Description
  metadata.description = $('meta[name="description"]').attr('content') ||
                         $('meta[property="og:description"]').attr('content') ||
                         $('meta[name="twitter:description"]').attr('content');

  // Canonical URL
  metadata.canonicalUrl = $('link[rel="canonical"]').attr('href') ||
                          $('meta[property="og:url"]').attr('content');

  // Author
  metadata.author = $('meta[name="author"]').attr('content');

  // Keywords
  const keywords = $('meta[name="keywords"]').attr('content');
  if (keywords) {
    metadata.keywords = keywords.split(',').map(k => k.trim());
  }

  // Published date
  metadata.publishedDate = $('meta[property="article:published_time"]').attr('content') ||
                           $('meta[name="date"]').attr('content') ||
                           $('time[datetime]').attr('datetime');

  // Image
  metadata.image = $('meta[property="og:image"]').attr('content') ||
                   $('meta[name="twitter:image"]').attr('content');

  // Site name
  metadata.siteName = $('meta[property="og:site_name"]').attr('content');

  // Type
  metadata.type = $('meta[property="og:type"]').attr('content');

  // Remove undefined values
  Object.keys(metadata).forEach(key => {
    if (metadata[key] === undefined) {
      delete metadata[key];
    }
  });

  return metadata;
}

export default {
  extractText,
  cleanText,
  extractBySelector,
  extractLinks,
  extractMetadata,
};
