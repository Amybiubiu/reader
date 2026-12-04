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

在 iOS 和 Android 上，现有信息流启动时先读取本地缓存。「今天」首次启动使用从 2026 年 12 月 4 日的 `/article/today` 选出的五篇英文文章，其正文来自同一文章 ID 的详情接口。下拉刷新会更新列表，并缓存返回文章中可获取的正文。

现有文章详情页按来源列表顺序切换上下篇。SQLite 保存每篇的最远进度、最近位置、完成状态和前台阅读时长，重进恢复上次保存的位置。长按正文单词可从内置英汉词表查看释义，再选择收藏或取消收藏。词表以 ECDICT 的 MIT 许可词条为基础，收录常用词和种子文章词汇。收藏的词会在正文高亮，在「我的 → 生词本」可删除单词或跳回原文出处。

## UI 对照

已对照现有 iOS 客户端迁移首页信息流、文章详情、信息源主页、「我的」未登录态、首次关注兴趣选择和手机号登录。列表动作和详情工具栏使用现有客户端的图标资源。发布、主题搜索、收藏、通知、资料编辑等入口已接到原 API，其弹层、交互分支和已登录样式仍需按现有客户端逐项验收。

iOS 布局沿用现有客户端的兼容模式。玻璃控件、渐进模糊和 Zoom Transition 留到 UI 对照完成后再做。短信安全验证使用原有验证码 SDK，登录后沿用服务端的 `bp-token` Cookie。
