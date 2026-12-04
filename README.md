# 芦苇

芦苇是面向 iOS 和 Android 的 React Native 客户端。UI 以现有 iOS 客户端 `digg/main` 为基准，页面逻辑和接口参考 `link-post-vue/h5-prod`。本仓库包含 App，线上内容由芦苇 API 提供。应用标识为 `com.reeddaily.reednative`。

## 技术选型

| 领域 | 选型与理由 |
| --- | --- |
| 跨端与导航 | Expo SDK 55、React Native 0.83、TypeScript 和 Expo Router。iOS、Android 共享页面逻辑和类型，平台特有的取词和玻璃效果由原生组件处理。 |
| 本地存储 | `expo-sqlite` 存储文章快照、阅读进度、生词和打卡。主键、事务和 WAL 用于去重和持久化，重启后可以继续上次的阅读。 |
| 动效 | React Native Animated 驱动玻璃态底栏里的进度条，原生端由原生驱动执行动画。读完和连续打卡使用随包内置的 `celebrate.json`，由 WebView 内的本地 Lottie SVG 播放器渲染。系统开启「减少动态效果」时直接更新进度并显示静态完成提示。 |
| 查词 | 随包内置基于 ECDICT（MIT 许可）的英汉词表，覆盖常用词和种子文章词汇。长按先查中文释义，再自行收藏或取消。 |

## 本地启动

需要 Node.js 20.19.4 或更新版本和 npm。iOS 本地构建需要 macOS、Xcode 和模拟器运行时。Android 本地构建需要 Android Studio、Android SDK，以及模拟器或已启用 USB 调试的设备。

```sh
npm ci
npm run ios       # iOS 模拟器
npm run android   # Android 模拟器或已连接的设备
```

两个构建命令按目标平台选择一个即可。原生 App 已安装时，可用 `npm start` 单独启动 Metro。取词菜单等功能依赖仓库的自定义原生模块，使用本项目生成的本地构建测试。Expo 从 [app.json](app.json) 生成原生工程。

默认请求 `https://reeddaily.com/api`。如需切换环境，在 `.env.local` 配置 `EXPO_PUBLIC_API_BASE_URL`（含 `/api` 路径）。测试短信登录时也可覆盖 `EXPO_PUBLIC_ALIYUN_CAPTCHA_ID`。SQLite 在 App 沙盒内自动创建，本地可以直接使用线上后端。

### 种子数据与断网验证

[种子数据](src/learning/offline-seed-data.json)来自 2026 年 12 月 4 日的「今天」接口，共五篇英文文章，正文按相同的 `articleId` 从详情接口取得。首次打开 `reed-learning.db` 时，迁移会把列表和详情写入 `bundled` 缓存。全程自动导入，无需单独启动 Mock 服务或运行 SQL。

用已打包 JS 的构建验证冷启动断网场景，例如用 `npm run ios -- --configuration Release` 在模拟器构建。全新安装后断网，依次打开「今天」、进入种子文章、长按单词，点「添加到生词本」立即收藏并查看释义、滚动阅读，再强制结束 App 并重新打开。检查最近位置、详情页阅读进度和「个人主页」里的独立生词本入口，再从生词本跳回原文。恢复联网后下拉「今天」，可验证列表更新和详情缓存。

### 检查与 CI

```sh
npm run lint
npm run typecheck
```

[GitHub Actions Lint](.github/workflows/ci.yml) 在包含工作流的任意分支推送到 GitHub 时触发，包括名称含 `/` 的分支。CI 使用 Node.js 22，依次执行 `npm ci` 和 `npm run lint`。

## 页面、状态与数据流

| 页面 | 入口与状态 |
| --- | --- |
| 首页「今天」 | [首页路由](src/app/%28tabs%29/index.tsx)使用 [useFeed](src/lib/feed.ts) 管理分页、刷新、错误和列表快照。 |
| 文章详情 | [原详情页](src/app/post/%5Bid%5D.tsx)通过 [usePostDetail](src/learning/usePostDetail.ts)加载正文，[usePostReadingData](src/learning/usePostReading.ts)读取进度与相邻文章，[useReadingCheckpoint](src/learning/useReadingCheckpoint.ts)记录最近位置与前台阅读时长。底栏支持淡入淡出切换上下篇，点进度条可查看累计阅读时长。 |
| 生词本 | 从[个人主页](src/app/my.tsx)的独立入口读取 SQLite 收藏。选中文本后点「添加到生词本」即可保存并标记。单词可立即查看本地词义，句子在 iOS 已安装所需语言包且译文及时返回时展示翻译。支持移除收藏和跳回出处。 |

