// A colon in prose ("token:count") is not an assignment. Keep checking
// environment entries, credential fields, known key formats and bearer values.
const credential =
  /(?:api[_-]?key|密码|password|authorization|secret)["']?\s*[:=：]\s*\S{4,}|token["']?\s*=\s*\S{4,}|(?:^|[\s,{])["']?[\w-]*token["']?\s*[:：]\s*["']?[A-Za-z0-9._~+/=-]{16,}|-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:sk-|ghp_)[a-zA-Z0-9_-]{18,}|\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/im
export function hasSecret(text: string) {
  return credential.test(text)
}
export function safeText(text: string) {
  return hasSecret(text) ? '[已隐藏疑似敏感内容]' : text
}
export function checkText(...values: string[]) {
  if (values.some(hasSecret)) throw Error('内容包含疑似密钥，请改用环境变量或移除凭据')
}
export function checkField(name: string, value: string) {
  checkText(name, value, name + '=' + value)
}
