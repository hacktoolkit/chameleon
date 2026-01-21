/**
 * Retry utility with exponential backoff
 */

/**
 * Sleep for a given number of milliseconds
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise<void>}
 */
export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Add random jitter to a delay value
 * @param {number} delay - Base delay in ms
 * @param {number} [jitterFactor=0.3] - Jitter factor (0-1)
 * @returns {number} Delay with jitter applied
 */
export function addJitter(delay, jitterFactor = 0.3) {
  const jitter = delay * jitterFactor * (Math.random() * 2 - 1);
  return Math.max(0, delay + jitter);
}

/**
 * Retry a function with exponential backoff
 * @param {Function} fn - Async function to retry
 * @param {Object} options - Retry options
 * @param {number} [options.maxRetries=3] - Maximum number of retries
 * @param {number} [options.initialDelay=1000] - Initial delay in ms
 * @param {number} [options.maxDelay=30000] - Maximum delay in ms
 * @param {number} [options.backoffFactor=2] - Exponential backoff factor
 * @param {Function} [options.shouldRetry] - Function to determine if error is retryable
 * @param {Function} [options.onRetry] - Callback on each retry
 * @returns {Promise<*>} Result of the function
 */
export async function retry(fn, options = {}) {
  const {
    maxRetries = 3,
    initialDelay = 1000,
    maxDelay = 30000,
    backoffFactor = 2,
    shouldRetry = () => true,
    onRetry = () => {},
  } = options;

  let lastError;
  let delay = initialDelay;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;

      if (attempt >= maxRetries || !shouldRetry(error, attempt)) {
        throw error;
      }

      onRetry(error, attempt, delay);

      await sleep(addJitter(delay));
      delay = Math.min(delay * backoffFactor, maxDelay);
    }
  }

  throw lastError;
}

/**
 * Check if an HTTP status code is retryable
 * @param {number} statusCode - HTTP status code
 * @returns {boolean} Whether the status code indicates a retryable error
 */
export function isRetryableStatus(statusCode) {
  // Retry on server errors and rate limiting
  return statusCode >= 500 || statusCode === 429 || statusCode === 408;
}

/**
 * Check if an error is retryable
 * @param {Error} error - Error object
 * @returns {boolean} Whether the error is retryable
 */
export function isRetryableError(error) {
  // Network errors
  if (error.code === 'ECONNRESET' ||
      error.code === 'ETIMEDOUT' ||
      error.code === 'ECONNREFUSED' ||
      error.code === 'ENOTFOUND') {
    return true;
  }

  // HTTP status codes
  if (error.status && isRetryableStatus(error.status)) {
    return true;
  }

  // Timeout errors
  if (error.name === 'TimeoutError' || error.message?.includes('timeout')) {
    return true;
  }

  return false;
}

export default {
  sleep,
  addJitter,
  retry,
  isRetryableStatus,
  isRetryableError,
};
