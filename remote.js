import { z } from './runtime.js'

const sessionRow = z.object({
  id: z.string(),
  title: z.string(),
  updatedAt: z.number(),
  archived: z.boolean(),
  mention: z.string(),
  cwd: z.string().optional(),
})

const listRequest = z.object({
  query: z.string().optional(),
  limit: z.number().optional(),
  cwd: z.string().optional(),
}).passthrough().optional()

const listResult = z.object({
  sessions: z.array(sessionRow.passthrough()),
}).passthrough()

const readRequest = z.object({
  id: z.string(),
  maxChars: z.number().int().min(1).max(24000).optional(),
})

const readResult = z.object({
  id: z.string(),
  title: z.string(),
  mention: z.string(),
  archived: z.boolean(),
  updatedAt: z.number(),
  cwd: z.string(),
  model: z.string(),
  shown: z.number().int().nonnegative(),
  omitted: z.number().int().nonnegative(),
  omittedTools: z.number().int().nonnegative(),
  truncated: z.boolean(),
  text: z.string(),
})

function codec(typeSymbol, schema) {
  return {
    mode: 'strict',
    typeSymbol,
    create: () => schema,
  }
}

function descriptor(method, parameterSchema, resultSchema) {
  return {
    id: `@linhey/dsh-codex-session-reference#codexSessions/${method}`,
    service: 'codexSessions',
    namespace: 'codexSessions',
    method,
    invocation: { kind: 'direct' },
    parameters: [{
      name: 'request',
      wire: 'request',
      source: 'json',
      codec: codec(`@linhey/dsh-codex-session-reference#${method}Request`, parameterSchema),
    }],
    result: codec(`@linhey/dsh-codex-session-reference#${method}Result`, resultSchema),
  }
}

const descriptors = [
  descriptor('list', listRequest, listResult),
  descriptor('read', readRequest, readResult),
]

export const TYPERT = {
  package: '@linhey/dsh-codex-session-reference',
  face: 'host',
  schemas: [],
  invocations: descriptors,
}