语言、会话、阅读外观和配色由[根布局](src/app/_layout.tsx)的 React Context 管理，页面内的数据由各自的 Hook 管理。

1. 启动时，App 先读取「今天」的 SQLite 快照，有可用的用户或游客快照时优先使用。缺少快照时回退到随包种子数据。
2. 下拉刷新请求列表，新列表写回 SQLite。后台并发预取详情，成功缓存的正文可离线读。首次进入详情先查本地，缺少正文时再走网络。已有缓存遇到临时网络失败时仍可阅读。在线收到明确的权限或下架状态时，当前访客的缓存会失效。
3. 阅读和取词写入同一个设备上的 SQLite。相同排版按滚动偏移恢复，排版变化时按正文相对位置估算。到达文末且累计有效阅读至少两秒后写入完成状态，每个本地日的首篇新完成文章记为一次打卡。首次完成会播放庆祝，连续两天及以上会显示天数。

### 写入一致性与同步边界

文章、进度、生词和事件通过外键关联。`learning_articles` 为列表文章登记文本键（例如 `post:862083`），列表与详情的 JSON 快照另存为 `reading_*_cache`。远端缓存按游客或登录用户隔离。进度、生词及打卡保存在设备上，进度和生词由本地所有者 `device-reader` 持有，登录后也可接着读。

- **阅读检查点**按文章和阅读会话生成唯一事件 ID，同一会话仅接收更高的 `revision`。最近位置按 `updated_at` 保留较新的写入，最远进度和完成状态只增不减。时长只计入该会话尚未累计的差额。
- **收藏与打卡**以唯一操作 ID 去重，单词还按规范化后的拼写去重，打卡按本地日期去重。状态变更与事件在同一 SQLite 事务提交。进程被强制终止时，从最近已提交的检查点恢复。最后一小段尚未提交的位置或时长可能丢失。
- **同步**目前只有云端内容下行。本地事件记录用于写入幂等，进度、生词和打卡暂未上行。后续若接入多设备同步，可按操作 ID 幂等接收，用服务端版本处理最近位置和生词操作，给删除保留标记，并按会话累计去重后的时长。

## SQLite 表结构

当前版本为 `PRAGMA user_version = 3`，按 [schema.ts](src/learning/schema.ts)和[迁移实现](src/learning/reading-database.ts)从旧版逐步升级。数据库连接启用外键、WAL 和 `synchronous = FULL`。以下是空库按顺序执行的建表和索引 SQL，旧库由 App 按版本迁移。

```sql
CREATE TABLE IF NOT EXISTS learning_users (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT UNIQUE NOT NULL,
  salt TEXT NOT NULL,
  password_digest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_sessions (
  token_digest TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS learning_articles (
  id TEXT PRIMARY KEY NOT NULL,
  sort_order INTEGER NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('technology', 'business', 'culture', 'daily')),
  level TEXT NOT NULL CHECK (level IN ('A2', 'B1', 'B2')),
  description TEXT NOT NULL,
  paragraphs TEXT NOT NULL,
  glossary TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_progress (
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES learning_articles(id),
  offset_y REAL NOT NULL,
  paragraph INTEGER NOT NULL,
  fraction REAL NOT NULL CHECK (fraction >= 0 AND fraction <= 1),
  layout_key TEXT NOT NULL,
  max_progress REAL NOT NULL CHECK (max_progress >= 0 AND max_progress <= 1),
  duration_ms INTEGER NOT NULL,
  finished INTEGER NOT NULL CHECK (finished IN (0, 1)),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, article_id)
);
CREATE TABLE IF NOT EXISTS learning_words (
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE,
  word TEXT NOT NULL,
  meaning TEXT NOT NULL,
  article_id TEXT NOT NULL REFERENCES learning_articles(id),
  paragraph INTEGER NOT NULL,
  character INTEGER NOT NULL,
  collected_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, word)
);
CREATE TABLE IF NOT EXISTS learning_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  name TEXT NOT NULL,
  article_id TEXT REFERENCES learning_articles(id),
  ts INTEGER NOT NULL,
  params TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS learning_articles_filter ON learning_articles (category, level, sort_order);
CREATE INDEX IF NOT EXISTS learning_progress_recent ON learning_progress (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS learning_words_recent ON learning_words (user_id, collected_at DESC);
CREATE INDEX IF NOT EXISTS learning_events_pending ON learning_events (user_id, next_attempt_at, ts) WHERE sent_at IS NULL;

CREATE TABLE reading_feed_cache (
  viewer TEXT NOT NULL,
  feed TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (viewer, feed)
);
CREATE TABLE reading_post_cache (
  viewer TEXT NOT NULL,
  article_id INTEGER NOT NULL,
  payload TEXT,
  PRIMARY KEY (viewer, article_id)
);
ALTER TABLE learning_words ADD COLUMN source_offset_y REAL;
ALTER TABLE learning_words ADD COLUMN source_edition TEXT CHECK (source_edition IN ('original', 'translated'));

CREATE TABLE reading_checkins (
  day TEXT PRIMARY KEY NOT NULL
);
```

