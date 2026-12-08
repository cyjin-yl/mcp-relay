# mcp-relay 控制台

Vite + TypeScript 多页应用：落地页（`landing.html`）与控制台（`index.html`）。组件使用
Proto UI **0.3.0** 的 **Web Components** 适配器和 shadcn 原型（button / card / dialog /
input / label / radio-group / separator / surface / switch / tabs / text）；表格与结果块
使用原生语义 HTML 加 shadcn 设计令牌。

## 开发

```bash
npm ci
npm run dev
```

开发服务器把资源挂在 `/app/` 下，API 请求同源发送到 `/api/*`。

## 构建

```bash
npm run build
```

产物在 `web/dist`：`index.html` 是控制台，`landing.html` 是落地页，两者引用 `/app/assets/*`
哈希资源；无 CDN 依赖。部署时 Caddy 用 `/app/*` 提供控制台，`/` 提供 `landing.html`
（见 `deploy/Caddyfile`）。

重新生成 Proto UI 组件索引时使用与依赖一致的 CLI 版本：

```bash
npx @proto.ui/cli@0.3.0 add wc --no-install
npx @proto.ui/cli@0.3.0 tokens shadcn --styles-dir ./src/styles
```

## 结构

- `proto-ui/`：CLI 生成的 Web Components 注册代码（勿手改）。
- `src/styles/proto-ui-style.css`：CLI 生成的 shadcn 主题与 token 入口（`shadcn-theme.css`、
  `proto-ui-tokens.generated.css`）。
- `src/styles/app.css`：控制台与落地页共用的页面骨架、表格和结果块布局；不覆盖
  `proto-ui-*` 宿主样式。
- `src/styles/landing.css`：落地页布局。
- `src/landing.ts`：落地页（OAuth 与 API Key 两种接入方式、客户端配置片段）。
- `src/api.ts`：同源 API 客户端（cookie 会话、`X-CSRF-Token`、API Key 接口）。
- `src/dashboard.ts`：设备、配对码、撤销、审计、邀请码界面。
- `src/keys.ts`：API Key 创建 / 列表 / 撤销与客户端配置片段。
- `src/snippets.ts`：MCP 地址与各客户端的 Bearer 配置片段。
- `src/screens.ts`：待激活与加载失败页面。

0.3.0 的 Rhea 是 shadcn 原型的默认样式档位；页面另外用
`<proto-ui-shadcn-style-scope styleProfile="rhea">` 显式声明，`<html data-style-profile="rhea">`
保留给仍在使用旧适配器的页面。
