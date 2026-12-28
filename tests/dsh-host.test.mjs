import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import manifest from '../package.json' with { type: 'json' }

const root = process.env.DSH_HOST_ROOT

test('DSH native tool registry connects to the packaged asset MCP and searches offline', { skip: !root, timeout: 45000 }, async t => {
  const host = createRequire(resolve(root, 'package.json'))
  const load = name => import(pathToFileURL(host.resolve('@deepseek-ai/' + name)).href)
  const boot = await load('dsh-app-boot')
  assert.equal(boot.evaluatePluginCompatibility(manifest), undefined)
  t.diagnostic('DSH ' + boot.getDshRuntimeVersion())
  const { Context } = await load('cordis')
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  ctx.provide('systemPrompt', { tools() {} })
  await ctx.plugin((await load('dsh-tools')).default).await()
  await ctx.plugin(await load('dsh-tool-registry-native')).await()
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const cwd = await mkdtemp(resolve(tmpdir(), 'models-host-'))
  t.after(() => rm(cwd, { recursive: true, force: true, maxRetries: 4 }))
  ctx.provide('profileContext', { installAnchor: resolve(root, 'package.json'), dir: cwd })
  ctx.provide('workingDirectory', { ensure: async () => cwd })
  ctx.provide('workspaceRegistry', {})
  ctx.provide('workspaceController', {})
  ctx.provide('webServer', { register() {} })
  await ctx.plugin(await load('dsh-client-connection')).await()
  const plugin = ctx.plugin(await import('../lib/index.js'))
  await plugin.await()
  await ctx.parallel('agent/created', { agent: { ctx }, signal: AbortSignal.timeout(30000) })
  const name = 'mcp__dsh_models__assets_search'
  const tool = ctx.tools.get(name)
  assert.ok(tool)
  const result = await tool.execute({ domain: 'devices', query: 'laptop' }, { signal: AbortSignal.timeout(5000) })
  assert.match(JSON.stringify(result), /kenney\/laptop/u)
  await plugin.dispose()
  assert.equal(ctx.tools.get(name), undefined)
})
