import {
  createApiKey,
  fetchApiKeys,
  revokeApiKey,
  type ApiKey,
  type ApiKeyScope,
  type CreatedApiKey,
} from './api'
import type { Notice } from './notice'
import { mcpEndpoint, mcpSnippets, type McpSnippet } from './snippets'
import {
  closeDialog,
  copyText,
  detailString,
  el,
  formatDateTime,
  formatRelative,
  onProtoClick,
  onProtoDetail,
  proto,
  protoButton,
  protoCard,
  protoInput,
  protoLabel,
  protoRadioGroup,
  protoRadioItem,
  protoSurface,
  protoText,
  withBusy,
  type ProtoElement,
} from './ui'

export interface ApiKeysPanelDeps {
  notify: Notice
  handleError: (error: unknown) => void
}

function copyButton(label: string, text: string, notify: Notice): ProtoElement {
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

function snippetTabs(snippets: McpSnippet[], notify: Notice): HTMLElement {
  const first = snippets[0]
  if (!first) return el('div')
  const root = proto('proto-ui-shadcn-tabs-root', { defaultValue: first.id }, { class: 'snippet-tabs' })
  const list = el('proto-ui-shadcn-tabs-list')
  for (const snippet of snippets) {
    list.append(proto('proto-ui-shadcn-tabs-trigger', { value: snippet.id }, {}, snippet.label))
  }
  root.append(list)
  for (const snippet of snippets) {
    root.append(
      proto(
        'proto-ui-shadcn-tabs-content',
        { value: snippet.id },
        { class: 'snippet-panel' },
        el(
          'div',
          { class: 'command' },
          el('pre', {}, el('code', {}, snippet.code)),
          copyButton('复制', snippet.code, notify),
        ),
      ),
    )
  }
  return root
}

function createdKeyView(created: CreatedApiKey, notify: Notice): HTMLElement {
  const endpoint = mcpEndpoint()
  return protoSurface(
    { variant: 'muted', radius: 'md' },
    { class: 'result-body key-result' },
    protoText({ size: 'sm', weight: 'semibold' }, {}, '新 API Key（仅显示这一次）'),
    el(
      'div',
      { class: 'secret-row' },
      el(
        'div',
        { class: 'secret-value' },
        el('span', { class: 'field-label' }, created.name),
        el('code', { class: 'code-display token-display' }, created.token),
      ),
      copyButton('复制 Key', created.token, notify),
    ),
    protoText(
      { size: 'sm', tone: 'muted' },
      {},
      created.scope === 'write'
        ? '这个 Key 拥有 relay.read 和 relay.write：可以读写文件并在设备上执行命令。请像密码一样保管。'
        : '这个 Key 只有 relay.read：只能列出设备和调用只读工具。',
    ),
    el(
      'div',
      { class: 'secret-row' },
      el(
        'div',
        { class: 'secret-value' },
        el('span', { class: 'field-label' }, 'MCP 地址'),
        el('code', { class: 'code-display' }, endpoint),
      ),
      copyButton('复制地址', endpoint, notify),
    ),
    snippetTabs(mcpSnippets(endpoint, created.token), notify),
  )
}

function scopeLabel(key: ApiKey): string {
  return key.scopes.includes('relay.write') || key.scope === 'write' ? '读写' : '只读'
}

/** The radio item is the 1rem circle; its visible label is a sibling that activates it. */
function scopeOption(value: string, label: string): HTMLElement {
  const item = protoRadioItem(value, {}, { 'aria-label': label })
  const text = el('span', { class: 'scope-option-label' }, label)
  text.addEventListener('click', () => {
    item.click()
  })
  return el('div', { class: 'scope-option' }, item, text)
}

export function apiKeysPanel(deps: ApiKeysPanelDeps): HTMLElement {
  const { notify, handleError } = deps
  let keys: ApiKey[] = []
  let name = ''
  let scope: ApiKeyScope = 'read'
  let createdKeyId: string | null = null

  const nameInput = protoInput(
    { placeholder: '例如：MacBook 上的 Claude Code', maxLength: 64 },
    { class: 'key-name-input' },
  )
  onProtoDetail(nameInput, 'valueChange', detailString, (value) => {
    name = value
  })
  onProtoDetail(nameInput, 'change', detailString, (value) => {
    name = value
  })

  const scopeGroup = protoRadioGroup(
    { defaultValue: 'read', a11yLabel: '权限范围' },
    { class: 'scope-group' },
    scopeOption('read', '只读'),
    scopeOption('write', '读写'),
  )
  onProtoDetail(scopeGroup, 'valueChange', detailString, (value) => {
    if (value === 'read' || value === 'write') scope = value
  })

  const resultArea = el('div', { class: 'result' })

  const createButton = protoButton('创建 API Key')
  onProtoClick(createButton, () => {
    const trimmed = name.trim()
    if (trimmed.length === 0) {
      notify('先给 Key 起一个名字。', 'error')
      return
    }
    void withBusy(createButton, async () => {
      try {
        const created = await createApiKey(trimmed, scope)
        resultArea.replaceChildren(createdKeyView(created, notify))
        createdKeyId = created.id
        name = ''
        const inner = nameInput.querySelector('input')
        if (inner) inner.value = ''
        notify('API Key 已创建。关闭后无法再次查看完整 Key。', 'success')
        await refreshKeys()
      } catch (error) {
        handleError(error)
      }
    })
  })

  const form = el(
    'div',
    { class: 'key-form' },
    el(
      'div',
      { class: 'key-field' },
      protoLabel({ naming: false }, { class: 'field-label' }, '名称'),
      nameInput,
    ),
    el(
      'div',
      { class: 'key-field' },
      protoLabel({ naming: false }, { class: 'field-label' }, '权限'),
      scopeGroup,
    ),
    createButton,
  )

  const keysBody = el(
    'tbody',
    {},
    el('tr', {}, el('td', { class: 'empty', colspan: '6' }, '正在加载 API Key…')),
  )
  const keysTable = el(
    'table',
    { class: 'data-table' },
    el(
      'thead',
      {},
      el(
        'tr',
        {},
        el('th', {}, '名称'),
        el('th', {}, '前缀'),
        el('th', {}, '权限'),
        el('th', {}, '创建'),
        el('th', {}, '最近使用'),
        el('th', {}, '操作'),
      ),
    ),
    keysBody,
  )

  const refreshButton = protoButton('刷新', { variant: 'outline', size: 'sm' })
  onProtoClick(refreshButton, () => {
    void withBusy(refreshButton, refreshKeys)
  })

  function revokeDialog(key: ApiKey): HTMLElement {
    const dialog = el('proto-ui-shadcn-dialog-root', { class: 'dialog-inline' })
    const trigger = el('proto-ui-shadcn-dialog-trigger')
    trigger.append(protoButton('撤销', { variant: 'outline', size: 'sm' }))

    const cancel = protoButton('取消', { variant: 'outline', size: 'sm' })
    const confirm = protoButton('确认撤销', { variant: 'destructive', size: 'sm' })
    const content = el(
      'proto-ui-shadcn-dialog-content',
      {},
      el(
        'proto-ui-shadcn-dialog-header',
        {},
        el('proto-ui-shadcn-dialog-title', {}, '撤销 API Key'),
        el(
          'proto-ui-shadcn-dialog-description',
          {},
          `确定撤销 ${key.name}（${key.prefix}…）？使用它的客户端会立即失去访问权限。`,
        ),
      ),
      el('proto-ui-shadcn-dialog-footer', {}, cancel, confirm),
    )
    dialog.append(trigger, el('proto-ui-shadcn-dialog-mask'), content)

    onProtoClick(cancel, () => closeDialog(dialog))
    onProtoClick(confirm, () => {
      void withBusy(confirm, async () => {
        try {
          await revokeApiKey(key.id)
          closeDialog(dialog)
          if (createdKeyId === key.id) {
            createdKeyId = null
            resultArea.replaceChildren()
          }
          notify(`已撤销 ${key.name}。`, 'success')
          await refreshKeys()
        } catch (error) {
          handleError(error)
        }
      })
    })
    return dialog
  }

  function keyRow(key: ApiKey): HTMLElement {
    const revoked = key.revokedAt > 0
    return el(
      'tr',
      {},
      el(
        'td',
        {},
        el(
          'div',
          { class: 'device-identity' },
          el('span', { class: 'device-name' }, key.name),
          revoked ? el('span', { class: 'badge badge-danger' }, '已撤销') : null,
        ),
      ),
      el('td', {}, el('code', { class: 'device-slug' }, `${key.prefix}…`)),
      el('td', {}, el('span', { class: 'muted' }, scopeLabel(key))),
      el('td', {}, el('span', { class: 'muted' }, formatDateTime(key.createdAt))),
      el(
        'td',
        {},
        el(
          'span',
          { class: 'muted', title: formatDateTime(key.lastUsedAt) },
          key.lastUsedAt > 0 ? formatRelative(key.lastUsedAt) : '从未',
        ),
      ),
      el('td', {}, revoked ? el('span', { class: 'muted' }, '—') : revokeDialog(key)),
    )
  }

  function renderKeys(): void {
    if (keys.length === 0) {
      keysBody.replaceChildren(
        el('tr', {}, el('td', { class: 'empty', colspan: '6' }, '还没有 API Key。')),
      )
      return
    }
    keysBody.replaceChildren(...keys.map(keyRow))
  }

  async function refreshKeys(): Promise<void> {
    try {
      keys = await fetchApiKeys()
      renderKeys()
    } catch (error) {
      handleError(error)
    }
  }

  void refreshKeys()

  return protoCard(
    {
      title: 'API Keys',
      description:
        '给 Claude Code、Codex、Cursor 等 coding agent 用的长期令牌：MCP 地址加 Authorization 头即可接入，不需要 OAuth。',
      actions: [refreshButton],
      class: 'keys-card',
    },
    form,
    protoText(
      { size: 'sm', tone: 'muted' },
      { class: 'keys-note' },
      '默认只读；选择读写后，这个 Key 可以在你的设备上改文件、运行命令。Key 只在创建时显示一次，丢失后请撤销重建。',
    ),
    resultArea,
    el('div', { class: 'table-wrap' }, keysTable),
  )
}
