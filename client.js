window.__ModuleLoader__.load({
  id: '@linhey/dsh-codex-session-reference',
  factory(require) {
    const GROUP = 'Codex 对话'

    const descriptors = ['list', 'read'].map((method) => ({
      id: `@linhey/dsh-codex-session-reference#codexSessions/${method}`,
      service: 'codexSessions',
      namespace: 'codexSessions',
      method,
      invocation: { kind: 'direct' },
      parameters: [{
        name: 'request',
        wire: 'request',
        source: 'json',
        codec: {
          mode: 'strict',
          typeSymbol: `@linhey/dsh-codex-session-reference#${method}Request`,
          create: () => ({ parse: (value) => value }),
        },
      }],
      result: {
        mode: 'strict',
        typeSymbol: `@linhey/dsh-codex-session-reference#${method}Result`,
        create: () => ({ parse: (value) => value }),
      },
    }))

    function queryOf(value) {
      return String(value || '').replace(/^codex\b[:\s]*/i, '').trim()
    }

    function displayTitle(title) {
      const text = String(title || '').replace(/^Codex ·\s*/i, '').replace(/\s+/g, ' ').trim()
      if (!text || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text) || /^[0-9a-f]{8}$/i.test(text)) return '未命名会话'
      return text
    }

    function markMention(mention, title) {
      const match = /codex-session:([0-9a-f-]{36})/i.exec(mention || '')
      if (!match) return mention
      return `@[${displayTitle(title).replace(/[\r\n\]]/g, ' ').slice(0, 80)}](codex-session:${match[1].toLowerCase()})`
    }

    function when(updatedAt) {
      if (!updatedAt) return ''
      try {
        return new Date(updatedAt).toLocaleString()
      } catch {
        return ''
      }
    }

    function rowOf(row) {
      const label = displayTitle(row.title)
      return {
        name: label,
        description: [when(row.updatedAt), row.archived ? '已归档' : ''].filter(Boolean).join(' · '),
        icon: 'session',
        section: GROUP,
        value: JSON.stringify({ label, mention: markMention(row.mention, label) }),
      }
    }

    let listSessions = null
    let remoteError = null

    function errorText(error) {
      if (!error) return '未知错误'
      if (typeof error === 'string') return error
      const code = error.code ? `${error.code}: ` : ''
      return `${code}${error.message || error}`.replace(/\s+/g, ' ').trim()
    }

    function isAbort(error) {
      const text = errorText(error)
      return error?.name === 'AbortError' || /aborted|cancelled|canceled/i.test(text)
    }

    async function mountRemote(ctx) {
      const unmount = await ctx.remote.$mount({
        package: '@linhey/dsh-codex-session-reference',
        descriptors,
      })
      const body = ctx.inject(['remote.codexSessions'], function codexSessionsClient(inner) {
        listSessions = (request) => inner.remote.codexSessions.list(request)
      })
      try {
        await body
      } catch (error) {
        remoteError = error
        if (body && typeof body.dispose === 'function') await body.dispose()
        await unmount()
        throw error
      }
      return async () => {
        listSessions = null
        await body.dispose()
        await unmount()
      }
    }

    function projectCwd(ctx, sessionId) {
      try {
        const sessions = ctx && ctx.get && ctx.get('sessions')
        const listed = sessions && sessions.list && sessions.list.getSnapshot()
        const row = listed && listed.byId && listed.byId[sessionId]
        return row && typeof row.cwd === 'string' ? row.cwd : ''
      } catch {
        return ''
      }
    }

    function projectName(cwd) {
      const parts = String(cwd || '').split(/[\\/]/).filter(Boolean)
      return parts[parts.length - 1] || '当前项目'
    }

    async function loadSessions(_ctx, query, cwd) {
      if (!listSessions) {
        await new Promise((resolve, reject) => {
          const started = Date.now()
          const timer = setInterval(() => {
            if (listSessions) {
              clearInterval(timer)
              resolve()
            } else if (remoteError) {
              clearInterval(timer)
              reject(remoteError)
            } else if (Date.now() - started > 8000) {
              clearInterval(timer)
              reject(new Error('remote.codexSessions 尚未注入'))
            }
          }, 40)
        })
      }
      if (!cwd) throw new Error('当前会话没有项目路径')
      const result = await listSessions({ query: queryOf(query), limit: 8, cwd })
      if (!result || !result.ok) {
        throw new Error(errorText(result && result.error) || 'Codex 会话列表不可用')
      }
      return result.value && result.value.sessions || []
    }

    async function apply(ctx) {
      const source = {
        trigger: '@',
        name: 'codex',
        showGroupTitle: false,
        async candidates(session, request) {
          const cwd = projectCwd(ctx, session && session.sessionId)
          try {
            const sessions = await loadSessions(ctx, request && request.query, cwd)
            if (sessions.length === 0) {
              return [{ name: `${projectName(cwd)} 没有 Codex 对话`, section: GROUP, value: '{}' }]
            }
            return sessions.map(rowOf)
          } catch (error) {
            if (isAbort(error)) return []
            const message = errorText(error)
            return [{
              name: `Codex 对话暂不可用：${message}`.slice(0, 120),
              description: message,
              section: GROUP,
              value: '{}',
            }]
          }
        },
        onPick({ candidate }) {
          let value
          try {
            value = JSON.parse(candidate.value)
          } catch {
            return undefined
          }
          if (!value || !value.mention) return undefined
          return {
            insert: {
              source: 'codex',
              ref: value.mention,
              label: value.label,
              appearance: 'session',
              clipboardText: value.mention,
            },
          }
        },
        codec: {
          clipboardText: (ref) => ref,
          serialize: (ref) => Promise.resolve(ref),
        },
      }

      const register = () => {
        const triggers = ctx.get('inputTriggers')
        if (triggers && typeof triggers.registerSource === 'function') {
          ctx.effect(() => triggers.registerSource(source), 'codex-session-reference: @ source')
        }
      }

      register()
      const disposeRemote = await mountRemote(ctx)
      return disposeRemote
    }

    return { inject: ['remote', 'inputTriggers', 'sessions'], apply }
  },
})
