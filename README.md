#  芦苇 Reed

芦苇是一款用 Expo 和 React Native 构建的移动阅读 App。联网时，它从芦苇现有服务获取文章。断网时，可以继续读内置或已缓存的英文文章、查词并收藏原句，退出后还能回到上次读到的位置。

## 项目缘起

这个 React Native 版本始于一次跨平台 App 工程师技术评估。我沿用了芦苇现有的内容服务和页面基础，把这次作业当成做一款可以放在手机上日常使用的阅读 App 的机会。验收题目给出了离线阅读、进度和生词本这条主线。我想做扎实的是它们之间的衔接：点开文章时保持卡片和详情的视觉连续，读到一半退出也能接着读，碰到一个生词时能连同上下文一起留下。

这几件事决定了主要的工程取舍。页面和学习逻辑由 React Native 跨端共享，iOS 的整卡缩放与文本选择交给原生能力。线上文章可以更新，读过的位置和生词由设备上的 SQLite 保存。词本以原句为单位，同一句里的多个生词可以一起复习，也可以从词本跳回出处。

## 演示

截图和录屏将在交付时补充。iPhone 14 已安装并启动 Reed 1.0.0 Build 54，见提交 `5169ea9`。进度环、每日目标和句子生词本另有 iOS 模拟器回归记录。Android 提供本地构建入口，本文中的真机交互记录来自 iOS。H5 入口可浏览部分页面，离线学习依赖原生 SQLite。

<!-- 素材到位后，在此嵌入 3–5 张真机或模拟器截图，至少一张显示飞行模式下的阅读。
附 15–30 秒录屏，覆盖整卡进入、手势取消与返回、长按取词、达标庆祝。
为每组素材注明设备、系统版本和构建号。 -->

## 本地启动

使用 Node.js 22 和 npm，与 CI 保持一致。iOS 本地构建需要 macOS、Xcode 和模拟器运行时。Android 本地构建需要 Android SDK，以及模拟器或已启用 USB 调试的设备。

```sh
npm ci
npm run ios       # 启动 iOS 模拟器
npm run android   # 启动 Android 模拟器或已连接的设备
```

