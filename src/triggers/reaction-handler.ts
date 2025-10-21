import * as core from '@actions/core';
import type { OctokitClient } from '../types';

type IssueCommentReaction = Awaited<
  ReturnType<OctokitClient['rest']['reactions']['listForIssueComment']>
>['data'][number];

export interface ReactionTriggerResult {
  hasTargetReaction: boolean;
  reactedBy?: string[];
}

/**
 * Check whether a comment already has the specified reaction emoji.
 *
 * The GitHub Actions platform does not emit standalone reaction events for
 * public repositories. Instead we lazily inspect reactions on comment events
 * to emulate reaction-based triggers.
 *
 * @param octokit Octokit instance
 * @param owner Repository owner
 * @param repo Repository name
 * @param commentId Comment identifier
 * @param emoji Target emoji (e.g. "🎯")
 */
export async function detectReactionTrigger(
  octokit: OctokitClient,
  owner: string,
  repo: string,
  commentId: number,
  emoji: string,
): Promise<ReactionTriggerResult> {
  try {
    const reactions = await octokit.rest.reactions.listForIssueComment({
      owner,
      repo,
      comment_id: commentId,
      per_page: 100,
    });

    const matchingUsers = reactions.data
      .filter((reaction: IssueCommentReaction) => reaction.content === emoji)
      .map((reaction: IssueCommentReaction) => reaction.user?.login ?? 'unknown');

    return {
      hasTargetReaction: matchingUsers.length > 0,
      reactedBy: matchingUsers,
    };
  } catch (error) {
    core.warning(`Unable to inspect reactions for comment ${commentId}: ${error}`);
    return {
      hasTargetReaction: false,
    };
  }
}
