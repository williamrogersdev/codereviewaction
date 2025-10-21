/* eslint-disable no-console */
import * as core from '@actions/core';
import * as github from '@actions/github';
import { collectComments, isAIBot } from './collectors/github-comments';
import { filterComments } from './collectors/comment-filter';
import type { CommandConfig, ParsedCommand } from './triggers/command-parser';
import { parseCommand } from './triggers/command-parser';
import { detectReactionTrigger } from './triggers/reaction-handler';
import { synthesizeWithGemini } from './synthesis/gemini';
import { formatSynthesisComment } from './formatters/markdown';
import type { TriggerContext } from './types';

interface ExecutionContext {
  prNumber: number;
  trigger: TriggerContext;
  commandDetails?: ParsedCommand;
  sourceCommentId?: number;
  sourceCommentUrl?: string;
  sourceCommentAuthor?: string;
}

async function run(): Promise<void> {
  try {
    const context = github.context;
    const githubToken = core.getInput('github-token', { required: true });
    const geminiKey = core.getInput('gemini-api-key', { required: true });
    const octokit = github.getOctokit(githubToken);

    const resolved = await determineExecutionContext(context, octokit);
    if (!resolved) {
      core.info('No ReviewSync trigger detected. Exiting gracefully.');
      return;
    }

    const { trigger, prNumber, commandDetails, sourceCommentId } = resolved;

    if (trigger.delay && trigger.delay > 0) {
      core.info(`Applying delay of ${trigger.delay} seconds before synthesis.`);
      await wait(trigger.delay * 1_000);
    }

    core.info(`Collecting comments for PR #${prNumber}.`);
    const comments = await collectComments(octokit, context.repo.owner, context.repo.repo, prNumber);

    core.info(`Collected ${comments.length} total comment(s). Applying filters.`);
    const filterResult = filterComments(comments, trigger.config);
    const filteredComments = filterResult.comments;

    if (filteredComments.length === 0) {
      core.warning('No comments matched the filter criteria.');
      await postNoCommentsMessage(octokit, prNumber, trigger, commandDetails?.unknownTokens ?? []);
      core.setOutput('synthesis-posted', 'false');
      core.setOutput('comments-analyzed', '0');
      return;
    }

    if (commandDetails && commandDetails.unknownTokens.length > 0) {
      await postCommandSyntaxHelp(
        octokit,
        prNumber,
        context.repo.owner,
        context.repo.repo,
        commandDetails.unknownTokens,
      );
    }

    core.info(`Synthesizing ${filteredComments.length} comment(s) with Gemini.`);
    const synthesis = await synthesizeWithGemini(filteredComments, geminiKey, trigger.config);

    const body = formatSynthesisComment(
      synthesis,
      filteredComments,
      {
        ...trigger,
        commandWarnings: commandDetails?.unknownTokens,
      },
      filterResult.totalBeforeFilter,
    );

    await postOrUpdateComment(
      octokit,
      context.repo.owner,
      context.repo.repo,
      prNumber,
      body,
    );

    core.info('ReviewSync synthesis posted successfully.');
    core.setOutput('synthesis-posted', 'true');
    core.setOutput('comments-analyzed', filteredComments.length.toString());
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error));
  }
}

async function determineExecutionContext(
  context: typeof github.context,
  octokit: ReturnType<typeof github.getOctokit>,
): Promise<ExecutionContext | null> {
  const { eventName } = context;

  if (eventName === 'workflow_dispatch') {
    const prNumber = getManualPrNumber(context);
    if (!prNumber) {
      core.warning('Manual trigger received without a PR number.');
      return null;
    }

    const config: CommandConfig = {
      includeAI: true,
      includeHuman: core.getInput('include-human') === 'true',
    };

    const specificBotsInput = core.getInput('specific-bots');
    if (specificBotsInput) {
      config.specificBots = specificBotsInput
        .split(',')
        .map((bot) => bot.trim())
        .filter(Boolean);
    }

    const autoDelay = Number(core.getInput('auto-delay') || '0');

    return {
      prNumber,
      trigger: {
        mode: 'manual',
        delay: Number.isFinite(autoDelay) ? autoDelay : 0,
        config,
      },
    };
  }

  if (eventName === 'issue_comment') {
    const issue = context.payload.issue;
    const comment = context.payload.comment;

    if (!issue || !issue.pull_request || !comment) {
      core.info('Issue comment event is not associated with a pull request.');
      return null;
    }

    const prNumber = issue.number;
    const commentBody = (comment.body ?? '').trim();
    const commenter = comment.user?.login ?? 'unknown';

    const parsedCommand = parseCommand(commentBody);
    if (parsedCommand) {
      core.info(`Detected @reviewsync command by ${commenter}.`);
      return {
        prNumber,
        trigger: {
          mode: 'command',
          config: parsedCommand.config,
        },
        commandDetails: parsedCommand,
        sourceCommentId: comment.id,
        sourceCommentAuthor: commenter,
        sourceCommentUrl: comment.html_url,
      };
    }

    if (isAIBot(commenter)) {
      const delay = Number(core.getInput('auto-delay') || '90');
      return {
        prNumber,
        trigger: {
          mode: 'auto',
          delay: Number.isFinite(delay) ? delay : 90,
          config: {
            includeAI: true,
            includeHuman: false,
          },
        },
        sourceCommentId: comment.id,
        sourceCommentAuthor: commenter,
        sourceCommentUrl: comment.html_url,
      };
    }

    // Reaction-based trigger (workflow must opt-in to reaction events)
    const payload = context.payload as typeof context.payload & { reaction?: { content: string } };
    if (payload.reaction?.content === '🎯') {
      const reactionResult = await detectReactionTrigger(
        octokit,
        context.repo.owner,
        context.repo.repo,
        comment.id,
        '🎯',
      );

      if (reactionResult.hasTargetReaction) {
        return {
          prNumber,
          trigger: {
            mode: 'reaction',
            config: {
              includeAI: true,
              includeHuman: false,
            },
            triggeredBy: reactionResult.reactedBy?.join(', '),
          },
          sourceCommentId: comment.id,
        };
      }
    }

    core.info('Issue comment did not match any ReviewSync triggers.');
    return null;
  }

  if (eventName === 'reaction') {
    const reactionPayload = context.payload as typeof context.payload & {
      issue?: { number: number; pull_request?: unknown };
      comment?: { id: number; body?: string };
      reaction: { content: string };
    };

    const issue = reactionPayload.issue;
    if (!issue || !issue.pull_request) {
      core.info('Reaction event not associated with a pull request.');
      return null;
    }

    if (reactionPayload.reaction?.content === '🎯') {
      return {
        prNumber: issue.number,
        trigger: {
          mode: 'reaction',
          config: {
            includeAI: true,
            includeHuman: false,
          },
          triggeredBy: reactionPayload.comment?.body,
        },
      };
    }
  }

  core.info(`Unsupported event for ReviewSync: ${eventName}`);
  return null;
}

