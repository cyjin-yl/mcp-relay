import '../proto-ui/components/index'
import './styles/proto-ui-style.css'
import './styles/app.css'
import './styles/landing.css'
import { register as registerRelayStatus } from './compiled/relay-status/component'
import { fetchMe } from './api'
import { brand } from './screens'
import { mcpEndpoint, mcpSnippets } from './snippets'
import {
  copyText,
  el,
  onProtoClick,
  proto,
  protoButton,
  protoCard,
  protoSeparator,
  protoText,
  type Child,
  type ProtoElement,
} from './ui'

registerRelayStatus('relay-status')

const endpoint = mcpEndpoint()
const loginUrl = `/login?return_to=${encodeURIComponent('/app/')}`
const tokenPlaceholder = '<API_KEY>'
const connectCommand = 'npx -y @cyjin/mcp-relay connect --code <配对码> --root .'

const noticeArea = el('div', { class: 'notice-area', 'aria-live': 'polite' })
let noticeTimer: number | undefined

function notify(message: string, kind: 'success' | 'error' | 'info' = 'info'): void {
  if (noticeTimer !== undefined) window.clearTimeout(noticeTimer)
  noticeArea.replaceChildren(
    el(
      'div',
      { class: `notice notice-${kind}`, role: kind === 'error' ? 'alert' : 'status' },
      message,
    ),
  )
  noticeTimer = window.setTimeout(() => {
    noticeArea.replaceChildren()
  }, 6000)
}

function copyButton(label: string, text: string): ProtoElement {
  const button = protoButton(label, { variant: 'outline', size: 'sm' })
  onProtoClick(button, () => {
    void copyText(text)
      .then(() => notify('已复制到剪贴板。', 'success'))
      .catch((error: unknown) => {
        notify(error instanceof Error ? error.message : '复制失败。', 'error')
      })
  })
  return button
}

function steps(items: Child[]): HTMLElement {
  return el('ol', { class: 'steps' }, ...items.map((item) => el('li', {}, item)))
}

function code(text: string): HTMLElement {
  return el('code', { class: 'inline-code' }, text)
}

function commandBlock(label: string, text: string): HTMLElement {
  return el(
    'div',
    { class: 'snippet' },
    el('span', { class: 'field-label' }, label),
    el(
      'div',
      { class: 'command' },
      el('pre', {}, el('code', {}, text)),
      copyButton('复制', text),
    ),
  )
}

function topbar(account: HTMLElement): HTMLElement {
  return el(
    'header',
    { class: 'topbar landing-topbar' },
    brand('设备连接'),
    el(
      'nav',
      { class: 'landing-nav' },
      el('a', { href: '#connect' }, '接入方式'),
      el('a', { href: '#packs' }, '工具包'),
      account,
    ),
  )
}

function hero(primary: HTMLElement): HTMLElement {
  const endpointCard = protoCard(
    {
      title: 'MCP 地址',
      description: 'OAuth 客户端和 coding agent 共用这一个地址。',
      class: 'endpoint-card',
    },
    el(
      'div',
      { class: 'command' },
      el('pre', {}, el('code', {}, endpoint)),
      copyButton('复制', endpoint),
    ),
    protoSeparator(),
    el(
      'ul',
      { class: 'facts' },
      el('li', {}, el('strong', {}, '设备'), 'npx 一条命令配对，不需要公网端口'),
      el('li', {}, el('strong', {}, 'API Key'), '默认只读，可按需授予写入'),
      el('li', {}, el('strong', {}, '审计'), '每次工具调用记录状态与耗时'),
    ),
  )
  return el(
    'section',
    { class: 'hero' },
    el(
      'div',
      { class: 'hero-copy' },
      el('relay-status', { class: 'eyebrow' }),
      el('h1', {}, '让 AI 直接使用', el('br'), el('em', {}, '你自己的机器')),
      el(
        'p',
        { class: 'lead' },
        'mcp-relay 把本机的文件、终端和自定义工具通过 MCP 暴露给 ChatGPT、Claude 和 coding agent。ChatGPT / Claude 用 OAuth 登录；Claude Code、Codex、Cursor 用 API Key + MCP 地址直接接入。',
      ),
      el(
        'div',
        { class: 'hero-actions' },
        primary,
        el('a', { class: 'cta', href: '#connect' }, '查看接入方式'),
      ),
    ),
    endpointCard,
  )
}

function features(): HTMLElement {
  const items: [string, string, string][] = [
    ['01', '在本机执行', '服务器只中转调用，并记录工具名、设备、状态和耗时；不保存文件内容或命令输出。'],
    ['02', '权限分两级', 'relay.read 允许列设备和只读工具；写文件、编辑和 shell 需要 relay.write。'],
    ['03', '多设备、多客户端', '一个账号连接多台设备；OAuth 客户端和 API Key 看到同一份在线设备。'],
  ]
  return el(
    'section',
    { class: 'feature-grid' },
    ...items.map(([index, title, body]) =>
      protoCard(
        { title },
        el('span', { class: 'feature-index' }, index),
        protoText({ size: 'sm', tone: 'muted' }, {}, body),
      ),
    ),
  )
}