| 表或索引 | 用途 |
| --- | --- |
| `learning_users` / `learning_sessions` | 本地阅读所有者和预留会话结构。App 的在线登录会话由现有 API 管理。 |
| `learning_articles` / `learning_articles_filter` | 阅读、词条和事件的文章外键；组合索引支持按分类、级别和顺序筛选。 |
| `learning_progress` / `learning_progress_recent` | `(user_id, article_id)` 定位单篇检查点，最近索引按用户和更新时间倒序排列。 |
| `learning_words` / `learning_words_recent` | `(user_id, word)` 保证每个词只收藏一次，最近索引服务于生词本的收藏时间排序。 |
| `learning_events` / `learning_events_pending` | `event_id` 用于幂等。局部索引只覆盖未发送事件，为按重试时间查询队列保留。 |
| `reading_feed_cache` / `reading_post_cache` | 分别用 `(viewer, feed)` 和 `(viewer, article_id)` 定位 JSON 快照。详情的 `NULL` 快照可屏蔽种子回退。 |
| `reading_checkins` | 本机日期 `YYYY-MM-DD` 为主键，用于日去重和计算连续天数。 |

## 内容接口

默认 Base URL 是 `https://reeddaily.com/api`，以下路径相对于该地址。两个请求都没有请求体。游客可读取公开内容，已登录客户端沿用 `bp-token` Cookie。字段名以 [客户端接口类型](src/lib/api.ts) 和实际响应为准。

### 今天列表

| 项目 | 约定 |
| --- | --- |
| 方法与路径 | `GET /article/today` |
| 查询参数 | `pageNo` 为从 1 开始的整数页码，`pageSize` 为每页条数，App 发送 `20`。下拉刷新从第 1 页开始。 |
| 成功响应 | HTTP 200，JSON 根节点为文章数组 `Article[]`。每条含数字 `articleId`，列表还使用 `title`、`content`、`contentLang`、`source`、`url`、`mainPicUrl`、`gmtCreate` 等字段，具体字段随文章而异。 |

```sh
curl -fsS 'https://reeddaily.com/api/article/today?pageNo=1&pageSize=20'
```

### 文章详情

| 项目 | 约定 |
| --- | --- |
| 方法与路径 | `GET /article/{articleId}` |
| 路径参数 | `articleId` 为列表返回的数字 ID。 |
| 查询参数 | `platform` 在 iOS 上发送 `ios`，Android 和 Web 发送 `web`。`recommId` 是来自推荐场景的可选推荐标识，从「今天」进入时通常省略。 |
| 成功响应 | HTTP 200，JSON 根节点为详情对象，`article` 必有且 ID 与请求一致。正文读取 `article.htmlContent` 或 `article.content`，其余字段可能包括译文、`user`、`siteUser`、`comments`、`referList` 和 `theme`。 |

```sh
curl -fsS 'https://reeddaily.com/api/article/862083?platform=ios'
```

## 打包、签名与发布

iPhone 本地安装可用 `npm run ios -- --device`，选择设备并使用 Xcode 中配置的开发团队签名。商店发布可用 EAS Build 生成签名产物，再用 EAS Submit 上传 App Store Connect 或 Google Play Console。仓库当前没有 `eas.json`，发布前需在对应 Expo 项目配置构建 profile、应用商店账号和签名凭据。参考 [Expo Build](https://docs.expo.dev/build/setup/) 和 [应用商店提交](https://docs.expo.dev/deploy/submit-to-app-stores/)。

## 已知限制与优化

- 离线支持覆盖 iOS 和 Android。远端图片和原文链接可能需要联网，未预取完的文章也可能只有列表摘要。后续可以标记正文缓存状态，并为配图提供有容量上限的离线缓存。
- 字号或正文版本变化后，恢复位置按正文比例估算。后续可增加段落内容锚点，提高换排版后的定位精度。
- 本地词表覆盖常用词和种子文章词汇，未收录的单词可手动填写释义后收藏。后续可补充分词、变形词和按语境选义。
- 进度、生词和打卡只保存在当前安装的设备上。版本升级保留已提交的数据，卸载一般会清除这些数据。跨设备恢复需要新增备份或同步能力。
