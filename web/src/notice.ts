import { HttpError } from './api'

export type NoticeKind = 'success' | 'error' | 'info'
export type Notice = (message: string, kind?: NoticeKind) => void

const MESSAGES: Record<string, string> = {
  csrf: '会话校验失败，请刷新页面后重试。',
  too_many_requests: '请求过于频繁，请稍后再试。',
  not_found: '对象不存在或已经被撤销。',
  admin_required: '需要管理员权限。',
  database_error: '服务器数据库错误。',
  invalid_name: '名称需要 1–64 个字符。',
  invalid_scope: '权限范围只能是只读或读写。',
  invalid_body: '请求格式不正确。',
  too_many_keys: '未撤销的 API Key 已达上限（20 个），请先撤销不用的 Key。',
}

export function friendlyError(error: HttpError): string {
  return MESSAGES[error.message] ?? error.message
}
