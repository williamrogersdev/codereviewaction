import * as core from '@actions/core';
import { GoogleGenerativeAI } from '@google/generative-ai';
import type { Comment } from '../collectors/github-comments';
import type { CommandConfig } from '../triggers/command-parser';
import { buildSynthesisPrompt } from './prompt';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 5_000;

/**
 * Generate a synthesis using Google Gemini.
 *
 * @param comments Comments to include in the synthesis.
 * @param apiKey Gemini API key.
 * @param config Optional synthesis configuration.
 */
export async function synthesizeWithGemini(
  comments: Comment[],
  apiKey: string,
  config?: CommandConfig,
): Promise<string> {
  if (!apiKey) {
    throw new Error('Missing Gemini API key.');
  }

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: 'gemini-2.0-flash-exp',
    generationConfig: {
      temperature: 0.3,
      topP: 0.95,
      topK: 40,
      maxOutputTokens: 8_192,
    },
  });

  const prompt = buildSynthesisPrompt(comments, config);

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const result = await model.generateContent(prompt);
      const text = result.response.text();
      if (!text || !text.trim()) {
        throw new Error('Gemini returned an empty response.');
      }
      return text.trim();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      core.warning(`Gemini synthesis attempt ${attempt} failed: ${message}`);
      if (attempt === MAX_RETRIES) {
        throw error;
      }
      await delay(RETRY_DELAY_MS * attempt);
    }
  }

  throw new Error('Gemini synthesis failed after retries.');
}

async function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
