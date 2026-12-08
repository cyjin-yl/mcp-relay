import { setCsrfToken, type Me } from './api'
import { el, protoCard, protoText } from './ui'

export function brand(subtitle = '控制台'): HTMLElement {
  return el(
    'div',
    { class: 'brand' },
    el('span', { class: 'brand-mark', 'aria-hidden': 'true' }, 'm'),
    el(
      'span',
      { class: 'brand-title' },
      el('strong', {}, 'mcp-relay'),
      el('span', {}, subtitle),
    ),
  )
}

/** No session: the landing page owns sign-in. */
export function renderLogin(_host: HTMLElement): void {
  setCsrfToken('')
  window.location.assign('/')
}

export function renderPending(host: HTMLElement, me: Me): void {
  document.title = '账号待激活 · mcp-relay'
  const card = protoCard(
    { title: '账号待激活', description: `当前 GitHub 账号：${me.login}` },
    protoText({}, {}, '开放注册已开启；若管理员临时关闭，则需要邀请码激活。'),
    el('a', { class: 'login-link', href: '/welcome' }, '输入邀请码激活'),
  )
  host.replaceChildren(el('div', { class: 'auth-shell' }, el('div', { class: 'auth-card' }, brand(), card)))
}

export function renderFatal(host: HTMLElement, error: unknown): void {
  document.title = '加载失败 · mcp-relay'
  const message = error instanceof Error ? error.message : String(error)
  const card = protoCard(
    { title: '加载失败', description: message },
    el('a', { class: 'login-link', href: '/app/' }, '重新加载'),
  )
  host.replaceChildren(el('div', { class: 'auth-shell' }, el('div', { class: 'auth-card' }, brand(), card)))
}
