// Build the right Client from the parsed Config.

import type { Config } from '../config/config.js';
import { getKimiCodeAccessToken, KIMI_CODE_BASE_URL, kimiCommonHeaders } from '../auth/kimiCode.js';
import { AnthropicClient } from './anthropic.js';
import { CLAUDE_CODE_DEFAULT_MODEL, ClaudeCodeClient } from './claudeCode.js';
import type { Client } from './client.js';
import { GeminiClient } from './gemini.js';
import { OllamaClient } from './ollama.js';
import { OpenAIClient } from './openai.js';
import { getOpenAISchemeProvider } from './providerRegistry.js';
import {
  ANTHROPIC_DEFAULT_BASE_URL,
  ANTHROPIC_DEFAULT_MODEL,
  DAHL_DEFAULT_BASE_URL,
  DAHL_DEFAULT_MODEL,
  DEEPSEEK_DEFAULT_BASE_URL,
  DEEPSEEK_DEFAULT_MODEL,
  GEMINI_DEFAULT_BASE_URL,
  GEMINI_DEFAULT_MODEL,
  GROQ_DEFAULT_BASE_URL,
  GROQ_DEFAULT_MODEL,
  KIMI_DEFAULT_BASE_URL,
  KIMI_DEFAULT_MAX_TOKENS,
  KIMI_DEFAULT_MODEL,
  NARAYA_DEFAULT_BASE_URL,
  NARAYA_DEFAULT_MODEL,
  OPENAI_DEFAULT_BASE_URL,
  OPENAI_DEFAULT_MODEL,
  OPENROUTER_DEFAULT_BASE_URL,
  OPENROUTER_DEFAULT_MODEL,
} from './providers.js';

