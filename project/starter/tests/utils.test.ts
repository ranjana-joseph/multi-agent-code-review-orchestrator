import { describe, it, expect } from 'vitest';
import { withRetry, withTimeout, ReviewError } from '../src/utils/error-handler.js';
import { RateLimiter } from '../src/utils/rate-limiter.js';

describe('Error handling utilities', () => {
  it('retries and returns a successful result', async () => {
    let attempts = 0;
    const result = await withRetry(async () => {
      attempts++;
      if (attempts < 2) throw new Error('Temporary failure');
      return 'success';
    }, 2, 1);

    expect(result).toBe('success');
    expect(attempts).toBe(2);
  });

  it('throws ReviewError after retries are exhausted', async () => {
    await expect(
      withRetry(async () => { throw new Error('Failure'); }, 1, 1)
    ).rejects.toBeInstanceOf(ReviewError);
  });

  it('returns a result before the timeout', async () => {
    await expect(
      withTimeout(async () => 'done', 1000)
    ).resolves.toBe('done');
  });

  it('rejects when the timeout is reached', async () => {
    await expect(
      withTimeout(
        () => new Promise<string>(resolve => setTimeout(() => resolve('late'), 100)),
        5
      )
    ).rejects.toMatchObject({ code: 'AGENT_TIMEOUT' });
  });
});

describe('RateLimiter', () => {
  it('allows requests within configured limits', () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 2,
      maxTokensPerMinute: 2000,
      maxConcurrent: 1
    });

    expect(limiter.canProceed(500)).toBe(true);
  });

  it('tracks acquired requests and tokens', async () => {
    const limiter = new RateLimiter({
      maxRequestsPerMinute: 2,
      maxTokensPerMinute: 2000,
      maxConcurrent: 1
    });

    await limiter.acquire(500);
    expect(limiter.getStatus().requestsInWindow).toBe(1);
    expect(limiter.getStatus().tokensInWindow).toBe(500);
    limiter.release();
  });
});
