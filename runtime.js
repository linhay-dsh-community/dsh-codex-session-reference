import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

function runtimePackageJson() {
  const candidates = [
    join(dirname(process.execPath), '../Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-tools/package.json'),
    join(dirname(process.execPath), '../Resources/app.asar.unpacked/dsh/node_modules/@deepseek-ai/dsh-tools/package.json'),
  ]
  for (const file of candidates) {
    if (existsSync(file)) return file
  }
  throw new Error('DeepSeek Harness runtime packages were not found next to the app executable')
}

const require = createRequire(runtimePackageJson())

export const { defineTool } = require('@deepseek-ai/dsh-tools')
export const { TypertRemoteService } = require('@deepseek-ai/dsh-typert-protocol')
export const { createUserMessage } = require('@deepseek-ai/dsh-llm')
export const { z } = require('zod')
