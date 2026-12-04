# 芦苇

独立的 React Native 客户端，使用 Expo SDK 55。现有 iOS 客户端 `digg/main` 是 UI 基准，页面逻辑和接口参考 `link-post-vue/h5-prod`。默认请求 `https://reeddaily.com/api`。Bundle ID 是 `com.reeddaily.reednative`，可与现有客户端并存。

## 本地运行

安装 Node.js 20.19 或更新版本，以及 Xcode 和 iOS 模拟器运行时。

```sh
npm ci
npm run ios
```

已有本地构建时，运行 `npm start` 后从模拟器打开「芦苇」。`npm run android` 生成并运行 Android 工程。测试环境可以通过 `.env.local` 中的 `EXPO_PUBLIC_API_BASE_URL` 和 `EXPO_PUBLIC_ALIYUN_CAPTCHA_ID` 配置。

```sh
npm run lint
npm run typecheck
```

## 离线阅读

在 iOS 或 Android 首页点击书本图标，打开随安装包提供的英文文章。文章详情底部可以切换上一篇和下一篇。长按正文单词可查询内置释义，词表未收录的词可以填写释义后收藏。从「我的 → 生词本」可以删除单词，也可以点击单词跳回原文。

首次启动时会将种子文章导入本机 SQLite。阅读位置、最远进度、完成状态、前台阅读时长和生词本均保存在本机，未登录时也能使用。相同排版按滚动偏移恢复，排版变化时按段落恢复。阅读检查点和生词变更随对应数据一同提交。进程被强制终止后会从最近已提交的检查点恢复。

## UI 对照

已对照现有 iOS 客户端迁移首页信息流、文章详情、信息源主页、「我的」未登录态、首次关注兴趣选择和手机号登录。列表动作和详情工具栏使用现有客户端的图标资源。发布、主题搜索、收藏、通知、资料编辑等入口已接到原 API，其弹层、交互分支和已登录样式仍需按现有客户端逐项验收。

iOS 布局沿用现有客户端的兼容模式。玻璃控件、渐进模糊和 Zoom Transition 留到 UI 对照完成后再做。短信安全验证使用原有验证码 SDK，登录后沿用服务端的 `bp-token` Cookie。
