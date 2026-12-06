import { ToolLoopAgent, isStepCount, tool, type LanguageModel } from 'ai'
import { groq } from '@ai-sdk/groq'
import { google } from '@ai-sdk/google'
import { z } from 'zod'
import type { Address } from 'viem'
import { verifyAgent } from '@agentag/core'
import { payOnce, type AgentKeys } from 'agent/pay'

// The demo agent's brain: an LLM decides whether a purchase is worth making and allowed by its
// own mandate before it pays. The merchant's guard still checks every request, so a bad decision
// cannot spend outside the mandate; the agent just learns to not even try.
// Tried in order, each only when its key is set: Groq, then Gemini, then Vercel AI Gateway.
// A provider that errors (rate limit, outage) hands the task to the next one.
type Candidate = { label: string; model: LanguageModel }
export function models(): Candidate[] {
  const list: Candidate[] = []
  if (process.env.GROQ_API_KEY) {
    const id = process.env.AGENT_GROQ_MODEL || 'openai/gpt-oss-120b'
    list.push({ label: `groq/${id}`, model: groq(id) })
  }
  if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    const id = process.env.AGENT_GEMINI_MODEL || 'gemini-flash-latest'
    list.push({ label: `google/${id}`, model: google(id) })
  }
  const gateway = process.env.AGENT_MODEL || 'anthropic/claude-haiku-5.5'
  if (process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || !list.length) list.push({ label: gateway, model: gateway })
  return list
}
export const MODEL = models().map((m) => m.label).join(' → ')

export type Step = { tool: string; input: unknown; output: unknown }

export async function runAgent(opts: { task: string; keys: AgentKeys; merchant: string; mandate: Address; topic: string; rpcUrl?: string }) {
  let lastError: unknown
  for (const candidate of models()) {
    try {
      return { ...(await runWith(candidate, opts)), model: candidate.label }
    } catch (err) {
      console.error(`agent model ${candidate.label} failed`, (err as Error).message)
      lastError = err
    }
  }
  throw lastError
}

async function runWith(candidate: Candidate, opts: Parameters<typeof runAgent>[0]) {
  const { keys } = opts
  // one payment per run, whatever the model asks for
  let paid = false
  const agent = new ToolLoopAgent({
    model: candidate.model,
    stopWhen: isStepCount(6),
    instructions: [
      `You are ${keys.name}, an AI agent that buys market data for your owner with your own Hedera wallet.`,
      'Your owner signed a mandate on Sepolia that caps your spending and lists the hosts you may pay. Merchants refuse you outside it.',
      `Known merchant: ${opts.merchant}/signal sells an HBAR price signal for 0.001 HBAR over x402.`,
      'Before paying anyone, call check_mandate with the host you want to pay. Only call buy_data if the mandate allows that host and amount.',
      'If the mandate does not allow it, do not pay: explain which check stopped you and what your owner could change.',
      'Never pay more than once per task. Answer in two or three short sentences.',
    ].join('\n'),
    tools: {
      check_mandate: tool({
        description: 'Check your own identity, mandate, spending cap and owner record before paying a host.',
        inputSchema: z.object({ host: z.string().describe('hostname you want to pay, e.g. agentag-merchant.vercel.app'), tinybars: z.number().int().positive().describe('price in tinybars; 0.001 HBAR is 100000') }),
        execute: async ({ host, tinybars }) => {
          const v = await verifyAgent({ name: keys.name, mandateAddress: opts.mandate, topicId: opts.topic, host, amount: BigInt(tinybars), rpcUrl: opts.rpcUrl })
          return {
            allowed: v.allowed,
            failed: v.checks.filter((c) => !c.ok && !c.optional).map((c) => c.label),
            scope: v.mandate?.scope ?? [],
            remainingTinybars: v.mandate && v.reputation ? (v.mandate.cap - v.reputation.spent).toString() : '0',
            expires: v.mandate ? new Date(v.mandate.expiry * 1000).toISOString() : null,
          }
        },
      }),
      buy_data: tool({
        description: 'Pay a merchant endpoint over x402 on Hedera testnet and return the data. Signs the request with your wallet and post-quantum keys.',
        inputSchema: z.object({ url: z.string().url() }),
        execute: async ({ url }) => {
          if (paid) return { status: 0, paid: false, tx: null, note: 'already paid once in this task' }
          paid = true
          const r = await payOnce(keys, new URL(url))
          const body = r.body as { verdict?: { checks?: { ok: boolean; label: string; optional?: boolean }[] } } | unknown
          const refused = (body as { verdict?: { checks?: { ok: boolean; label: string; optional?: boolean }[] } })?.verdict?.checks?.filter((c) => !c.ok && !c.optional).map((c) => c.label)
          return { status: r.status, paid: !!(r.payment as { success?: boolean } | null)?.success, tx: (r.payment as { transaction?: string } | null)?.transaction ?? null, data: r.status === 200 ? r.body : undefined, refusedBy: refused }
        },
      }),
    },
  })

  const result = await agent.generate({ prompt: opts.task })
  const steps: Step[] = result.steps.flatMap((s) => s.toolResults.map((t) => ({ tool: t.toolName, input: t.input, output: t.output })))
  return { answer: result.text, steps }
}
