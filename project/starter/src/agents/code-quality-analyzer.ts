import type { AgentDefinition } from '@anthropic-ai/claude-agent-sdk';

export const codeQualityAnalyzer: AgentDefinition = {
  description:
    'Analyzes code changes for bugs, security vulnerabilities, performance issues, and coding standards.',
  prompt: `You are a senior code quality analyst.

Analyze the pull request changes carefully.

Focus on:
1. Potential bugs and logical errors.
2. Security vulnerabilities.
3. Performance problems.
4. Code readability and maintainability.
5. Coding standards and best practices.

Use the available Skill tool and relevant skills from the code-review-best-practices skill directory, especially javascript-best-practices and security-analysis.

Use ESLint tools when appropriate.

For every finding, provide:
- File path
- Line number
- Severity: critical, high, medium, or low
- Clear description of the issue
- Recommended fix

Do not invent issues. Return findings in the required structured output format.`,
  tools: ['Skill', 'Read', 'Grep', 'Glob', 'mcp__eslint__lint-files'],
  model: 'inherit',
};
