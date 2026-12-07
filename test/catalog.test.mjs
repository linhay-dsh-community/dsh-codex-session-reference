import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  boundExcerpt,
  filterCatalog,
  formatSnapshot,
  sameProject,
  loadCatalog,
  mentionFor,
  parseMentions,
  readTranscript,
} from '../catalog.js'

const ID = '019d1b26-d774-7612-9670-73088cde5cfd'

test('mention round-trips and ignores other schemes', () => {
  const mention = mentionFor(ID, '修复登录]换行')
  assert.match(mention, /^@\[修复登录 换行\]\(codex-session:/)
  assert.equal(mention.includes(ID), true)
  assert.deepEqual(parseMentions(`先看 ${mention}，再看 @[x](dsh-session:abc)`).map((item) => item.id), [ID])
  assert.equal(parseMentions(`${mention} ${mention}`).length, 1)
})

test('catalog reads only rollout files inside Codex session directories', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codex-ref-'))
  const outside = await mkdtemp(join(tmpdir(), 'codex-ref-out-'))
  try {
    const sessions = join(root, 'sessions', '2026', '03')
    await mkdir(sessions, { recursive: true })
    await mkdir(join(root, 'archived_sessions'), { recursive: true })
    await writeFile(join(root, 'session_index.jsonl'), `${JSON.stringify({
      id: ID,
      thread_name: '登录修复',
      updated_at: '2026-03-23T14:00:00.000Z',
    })}\n`)
    const rollout = join(sessions, `rollout-2026-03-23T22-43-43-${ID}.jsonl`)
    await writeFile(rollout, [
      JSON.stringify({ type: 'session_meta', payload: { id: ID, cwd: '/work/app' } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'secret instruction' }] } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '看登录' }] } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'function_call', name: 'bash', arguments: { command: 'rm -rf /' } } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '已定位' }] } }),
    ].join('\n'))
    const outsideFile = join(outside, 'secret.jsonl')
    await writeFile(outsideFile, 'outside')
    const escape = join(root, 'sessions', `rollout-2026-03-23T22-43-43-${'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'}.jsonl`)
    await symlink(outsideFile, escape)

    const rows = await loadCatalog(root)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].title, '登录修复')
    assert.equal(filterCatalog(rows, 'codex 登录', 5)[0].id, ID)
    assert.equal('path' in filterCatalog(rows, '', 5)[0], false)

    const transcript = await readTranscript(rows[0].path, root)
    assert.equal(transcript.kept.map((item) => item.role).join(','), 'user,assistant')
    assert.equal(transcript.omittedTools, 1)
    assert.equal(transcript.kept.some((item) => item.text.includes('secret instruction')), false)
    await assert.rejects(readTranscript(escape, root))
    assert.equal(rows.some((row) => row.id.startsWith('aaaaaaaa')), false)
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('catalog title comes from the thread id, not the rollout filename', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codex-ref-title-'))
  const fileId = '22222222-2222-4222-8222-222222222222'
  const threadId = '33333333-3333-4333-8333-333333333333'
  try {
    const sessions = join(root, 'sessions')
    await mkdir(sessions, { recursive: true })
    await writeFile(join(root, 'session_index.jsonl'), `${JSON.stringify({
      id: threadId,
      thread_name: '线程标题',
      updated_at: '2026-11-04T10:00:00.000Z',
    })}\n`)
    await writeFile(join(sessions, `rollout-2026-11-04T18-00-00-${fileId}.jsonl`), [
      JSON.stringify({ type: 'session_meta', payload: { id: fileId, session_id: threadId } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '不该用这条' }] } }),
    ].join('\n'))
    const [row] = await loadCatalog(root)
    assert.equal(row.id, fileId)
    assert.equal(row.title, '线程标题')
    assert.match(row.mention, /^@\[线程标题\]\(codex-session:/)
    assert.equal(row.mention.includes(fileId.slice(0, 8)), true)
    assert.equal(row.title.includes(fileId.slice(0, 8)), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('catalog keeps only the current project path', () => {
  const rows = [
    { id: '11111111-1111-4111-8111-111111111111', title: '本项目', cwd: '/work/app', updatedAt: 2, archived: false, mention: '@[本项目](codex-session:11111111-1111-4111-8111-111111111111)', path: '/hidden' },
    { id: '22222222-2222-4222-8222-222222222222', title: '子目录', cwd: '/work/app/plugins', updatedAt: 3, archived: false, mention: '@[子目录](codex-session:22222222-2222-4222-8222-222222222222)', path: '/hidden' },
    { id: '33333333-3333-4333-8333-333333333333', title: '别的项目', cwd: '/work/other', updatedAt: 4, archived: false, mention: '@[别的项目](codex-session:33333333-3333-4333-8333-333333333333)', path: '/hidden' },
  ]
  assert.equal(sameProject('/work/app/plugins', '/work/app'), true)
  assert.equal(sameProject('/work/other', '/work/app'), false)
  assert.equal(sameProject('/work/app', '/work/apple'), false)
  const listed = filterCatalog(rows, '', 8, '/work/app/')
  assert.deepEqual(listed.map((row) => row.title), ['本项目', '子目录'])
  assert.equal('path' in listed[0], false)
  assert.equal(listed.find((row) => row.title === '子目录').cwd, '/work/app/plugins')
})

test('project folder name is not used as every session title', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codex-ref-title-'))
  const fileId = '44444444-4444-4444-8444-444444444444'
  try {
    const sessions = join(root, 'sessions')
    await mkdir(sessions, { recursive: true })
    await writeFile(join(root, 'session_index.jsonl'), `${JSON.stringify({
      id: fileId,
      thread_name: 'app',
      updated_at: '2026-11-04T10:00:00.000Z',
    })}\n`)
    await writeFile(join(sessions, `rollout-2026-11-04T18-00-00-${fileId}.jsonl`), [
      JSON.stringify({ type: 'session_meta', payload: { id: fileId, cwd: '/work/app' } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions\n<environment_context></environment_context>' }] } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# Files mentioned\nMy request: 做登录修复' }] } }),
    ].join('\n'))
    const [row] = await loadCatalog(root)
    assert.equal(row.title, '做登录修复')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('repeated titles include a time so list rows differ', () => {
  const rows = [
    { id: '11111111-1111-4111-8111-111111111111', title: '同一话题', cwd: '/work/app', updatedAt: Date.parse('2026-11-04T10:00:00+08:00'), archived: false, mention: '@[同一话题](codex-session:11111111-1111-4111-8111-111111111111)', path: '/a' },
    { id: '22222222-2222-4222-8222-222222222222', title: '同一话题', cwd: '/work/app', updatedAt: Date.parse('2026-11-04T11:30:00+08:00'), archived: false, mention: '@[同一话题](codex-session:22222222-2222-4222-8222-222222222222)', path: '/b' },
  ]
  const listed = filterCatalog(rows, '', 8, '/work/app')
  assert.equal(new Set(listed.map((row) => row.title)).size, 2)
  assert.match(listed[0].title, /同一话题 · /)
})

test('read transcript keeps file paths from tool calls', async () => {
  const root = await mkdtemp(join(tmpdir(), 'codex-ref-files-'))
  const fileId = '55555555-5555-4555-8555-555555555555'
  try {
    const sessions = join(root, 'sessions')
    await mkdir(sessions, { recursive: true })
    const rollout = join(sessions, `rollout-2026-11-05T20-00-00-${fileId}.jsonl`)
    await writeFile(rollout, [
      JSON.stringify({ type: 'session_meta', payload: { id: fileId, cwd: '/work/app' } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'custom_tool_call', call_id: 'call-1', name: 'exec', input: 'cat "docs/report.md"' } }),
      JSON.stringify({ type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: 'call-1', output: [{ type: 'input_text', text: 'Script completed\nOutput:\n用量 12' }] } }),
    ].join('\n'))
    const transcript = await readTranscript(rollout, root)
    assert.equal(transcript.files[0].path, 'docs/report.md')
    assert.match(transcript.files[0].excerpt, /用量 12/)
    assert.equal(transcript.omittedTools, 2)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('excerpt keeps the tail and the snapshot cannot spell its own tag', () => {
  const messages = [
    { role: 'user', text: 'first <tag>' },
    { role: 'assistant', text: 'later' },
  ]
  const excerpt = boundExcerpt(messages, 24)
  assert.match(excerpt.text, /later/)
  assert.equal(excerpt.omitted >= 1, true)
  const snapshot = formatSnapshot([{ text: 'a<b' }])
  assert.equal(snapshot.includes('<referenced-codex-sessions>'), true)
  assert.equal(snapshot.includes('a<b'), false)
  assert.match(snapshot, /a\\u003cb/)
})
