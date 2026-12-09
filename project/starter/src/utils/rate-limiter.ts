
/**
 * Rate Limiter for API requests and token usage.
 * Uses a sliding window to prevent exceeding API rate limits.
 */

export interface RateLimiterConfig {
  maxRequestsPerMinute: number;
  maxTokensPerMinute: number;
  maxConcurrent: number;
}

export const DEFAULT_RATE_LIMITS: RateLimiterConfig = {
  maxRequestsPerMinute: 50,
  maxTokensPerMinute: 100000,
  maxConcurrent: 5,
};

interface RequestRecord {
  timestamp: number;
  tokens: number;
}

export class RateLimiter {
  private config: RateLimiterConfig;
  private requestHistory: RequestRecord[] = [];
  private activeRequests = 0;
  private waitQueue: Array<() => void> = [];

  constructor(config: Partial<RateLimiterConfig> = {}) {
    this.config = { ...DEFAULT_RATE_LIMITS, ...config };
  }

  async acquire(estimatedTokens: number = 1000): Promise<void> {
    if (!Number.isFinite(estimatedTokens) || estimatedTokens < 0) {
      throw new Error('Estimated tokens must be a non-negative number.');
    }

    if (estimatedTokens > this.config.maxTokensPerMinute) {
      throw new Error('Estimated tokens exceed the per-minute token limit.');
    }

    await this.waitForSlot();

    try {
      await this.waitForRateLimit(estimatedTokens);

      this.requestHistory.push({
        timestamp: Date.now(),
        tokens: estimatedTokens,
      });
    } catch (error) {
      this.release();
      throw error;
    }
  }

  release(actualTokens?: number): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);

    if (actualTokens !== undefined && this.requestHistory.length > 0) {
      const lastRequest = this.requestHistory[this.requestHistory.length - 1];

      if (lastRequest) {
        lastRequest.tokens = actualTokens;
      }
    }

    const next = this.waitQueue.shift();

    if (next) {
      next();
    }
  }

  getStatus(): {
    activeRequests: number;
    requestsInWindow: number;
    tokensInWindow: number;
    availableRequests: number;
    availableTokens: number;
  } {
    this.pruneOldRecords();

    const requestsInWindow = this.requestHistory.length;
    const tokensInWindow = this.requestHistory.reduce(
      (sum, request) => sum + request.tokens,
      0
    );

    return {
      activeRequests: this.activeRequests,
      requestsInWindow,
      tokensInWindow,
      availableRequests: Math.max(
        0,
        this.config.maxRequestsPerMinute - requestsInWindow
      ),
      availableTokens: Math.max(
        0,
        this.config.maxTokensPerMinute - tokensInWindow
      ),
    };
  }

  canProceed(estimatedTokens: number = 1000): boolean {
    this.pruneOldRecords();

    const requestsInWindow = this.requestHistory.length;
    const tokensInWindow = this.requestHistory.reduce(
      (sum, request) => sum + request.tokens,
      0
    );

    return (
      this.activeRequests < this.config.maxConcurrent &&
      requestsInWindow < this.config.maxRequestsPerMinute &&
      tokensInWindow + estimatedTokens <= this.config.maxTokensPerMinute
    );
  }

  private async waitForSlot(): Promise<void> {
    while (this.activeRequests >= this.config.maxConcurrent) {
      await new Promise<void>((resolve) => {
        this.waitQueue.push(resolve);
      });
    }

    this.activeRequests++;
  }

  private async waitForRateLimit(
    estimatedTokens: number
  ): Promise<void> {
    while (true) {
      this.pruneOldRecords();

      const requestsInWindow = this.requestHistory.length;
      const tokensInWindow = this.requestHistory.reduce(
        (sum, request) => sum + request.tokens,
        0
      );

      const requestLimitReached =
        requestsInWindow >= this.config.maxRequestsPerMinute;

      const tokenLimitReached =
        tokensInWindow + estimatedTokens >
        this.config.maxTokensPerMinute;

      if (!requestLimitReached && !tokenLimitReached) {
        break;
      }

      if (this.requestHistory.length === 0) {
        break;
      }

      const oldestRequest = this.requestHistory[0];

      if (!oldestRequest) {
        break;
      }

      const expirationTime = oldestRequest.timestamp + 60000;
      const waitTime = expirationTime - Date.now() + 100;

      const delay = Math.min(Math.max(100, waitTime), 5000);

      await new Promise<void>((resolve) => {
        setTimeout(resolve, delay);
      });
    }
  }

  private pruneOldRecords(): void {
    const cutoff = Date.now() - 60000;

    this.requestHistory = this.requestHistory.filter(
      (request) => request.timestamp > cutoff
    );
  }
}

export function withRateLimit<T>(
  rateLimiter: RateLimiter,
  fn: () => Promise<T>,
  estimatedTokens: number = 1000
): Promise<T> {
  return (async () => {
    await rateLimiter.acquire(estimatedTokens);

    try {
      return await fn();
    } finally {
      rateLimiter.release();
    }
  })();
}

export const globalRateLimiter = new RateLimiter();