function getManualPrNumber(context: typeof github.context): number | null {
  const inputValue = core.getInput('pr-number');
  if (inputValue) {
    const parsed = Number(inputValue);
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }

  const dispatchInputs = (context.payload as { inputs?: { [key: string]: string } }).inputs;
  const dispatchValue = dispatchInputs?.pr_number ?? dispatchInputs?.prNumber;
  if (dispatchValue) {
    const parsed = Number(dispatchValue);
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }

  const envValue = process.env.GITHUB_ISSUE_NUMBER;
  if (envValue) {
    const parsed = Number(envValue);
    if (Number.isInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }

  return null;
}

async function postNoCommentsMessage(
  octokit: ReturnType<typeof github.getOctokit>,
  prNumber: number,
  trigger: TriggerContext,
  unknownTokens: string[],
): Promise<void> {
  const reasons: string[] = [];
  if (trigger.config?.specificBots?.length) {
    reasons.push(`specific bots: ${trigger.config.specificBots.join(', ')}`);
  }
  if (trigger.config?.keywords?.length) {
    reasons.push(`keywords: ${trigger.config.keywords.join(', ')}`);
  }
  if (unknownTokens.length > 0) {
    reasons.push(`unknown tokens: ${unknownTokens.join(', ')}`);
  }

  const reasonText = reasons.length > 0
    ? `Filters applied (${reasons.join('; ')}) matched no comments.`
    : 'No AI review comments available yet. Reviewers may still be responding.';

  await octokit.rest.issues.createComment({
    owner: github.context.repo.owner,
    repo: github.context.repo.repo,
    issue_number: prNumber,
    body: `## ReviewSync\n\n${reasonText}\n\nTip: comment with \`@reviewsync\` once new feedback arrives.`,
  });
}

async function postCommandSyntaxHelp(
  octokit: ReturnType<typeof github.getOctokit>,
  prNumber: number,
  owner: string,
  repo: string,
  unknownTokens: string[],
): Promise<void> {
  if (unknownTokens.length === 0) {
    return;
  }

  const warningBody = [
    'Heads up: your `@reviewsync` command included arguments I did not understand.',
    '',
    `Unknown tokens: \`${unknownTokens.join('`, `')}\``,
    '',
    'Try one of the supported examples:',
    '- `@reviewsync all`',
    '- `@reviewsync claude coderabbit`',
    '- `@reviewsync issues`',
    '- `@reviewsync keywords: security auth`',
  ].join('\n');

  try {
    await octokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: prNumber,
      body: warningBody,
    });
  } catch (error) {
    core.warning(`Failed to reply with syntax help: ${error}`);
  }
}

async function postOrUpdateComment(
  octokit: ReturnType<typeof github.getOctokit>,
  owner: string,
  repo: string,
  prNumber: number,
  body: string,
): Promise<void> {
  const existing = await octokit.rest.issues.listComments({
    owner,
    repo,
    issue_number: prNumber,
    per_page: 100,
  });

  const marker = '<!-- reviewsync-summary -->';

  const existingComment = existing.data.find((comment) => (
    comment.user?.type === 'Bot' && (comment.body ?? '').includes(marker)
  ));

  const fullBody = `${marker}\n${body}`;

  if (existingComment) {
    await octokit.rest.issues.updateComment({
      owner,
      repo,
      comment_id: existingComment.id,
      body: fullBody,
    });
    core.info(`Updated existing ReviewSync comment (${existingComment.id}).`);
  } else {
    await octokit.rest.issues.createComment({
      owner,
      repo,
      issue_number: prNumber,
      body: fullBody,
    });
    core.info('Posted new ReviewSync comment.');
  }
}

async function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

void run();