function oauthPanel(): HTMLElement {
  return el(
    'div',
    { class: 'connect-grid' },
    protoCard(
      { title: 'ChatGPT' },
      steps([
        el('span', {}, 'Plugins → Add custom MCP server，URL 填 ', code(endpoint)),
        'Authentication 选 OAuth，用 GitHub 登录并授权 relay.read / relay.write',
        'Create as plugin 并安装，然后在对话里 @ 引用',
      ]),
    ),
    protoCard(
      { title: 'Claude' },
      steps([
        el('span', {}, 'Settings → Connectors → Add custom connector，URL 填 ', code(endpoint)),
        'Authentication 选 OAuth 并完成授权',
        '在对话里选择该 connector；新设备接入后刷新工具列表',
      ]),
    ),
  )
}

function apiKeyPanel(): HTMLElement {
  return el(
    'div',
    { class: 'connect-grid' },
    protoCard(
      {
        title: '三步接入',
        description: '适用于 Claude Code、Codex、Cursor 以及任何支持 HTTP MCP 的客户端。',
      },
      steps([
        '登录后打开控制台 → API Keys，创建 Key（只读或读写）',
        el('span', {}, '复制 ', code('mcrk_'), ' 开头的 token；它只显示一次'),
        el('span', {}, '把 MCP 地址和 ', code(`Authorization: Bearer ${tokenPlaceholder}`), ' 写进客户端配置'),
        '撤销立即生效；每个账号最多 20 个未撤销的 Key',
      ]),
    ),
    protoCard(
      { title: '客户端配置', description: `把 ${tokenPlaceholder} 换成刚创建的 token。` },
      ...mcpSnippets(endpoint, tokenPlaceholder).map((snippet) =>
        commandBlock(snippet.label, snippet.code),
      ),
    ),
  )
}

function connectSection(): HTMLElement {
  const tabs = proto('proto-ui-shadcn-tabs-root', { defaultValue: 'oauth' }, { class: 'tabs-root' })
  const list = el('proto-ui-shadcn-tabs-list')
  list.append(
    proto('proto-ui-shadcn-tabs-trigger', { value: 'oauth' }, {}, 'ChatGPT / Claude（OAuth）'),
    proto('proto-ui-shadcn-tabs-trigger', { value: 'apikey' }, {}, 'Coding agent（API Key）'),
  )
  tabs.append(
    list,
    proto('proto-ui-shadcn-tabs-content', { value: 'oauth' }, { class: 'tab-panel' }, oauthPanel()),
    proto('proto-ui-shadcn-tabs-content', { value: 'apikey' }, { class: 'tab-panel' }, apiKeyPanel()),
  )
  return el(
    'section',
    { class: 'connect', id: 'connect' },
    el('h2', {}, '接入方式'),
    el('p', { class: 'muted' }, '两种方式共用同一个 MCP 地址，区别只在认证。'),
    tabs,
  )
}

function packsSection(): HTMLElement {
  const pack = (id: string, body: string): HTMLElement =>
    el('li', {}, code(id), el('span', {}, body))
  return el(
    'section',
    { class: 'packs-section', id: 'packs' },
    protoCard(
      { title: '工具包', description: '连接设备时用 --packs 选择，默认 minimal,omp。' },
      el(
        'ul',
        { class: 'pack-list' },
        pack('minimal', '文件读写与 shell 基础工具'),
        pack('omp', 'hash 锚定的 apply_patch，ripgrep / ast-grep 搜索'),
        pack('kernel', '持久代码内核；需要 --allow-kernel 显式开启'),
      ),
      commandBlock('配对设备', connectCommand),
    ),
  )
}

function mount(host: HTMLElement): void {
  const primary = el('a', { class: 'cta cta-primary', href: loginUrl }, 'GitHub 登录') as HTMLAnchorElement
  const account = el('a', { class: 'login-link', href: loginUrl }, '登录') as HTMLAnchorElement

  const showSignedIn = (): void => {
    primary.href = '/app/'
    primary.textContent = '进入控制台'
    account.href = '/app/'
    account.textContent = '控制台'
  }
  void fetchMe()
    .then(showSignedIn)
    .catch(() => undefined)

  const scope = proto(
    'proto-ui-shadcn-style-scope',
    { styleProfile: 'rhea' },
    {},
    el(
      'div',
      { class: 'app-shell landing' },
      topbar(account),
      el(
        'main',
        { class: 'container landing-main' },
        hero(primary),
        features(),
        connectSection(),
        packsSection(),
        noticeArea,
      ),
      el(
        'footer',
        { class: 'landing-footer' },
        el('span', { class: 'muted' }, 'mcp-relay · 自托管 MCP relay'),
        el('a', { href: '/app/' }, '控制台'),
      ),
    ),
  )
  host.replaceChildren(scope)
}

const mountPoint = document.querySelector<HTMLElement>('#app')
if (!mountPoint) throw new Error('missing #app mount point')
mount(mountPoint)
