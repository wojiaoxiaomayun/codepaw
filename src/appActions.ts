import { call } from 'mygo-runtime'
import { message } from './board'
import { appConfirmation, appGrant, appModules, approveApp, type AppNotice, type AppGrant } from './codepaw'
import { refreshStore } from './store'
import { available, direct, fail, parse, review, safeText, schema, type Action } from './appRegistry'
import { taskOutputs } from './appTaskDiagnostics'
import './appProjects'
import './appCommands'
import './appTodos'
import './appResources'
import './appRoles'
import './appTasks'
import './appSettings'
import './appServices'
import './appVersionControl'

type Request = {
  threadId: string
  tool: string
  args: { module?: string; action?: string; params?: unknown }
}

function templateExamples(a: Action) {
  if (!a.optional.includes('params') || !['create', 'update'].includes(a.action)) return
  const target = (name: string) => (a.action === 'update' ? { id: '列表中的 ID', revision: '当前版本' } : { name })
  if (a.module === 'resources') {
    return [
      { ...target('搜索服务地址'), text: 'https://search.example.com:9200' },
      {
        ...target('按主题查找资料'),
        text: '查找与 {{主题}} 相关的资料',
        params: [{ name: '主题', kind: 'text', required: true }],
      },
    ]
  }
  return [
    { ...target('文档巡检'), text: '逐页检查文档，列出失效链接。' },
    {
      ...target('按日期范围回顾工作'),
      text: '整理 {{时间段}} 的工作记录',
      params: [{ name: '时间段', kind: 'range', required: true }],
    },
  ]
}

async function dispatch(notice: AppNotice, g: AppGrant, { threadId, tool, args }: Request) {
  if (threadId !== g.threadId) fail('会话不匹配')
  const all = available(g)
  if (tool === 'list_modules')
    return [...new Set(all.map((a) => a.module))].map((module) => ({
      module,
      title: appModules[module][0],
      description: g.role === 'chat' ? appModules[module][1] : '仅限本任务授权操作',
    }))
  const actions = all.filter((a) => a.module === args.module)
  if (!actions.length) fail('无权访问该模块')
  const policyFor = (action: Action) => (appConfirmation.value ? action.policy : direct)
  if (tool === 'list_actions')
    return actions.map((a) => ({ action: a.action, title: a.title, policy: policyFor(a) }))
  const a = actions.find((a) => a.action === args.action) ?? fail('无权执行该操作')
  if (tool === 'describe_action') {
    const properties = Object.fromEntries([...a.required, ...a.optional].map((k) => [k, schema(k, a)]))
    return {
      title: a.title,
      policy: policyFor(a),
      outputDescription: a.module === 'tasks' && g.role === 'chat' ? taskOutputs[a.action] : undefined,
      inputSchema: {
        type: 'object',
        properties,
        required: a.required,
        additionalProperties: false,
        examples: templateExamples(a),
      },
    }
  }
  if (tool !== 'execute_action') fail('不支持的工具')
  const params = parse(a, args.params)
  async function check() {
    if (!(await call<boolean>('Board.AppCallActive', notice.id, g.key)) || appGrant(g.key) !== g)
      fail('本轮授权已失效')
  }
  await refreshStore()
  await check()
  return a.run(params, {
    notice,
    grant: g,
    check,
    confirm: async (details, identifiers) => {
      if (g.role !== 'chat') fail('任务不能执行此操作')
      await check()
      const summary = Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined))
      if (
        policyFor(a) === review &&
        !(await approveApp(notice, g.title || g.threadId, a.title, summary, identifiers))
      )
        fail('用户已拒绝或授权已失效，请停止操作')
      await refreshStore()
      await check()
    },
  })
}

export async function handleAppCall({ id, grant }: AppNotice) {
  const g = appGrant(grant)
  if (!g) return
  const request = await call<Request | null>('Board.TakeAppCall', id, grant)
  if (!request || appGrant(grant) !== g) return
  let text: string,
    failed = false
  try {
    text = JSON.stringify(await dispatch({ id, grant }, g, request))
  } catch (e) {
    text = safeText(message(e))
    failed = true
  }
  await call('Board.ReplyAppCall', id, grant, text, failed)
}