export function newFromConfig(cfg: Config): Client {
  // Generation knobs shared by the OpenAI-compatible backends. temperature is
  // sent only to models that accept it (see OpenAIClient.encodeRequest).
  const gen = { temperature: cfg.temperature, maxTokens: cfg.max_tokens };

  // OpenCode-aligned OpenAI-scheme presets (xai, mistral, togetherai, …).
  const openaiPreset = getOpenAISchemeProvider(cfg.backend);
  if (openaiPreset) {
    if (!cfg.api_key) {
      throw new Error(
        `${openaiPreset.id} backend requires api_key or ${openaiPreset.envKeys[0] ?? 'API_KEY'}`,
      );
    }
    return new OpenAIClient(
      cfg.base_url || openaiPreset.baseURL,
      cfg.api_key,
      cfg.model || openaiPreset.defaultModel,
      openaiPreset.id,
      openaiPreset.headers ?? {},
      gen,
    );
  }

  switch (cfg.backend) {
    case 'ollama':
    case '':
      // numCtx is undefined here; cli/index.ts applies the probed window via
      // setNumCtx after startup. gen forwards the user's temperature/max_tokens
      // so the local backend honors them like every hosted backend does.
      return new OllamaClient(cfg.base_url, cfg.model, undefined, gen);
    case 'lmstudio':
      return OpenAIClient.lmStudio(cfg.base_url, cfg.model, gen);
    case 'openai':
      if (!cfg.api_key) {
        throw new Error('openai backend requires api_key or OPENAI_API_KEY');
      }
      return new OpenAIClient(
        cfg.base_url || OPENAI_DEFAULT_BASE_URL,
        cfg.api_key,
        cfg.model || OPENAI_DEFAULT_MODEL,
        'openai',
        {},
        gen,
      );
    case 'openai-compat':
      if (!cfg.base_url) {
        throw new Error('openai-compat backend requires base_url');
      }
      return new OpenAIClient(cfg.base_url, cfg.api_key, cfg.model, 'openai-compat', {}, gen);
    case 'kimi':
      if (!cfg.api_key) {
        throw new Error('kimi backend requires api_key or MOONSHOT_API_KEY');
      }
      return new OpenAIClient(
        cfg.base_url || KIMI_DEFAULT_BASE_URL,
        cfg.api_key,
        cfg.model || KIMI_DEFAULT_MODEL,
        'kimi',
        {},
        // Kimi can't be tuned down via temperature (locked to 1), so default a
        // response cap to keep it from narrating unbounded; user override wins.
        { temperature: cfg.temperature, maxTokens: cfg.max_tokens ?? KIMI_DEFAULT_MAX_TOKENS },
      );
    case 'kimi-code':
      // Subscription login: bearer token comes from the OAuth store and is
      // refreshed per request, so no api_key is needed (or persisted).
      return new OpenAIClient(
        cfg.base_url || KIMI_CODE_BASE_URL,
        '',
        cfg.model || 'kimi-for-coding',
        'kimi-code',
        kimiCommonHeaders(),
        { temperature: cfg.temperature, maxTokens: cfg.max_tokens ?? KIMI_DEFAULT_MAX_TOKENS },
      ).withAuthProvider(getKimiCodeAccessToken);
    case 'claude-code':
      return new ClaudeCodeClient(cfg.model || CLAUDE_CODE_DEFAULT_MODEL);
    case 'groq':
      if (!cfg.api_key) {
        throw new Error('groq backend requires api_key or GROQ_API_KEY');
      }
      return new OpenAIClient(
        cfg.base_url || GROQ_DEFAULT_BASE_URL,
        cfg.api_key,
        cfg.model || GROQ_DEFAULT_MODEL,
        'groq',
        {},
        gen,
      );
    case 'openrouter':
      if (!cfg.api_key) {
        throw new Error('openrouter backend requires api_key or OPENROUTER_API_KEY');
      }
      return new OpenAIClient(
        cfg.base_url || OPENROUTER_DEFAULT_BASE_URL,
        cfg.api_key,
        cfg.model || OPENROUTER_DEFAULT_MODEL,
        'openrouter',
        {
          'HTTP-Referer': 'https://github.com/pentesterflow/agent',
          'X-OpenRouter-Title': 'PentesterFlow',
        },
        gen,
      );
    case 'deepseek':
      if (!cfg.api_key) {
        throw new Error('deepseek backend requires api_key or DEEPSEEK_API_KEY');
      }
      return new OpenAIClient(
        cfg.base_url || DEEPSEEK_DEFAULT_BASE_URL,
        cfg.api_key,
        cfg.model || DEEPSEEK_DEFAULT_MODEL,
        'deepseek',
        {},
        gen,
      );
    case 'naraya':
      if (!cfg.api_key) {
        throw new Error('naraya backend requires api_key or NARAYA_API_KEY');
      }
      return new OpenAIClient(
        cfg.base_url || NARAYA_DEFAULT_BASE_URL,
        cfg.api_key,
        cfg.model || NARAYA_DEFAULT_MODEL,
        'naraya',
        {},
        gen,
      );
    case 'dahl':
      if (!cfg.api_key) {
        throw new Error('dahl backend requires api_key or DAHL_API_KEY');
      }
      return new OpenAIClient(
        cfg.base_url || DAHL_DEFAULT_BASE_URL,
        cfg.api_key,
        cfg.model || DAHL_DEFAULT_MODEL,
        'dahl',
        {},
        gen,
      );
    case 'gemini':
      if (!cfg.api_key) {
        throw new Error('gemini backend requires api_key or GEMINI_API_KEY');
      }
      return new GeminiClient(
        cfg.base_url || GEMINI_DEFAULT_BASE_URL,
        cfg.api_key,
        cfg.model || GEMINI_DEFAULT_MODEL,
        // Forward the optional thinking budget so the user can cap/disable
        // Gemini's internal thinking pass — its main latency driver.
        { ...gen, thinkingBudget: cfg.gemini_thinking_budget },
      );
    case 'anthropic':
      if (!cfg.api_key) {
        throw new Error('anthropic backend requires api_key or ANTHROPIC_API_KEY');
      }
      return new AnthropicClient(
        cfg.base_url || ANTHROPIC_DEFAULT_BASE_URL,
        cfg.api_key,
        cfg.model || ANTHROPIC_DEFAULT_MODEL,
        gen,
      );
    default: {
      // OpenAI-scheme presets are handled above via isOpenAISchemeProvider.
      // Anything else is a config/schema desync.
      throw new Error(`unknown backend: ${String(cfg.backend)}`);
    }
  }
}
