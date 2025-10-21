import type { OctokitClient } from '../types';

export interface Comment {
  id: number;
  author: string;
  authorType: 'bot' | 'human';
  body: string;
  createdAt: string;
  htmlUrl: string;
  isAIReview: boolean;
  source: 'issue' | 'review';
  botName?: string;
}

const AI_BOT_MAP: Record<string, string> = {
  'coderabbitai[bot]': 'CodeRabbit',
  'claude-bot': 'Claude',
  'gemini-code-assist[bot]': 'Gemini Code Assist',
  'github-copilot[bot]': 'GitHub Copilot',
  'chatgpt-codex-connector[bot]': 'ChatGPT Codex',
};

/**
 * Collect all comments associated with a pull request, including review comments.
 *
 * @param octokit GitHub REST client
 * @param owner Repository owner
 * @param repo Repository name
 * @param prNumber Pull request number
 */
export async function collectComments(
  octokit: OctokitClient,
  owner: string,
  repo: string,
  prNumber: number,
): Promise<Comment[]> {
  const aggregated: Comment[] = [];

  for await (const response of octokit.paginate.iterator(
    octokit.rest.issues.listComments,
    {
      owner,
      repo,
      issue_number: prNumber,
      per_page: 100,
    },
  )) {
    for (const comment of response.data) {
      const login = comment.user?.login ?? 'unknown';
      const isBot = comment.user?.type === 'Bot';
      const botName = AI_BOT_MAP[login];

      aggregated.push({
        id: comment.id,
        author: login,
        authorType: isBot ? 'bot' : 'human',
        body: comment.body ?? '',
        createdAt: comment.created_at ?? '',
        htmlUrl: comment.html_url ?? '',
        isAIReview: Boolean(botName),
        source: 'issue',
        botName,
      });
    }
  }

  for await (const response of octokit.paginate.iterator(
    octokit.rest.pulls.listReviewComments,
    {
      owner,
      repo,
      pull_number: prNumber,
      per_page: 100,
    },
  )) {
    for (const comment of response.data) {
      const login = comment.user?.login ?? 'unknown';
      const isBot = comment.user?.type === 'Bot';
      const botName = AI_BOT_MAP[login];

      aggregated.push({
        id: comment.id,
        author: login,
        authorType: isBot ? 'bot' : 'human',
        body: comment.body ?? '',
        createdAt: comment.created_at ?? '',
        htmlUrl: comment.html_url ?? '',
        isAIReview: Boolean(botName),
        source: 'review',
        botName,
      });
    }
  }

  return aggregated.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function isAIBot(username: string): boolean {
  return Object.prototype.hasOwnProperty.call(AI_BOT_MAP, username);
}

export function friendlyBotName(username: string): string | undefined {
  return AI_BOT_MAP[username];
}
