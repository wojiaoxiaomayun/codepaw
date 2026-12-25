import { call } from 'mygo-runtime'
import { predictionDefaults, sessionDefaults } from './board'
import { savedSettings } from './defaults'
import { branchRevision, type GitStatus, type GitPatch, type GitConflict, type SyncResult } from './git'
import { fail, register, review, safeText, textPage, type Params, type Field } from './appRegistry'

const workspace: Field[] = ['path', 'revision']
async function status(p: Params, system?: 'git' | 'svn') {
  const s = await call<GitStatus>('Board.GitStatus', p.path)
  if (!s.root || (system && !!s.svn !== (system === 'svn'))) fail('请先用 status 确认版本控制类型')
  if (s.version !== p.revision) fail('工作区已变化，请重新查询 status')
  return s
}
for (const conflict of [false, true]) {
  register(
    'projects',
    conflict ? 'conflict' : 'diff',
    conflict ? '读取冲突原文及 stamp，供 resolve 使用' : '读取 Git 或 SVN 文件差异',
    [...workspace, 'file'],
    conflict ? ['offset', 'length'] : ['staged', 'offset', 'length'],
    review,
    async (p, c) => {
      const s = await status(p)
      await c.confirm({ 仓库: s.root, 文件: p.file, 暂存区: p.staged })
      const current = await status(p)
      const { root, version, svn } = current
      const patch = conflict
        ? await call<GitConflict>(svn ? 'Board.SvnConflict' : 'Board.GitConflict', root, version, p.file)
        : svn
          ? await call<GitPatch>('Board.SvnDiff', root, version, p.file)
          : await call<GitPatch>('Board.GitDiff', root, p.file, !!p.staged)
      if (!svn && !conflict) await status(p)
      return {
        ...patch,
        ...('properties' in patch && patch.properties ? { properties: safeText(patch.properties) } : {}),
        ...textPage(safeText(patch.text || ''), p, 16000),
      }
    },
  )
}
register(
  'projects',
  'git_check_remote',
  '获取上游变更，返回本地领先和落后提交数',
  workspace,
  [],
  review,
  async (p, c) => {
    const { root, branch, upstream } = await status(p, 'git')
    await c.confirm({ 仓库: root, 分支: branch, 上游: upstream })
    const counts = await call('Board.GitCheckRemote', root, branch, upstream ?? '')
    branchRevision.value++
    return counts
  },
)
register(
  'projects',
  'git_switch',
  '切换 Git 分支，使用 branches 返回的 revision 和 ref',
  [...workspace, 'branch'],
  [],
  review,
  async (p, c) => {
    const path = p.path
    await c.confirm({ 项目: path, 目标分支: p.branch })
    await call('Board.GitSwitch', path, p.revision, p.branch)
    branchRevision.value++
    return { switched: p.branch }
  },
)
register(
  'projects',
  'commit_message',
  '按设置生成提交说明，Git 使用暂存区，SVN 传入 paths，不提交',
  workspace,
  ['paths'],
  review,
  async (p, c) => {
    const s = await status(p)
    if (s.svn && !p.paths?.length) fail('请选择 SVN 文件')
    const sample = !s.svn && savedSettings.gitMessageMode === 'sample'
    const { model, effort } = sample ? predictionDefaults.value : sessionDefaults.value
    await c.confirm({
      仓库: s.root,
      范围: s.svn ? p.paths : '暂存区',
      模型: model,
      方式: sample ? '示例' : '标准',
    })
    const data = await call<{ message: string; omitted: number }>(
      s.svn ? 'Board.SvnMessage' : sample ? 'Board.GitSampleMessage' : 'Board.GitMessage',
      s.root,
      s.version,
      ...(s.svn ? [p.paths, model] : sample ? [model, effort] : [model]),
    )
    return { ...data, message: safeText(data.message) }
  },
)

