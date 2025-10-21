import type { Comment } from '../collectors/github-comments';
import type { CommandConfig, SynthesisMode } from '../triggers/command-parser';

/**
 * Build the Gemini synthesis prompt using collected comments and configuration.
 */
export function buildSynthesisPrompt(
  comments: Comment[],
  config?: CommandConfig,
): string {
  const aiComments = comments.filter((comment) => comment.isAIReview);
  const humanComments = comments.filter((comment) => !comment.isAIReview);

  const commentSections = [
    buildSection('AI Code Reviews', aiComments, (comment, index) => (
      `## Review ${index + 1}: ${comment.botName ?? comment.author}\n` +
      `Posted: ${comment.createdAt}\n\n` +
      `${comment.body}\n\n---\n`
    )),
    buildSection('Human Comments', humanComments, (comment, index) => (
      `## Comment ${index + 1}: @${comment.author}\n` +
      `Posted: ${comment.createdAt}\n\n` +
      `${comment.body}\n\n---\n`
    )),
  ].filter(Boolean).join('\n');

  const synthesisMode = config?.synthesisMode ?? 'comprehensive';
  const instructions = getModeInstructions(synthesisMode);

  const specificBotsNote = config?.specificBots && config.specificBots.length > 0
    ? `Note: The user requested focus on the following reviewers: ${config.specificBots.join(', ')}`
    : '';

  const keywordsNote = config?.keywords && config.keywords.length > 0
    ? `Note: Only comments containing the following keywords were included: ${config.keywords.join(', ')}`
    : '';

  return [
    'You are ReviewSync, an expert code review synthesizer.',
    'Analyze the provided comments and craft a single actionable summary for the pull request.',
    '',
    `# Context\nThis pull request has ${comments.length} relevant comment(s).\n- AI reviews: ${aiComments.length}\n- Human comments: ${humanComments.length}`,
    specificBotsNote,
    keywordsNote,
    '',
    '# Input Comments',
    commentSections || 'No comments were supplied.',
    '',
    '# Task',
    instructions,
    '',
    '# Guidelines',
    '1. De-duplicate overlapping feedback; avoid repeating the same issue.',
    '2. Highlight consensus when multiple reviewers raise the same point.',
    '3. Cite the reviewer(s) for each issue (`Reviewer: name`).',
    '4. Provide GitHub markdown with emoji section headers.',
    '5. Be precise: mention file names, functions, or lines when available.',
    '6. Keep the summary concise and outcome-oriented.',
  ].filter(Boolean).join('\n');
}

function buildSection(
  title: string,
  comments: Comment[],
  formatter: (comment: Comment, index: number) => string,
): string | null {
  if (comments.length === 0) {
    return null;
  }

  const rendered = comments.map((comment, index) => formatter(comment, index)).join('\n');
  return `# ${title}\n\n${rendered}`;
}

function getModeInstructions(mode: SynthesisMode): string {
  switch (mode) {
    case 'issues-only':
      return [
        'Focus exclusively on critical and important issues.',
        'Format the response with two sections:',
        '## 🚨 Critical Issues',
        '## ⚠️ Important Issues',
        'Ignore suggestions or positive feedback.',
      ].join('\n');

    case 'suggestions-only':
      return [
        'Provide only non-critical improvements and suggestions.',
        'Use a single section titled:',
        '## 💡 Suggestions & Improvements',
        'Group related suggestions together.',
      ].join('\n');

    case 'comprehensive':
    default:
      return [
        'Deliver a comprehensive synthesis with the following sections:',
        '## 🎯 Review Overview',
        '## 🚨 Critical Issues',
        '## ⚠️ Important Issues',
        '## 💡 Suggestions',
        '## ✅ Positive Feedback',
        '## 🔀 Conflicting Feedback (include only when disagreements exist)',
      ].join('\n');
  }
}
