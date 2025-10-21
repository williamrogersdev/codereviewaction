import { strict as assert } from 'assert';

export type SynthesisMode = 'comprehensive' | 'issues-only' | 'suggestions-only';

export interface CommandConfig {
  includeAI: boolean;
  includeHuman: boolean;
  specificBots?: string[];
  keywords?: string[];
  synthesisMode?: SynthesisMode;
}

export interface ParsedCommand {
  config: CommandConfig;
  unknownTokens: string[];
}

const COMMAND_KEYWORDS = new Set([
  'all',
  'human',
  'humans',
  'ai',
  'bots',
  'issues',
  'critical',
  'suggestions',
  'improvements',
  'comprehensive',
  'full',
  'keywords:',
  'filter:',
  'analyze',
  'synthesis',
]);

const BOT_ALIAS_MAP: Record<string, string> = {
  claude: 'claude-bot',
  coderabbit: 'coderabbitai[bot]',
  gemini: 'gemini-code-assist[bot]',
  copilot: 'github-copilot[bot]',
  codex: 'chatgpt-codex-connector[bot]',
  chatgpt: 'chatgpt-codex-connector[bot]',
};

/**
 * Parse an @reviewsync command body into a configuration object and unknown tokens.
 *
 * @param commentBody Raw comment body containing the @reviewsync command.
 */
export function parseCommand(commentBody: string): ParsedCommand | null {
  if (!commentBody) {
    return null;
  }

  const commandMatch = commentBody.match(/(@|\/)reviewsync(?:\s+(.*))?/i);
  if (!commandMatch) {
    return null;
  }

  const args = (commandMatch[2] ?? '').trim();

  const config: CommandConfig = {
    includeAI: true,
    includeHuman: false,
  };

  if (!args) {
    return { config, unknownTokens: [] };
  }

  const tokens = args.split(/\s+/);
  const unknownTokens: string[] = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i].toLowerCase();

    switch (token) {
      case 'all':
        config.includeAI = true;
        config.includeHuman = true;
        break;

      case 'human':
      case 'humans':
        config.includeAI = false;
        config.includeHuman = true;
        break;

      case 'ai':
      case 'bots':
        config.includeAI = true;
        config.includeHuman = false;
        break;

      case 'issues':
      case 'critical':
        config.synthesisMode = 'issues-only';
        break;

      case 'suggestions':
      case 'improvements':
        config.synthesisMode = 'suggestions-only';
        break;

      case 'comprehensive':
      case 'full':
        config.synthesisMode = 'comprehensive';
        break;

      case 'analyze':
      case 'synthesis':
        // Explicit execution keywords; no-op for configuration.
        break;

      case 'keywords:':
      case 'filter:': {
        const keywords: string[] = [];
        i += 1;
        while (i < tokens.length && !COMMAND_KEYWORDS.has(tokens[i].toLowerCase()) && !BOT_ALIAS_MAP[tokens[i].toLowerCase()]) {
          keywords.push(tokens[i]);
          i += 1;
        }
        i -= 1; // compensate outer loop increment
        if (keywords.length > 0) {
          config.keywords = keywords;
        } else {
          unknownTokens.push(token);
        }
        break;
      }

      default: {
        const botLogin = BOT_ALIAS_MAP[token];
        if (botLogin) {
          if (!config.specificBots) {
            config.specificBots = [];
          }
          if (!config.specificBots.includes(botLogin)) {
            config.specificBots.push(botLogin);
          }
        } else if (/^[a-z0-9\-\[\]_]+$/.test(token)) {
          // Treat as direct bot login
          if (!config.specificBots) {
            config.specificBots = [];
          }
          if (!config.specificBots.includes(token)) {
            config.specificBots.push(token);
          }
        } else {
          unknownTokens.push(token);
        }
        break;
      }
    }
  }

  return { config, unknownTokens };
}

/**
 * Utility for runtime assertions in tests and manual debugging.
 */
export function invariant(condition: unknown, message: string): asserts condition {
  assert(condition, message);
}
