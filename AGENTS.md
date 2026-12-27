This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Git workflow

Develop on `main` by default unless the user requests another branch.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## 芦苇参考工程与功能对照

本项目不是从空白产品定义开始。做页面、路由、Hybrid 行为或功能补齐时，先对照以下两个工程。

- H5 主工程：`/Users/mac/code-space/link-post-vue`
  - Vue 3 + TypeScript + Vite，路由入口为 `src/router/index.ts`。
  - 页面实现集中在 `src/views/`，接口集中在 `src/common/api/`，Hybrid 协议集中在 `src/common/hybrid.ts`。
  - 仓库内 `.expo/qa/h5-source` 是测试用快照，H5 需求判断以 `/Users/mac/code-space/link-post-vue` 为准。
- 旧版 iOS App：`/Users/mac/code-space/digg`
  - UIKit 原生容器，主要通过 `WKWebView` 嵌入 H5。
  - `digg/Common/SLH5EnvConfig.m` 记录 H5 页面 URL，`digg/Common/Bridge/SLWebViewBridgeRegistrar.m` 记录 H5 与原生的桥接能力，`doc/router.md` 记录 URL Scheme 与 Universal Link。

H5 当前路由基线包括首页今天/发现、为你、关注、发布、我的、文章详情、用户主页、信息源主页、标签、登录、编辑个人资料、语言设置、字体设置、举报、Markdown 外部网页阅读、用户协议/隐私协议、注销账号、我的关注、用户关注关系、分享的订阅列表、添加订阅、通知、收藏夹和意见反馈。H5 的信息源主页还包含 RSS/站点资料、评分、关注、导入内容、友链发现、节奏、推荐配额、内容规则及站点管理动作，部分动作只对管理员或站点所有者可见。

本次对照批注的范围约定如下。独立 Markdown 外部网页阅读页目前不在使用范围内，保持不实现。旧版独立“关注”底部 Tab 已合并到首页内部频道，保持 RN 当前导航结构，不作为缺失项处理。其余列出的缺失功能需要补齐。

旧版 iOS App 的主要用户入口是首页、关注、发布、我的。除页面容器外，还提供 `openUserPage`、`openRecord`、`openArticlePage`、`openTagDetail`、`openCommentInput`、`openShareSheet`、图片/文件选择、登录态同步、App Store 评分、检查更新和 URL 跳转等桥接能力。RN 版本若已用原生页面直接实现对应交互，不需要为了兼容旧桥接而照搬 WebView 协议，但新增或变更 Hybrid 页面时必须检查旧桥接行为。

### 当前 RN 版本的已知对照结果

以下是基于当前代码的基线，修改相关功能时先确认是否仍然成立。

- 已覆盖或有等价实现：首页今天/发现/关注、为你主题流、文章详情、评论/回复、点赞/点踩、收藏夹、标签、用户/信息源主页、关注关系、分享订阅列表、添加 RSS/OPML、通知、发布/编辑、登录、反馈/举报、阅读翻译/摘要、生词本和离线阅读。
- 路由名不同但已有等价入口：H5 `/forYou` 对应 RN `/for-you`，H5 `/follow/subscription/:shareId` 对应 RN `/subscription/[id]`，H5 `/site-user/:id` 由 `src/app/+native-intent.tsx` 归一到 RN `/user/[id]`。
- 已处理或按批注保留的对照项。
  - 首页搜索入口已接入信息源关键词搜索，并保留跳转添加 RSS/OPML 的入口。
  - 已新增本地 `/protocol/user`、`/protocol/privacy` 协议页，设置和登录入口已改为本地路由。
  - 已新增 `/delete-account` 独立注销账号页，设置页原有注销流程继续保留。
  - 关于页已补充检查更新、App Store 评分、联系我们邮箱/微信二维码和备案信息。
  - 信息源主页已补充友链发现、RSS 内容导入状态、推荐节奏、推荐配额、个人/全局内容规则、减少推荐和 RSS 用户转普通用户入口。管理员或站点所有者权限由页面控制，接口仍负责最终鉴权。
  - H5 `/markdown` 独立外部网页阅读页按批注暂不实现，当前产品不使用。
  - 旧版独立“关注”底部 Tab 按批注保持现状，继续使用首页内部“关注”频道。

对照差异时，不要把旧版 WebView 的桥接实现直接当作 RN 页面缺失。先确认 RN 是否已经用本地组件完成同一用户行为，再决定是否需要补页面、补 API 或补 URL 兼容层。

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
