import type { Comment } from '../collectors/github-comments';
import type { TriggerContext } from '../types';

/**
 * Build the GitHub comment markdown for the ReviewSync summary.
 */
export function formatSynthesisComment(
  synthesis: string,
  comments: Comment[],
  trigger: TriggerContext,
  totalBeforeFilter: number,
): string {
  const { aiReviews, humanComments } = partitionComments(comments);
  const reviewerLines = [
    ...aiReviews.map((comment) => `- **${comment.botName ?? comment.author}** ([view](${comment.htmlUrl}))`),
    ...humanComments.map((comment) => `- @${comment.author} ([view](${comment.htmlUrl}))`),
  ];

  const triggerDetails = [
    `- **Trigger:** ${describeTrigger(trigger)}`,
    `- **AI Reviews:** ${aiReviews.length}`,
    `- **Human Comments:** ${humanComments.length}`,
    `- **Total Collected:** ${totalBeforeFilter}`,
    `- **Generated:** ${new Date().toUTCString()}`,
    '- **Model:** Gemini 2.0 Flash',
  ];

  if (trigger.commandWarnings && trigger.commandWarnings.length > 0) {
    triggerDetails.push(`- **Command Warnings:** ${trigger.commandWarnings.join(', ')}`);
  }

  const reviewerList = reviewerLines.length > 0
    ? reviewerLines.join('\n')
    : '_No comments met the filter criteria._';

  const commandReference = [
    '- `@reviewsync` — Synthesize AI reviews',
    '- `@reviewsync all` — Include human comments',
    '- `@reviewsync claude coderabbit` — Specific bots',
    '- `@reviewsync issues` — Critical issues only',
    '- `@reviewsync keywords: security auth` — Filter by keyword',
  ].join('\n');

  return [
    '## 🎯 AI Review Consensus',
    '',
    synthesis.trim(),
    '',
    '---',
    '',
    '<details>',
    '<summary>📊 Synthesis Details</summary>',
    '',
    `### Comments Analyzed (${comments.length})`,
    reviewerList,
    '',
    '### Synthesis Info',
    triggerDetails.join('\n'),
    '',
    '### Commands',
    commandReference,
    '',
    '</details>',
    '',
    '---',
    '<sub>🤖 Powered by ReviewSync</sub>',
  ].join('\n');
}

function partitionComments(comments: Comment[]): { aiReviews: Comment[]; humanComments: Comment[] } {
  const aiReviews: Comment[] = [];
  const humanComments: Comment[] = [];

  comments.forEach((comment) => {
    if (comment.isAIReview) {
      aiReviews.push(comment);
    } else {
      humanComments.push(comment);
    }
  });

  return { aiReviews, humanComments };
}

function describeTrigger(trigger: TriggerContext): string {
  switch (trigger.mode) {
    case 'auto':
      return `Automatic (delay ${trigger.delay ?? 0}s)`;
    case 'manual':
      return 'Manual workflow dispatch';
    case 'command':
      return 'Command (@reviewsync)';
    case 'reaction':
      return `Reaction (${trigger.triggeredBy ?? 'unknown'})`;
    default:
      return trigger.mode;
  }
}
