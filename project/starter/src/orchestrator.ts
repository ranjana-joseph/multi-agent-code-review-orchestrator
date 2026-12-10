
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';

import { ReviewReportSchema } from './types/report-types';
import type { ReviewReport } from './types/report-types';

import { codeQualityAnalyzer } from './agents/code-quality-analyzer';
import { testCoverageAnalyzer } from './agents/test-coverage-analyzer';
import { refactoringSuggester } from './agents/refactoring-suggester';

import { orchestratorPrompt } from './prompts';
import { mcpServersConfig } from './config/mcp.config';
import { logger } from './utils/logger';
import { ReviewError, ErrorCodes, withRetry, withTimeout } from './utils';

export interface OrchestratorOptions {
  model?: string;
  maxTurns?: number;
  permissionMode?: 'default' | 'acceptEdits' | 'bypassPermissions' | 'plan';
}

export class CodeReviewOrchestrator {
  private options: OrchestratorOptions;
  private agents: Record<string, AgentDefinition>;

  constructor(options: OrchestratorOptions = {}) {
    this.options = {
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5-20250929',
      maxTurns: 30,
      permissionMode: 'bypassPermissions',
      ...options,
    };

    this.agents = {
      codeQualityAnalyzer,
      testCoverageAnalyzer,
      refactoringSuggester,
    };
  }