const changes: [string, string, Field[], Field[]][] = [
  ['git_stage', '暂存单个文件，省略 file 暂存全部', [], ['file']],
  ['git_unstage', '取消暂存单个文件，省略 file 取消全部暂存', [], ['file']],
  ['git_commit', '提交暂存的变更', ['message'], []],
  ['git_sync', '拉取、同步或提交后推送，commit 开头的模式需要 message', ['mode'], ['message']],
  ['git_merge', '完成合并或中止合并', ['mode'], ['message']],
  ['git_ignore', '将文件或目录写入 .gitignore', ['file'], ['dir']],
  ['git_discard', '丢弃所选工作区变更，可能删除未跟踪文件', ['paths'], []],
  ['resolve', '解决 Git 或 SVN 冲突，使用 conflict 返回的 stamp', ['file', 'stamp', 'choice'], ['text']],
  ['svn_commit', '提交所选 SVN 变更', ['paths', 'message'], []],
  ['svn_update', '更新 SVN 工作副本', [], []],
  ['svn_discard', '撤销所选 SVN 变更', ['paths'], []],
  ['svn_ignore', '添加 SVN 忽略规则', ['file'], []],
  ['svn_add_directory', '将目录加入 SVN 版本控制', ['file'], []],
]
for (const [action, title, required, optional] of changes) {
  register('projects', action, title, [...workspace, ...required], optional, review, async (p, c) => {
    const { root, version, svn, branch } = await status(
      p,
      action === 'resolve' ? undefined : action.startsWith('svn_') ? 'svn' : 'git',
    )
    if (p.paths && !p.paths.length) fail('请选择要操作的文件')
    if (p.choice === 'result' && p.text === undefined) fail('请提供合并结果 text')
    const stamp =
      action === 'git_discard'
        ? await call<string>('Board.GitDiscardStamp', root, version, p.paths)
        : action === 'svn_commit' || action === 'svn_discard'
          ? await call<string>('Board.SvnStamp', root, version, p.paths, action === 'svn_discard')
          : p.stamp
    await c.confirm({
      仓库: root,
      分支: branch,
      操作: p.mode ?? action,
      范围: p.file ?? p.paths ?? '整个仓库',
      忽略目录: p.dir,
      说明: p.message,
      处理方式: p.choice,
      合并结果: p.text,
    })
    let result: unknown
    switch (action) {
      case 'git_stage':
      case 'git_unstage': {
        const stage = action === 'git_stage'
        if (p.file) await call('Board.GitStage', root, p.file, stage, version)
        else await call(stage ? 'Board.GitStageAll' : 'Board.GitUnstageAll', root, version)
        break
      }
      case 'git_commit':
        result = await call<string>('Board.GitCommit', root, version, p.message)
        break
      case 'git_sync':
        result = await call<SyncResult>('Board.GitSync', root, version, p.mode, p.message ?? '')
        break
      case 'git_merge':
        await call('Board.GitMerge', root, version, p.mode, p.message ?? '')
        break
      case 'git_ignore':
        result = await call<boolean>(
          'Board.GitIgnore',
          root,
          version,
          p.file,
          p.dir ? p.dir.replace(/\/?$/, '/') : '',
        )
        break
      case 'git_discard':
        await call('Board.GitDiscard', root, version, p.paths, stamp)
        break
      case 'resolve':
        await call(
          svn ? 'Board.SvnResolve' : 'Board.GitResolve',
          root,
          version,
          p.file,
          stamp,
          p.choice,
          p.text ?? '',
        )
        break
      case 'svn_commit':
        await call('Board.SvnCommit', root, version, p.paths, stamp, p.message)
        break
      case 'svn_update':
        result = await call<number>('Board.SvnUpdate', root, version)
        break
      case 'svn_discard':
        await call('Board.SvnDiscard', root, version, p.paths, stamp)
        break
      case 'svn_ignore':
        await call('Board.SvnIgnore', root, version, p.file)
        break
      case 'svn_add_directory':
        await call('Board.SvnAddDirectory', root, version, p.file)
        break
    }
    branchRevision.value++
    return { action, root, result }
  })
}
