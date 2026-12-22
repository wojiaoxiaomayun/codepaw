import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
if (lock.version !== version || lock.packages[''].version !== version)
  throw new Error('package-lock.json 版本不一致，请使用 npm version 更新版本')
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== 'v' + version)
  throw new Error('发布标签必须与 package.json 一致，预期 v' + version)

const exe = readFileSync('build/CodexBoard.exe')
const manifest = {
  version,
  size: exe.length,
  sha256: createHash('sha256').update(exe).digest('hex'),
}
writeFileSync('build/CodexBoard-windows-amd64.json', JSON.stringify(manifest, null, 2) + '\n')
console.log('Codex Board v' + version, manifest.sha256)
