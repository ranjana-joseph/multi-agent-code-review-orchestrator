import { describe, it, expect } from 'vitest';
import { zodToJsonSchema } from 'zod-to-json-schema';
import {
  CodeQualityResultSchema,
  TestCoverageResultSchema,
  RefactoringSuggestionSchema,
  ReviewReportSchema,
} from '../src/types/index.js';

const quality = {
  file: 'src/app.ts',
  issues: [{
    line: 10,
    severity: 'high',
    category: 'security',
    description: 'Input is not validated.',
    suggestion: 'Validate the input.'
  }],
  overallScore: 80,
  summary: 'One issue found.'
};

const coverage = {
  file: 'src/app.ts',
  hasTests: true,
  testFiles: ['tests/app.test.ts'],
  untestedPaths: [{
    type: 'function',
    location: 'saveTodo',
    priority: 'medium',
    reasoning: 'The error path is not tested.',
    suggestedTest: 'Test an invalid input.'
  }],
  coverageEstimate: 75,
  summary: 'Some paths need tests.'
};

const refactoring = {
  file: 'src/app.ts',
  suggestions: [{
    type: 'extract-function',
    location: 'saveTodo',
    impact: 'medium',
    description: 'The function is too long.',
    before: 'Long inline logic',
    after: 'Extracted helper function',
    benefits: 'Improves readability.'
  }],
  summary: 'One improvement suggested.'
};

const report = {
  pullRequest: { owner: 'udacity', repo: 'cd14715-simple-todo-app', number: 1 },
  fileReviews: [{
    file: 'src/app.ts',
    codeQuality: quality,
    testCoverage: coverage,
    refactorings: refactoring
  }],
  summary: {
    totalFiles: 1,
    overallScore: 80,
    criticalIssues: 0,
    highPriorityTests: 0,
    refactoringOpportunities: 1
  },
  recommendations: [{
    priority: 'medium',
    category: 'security',
    description: 'Validate user input.',
    files: ['src/app.ts']
  }],
  metadata: {
    analyzedAt: new Date().toISOString(),
    duration: 100,
    agentVersions: { orchestrator: '1.0' }
  }
};

describe('Zod schema validation', () => {
  it('accepts valid code quality results', () => {
    expect(CodeQualityResultSchema.safeParse(quality).success).toBe(true);
  });

  it('accepts valid test coverage results', () => {
    expect(TestCoverageResultSchema.safeParse(coverage).success).toBe(true);
  });

  it('accepts valid refactoring results', () => {
    expect(RefactoringSuggestionSchema.safeParse(refactoring).success).toBe(true);
  });

  it('accepts a valid complete review report', () => {
    expect(ReviewReportSchema.safeParse(report).success).toBe(true);
  });

  it('rejects invalid severity values', () => {
    const invalid = {
      ...quality,
      issues: [{ ...quality.issues[0], severity: 'urgent' }]
    };
    expect(CodeQualityResultSchema.safeParse(invalid).success).toBe(false);
  });

  it('rejects missing required fields', () => {
    expect(ReviewReportSchema.safeParse({ pullRequest: {} }).success).toBe(false);
  });

  it('accepts score boundaries of 0 and 100', () => {
    expect(CodeQualityResultSchema.safeParse({
      ...quality, overallScore: 0, issues: []
    }).success).toBe(true);
    expect(CodeQualityResultSchema.safeParse({
      ...quality, overallScore: 100, issues: []
    }).success).toBe(true);
  });

  it('accepts empty findings arrays', () => {
    expect(CodeQualityResultSchema.safeParse({
      ...quality, issues: []
    }).success).toBe(true);
  });

  it('exports a JSON-compatible schema', () => {
    const jsonSchema = zodToJsonSchema(ReviewReportSchema, 'ReviewReport');
    expect(jsonSchema).toBeDefined();
    expect(jsonSchema).toHaveProperty('$ref');
    expect(jsonSchema).toHaveProperty('definitions.ReviewReport.type', 'object');
    expect(jsonSchema).toHaveProperty('definitions.ReviewReport.properties');
  });
});