  async reviewPullRequest(
    owner: string,
    repo: string,
    prNumber: number
  ): Promise<ReviewReport> {
    const startTime = Date.now();

    if (!owner || !repo || !Number.isInteger(prNumber) || prNumber <= 0) {
      throw new ReviewError(
        'Invalid GitHub pull request details.',
        ErrorCodes.VALIDATION_FAILED
      );
    }

    logger.info(`Starting review for ${owner}/${repo}#${prNumber}`);

    const prompt = `${orchestratorPrompt}

Review this GitHub pull request:
Repository owner: ${owner}
Repository name: ${repo}
Pull request number: ${prNumber}

Use the GitHub MCP tools to retrieve the pull request details and changed files.
Delegate the analysis to all three specialized agents.
Return the complete review report as structured output.

Important output requirements:
- Every fileReviews entry must contain file, codeQuality, testCoverage, and refactorings.
- Every codeQuality object must contain file, issues, overallScore, and summary.
- Every testCoverage object must contain file, hasTests, testFiles, untestedPaths, coverageEstimate, and summary.
- Every refactorings object must contain file, suggestions, and summary.
- Every recommendation must contain priority, category, description, and files.
- metadata.duration must be a number, not a string.
- Do not omit required fields. Use empty arrays when there are no findings.
- Do not invent findings or coverage statistics.`;

    const executeReview = async (): Promise<unknown> => {
      let structuredOutput: unknown;
      const result = query({
      prompt,
      options: {
        model: this.options.model,
        maxTurns: this.options.maxTurns,
        permissionMode: this.options.permissionMode,
        allowedTools: ['Task', 'mcp__github__*', 'mcp__eslint__*'],
        agents: this.agents,
        mcpServers: mcpServersConfig,
        
        outputFormat: {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: {
              pullRequest: {
                type: 'object',
                properties: {
                  owner: { type: 'string' },
                  repo: { type: 'string' },
                  number: { type: 'number' },
                },
                required: ['owner', 'repo', 'number'],
              },
              fileReviews: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    file: { type: 'string' },
                    codeQuality: {
                      type: 'object',
                      properties: {
                        file: { type: 'string' },
                        issues: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              line: { type: 'number' },
                              severity: {
                                type: 'string',
                                enum: ['critical', 'high', 'medium', 'low', 'info'],
                              },
                              category: {
                                type: 'string',
                                enum: ['security', 'performance', 'maintainability', 'style', 'bug-risk', 'best-practice'],
                              },
                              description: { type: 'string' },
                              suggestion: { type: 'string' },
                            },
                            required: ['line', 'severity', 'category', 'description', 'suggestion'],
                          },
                        },
                        overallScore: { type: 'number' },
                        summary: { type: 'string' },
                      },
                      required: ['file', 'issues', 'overallScore', 'summary'],
                    },
                    testCoverage: {
                      type: 'object',
                      properties: {
                        file: { type: 'string' },
                        hasTests: { type: 'boolean' },
                        testFiles: {
                          type: 'array',
                          items: { type: 'string' },
                        },
                        untestedPaths: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              type: {
                                type: 'string',
                                enum: ['function', 'class', 'branch', 'edge-case'],
                              },
                              location: { type: 'string' },
                              priority: {
                                type: 'string',
                                enum: ['critical', 'high', 'medium', 'low'],
                              },
                              reasoning: { type: 'string' },
                              suggestedTest: { type: 'string' },
                            },
                            required: ['type', 'location', 'priority', 'reasoning', 'suggestedTest'],
                          },
                        },
                        coverageEstimate: { type: 'number' },
                        summary: { type: 'string' },
                      },
                      required: ['file', 'hasTests', 'testFiles', 'untestedPaths', 'coverageEstimate', 'summary'],
                    },
                    refactorings: {
                      type: 'object',
                      properties: {
                        file: { type: 'string' },
                        suggestions: {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: {
                              type: {
                                type: 'string',
                                enum: ['extract-function', 'rename', 'modernize', 'simplify', 'pattern-improvement'],
                              },
                              location: { type: 'string' },
                              impact: {
                                type: 'string',
                                enum: ['low', 'medium', 'high'],
                              },
                              description: { type: 'string' },
                              before: { type: 'string' },
                              after: { type: 'string' },
                              benefits: { type: 'string' },
                            },
                            required: ['type', 'location', 'impact', 'description', 'before', 'after', 'benefits'],
                          },
                        },
                        summary: { type: 'string' },
                      },
                      required: ['file', 'suggestions', 'summary'],
                    },
                  },
                  required: ['file', 'codeQuality', 'testCoverage', 'refactorings'],
                },
              },
              summary: {
                type: 'object',
                properties: {
                  totalFiles: { type: 'number' },
                  overallScore: { type: 'number' },
                  criticalIssues: { type: 'number' },
                  highPriorityTests: { type: 'number' },
                  refactoringOpportunities: { type: 'number' },
                },
                required: ['totalFiles', 'overallScore', 'criticalIssues', 'highPriorityTests', 'refactoringOpportunities'],
              },
              recommendations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    priority: {
                      type: 'string',
                      enum: ['critical', 'high', 'medium', 'low'],
                    },
                    category: { type: 'string' },
                    description: { type: 'string' },
                    files: {
                      type: 'array',
                      items: { type: 'string' },
                    },
                  },
                  required: ['priority', 'category', 'description', 'files'],
                },
              },
              metadata: {
                type: 'object',
                properties: {
                  analyzedAt: { type: 'string' },
                  duration: { type: 'number' },
                  agentVersions: {
                    type: 'object',
                    additionalProperties: { type: 'string' },
                  },
                },
                required: ['analyzedAt', 'duration', 'agentVersions'],
              },
            },
            required: [
              'pullRequest',
              'fileReviews',
              'summary',
              'recommendations',
              'metadata',
            ],
          },
        },
      },
    });

      for await (const message of result) {
      if (message.type === 'result' && message.subtype === 'success') {
        structuredOutput = message.structured_output;
      }

      if (message.type === 'result' && message.subtype !== 'success') {
        throw new ReviewError(
          `Review failed: ${message.subtype}`,
          ErrorCodes.AGENT_FAILED
        );
      }
      }

      return structuredOutput;
    };

    const structuredOutput = await withRetry(
      () => withTimeout(executeReview, 300000),
      2
    );

    if (structuredOutput === undefined || structuredOutput === null) {
      throw new ReviewError(
        'The agent did not return structured output.',
        ErrorCodes.STRUCTURED_OUTPUT_FAILED
      );
    }

    if (structuredOutput && typeof structuredOutput === 'object') {
      const output = structuredOutput as Record<string, any>;

      if (output.metadata && typeof output.metadata === 'object') {
        output.metadata.analyzedAt = new Date().toISOString();
        output.metadata.duration = Date.now() - startTime;
        output.metadata.agentVersions ??= {};
      }
    }

    const validation = ReviewReportSchema.safeParse(structuredOutput);

    if (!validation.success) {
      logger.error('Review report validation failed', validation.error);
      throw new ReviewError(
        `Invalid review report: ${validation.error.message}`,
        ErrorCodes.VALIDATION_FAILED
      );
    }

    const report = validation.data;

    logger.info(`Review completed for ${owner}/${repo}#${prNumber}`);

    return report;
  }
}
