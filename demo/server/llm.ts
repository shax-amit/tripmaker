// Production model access: Claude through Netlify AI Gateway.
// On Netlify (functions and `netlify dev`) the gateway sets ANTHROPIC_API_KEY and ANTHROPIC_BASE_URL,
// so no key is stored in the project. Usage is billed to the Netlify account's credits.
// The gateway only works after the site has had at least one production deploy.

import Anthropic from '@anthropic-ai/sdk'
import type { UserPreferences } from '../src/lib/types'
import { listOr, sampleWorld, SAMPLE_DESTINATIONS, SAMPLE_ORIGINS } from '../src/lib/places'
import { researchTrip } from './agents'
import { gatewayErrorCode } from './handlers'
import type { Llm, Research } from './agents'

// Haiku 5.5 is fast and about 20 times cheaper than Sonnet 5.5 through AI Gateway, which matters on the
// Free plan's 300 credits a month. Set TRIPMAKER_AI_MODEL (for example claude-sonnet-5-5) to change it.
export const DEFAULT_MODEL = 'claude-haiku-5-5'

export function anthropicLlm(model: string): Llm {
  const client = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    baseURL: process.env.ANTHROPIC_BASE_URL || undefined,
    timeout: 180_000,
    maxRetries: 2,
  })
  return async ({ system, prompt, tool, maxTokens }) => {
    const res = await client.messages.create({
      model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: prompt }],
      tools: [tool as Anthropic.Tool],
      tool_choice: { type: 'tool', name: tool.name },
    })
    const block = res.content.find((b) => b.type === 'tool_use')
    if (!block || block.type !== 'tool_use') throw new Error('The model did not return a result.')
    if (res.stop_reason === 'max_tokens') throw new Error('The model ran out of space for its answer.')
    return block.input
  }
}

/**
 * The research step for the background planner. With AI Gateway available, the AI agents research
 * every trip. Without it, trips between the sample cities still plan on sample data (returns null).
 */
export function createResearch(env: Record<string, string | undefined> = process.env) {
  if (!env.ANTHROPIC_API_KEY) {
    return async (p: UserPreferences): Promise<Research | null> => {
      if (sampleWorld(p.originCode, p.destinationCode)) return null
      const sampleOnly = `only trips from ${listOr(SAMPLE_ORIGINS)} to ${listOr(SAMPLE_DESTINATIONS)} can be planned.`
      throw new Error(
        env.NETLIFY_DEV === 'true'
          ? `The AI agents are not connected on this computer, so ${sampleOnly} To use them locally, link the project to Netlify once: ` +
              'npx netlify-cli login, then npx netlify-cli link.'
          : `The AI agents are not available on this site (Netlify AI Gateway is off), so ${sampleOnly}`,
      )
    }
  }
  const model = env.TRIPMAKER_AI_MODEL || DEFAULT_MODEL
  return withSampleFallback(env, (p) => researchTrip(p, anthropicLlm(model), model))
}

/**
 * Under `netlify dev`, AI Gateway can refuse local calls (Free plan, or a changing IP address).
 * Then trips between the sample cities still plan on the sample data, so local testing keeps working.
 * Deployed sites never fall back: there the error is shown, so a broken AI setup is noticed.
 */
export function withSampleFallback(
  env: Record<string, string | undefined>,
  research: (p: UserPreferences) => Promise<Research | null>,
) {
  return async (p: UserPreferences): Promise<Research | null> => {
    try {
      return await research(p)
    } catch (e) {
      const local = env.NETLIFY_DEV === 'true' && ['free_direct_disabled', 'mismatched_client_ip'].includes(gatewayErrorCode(e))
      if (local && sampleWorld(p.originCode, p.destinationCode)) {
        console.warn(`AI Gateway refused a local call (${gatewayErrorCode(e)}); planning on sample data instead.`)
        return null
      }
      throw e
    }
  }
}
