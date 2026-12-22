import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Same pinned compiler zip and mirrors as MyGo's internal/nsis package.
const nsis = 'nsis-3.13'
const digest = 'ba63dffc4410ee89193e1cb5a41989991bd77c61068da17e3156d136b7b0b3d8'
const archive = join('build', nsis + '.zip')
const tools = join('build', 'nsis')
const run = (tool, args) => execFileSync(tool, args, { stdio: 'inherit', windowsHide: true })
const verified = () =>
  existsSync(archive) && createHash('sha256').update(readFileSync(archive)).digest('hex') === digest

if (!verified()) {
  for (const url of [
    'https://github.com/egoist/mygo/releases/download/nsis-3.13/nsis-3.13.zip',
    'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.13/nsis-3.13.zip',
  ]) {
    try {
      run('curl.exe', ['-fsSL', '--proto', '=https', '--max-time', '90', '-o', archive, url])
      if (verified()) break
    } catch {
      console.warn('无法下载 ' + url)
    }
  }
  if (!verified()) throw new Error('NSIS 下载或 SHA-256 校验失败')
}
mkdirSync(tools, { recursive: true })
run('tar.exe', ['-xf', archive, '-C', tools])
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
run(join(tools, nsis, 'Bin', 'makensis.exe'), [
  '/V2', '/INPUTCHARSET', 'UTF8', '/DVERSION=' + version, 'tools/installer.nsi',
])
console.log('CodePaw v' + version + ' → build/CodePaw-Setup.exe')
