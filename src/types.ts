import type { getOctokit } from '@actions/github';
import type { CommandConfig } from './triggers/command-parser';

export type TriggerMode = 'auto' | 'manual' | 'command' | 'reaction';

export interface TriggerContext {
  mode: TriggerMode;
  delay?: number;
  config?: CommandConfig;
  commandWarnings?: string[];
  triggeredBy?: string;
}

export type OctokitClient = ReturnType<typeof getOctokit>;
