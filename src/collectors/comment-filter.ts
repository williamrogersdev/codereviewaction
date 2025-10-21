import type { Comment } from './github-comments';
import type { CommandConfig } from '../triggers/command-parser';

export interface FilterResult {
  comments: Comment[];
  totalBeforeFilter: number;
}

/**
 * Apply command-driven filters to the collected comments.
 *
 * @param comments Comment collection
 * @param config Optional configuration from parsed command or trigger defaults
 */
export function filterComments(
  comments: Comment[],
  config?: CommandConfig,
): FilterResult {
  if (!config) {
    const aiOnly = comments.filter((comment) => comment.isAIReview);
    return {
      comments: aiOnly,
      totalBeforeFilter: comments.length,
    };
  }

  let filtered = comments.slice();

  if (config.includeAI && !config.includeHuman) {
    filtered = filtered.filter((comment) => comment.isAIReview);
  } else if (config.includeHuman && !config.includeAI) {
    filtered = filtered.filter((comment) => !comment.isAIReview);
  } else if (!config.includeAI && !config.includeHuman) {
    filtered = [];
  }

  if (config.specificBots && config.specificBots.length > 0) {
    const allowed = new Set(config.specificBots.map((bot) => bot.toLowerCase()));
    filtered = filtered.filter((comment) => (
      comment.author && allowed.has(comment.author.toLowerCase())
    ));
  }

  if (config.keywords && config.keywords.length > 0) {
    const keywords = config.keywords.map((keyword) => keyword.toLowerCase());
    filtered = filtered.filter((comment) => {
      const body = comment.body.toLowerCase();
      return keywords.some((keyword) => body.includes(keyword));
    });
  }

  return {
    comments: filtered,
    totalBeforeFilter: comments.length,
  };
}
