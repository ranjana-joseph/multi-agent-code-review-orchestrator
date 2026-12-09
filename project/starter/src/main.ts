
import * as dotenv from 'dotenv';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { CodeReviewOrchestrator } from './orchestrator';
import { ReportGenerator } from './utils/report-generator';

dotenv.config();

async function main() {
  const [owner, repo, prStr] = process.argv.slice(2);

  if (!owner || !repo || !prStr) {
    console.error('Usage: npm run dev -- <owner> <repo> <pr-number>');
    process.exitCode = 1;
    return;
  }

  const prNumber = Number(prStr);

  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    console.error('Error: Pull request number must be a positive integer.');
    process.exitCode = 1;
    return;
  }

  const hasAnthropicAuth = Boolean(process.env.ANTHROPIC_API_KEY);
  const hasAwsAuth = Boolean(
    process.env.AWS_ACCESS_KEY_ID &&
    process.env.AWS_SECRET_ACCESS_KEY
  );

  if (hasAwsAuth && !hasAnthropicAuth) {
    if (!process.env.AWS_REGION) {
      console.error('Error: AWS_REGION is required for Bedrock.');
      process.exitCode = 1;
      return;
    }

    console.log('Using AWS Bedrock authentication');
  } else if (hasAnthropicAuth) {
    console.log('Using Anthropic API authentication');
  } else {
    console.error(
      'Authentication required: configure ANTHROPIC_API_KEY or AWS credentials.'
    );
    process.exitCode = 1;
    return;
  }

  const model = process.env.ANTHROPIC_MODEL;

  if (!model) {
    console.error('Error: ANTHROPIC_MODEL is required.');
    process.exitCode = 1;
    return;
  }

  try {
    console.log(`Starting review of ${owner}/${repo}#${prNumber}`);

    const orchestrator = new CodeReviewOrchestrator({ model });

    const report = await orchestrator.reviewPullRequest(
      owner,
      repo,
      prNumber
    );

    const generator = new ReportGenerator();

    const markdown = generator.generateMarkdownReport(report);
    const html = generator.generateHTMLReport(report);
    const json = generator.generateJSONReport(report);

    const reportsDirectory = path.resolve(
      process.env.PROJECT_ROOT || process.cwd(),
      'reports'
    );

    await mkdir(reportsDirectory, { recursive: true });

    const filename = `${owner}_${repo}_${prNumber}`;

    await Promise.all([
      writeFile(path.join(reportsDirectory, `${filename}.md`), markdown, 'utf8'),
      writeFile(path.join(reportsDirectory, `${filename}.html`), html, 'utf8'),
      writeFile(path.join(reportsDirectory, `${filename}.json`), json, 'utf8'),
    ]);

    console.log('Review completed successfully.');
    console.log(`Reports saved in: ${reportsDirectory}`);
  } catch (error) {
    console.error(
      'Review failed:',
      error instanceof Error ? error.message : error
    );
    process.exitCode = 1;
  }
}

main();