按目标平台选择一个构建命令。原生 App 安装后，可以用 `npm start` 启动 Metro。本仓库包含自定义原生模块，请使用项目构建体验取词和 iOS 转场。生成的原生工程由 Expo 配置与原生模块驱动。 [应用配置](app.json) · [原生模块](modules/) · [Expo SDK 55](https://docs.expo.dev/versions/v55.0.0/)

在线功能默认使用 `https://reeddaily.com/api`。切换测试环境时，在 `.env.local` 设置 `EXPO_PUBLIC_API_BASE_URL`，值包含 `/api`。需要测试该环境的短信验证码时，还可以设置 `EXPO_PUBLIC_ALIYUN_CAPTCHA_ID`。游客可以使用公开文章和本地学习功能。种子数据随包提供，SQLite 在 App 沙盒内自动初始化，体验离线链路只需要客户端。

### 飞行模式验收

用已经打包 JS 的 Release 构建验证冷启动。系统飞行模式需要在实体设备上切换。可用 `npm run ios -- --device --configuration Release`，并使用本机配置的开发团队签名。

1. 在全新测试安装上开启飞行模式，关闭 Wi-Fi 后首次启动 App，从「今天」打开一篇内置英文文章。
2. 向下滚动正文，长按一个有释义的英文单词，点「添加到生词本」，原句会立即保存并显示词义。继续读一小段，记下当前位置。
3. 强制结束 App，保持飞行模式并重新打开同一篇文章。检查正文、恢复位置、右上角进度环和累计时长。
4. 打开「我的 → 生词本」，确认原句及词义仍在。从词本跳回原文，再删除该条记录，确认删除结果。
5. 恢复联网后下拉刷新，打开一篇新文章。等详情缓存写入后再次断网，验证缓存内容可以打开。
6. 保持断网，去「发现」连续下滑多页，打开一篇后面的文章。检查正文插图，再点作者进入 RSS 主页，逐篇打开该主页缓存的文章。
7. 用已登录的测试账户复现浏览途中掉线。点赞并收藏一篇文章，强制结束后在断网状态重开，确认两个状态都保留。恢复联网，核对同一账户的点赞和收藏结果。

### 主要功能入口

| 功能 | 体验方式与范围 |
| --- | --- |
| 登录与会话 | 「我的 → 登录」使用真实手机号验证码流程。在线服务返回 `bp-token` 会话，原生客户端用 SecureStore 保存。重启后可以先恢复本地账户快照，再向服务端校验。技术评估题面采用账号密码，本项目沿用芦苇的短信登录注册流程。 |
| 文章列表 | 首页按「今天」「发现」「关注」组织内容。Feed 使用虚拟列表、分页、下拉刷新和骨架屏。题目中的科技、商业、文化、日常四类筛选及 A2/B1/B2 难度过滤留待补齐。 |
| 文章阅读 | 打开文章后，通过详情页切换相邻文章。阅读外观支持调整字号、字体和背景，设置会保存在设备上。 |
| 阅读进度 | 右上角圆环打开阅读统计，可查看本文进度、累计时长、今天完成的篇数和估算词数。 |
| 生词本 | 选中词或句子后点「添加到生词本」，立即保存并标记选区。单词释义可用本地英汉词表，句子在 iOS 已装所需语言包且译文及时返回时显示翻译。个人页有独立入口，支持删除和跳回原文。 |

## 技术选型

### Flutter 与 React Native + Expo 的取舍

**技术选型：React Native vs Flutter**

本项目选择 React Native + Expo + TypeScript，主要基于以下几点考虑：

**1. 原生体验与系统新特性**

Flutter 采用独立的渲染体系，在自定义动画、跨端 UI 一致性及动画复用方面具有优势，但对系统新特性的适配通常需要重新实现或接入原生组件。相比之下，React Native 能够更直接地利用 Liquid Glass、Zoom Transition、渐进模糊及系统字体排印等原生能力，但部分 UI 和交互动效需要针对不同平台进行差异化适配。

考虑到本项目对阅读体验和交互品质的要求，相比追求完全一致的跨端 UI，更倾向于充分利用各平台已有的原生能力，接受一定的差异化适配成本，以获得更好的系统体验和新特性集成能力。

**2. 混合开发能力**

Flutter 通过 Platform Channels 和 Platform Views 接入原生能力，但不同渲染体系之间存在一定的集成成本。React Native 通过 Native Modules、Fabric Native Components 及 Expo UI，能够更便捷地与 SwiftUI、UIKit 和 Jetpack Compose 混合开发，具有更好的原生 UI 集成灵活性。

**3. 动态更新能力**

Flutter 需要借助 Shorebird 等第三方方案实现代码动态更新，且更新范围存在一定限制。React Native 可以通过 EAS Update 更新 JS Bundle 及相关资源，并支持灰度发布和版本回滚，在符合应用商店规范的前提下提高产品迭代效率。

**4. 包体积**

Flutter 需要打包独立的渲染引擎，React Native 虽然也需要打包 JS 引擎及运行时，但能够复用部分系统 UI 能力，在轻量级应用中通常具有一定的基础包体积优势，具体表现以实际构建结果为准。

**5. 开发效率与工程化**

Flutter 具有统一且成熟的开发工具链，但其开发生态主要围绕 Dart 语言展开。React Native 则能够复用成熟的 React、TypeScript 及 JavaScript 生态，在技术人才储备、第三方资源和团队扩展方面具有一定优势。同时，Expo 提供了覆盖开发、调试、构建、发布及动态更新的完整工具链，有利于降低工程维护成本，提高产品迭代效率。

**6. AI 编程与长期维护**

AI 降低了代码编写和学习新框架的成本，但并未消除框架自身的架构差异。Flutter 更适合追求跨端视觉一致性的产品，而 React Native 更适合在跨端业务复用的同时充分利用原生系统能力。

综合来看，本项目更重视原生体验、混合开发的灵活性以及后续产品迭代效率，因此选择 React Native + Expo。

### 动效方案：UIKit Zoom、Animated 与 Lottie

Liquid Glass 是框架选型的重要因素。芦苇希望控件随下方内容与系统外观变化，并遵循「降低透明度」设置。iOS 26 上用 `expo-glass-effect` 接入系统材质，系统菜单和文本选择由 Swift 模块接入。较早的 iOS、Android 或开启「降低透明度」时，相关控件按平台能力使用常规样式。原生效果集中在组件层，页面的操作和学习数据沿用同一套逻辑。 [玻璃控件](src/components/GlassControl.tsx) · [Expo GlassEffect](https://docs.expo.dev/versions/v55.0.0/sdk/glass-effect/)

**列表到详情的转场选 UIKit Zoom。** 普通淡入淡出实现简单，也适合上下篇切换。点首页卡片时，我希望用户一直看得出详情是从哪张卡片打开的，返回手势拖到一半也能收住。用 Reanimated 和 Gesture Handler 自定义转场可以控制更多细节，同时需要处理两页之间的卡片位置、导航状态、手势取消，以及返回后列表何时重新接管触摸。UIKit Zoom 已经把转场和导航手势放在一起，Expo Router 提供接入点。芦苇仍维护一处原卡交接补丁，升级导航依赖时要复测取消返回和返回后首滑。 [Expo Router 原生 Zoom](https://docs.expo.dev/versions/v55.0.0/sdk/router/link/#linkapplezoom) · [交接补丁](scripts/patch-native-zoom.cjs)

**页面内的简单反馈选 Animated。** 列表渐入、进度环和骨架屏主要是透明度、位移或旋转在固定时间内变化，可以用内置 Animated 编排，并在原生端对这些属性使用原生驱动。Reanimated 更适合动画持续读取手势或滚动状态，并在 UI 线程上按自定义规则更新的场景。这里的复杂返回手势已经由 UIKit 负责，简单反馈沿用 Animated 就能覆盖，减少了一套依赖和相应的升级成本。 [React Native Animated](https://reactnative.dev/docs/0.83/animated#using-the-native-driver) · [Reanimated 手势](https://docs.swmansion.com/react-native-reanimated/docs/fundamentals/handling-gestures/)

**达标庆祝选随包 Lottie。** 手写烟花粒子可以按阅读数据动态改变效果。本项目的庆祝是固定的一段动画，直接维护 Lottie 素材更方便调整关键帧，也能断网播放。当前通过 WebView 播放，首次创建播放器有额外开销，因此在掉帧验收里单独测第一次达标。开启「减少动态效果」时显示静态提示。 [庆祝动效实现](src/components/ArticleReadingCelebration.tsx)

### 本地存储：SQLite、AsyncStorage 与 SecureStore

**阅读数据选 SQLite。** 随包 JSON 和键值存储足以搭出一个小型离线原型，例如读固定文章、保存上次打开的位置。芦苇还需要把进度、生词原句和每日统计关联到文章，按时间查近期记录，并在一次保存里同时更新进度和去重记录。只用键值存储，这些关系、索引和写入规则就要由应用自己维护。SQLite 可以用主键和索引查记录，用事务提交相关更新。比如保存阅读进度时，即使 App 中途被关掉，下次也能从最后一次完整提交的检查点恢复。升级表结构时，需要维护版本迁移和旧数据兼容。 [Expo SQLite](https://docs.expo.dev/versions/v55.0.0/sdk/sqlite/) · [表结构](src/learning/schema.ts) · [检查点事务](src/learning/reading-database.ts)

**服务端继续提供内容，学习记录先落本机。** 以服务端为学习记录的主库，后续跨设备查看会更方便，同时仍需在端上实现断网写入、失败重试和多设备冲突处理。当前最重要的是飞行模式下能读完、查词、收藏，重启还能接着读，所以进度、句子生词和每日目标直接写设备上的 SQLite。基于 ECDICT 的英汉词表随包提供，查词也能离线完成。

**阅读偏好用 AsyncStorage，登录凭据用 SecureStore。** 字号、主题和行距只需要整组读取和保存，用键值存储能直接表达。会话 Token 属于敏感凭据，交给系统支持的安全存储。这个划分让 SQLite 专注于需要查询、关联和事务的学习数据。 [阅读偏好](src/lib/reading-preferences.tsx) · [会话存储](src/lib/api.ts) · [AsyncStorage](https://docs.expo.dev/versions/v55.0.0/sdk/async-storage/) · [SecureStore](https://docs.expo.dev/versions/v55.0.0/sdk/securestore/)

### 构建与后续更新

我也考虑了正式发布后的维护成本。接入 EAS Update 后，符合商店规则的 JavaScript 修复和静态资源更新可以分发给运行时兼容的已安装版本，减少小改动重新构建和发包的成本。首次商店发布，以及涉及 Swift、原生依赖或系统权限的更新，仍走新的签名构建和相应的商店审核。当前仓库尚未接入 EAS Update，这是选型保留的发布路径。 [EAS Update](https://docs.expo.dev/eas-update/introduction/) · [运行时兼容性](https://docs.expo.dev/eas-update/runtime-versions/) · [Apple App 审核指南](https://developer.apple.com/app-store/review/guidelines/)

## 架构设计

### 共享页面和学习规则，按平台接入系统能力

列表、阅读页和生词本在两端使用同一套文章模型和进度逻辑。这样，同一篇文章的恢复位置、读完判定和词本写入规则可以在一个地方维护。平台差异放在正文视图、菜单、材质和转场组件上。当系统能力发生变化时，可以替换对应的原生实现，学习数据的字段、迁移和读取入口继续由共享层负责。 [正文视图](src/components/ArticleReaderBody.tsx) · [原生模块](modules/)

### 路由、页面状态与持久状态各有归属

Expo Router 用文件路由表达首页、文章详情和生词本，打开某篇文章及从词本跳回原文时可以复用同一个详情入口。列表分页、请求取消与详情加载跟随页面生命周期，由各自的 Hook 管理。登录态和主题会跨页面使用，放在根布局以共享同一状态。阅读检查点和生词则要跨重启恢复，由学习数据层统一读写。按状态的使用范围和生命周期划分后，可以单独维护列表加载、会话恢复或 SQLite 迁移。 [根布局](src/app/_layout.tsx) · [列表加载](src/lib/feed.ts) · [详情加载](src/learning/usePostDetail.ts)

### 复用线上内容服务，学习链路本地优先

芦苇已有内容、推荐和登录服务，沿用接口可以让客户端直接体验真实文章和账户流程，开发精力集中在阅读体验与本地数据上。列表和正文可以用本地快照或随包内容返回，联网时再刷新内容。进度、词本和打卡直接写到设备，断网时仍能提交。这一划分使内容更新与阅读记录的可靠性各有明确的处理入口，也为后续接入更多内容来源和同步策略留出空间。

```text
首页、文章详情 → 列表与详情 Hook → SQLite 快照或随包内容
                          └→ 联网刷新 → 芦苇 API → 保存快照
读文章、查词和收藏 → 学习数据层 → SQLite → 进度恢复、词本和每日统计
```

`src/app/` 是路由入口，`src/screens/` 和 `src/components/` 保存页面和交互组件，`src/learning/` 保存学习规则与本地数据，`src/lib/` 保存 API、会话及页面数据加载。

## 主要在线接口

路径相对于 API Base URL。公开内容支持游客访问，登录后由客户端沿用 `bp-token` Cookie。iOS 的详情请求发送 `platform=ios`，Android 和 Web 发送 `platform=web`。

| 方法与路径 | 主要参数 | 客户端使用的结果 |
| --- | --- | --- |
| `GET /article/today` | `pageNo` 从 1 开始，`pageSize` 默认为客户端请求的 20 | 文章数组，使用 ID、标题、摘要、来源、语言和封面等字段 |
| `GET /article/{articleId}` | 路径携带文章 ID，查询含 `platform`，推荐场景可带 `recommId` | 详情对象，包括正文、可能存在的译文、作者与关联内容 |
| `GET /rec/feed` | `count`、可选 `recommId`、刷新时的 `reset` | 推荐文章和本轮推荐 ID |
| `POST /auth/sendCode` | `phone`、验证码服务的校验结果及 `captcha_id` | 短信发送结果 |
| `POST /auth/login` | `phone`、`code` | 登录结果和会话 Cookie |
| `GET /auth/currentUser` | 会话 Cookie | 当前账号状态与资料 |
| `POST /rec/batch-impression` | `recommId`、`itemIds` | 现有推荐流曝光回传 |

接口类型、异常处理和会话恢复见 [API 客户端](src/lib/api.ts) 与 [会话状态](src/lib/state.tsx)。

## 离线数据、SQLite 与恢复

### 离线体验怎么做

我把离线阅读的验收范围定为 **刷到一篇文章 → 点开完整正文 → 查看来源主页 → 查词、收藏并保存进度**。一张文章卡片只能让列表看起来有内容，点开以后还需要正文、配图和可继续浏览的来源页。因此，随包内容和联网预取都按这条使用路径准备。

1. **第一次启动就有文章读。** App 随包带列表、完整正文和部分来源主页与图片。首次打开「今天」或「发现」会先尝试显示本地首屏，同时尝试联网更新。读者点开文章时，客户端按文章 ID 查当前账号的快照，再查公共缓存和包内正文。找到内容就可以先显示，并在联网时刷新。包内正文按文章 ID 分片，列表首屏只需要列表和主页索引。 [首页加载](src/lib/feed.ts) · [文章加载](src/learning/usePostDetail.ts) · [正文分片](src/learning/offline-seed.native.ts)
2. **联网时提前把下一批内容准备齐。** 客户端后台挑选合格的英文长文，预取正文、所需图片和对应的 RSS 来源主页。已有可读的来源主页可以复用。新增来源会先准备几篇能打开的文章。过了这些检查，再把条目加入离线推荐列表。图片读取优先使用随包资源或设备上的文件，所以读者从卡片点进正文、再点来源时，可以继续沿原来的路径阅读。 [预取与来源页](src/learning/offline-library.ts) · [图片读取](src/learning/offline-media.native.ts)
3. **读到一半断网，还能接着刷。** 请求超时或临时失败时，列表保留仍可打开的已显示卡片，从本地内容中按文章 ID 去重，再补一页。已打开的正文继续使用本地副本。服务端明确拒绝访问或文章已下架时，该访客的失效状态优先，旧缓存也会从离线列表过滤。 [本地分页](src/lib/feed.ts) · [正文快照](src/learning/reading-database.ts)
4. **学习动作立即保存，联网后接续。** 查词使用随包词表，阅读进度和句子生词写入本机 SQLite，退出重开可以继续。已登录用户的点赞与文章收藏先更新界面，最后一次操作同时保存到本机队列。回到前台或继续加载时，列表可以从上次的线上页码或推荐批次接续，待同步的文章操作也会再次尝试发送。 [阅读检查点](src/learning/useReadingCheckpoint.ts) · [文章操作队列](src/learning/article-actions.ts)

### 离线内容包与预取规模

全新安装在首次无网启动时就可以刷「今天」和「发现」。当前离线包有 **449 篇 For You 英文长文**，按 20 篇一页约 23 页。「今天」随包带 8 篇。96 个 RSS 主页都能从「发现」进入，其中 90 个至少有 5 篇完整文章，另外 6 个保留此前可读的 3 篇。正文去重后共 554 篇，头像、封面、正文插图等 WebP 资源共 714 个。预装原始资源约 60 MB。

选文从后端 `hn` 数据库只读导出候选。入包要求英文正文至少 900 词、来源四星及以上，并优先选管理员点赞的文章。For You 的归档候选不设发布日期下限。打包脚本用 `GET /seo/public/posts/{id}` 获取正文，并读取公开来源资料，再用阅读页相同的规则确认可见正文与插图。 [筛选 SQL](scripts/offline-candidates.sql) · [打包脚本](scripts/build-offline-library.mjs)

运行时下载的图片保存在应用目录，另有 100 MiB 缓存预算。关注、原站外链及实时更新依赖联网。 [图片缓存](src/learning/offline-media.native.ts)

重新生成离线包时，先在能访问 `hn` 的环境运行候选查询，将 JSON 保存到本地。打包阶段需要 Node.js 和 ImageMagick，且能访问 Reed 的公开接口。

```sh
psql -XqAt -v ON_ERROR_STOP=1 -d hn -f scripts/offline-candidates.sql > /tmp/reed-offline-candidates.json
node scripts/build-offline-library.mjs /tmp/reed-offline-candidates.json
```

### 离线操作与重连

已登录用户离线点赞、点踩或收藏时，界面立即更新。SQLite 按账号、文章和操作类型记录最后一次操作，连续切换时合并为最终状态。强制退出后仍能恢复这些操作。恢复联网后，App 在前台分批补传，暂时失败时退避重试。重试添加收藏时，如果服务端已经收藏了该文章，会保留现有的收藏夹。 [文章操作队列](src/learning/article-actions.ts)

原生 SQLite 将内容快照按账号或游客保存。阅读进度、生词本和每日目标由设备上的 `device-reader` 保存，同一次安装内登录前后可以接着使用。

### 自动化验证

扩充后的离线包已通过 iOS 26.4 模拟器 XCTest。在测试 API 从冷启动前就断开的情况下，通过滑动列表实际打开 For You 第 160 篇，再进入对应 RSS 主页，逐篇打开前 5 篇正文。已有用例也覆盖断网时点赞和收藏、重启保留状态，以及联网后补传。自动化用例控制的是测试 API 连接，实体设备上的系统飞行模式可按上文步骤验收。 [XCTest 用例](scripts/ios-tests/OfflineReadingTests.swift) · [本地测试 API](scripts/ios-tests/fixture.mjs)

### 检查点、事件与迁移

进度保存两类信息。**最近读到哪里**由偏移、段落、相对位置和排版键描述，同一排版优先恢复偏移，排版或正文变化时按相对位置估算。**已经读了多少**由最远进度、完成状态和累计时长描述。正文在前台、页面聚焦且可读时计时，到达文末且累计有效阅读至少两秒才算完成。

写入使用文章和阅读会话构成的 `event_id`。相同会话只接收更高的 `revision`，时长只累计此次尚未计入的差额。例如，同一会话的检查点从 8 秒更新到 10 秒，累计增加 2 秒。最近位置取较新的写入，最远进度和完成状态单向推进。学习状态与本地事件在同一事务提交。强杀时恢复到最近一次已提交的检查点。

按照设备当地日期累计今日进度。每天读完 5 篇，或累计估算已读 2,000 词，即达成阅读目标。已读词数根据正文词数和阅读位置估算，同一文章当天只增加此前未计入的阅读范围。达标反馈每天触发一次。

| 表 | 用途与索引 |
| --- | --- |
| `learning_users`、`learning_sessions`、`learning_articles` | 本地所有者、预留会话结构、学习记录的文章外键。文章表的组合索引为分类、级别及排序预留查询能力。 |
| `learning_progress` | 以 `(user_id, article_id)` 唯一记录一篇文章的进度。最近阅读索引按所有者和更新时间排序。 |
| `learning_words`、`reading_vocabulary_sentences` | 兼容旧版词条并保存当前的句子词本。句子记录包含原文版本、字符锚点、词义与原句偏移。最近收藏索引按所有者和收藏时间排序。 |
| `learning_events` | 以 `event_id` 去重，保存检查点和词本操作。本地事件表保留待上报索引，当前主要用于一致写入和本地查验。 |
| `reading_feed_cache`、`reading_post_cache` | 以访客和请求对象为联合主键存放列表和详情快照。详情的空快照可记录已失效状态。 |
| `reading_offline_resource`、`reading_article_action` | Schema v6 新增的离线资源快照和账号级文章操作队列，更新保留已有学习数据。 |
| `reading_checkins`、`reading_daily_articles` | 按当地日期记录达标状态，按日期和文章累计已读词数及完成篇数。 |

完整建表 SQL、约束和索引见 [schema.ts](src/learning/schema.ts)。使用 `PRAGMA user_version` 跟踪版本，初始化启用外键和 WAL，逐步在事务中执行迁移。Build 54 的 v1–v5 依次建立基础表、内容缓存、打卡、句子词本和每日目标。旧词条会尽量从已有正文找回原句再迁移。 [初始化与迁移](src/learning/reading-database.ts)


<details>
<summary>查看 Build 54 的 SQLite 建表 SQL（v1–v5）</summary>

下列 DDL 按迁移顺序排列。App 还会在迁移中初始化设备所有者、导入种子数据和回填旧词条。

```sql
-- v1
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

-- v2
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

-- v3
CREATE TABLE reading_checkins (
  day TEXT PRIMARY KEY NOT NULL
);

-- v4
CREATE TABLE reading_vocabulary_sentences (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES learning_users(id) ON DELETE CASCADE,
  article_id TEXT NOT NULL REFERENCES learning_articles(id),
  edition TEXT NOT NULL CHECK (edition IN ('original', 'translated')),
  sentence TEXT NOT NULL,
  character INTEGER NOT NULL,
  offset_y REAL,
  terms TEXT NOT NULL,
  collected_at INTEGER NOT NULL
);
CREATE INDEX reading_vocabulary_sentences_recent ON reading_vocabulary_sentences (user_id, collected_at DESC);

-- v5
ALTER TABLE reading_checkins ADD COLUMN goal_achieved INTEGER NOT NULL DEFAULT 0 CHECK (goal_achieved IN (0, 1));
CREATE TABLE reading_daily_articles (
  day TEXT NOT NULL,
  article_id TEXT NOT NULL REFERENCES learning_articles(id),
  words INTEGER NOT NULL DEFAULT 0 CHECK (words >= 0),
  furthest_word INTEGER NOT NULL DEFAULT 0 CHECK (furthest_word >= 0),
  finished INTEGER NOT NULL DEFAULT 0 CHECK (finished IN (0, 1)),
  PRIMARY KEY (day, article_id)
);
```

</details>

### 学习数据同步边界

阅读进度、句子生词本和每日目标保留在当前设备。若后续提供多设备恢复，可以为最近位置使用服务端版本，为收藏和删除使用稳定操作 ID 和删除标记，并按会话幂等累计时长。

账号下的文章点赞、点踩和收藏走本机待发队列，队列恢复与补传规则见 [离线操作与重连](#离线操作与重连)。

## 动效清单与掉帧验收

| 页面与动效 | 实现方案 | 关键参数 | 掉帧采样窗口 |
| --- | --- | --- | --- |
| 首页文章卡片 → 详情，右滑返回 | UIKit 整卡 Zoom。原生导航处理手势进度、取消和回弹。 | iOS 18 起启用。拖动段随手指推进，松手后由系统收尾。开启「减少动态效果」时走常规导航。 | 分别录制点卡片到详情稳定、拖到一半取消到回弹结束、完整返回直到列表开始第一次滚动。分别检查这三个窗口内的迟到帧和掉帧。 |
| 首页列表首屏逐卡渐入 | React Native Animated 在同一时间线上驱动透明度与位移。 | 前 6 张卡片各占 80 ms，初始位移约 12 pt。只在首屏入场播放。 | 固定使用同一批本地文章，从第一张卡片开始出现录到最后一张停稳，检查每张卡片开始出现和列表初次绘制时的帧。 |
| 首页频道切换与指示线 | 原生横向分页，指示线按滚动偏移插值。 | 每页宽度等于列表视口，快速减速吸附。指示线和页面使用同一横向偏移。 | 分别录完整切换和拖到一半退回。采样从开始横拖到页面停稳，检查列表与指示线同时变化、惯性吸附时的帧。 |
| 详情页切换上下篇 | 原生导航栈淡入淡出。首次打开详情走卡片转场与加载态衔接。 | 上下篇淡入淡出约 120 ms。 | 用两篇已有本地正文的文章反复切换。从旧页面开始淡出录到新正文稳定，分别检查导航过渡与新正文首次排版的帧。 |
| 详情页右上角进度环 | React Native Animated 对当前填充比例做补间。 | 220 ms 缓出。开启「减少动态效果」时直接更新比例。 | 在同一篇长文内滚动，触发一次目标进度更新。从圆环开始变化录到停稳，检查滚动与 SQLite 检查点写入重叠时的帧。 |
| 详情页每日目标庆祝 | WebView 播放随包 Lottie SVG。开启「减少动态效果」时显示静态提示。 | 播放速度 1.2 倍，播放一次。 | 用接近达标的测试数据触发。从达标到最后一帧录完整过程，检查首次创建 WebView、烟花播放时的帧，以及点亮提示的响应时间。 |
| 列表加载骨架屏 | React Native Animated 循环改变占位内容透明度。 | 透明度在 0.76 与 1 之间往返，单程 750 ms。 | 用可重复的慢网条件让骨架屏播放两个完整周期，再等列表替换占位。分别检查循环播放与真实卡片首次绘制时的帧。 |
| 列表卡片点赞反馈 | React Native Animated 先放大图标，再回到原尺寸。 | 总时长 200 ms，缩放比例为 0.3 → 1.2 → 1。 | 保持同一页面和登录状态。逐次采样从点按到图标恢复尺寸，另测连续点按时有无迟到帧，并用网络记录核对接口等待时间。 |

### 真机怎么测

1. **固定测量条件。** 使用真机上的 Release 或采用 Release 优化配置的性能构建，关闭调试悬浮层。记录机型、系统版本、构建号、刷新率及网络条件。每种操作重复 5 次，冷启动、缓存命中和慢网分开记录。动画采样按上表截取，接口等待和动画播放时间分别统计。
2. **iOS 用 Instruments。** 连接 iPhone，选中芦苇进程，使用 **Animation Hitches** 模板开始采集。完成一个操作后，在 **User Events** 对齐点按或拖动，在 **Hitches** 查看卡顿事件，并用显示时序及 **Frame Lifetimes** 找出晚于目标显示时刻的帧。若有卡顿，再沿 **Commits**、**Renders** 和 **GPU** 定位耗时。保存对应的 `.trace`。 [Apple 动效卡顿分析](https://developer.apple.com/documentation/xcode/improving-app-responsiveness)
3. **Android 用 System Trace。** 在 Android 12 或更新的真机上，打开 Android Studio Profiler，采集 **System Trace** 并选中相同操作窗口。在 **Janky frames** 查看异常帧，也可以将 trace 导入 Perfetto，在应用对应的 **FrameTimeline** 对照预计与实际呈现，记录迟到、丢帧及原因。 [Android Studio 掉帧检测](https://developer.android.com/studio/profile/jank-detection) · [Perfetto FrameTimeline](https://perfetto.dev/docs/data-sources/frametimeline)
4. **用逐帧记录判定。** 固定 60 Hz 的一帧约为 16.7 ms，固定 120 Hz 约为 8.3 ms。设备动态调整刷新率时，以系统 trace 标出的目标呈现时间为准。本次验收目标是每个采样窗口内 **iOS 的 hitch 和逾期呈现帧为 0，Android 的迟到帧和丢弃帧为 0**。逐项记录操作、通过次数、异常帧数、最长延迟和 trace 文件。平均 FPS 和演示录屏可作为辅助资料。

已有记录覆盖手势交接。在早期 iOS 模拟器的逐帧对比中，返回时原卡与相邻卡的短暂位移差从约 23 pt 降到 1–2 pt。iPhone 14 Build 38 上，两轮都在松手约 50 ms 后开始滑动列表，首滑均生效。这组记录衡量位置和手势响应，提交构建的逐帧性能采样待补。 [整卡转场](src/components/ArticleDetailLink.tsx) · [手势交接补丁](scripts/patch-native-zoom.cjs)

## 数据埋点与分析

### 已接入的数据

- **推荐曝光。** 推荐列表使用可见比例 65%、可见时间 900 ms 的列表可见性配置。页面处于前台导航焦点且有 `recommId` 时，按推荐批次去重并调用 `/rec/batch-impression`。请求失败时可释放内存去重标记，供后续曝光重试。 [曝光实现](src/components/Feed.tsx)
- **本地学习事件。** `reading_checkpoint` 保存单篇阅读会话的最后一次检查点，`vocabulary_sentences_saved` 和 `vocabulary_sentences_deleted` 保存词本操作。检查点表项随版本更新，适合核对单会话时长和写入一致性。它和线上曝光走各自的路径。 [本地事件写入](src/learning/reading-database.ts)

### 统一埋点方案

以下是扩展方案。事件名统一用 `snake_case`。事件公共必填字段为 `event_id`、`device_id`、`session_id`、`app_version`、`platform` 和客户端毫秒时间戳 `ts`。登录时补充 `user_id`，游客用匿名设备标识。

| 事件 | 必填业务字段 | 可选业务字段 |
| --- | --- | --- |
| `app_open`、`page_view` | `entry_point` 或 `page_name` | 来源页 |
| `feed_impression`、`category_change` | `feed` 与 `article_id`，或 `from_category` 与 `to_category` | 推荐批次、列表位置 |
| `article_open`、`article_finish` | `article_id`、`reading_session_id` | 入口、推荐批次 |
| `reading_session_end` | `article_id`、`reading_session_id`、`active_ms`、`max_progress` | 正文版本 |
| `word_lookup`、`word_collect` | `article_id`、`reading_session_id` | 词典是否命中、选中类型 |
| `article_share`、`offline_hit` | `article_id` 或 `resource_type` | 分享渠道、缓存来源 |

建议在冷启动或从后台离开满 30 分钟后开始新的 App 会话。文章会话单独使用 `reading_session_id`。有效阅读时间累计前台且正文可见的时段，进入后台和离开页面时暂停，曝光口径沿用推荐流的可见性阈值。漏斗按同一阅读会话的打开和完成关联，每篇文章在同一会话内只计一次。统一分析层可以只记录取词动作和命中结果，原句和释义继续保存在学习库。

计划在本地提交事件后异步批量上报，冷启动与恢复前台时继续消费，失败后按 `next_attempt_at` 退避，服务端以 `event_id` 去重并逐项确认。调试入口可显示待发数量、最近批次、失败原因和下次重试时间。现有 `learning_events` 的检查点行会随会话更新，接入这条上报链路时应给会话结束事件分配稳定 ID，再提交给统一队列。

### 可复现的 SQLite 查询

iOS 模拟器完成一轮阅读后，可打开该测试安装的数据库。设备上已有阅读记录时，请在用于测试的模拟器安装中查验。

```sh
container="$(xcrun simctl get_app_container booted com.reeddaily.reednative data)"
find "$container" -name reed-learning.db
sqlite3 -readonly "/path/to/reed-learning.db"
```

在 SQLite CLI 中，可用 `.schema`、`PRAGMA user_version;` 和 `SELECT name, COUNT(*) FROM learning_events GROUP BY name;` 核查表结构、迁移版本及现有事件量。

**查询 1 · 最近 7 天更新过的阅读会话时长分布**

每条检查点行代表一篇文章的一个阅读会话。时间窗口按最近更新时间筛选，时长为该会话当前累计值，跨日会话归到最后更新时点。

```sql
WITH sessions AS (
  SELECT CAST(json_extract(params, '$.elapsedMs') AS INTEGER) AS duration_ms
  FROM learning_events
  WHERE name = 'reading_checkpoint'
    AND ts >= CAST(strftime('%s', 'now', '-7 days') AS INTEGER) * 1000
), bands AS (
  SELECT CASE
    WHEN duration_ms < 30000 THEN '0–29 秒'
    WHEN duration_ms < 120000 THEN '30–119 秒'
    ELSE '120 秒以上'
  END AS duration_band
  FROM sessions
  WHERE duration_ms > 0
)
SELECT duration_band, COUNT(*) AS session_count
FROM bands
GROUP BY duration_band
ORDER BY MIN(CASE duration_band
  WHEN '0–29 秒' THEN 1
  WHEN '30–119 秒' THEN 2
  ELSE 3 END);
```

**查询 2 · 最近 7 个本地自然日的完成篇数与估算词数**

```sql
SELECT day, SUM(finished) AS finished_articles, SUM(words) AS estimated_words
FROM reading_daily_articles
WHERE day BETWEEN date('now', 'localtime', '-6 days') AND date('now', 'localtime')
GROUP BY day
ORDER BY day;
```

示例数据包含三次阅读会话，分别持续 12 秒、65 秒和 170 秒。同一天读完两篇，分别计入 1,000 和 1,100 词。

| 查询 | 示例结果 |
| --- | --- |
| 会话时长分布 | `0–29 秒：1`，`30–119 秒：1`，`120 秒以上：1` |
| 每日阅读汇总 | `2026-12-04：2 篇，2,100 词` |

## 工程交付和发布

本地检查：

```sh
npm run lint
npm run typecheck
```

[GitHub Actions](.github/workflows/ci.yml) 在分支推送时使用 Node.js 22 执行 `npm ci` 和 Lint。类型检查可本地运行。可从 `7cd0e39` 查看每日阅读目标与句子生词本，从 `6a3507f` 查看 Zoom 交接与首屏手势的改进。

真机调试使用本地签名构建。准备商店发布时，先绑定 Expo 项目并配置 `eas.json`，设置测试和生产构建 profile。iOS 配置 Apple 开发团队签名后，用 EAS Build 生成签名包，再通过 EAS Submit 传到 App Store Connect，先走 TestFlight 验证。Android 配置签名和 Google Play 项目，用生产 AAB 走内部测试轨道，再进入商店审核和发布。最终提审还需要商店资料、截图和隐私信息。仓库当前以源码、本地运行和测试为交付范围。 [Expo 构建](https://docs.expo.dev/build/setup/) · [Expo 提交商店](https://docs.expo.dev/deploy/submit-to-app-stores/)

## 已知限制与下一步

### iOS 原生能力与 Android 实现

跨端共用文章、进度和生词本的数据逻辑。材质、导航和文本选择在两端有各自的实现路径。目前 iOS 原生路径的真机验证更充分，Android 的取词、路由返回和无障碍操作还需要补齐真机回归。

| 能力 | iOS 实现 | Android 当前实现与待验证项 |
| --- | --- | --- |
| Liquid Glass、滚动边缘效果和底栏 | 支持的系统使用 Liquid Glass、原生滚动边缘效果和原生底栏。 | 使用 React Native 的普通控件和底栏。重点检查系统导航栏安全区、深色模式还有及大字体下的点击区域。 |
| 列表到详情的整卡转场 | UIKit Zoom 支持跟手返回和中途取消。 | 使用导航栈默认转场。需要验证系统返回手势、列表位置恢复，以及返回后能否立即继续滚动。 |
| 正文排印、选词和收藏 | 纯文本可走 Swift 的 `UITextView`，富文本走 WebView。支持原生选词菜单。 | 正文和选区由 WebView 处理，App 提供添加到生词本的入口。需要验证不同 Android System WebView 版本下的选区、原句定位，以及从生词本跳回原文。 |
| 句子翻译 | 系统翻译能力可用时，调用 Swift 原生模块补充释义。 | 共用内置英汉词表和原句保存逻辑，缺少对应的系统句子翻译实现。 |
| 系统菜单和评论输入 | 使用原生菜单和随系统键盘移动的输入区域。 | 使用 React Native 菜单和键盘监听。需要验证键盘展开、收起和切换输入法时评论框的位置。 |
| 原文网页翻译 | 原生 WebView 模块处理翻译显示及恢复原文。 | 取得译文后通过 WebView 按段落替换显示。需验证动态页面的段落对齐及恢复原文。 |

Android 的优先目标是把**打开文章、选词保存、恢复位置、返回列表**这一整条路径测通，同时让导航和控件遵循 Android 的系统习惯。 [玻璃控件](src/components/GlassControl.tsx) · [底栏](src/components/ReedTabBar.tsx) · [文章转场](src/components/ArticleDetailLink.tsx) · [正文渲染](src/components/ArticleReaderBody.tsx) · [原文网页翻译](src/lib/useBrowserTranslation.ts)

### 离线缓存的存储预算与清理

随包的离线图片、正文和索引在仓库里合计约 57 MiB。安装后，联网预取还会下载图片，并把正文和作者页快照写入 SQLite。下载图片目前有 100 MiB 的预算，达到预算后会拒绝新的图片写入。正文和作者页快照也会占用空间。下一步先在设备上分别测量全新安装和多轮预取后的占用，确定图文缓存的总预算。 [图片缓存预算](src/learning/offline-media.native.ts) · [正文和作者页缓存](src/learning/reading-database.ts)

接近预算时，可以优先清理最久未读的预取内容，再接收新的文章。设置页也可以显示额外下载占用的空间，提供「清理离线缓存」。清理范围限于下载的图片和内容快照，保留随包文章、阅读记录、生词本和待同步操作。验收时覆盖达到预算后继续预取、清理后飞行模式仍可打开内置文章，以及重新联网后能下载被清掉的内容。

### 测试与持续集成

现有 iOS XCTest 覆盖离线冷启动、断网续页和重连补传等场景，GitHub Actions 目前运行 Lint。下一步把 TypeScript 检查加入 CI，再补能稳定复现的数据库迁移、进程退出后恢复、操作重复提交等回归。Android 优先补文章与生词本的端到端测试，并用真机复验系统返回手势和 WebView 选区。这样后续升级 SDK 或改动数据层时，可以更快定位问题出在哪个平台、哪条路径。 [iOS 离线测试](scripts/ios-tests/OfflineReadingTests.swift) · [CI 配置](.github/workflows/ci.yml)
