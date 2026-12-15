# 项目进度与功能状态

> 本文档记录骑行数据分析网站（cycling-analyzer）的功能实现状态、架构边界与接口约定，
> 供后续开发（含 AI agent）继续工作参考。**最后更新：2026-12-14（版本 2.94.0）**——版本功能摘要看 `src/features/changelog/changelogData.ts`（版本倒序，面向用户的权威摘要）；历史实现细节看 `docs/archive/`；整体架构与分层/数据流图看 `docs/架构总览.md`。
>
> **维护规则**：每完成一个功能/阶段必须同步更新本文档（状态与文件清单），
> 再提交代码；进行中的任务标注"🔄 运行中"并注明负责 agent。
> **每个任务开始前先登记到 §0 进行中任务清单，完成后移出**（防中断丢失进度）。
>
> 产品规格原文：`docs/个人骑行数据分析网站——Agent 开发规格说明.md`（规格 §N 引用即该文档章节）。

---

## 0. 进行中任务清单（中断恢复必读）

> 用途：任务中途因上下文满 / 费用不足 / 手动停止而中断时，agent 先读本节定位进度，
> 避免重复工作或遗漏。**每开始一个新任务在此登记；每完成一步更新状态；全部完成并提交后移出**。
> **只登记未完成/搁置事项**——已完成条目随归档流程迁入 `docs/archive/`，不在本表堆积。

| 状态 | 任务 | 进度 | 下一步 |
|---|---|---|---|
| 🔄 运行中 | **热门路线几何修复（2026-12-15，负责 agent：本会话，临时目录 `.tmp/routes-fix/`）** | 逐条体检（`.tmp/routes-audit/`）发现 258 条中 107 条重修 / 122 条复核 / 29 条保留；本轮用缓存 OSM 路网 + Photon 锚点重定位修复 19 条（14 条去掉造成折返的途经点、环崂经典线重定位锚点、北京妙峰山/解字石/四海/高崖口修正终点），更新 `nationalTracks.ts` / `beijingTracks.ts` / `beijing.ts` 文案；`curate-route.mjs` 去掉自动 core 降级并收紧比例校验（`--allow-ratio` 可显式放行）；重新体检为重修 88 / 复核 127 / 保留 43。**剩余 88 条重修已在页面隐藏**：`src/features/curatedRoutes/hiddenRoutes.ts` 的 `HIDDEN_CURATED_ROUTE_IDS`，`index.ts` 过滤展示但仍保留数据；修复记录 `.tmp/routes-fix/repair-report.md` | 按热度逐批修复隐藏路线（热门优先），修好一条从 `HIDDEN_CURATED_ROUTE_IDS` 移除一条；复核项待确认是否显式标 core |
| ✅ 已完成 | **详情页区间选择（2026-12-14）** | `selectionStats.ts` 纯函数（密集记录闭区间；累计距离优先、缺失回退 haversine；运动时长复用 `movingDurationOf`；爬升复用新提取的 `src/fit/calculator/elevationProfile.ts`，与活动总爬升同算法）；`SelectionSummary.tsx` + CSS；`MultiMetricChart` 区间模式（隐藏 Brush、ReferenceArea 拖选、≥2 数据点且 ≥5s 生效）；`ActivityMap` 琥珀色高亮 + 独立 fitBounds；`ActivityDetailPage` 用完整 `records` 计算并在活动/源切换时清空。新增/更新单测覆盖边界与缺失口径，`npm run check -- --full` 全绿 | 版本 2.94.0 |
| ✅ 已完成 | **TRIMP 心率负荷兜底（2026-12-14）** | 新增 `trainingLoad.ts`：功率 TSS 优先，心率 Banister TRIMP 兜底并缩放到「1h@90% maxHR = 100」，复用 `intensity.ts`；`buildDailyTss` 委托保持功率口径；`TrainingStatusSection` 状态机 `noFtp → noProfile`、显示负荷来源计数与未计入次数、更新指标说明；`TrainingPlanPage` CTL 功率或心率任一口径可用即自动读取；`ProfileSetupHint` 新增 `restingHeartRate`/`trainingLoad`。新增/更新单测，`npm run check -- --full` 全绿 | 版本 2.94.0 |
| ✅ 已完成 | **探索瓦片 + 最大连通块/最大正方形（2026-12-14）** | 新增 `explorerTiles.ts`（zoom-14 Web Mercator、跨缺口直线补格、最大 4 连通块、最大正方形 DP、确定性输出）；热力图摘要追加瓦片/连通块/正方形，新增「显示探索格」按钮与 Canvas/SVG 降级图层（>5000 瓦片只画最大连通块/正方形外包轮廓）。新增/更新单测，`npm run check -- --full` 全绿 | 版本 2.94.0 |
| ✅ 已完成 | **「本次更新」引导（2026-12-14，版本 2.94.0）** | 新增 `src/features/changelog/updateGuideState.ts`（localStorage 已读版本、当前条目缺失时回退最新）、`UpdateGuide.tsx` + CSS（版本/日期/更新项/完整日志入口，Esc/遮罩关闭，主按钮聚焦）；`AppLayout` 在版本未确认时自动弹出，侧边栏版本号改为手动打开并显示未读点；`tests/setup.ts` 默认标记已读避免布局测试弹窗。新增状态/组件/布局测试（自动弹出、已读不再弹、手动打开、存储降级），`npm run check -- --full` 全绿 | 版本 2.94.0 |
| 🔄 运行中 | **热门路线二期（全国 + 北京扩充）**（负责 agent：WorkBuddy 本会话，临时目录 `.tmp/curated-v2/`） | **里程碑 1（2.70.0）与里程碑 2（2.71.0）均已完成提交**：北京 22 条 + 全国 6 条（西安秦岭分水岭/杭州龙井北坡/台州括苍山/深圳梧桐山/成都龙泉山 A 面/昆明西山猫猫箐）全部接入；地区 chips 7 个、卡片网格 + 详情侧栏 + 来源等级/免责声明齐全；几何全由 `scripts/generate-curated-routes.mjs` 从 OSM 产出（含 trunk 放行与隧道白名单），缓存 `.tmp/curated-v2/tmp-overpass/`；数据清单 `docs/热门路线二期规划-数据核实清单.md` | **里程碑 3（全国铺开）进行中**：新增 `scripts/curate-batch.mjs` 批量驱动（需求单数组 + `--only/--from/--dry/--delay`，失败不中断并汇总）；`curate-route.mjs` 累计修 7 处缺陷（Overpass 缺 UA 导致三镜像全 406/429；选路失败未建目录就写报告 ENOENT；新地区 REGION_BBOX 插到闭合括号之后；types.ts 联合类型插入缺换行；Photon 查询拼入 `@提示词` 反而查不到；**id 重复加地区前缀**生成 `nj-nj-laoshan`；**tracks 点号访问连字符 key** 生成非法 JS）；`generate-curated-routes.mjs` 的 Dijkstra 从朴素 O(V²) 换二叉堆（30km+ 路线从卡死 11 分钟降到 19 秒）。已接入 16 地区 238 条：上海 14/成都 17/重庆 11/广州 17/杭州 17/昆明 16/深圳 19/武汉 18/厦门 15/西安 17/台州 12/南京 11/大理 15/海南 17/青岛 11/青海湖 11（含原始 6 条）；其中第四批 88 条走离线入库：复用早期 dry-run 缓存的 geometry.json + 待入库条目片段直接落库，绕开 Overpass 长时间限流。爬升无权威口径时走 SRTM 90m 估算（梧桐山实测 521m vs 野途权威 533m，误差 2.3%），来源行注明「爬升为高程估算口径」。几何与申报里程比 >1.6 或 <0.3 的条目一律不入库（本轮剔除 12 条）。第二轮（9-13）再补 18 条：青岛 +8、青海湖 +2、西安 +3、南京 +3、大理 +1、海南 +1；采集端新写 135 条需求单（16 地区）待跑，队列 193 条。新增「锚点吸附半径阶梯」（标准 1200m 全失败后逐级放宽到 2.5/5km）与 bbox 外扩阶梯补 0.18°，长路线与偏远景区命中率明显提升。剔除 5 条失真几何（qd-xizhushui 比值 3.50、qd-jinshatan-yumingzui 0.05、nj-niushou 1.69、qd-yangkou-yakou 1.67、nj-xuanwu-lake 1.63）。待办：各地区补到 20 条 |
| 🔄 运行中 | **代码审计遗留项（按 docs/代码审计报告-2026-09-01.md 路线图）** | 审计主体批次已完成；**首屏体积项已在 2.93.3 真正落地**（此前只做 preload 过滤 + 视口懒挂载，Dashboard 仍静态引入 Recharts）；SimilarRides 全量轨迹驻留问题已在 2.51.11 改为摘要首尾坐标优先，旧活动按需回退；跨时区日期筛选回归测试已在 2.51.12 固定东八区边界；Strava 历史 Token 已在 2.51.13 进入赛段页面时清理；流式导出已在 2.51.14 恢复 2 空格 JSON 层级；批量重命名、删除和纠偏已在 2.51.15 统一本地日期；**审计 P2「ROUTES[下标] 引用 + 双份清单」已在 2.89.2 修复**（`ROUTES` 改具名常量对象、导航清单拆到 `src/layouts/navItems.ts` 复用同一常量，并加 `tests/app/router.test.ts` 防回归；此前「路线图」会打开训练计划页）。剩余修复：工程清理；Vite PWA 插件内部仍有 `inlineDynamicImports` 弃用提示，待插件版本支持后再迁移 | 继续按子项单独提交 |
| ✅ 已完成 | **性能优化：首屏 / PWA / 路线图 / 详情页（2026-12-14，版本 2.93.3）** | **首屏**：Dashboard 的 `TrendChart` / `TrainingStatusSection` 改 `lazy` + `Suspense`（`DeferredMount` 只延迟渲染、不延迟下载），`vite.config.ts` 增加 React 独立分组（必须在 recharts 前，否则 React 被吸进图表 chunk）；首屏 gzip 288.4KB→166.2KB（-42%），Recharts 120KB gzip 改为进入视口才加载。**PWA**：`globIgnores` 排除 `tutorial/**` 与 `recharts-*.js`，交给 `src/sw.ts` 已有 SWR；首访预缓存 4.17MB→1.82MB（-56%）。**路线图**：258 条路线几何改 Google Polyline（precision 1e5），`nationalTracks.ts` 888.9KB→145.1KB、`beijingTracks.ts` 52.5KB→8.9KB；`RoutesMapPage` chunk 1,149KB→343KB（gzip 354→167KB）；`scripts/generate-curated-routes.mjs` 的 `renderTracksFile` / `readExistingOutput` 兼容新旧格式，`curate-route.mjs` 复用同一模板。**详情页**：摘要到达后先渲染标题与核心指标，逐点记录后台读取；地图以下分段/赛段/相似/对比/训练区间改 `DeferredMount`；分享/建段/视频导出/轨迹纠偏弹窗改 `lazy`，详情页 chunk 170.6KB→117.4KB（gzip 53.9→37.4KB）。**图片**：反馈二维码 381.5KB→55.1KB（390px 调色板 PNG，OpenCV 验证可解码）。**验证**：polyline 标准样例/往返 5 例 + 全量 `npm run check -- --full` 通过 + e2e 2/2 + 快照体积门禁通过 | 详情页 15.4MB 全量读取的进一步削减需 `previewTrack` 新表/数据流改造，未在本批做 |
| ✅ 已完成 | **依赖安全升级（2026-12-14，版本 2.93.4）** | `npm audit` 25 项（1 critical / 7 high / 16 moderate / 1 low）→ **0**；Dependabot 33 条 open alert 对应依赖已修复：`react-router-dom` 7.18.2→7.18.7、`vite` 8.2.2→8.2.4、`vitest` 4.1.11→4.1.12、`eslint` 10.9.1→10.17.0、`typescript-eslint` 8.67.0→8.75.0、`jsdom` 30.0.1→30.1.3；`package.json` 新增 `overrides` 强制修复 workbox 链路的 `glob` 14.0.6 / `minimatch` 11.0.13 / `brace-expansion` 2.1.7 / `fast-uri` 3.1.9 / `cross-spawn` 7.1.1 / `serialize-javascript` 7.1.3 等。验证：`npm ci --dry-run` 通过、`npm run check -- --full`、e2e 2/2、`vite build`、快照体积门禁全绿 | 升级 `vite-plugin-pwa` / `workbox-build` 时重新评估并清理 `glob` override |
| 📌 待办 | 手动下载文件「机场东路有氧_平均心率138.fit」在 activities.csv 中无对应行 | 该活动无描述/估算功率（CSV 无匹配） | 用户可选：CSV 补行或改文件名，或保持现状 |
| ⏸️ 已搁置 | **小程序原生重构**（零域名方案；代码保留在 `feature/miniprogram` 分支，main 不含小程序代码） | 2026-08-26 决策搁置：Phase 0~3 已完成但体验与网站差距大（Canvas 手绘图表 vs Recharts、地图组件封闭、wx.chooseMessageFile 批量导入残废、发布需审核），微信限制与产品核心能力根本冲突。移动端入口改走 Web PWA 安装引导（2.27.0）。分支未删除，如重启可从 Phase 4 地图继续 | 无（不再推进） |
| ⏸️ 已暂缓 | **功能队列剩余项**（用户 2026-08-26 确认价值不高，暂不推进） | 目标设定与进度 / 比赛预测 / 路线规划器（画路线导出 GPX）/ 骑行记录 CSV 批量导出 | 后续有需求再启动 |
| ✅ 已完成 | **数据层重构**（文档 `docs/数据层重构方案.md`） | **P0 止血 5 项（2.90.1 / 2.90.2）**；**P1 五项全部完成**：P1-1 查询规划器 + v8 `localDate` 索引 + 列表索引游标分页（2.91.0）；P1-4 错误边界下沉（2.91.1）；P1-5 SW 缓存条目上限 + 激活清理（2.91.2）；P1-2 v9 `activity_chunks` 分片 + 按片范围读取 + 后台分片迁移（2.92.0）；P1-3 分批流式迭代（2.93.0）；**P2 构建与交付**：快照跳过坏文件并告警 + 体积门禁 + e2e/audit 进 CI + 部署回滚入口（2.93.0） | **实测收益**（`npm run bench:data-layer`）：详情页读 100 点 15.4MB→315KB（50x）；导出分批放大 11.00x→1.00x；批量扫描峰值 154MB→4.9MB（31x）。**P2 实测后否掉两项**：增量构建（全量仅 7.0s，缓存 157MB 更慢）、产物 gzip/按年分片（Pages 已做传输压缩、按活动粒度已最优）——理由见方案 §5.1。**遗留**：`SegmentRecommendations` 网格聚类需全量输入未改流式；P2-5 匿名上报未做（涉隐私需单独评审）；P0-2 降级恢复探测、P0-4 批量导入事务优化未做。**明确不做**：上服务器 / ORM / 虚拟滚动 / 列式存储 / 账号同步 / keyset 分页 |

---

## 1. 已完成内容归档

已完成功能的详细清单分两卷：

- **`docs/archive/PROGRESS-archive-2026-08.md`**：至 2026-08-24（版本更新日志页上线为止）——阶段总览、按规格章节的已完成功能清单、P1/P2 阶段明细、作者数据快照、规格外延伸工作项（GPX 导出/赛段/热力图/年度回顾/性能优化等）。
- **`docs/archive/PROGRESS-archive-2026-09.md`**：2026-08-24 → 2026-09-08（2.13.0 → 2.38.0）——UI 体验改造系列、PWA 安装引导/更新提示条、在线回放、佳明 GDPR 导入、导入三步向导、行者/Strava 口径对齐等全部已完成条目。

需要查历史实现细节时再读归档文件；日常开发只需关注本文档的 §0 进行中任务、§5 架构约定和 §6 UI 任务队列。**版本功能摘要看 `src/features/changelog/changelogData.ts`（changelogPage 测试断言其与 `__APP_VERSION__` 同步）**。

---
## 5. 架构与接口约定（agent 工作须知）

### 模块边界（规格 §42，硬约束）

```
FIT Decoder → Normalizer → Calculator → Storage Repository → UI
```

- React 组件**禁止**直接调用 `@garmin/fitsdk`
- UI 只依赖 `src/types/activity.ts` 领域模型与 storage repository 接口
- 新增功能先定位到对应层，跨层直接调用视为违规
- **双数据源**：组件不直接 new 仓库，统一经 `useActivityRepository()` 按当前数据源（`dataSourceStore`）取本地 Dexie 仓库或作者快照仓库；作者源只读，写操作 UI 必须按源隐藏（规格外设计文档 §6.3）
- **作者数据可见性（v2.48.0）**：作者数据定位为「空状态示例」。`dataSourceStore.authorVisibility: 'auto'|'show'|'hide'`（persist），auto = 本地有活动即隐藏（运行时 `hasLocalData` 判定，清空本地后自动回来）；`selectEffectiveSource` 在作者源被隐藏时无缝回退 local；切换器在作者档不可用时整体不渲染（`DataSourceSwitcher`）。配套：`AuthorHiddenNotice` 一次性提示（`authorHiddenNoticePending` persist，「去设置」跳 `/settings#author-data` 高亮）；深链兜底 `peekAuthorData`（运行时，仅详情页会话有效，显式切源即清除，设置值不动）；`initDataSource` 启动探测本地活动数（countActivities），导入成功/清空后同步 `setHasLocalData`
- **运动时间口径（v2.52.1 起，单一来源）**：`src/features/activity/movingTime.ts` 是「相邻点是否处于运动中」的唯一判定处——正常间隔（≤30s）按位移速度 >0.5m/s、短缺口（30~60s）按两端位移 ≥8m、长缺口（>60s）整段剔除。两个消费方共用，禁止各自复制阈值：
  - `fit/calculator` 的 `estimateMovingDuration` → GPX 等无 session 数据的「计时时长」（即均速分母）；
  - `map/replayCore` 的 `buildMovingTimeline` → 在线回放与回放视频导出的时间轴（暂停段压缩为 0 长度，只重映射 timestamp、几何点不丢）。
  由此回放总时长等于记录的移动时长（GPX 等无 session 数据即活动计时时长）——**但判定源必须是密集逐点记录**：详情页展示点经 Douglas-Peucker 抽稀，采样间隔可达分钟级（实测 2102 条记录抽成 54 点、相邻间隔中位 29s 最大 155s），直接拿它判定会把正常骑行段误判成暂停（>60s 规则），实测一份 35 分钟骑行被折掉 1047s、光标横跨 1010m 瞬移。因此 `TrackReplay` 的 `motionSource` / `ActivityMap` 的 `replayMotionSource` 必须传未抽稀的 `cleanedRecords.cleaned`
- **错误日志（v2.90.0 起）**：`src/features/logging/errorLog.ts` 是运行时错误留档的唯一入口，
  落 IndexedDB `error_logs` 表（DB v7）。`installErrorLogging()` 在 `main.tsx` 装一次，采集
  `console.error` / `window error` / `unhandledrejection`；`ErrorBoundary` 与业务代码主动调
  `logError(level, source, error, context)`。三条自保约束：**写库失败静默**（不得再 console.error，
  否则与采集递归）、连续重复 2 秒去重（瓦片失败会刷屏）、总量 500 条上限淘汰最旧。
  面板 `ErrorLogPanel` 挂在设置页「错误日志」区块（可展开堆栈/上下文、导出 JSON、清空）。
  日志**不属于用户数据**：导出备份不含它，`clearAllData()` 也不清它（清空后仍需能查出错记录）
：`src/app/router.tsx` 的 `ROUTES` 是**具名对象**（`ROUTES.routesMap` 等），不是数组；`App.tsx` 注册路由与 `src/layouts/navItems.ts` 的导航清单都引用同一常量。禁止再写 `ROUTES[9]` 这类下标引用，也禁止在别处硬编码路径字符串另起一份清单——2026-09-16 前正是下标引用导致插入新路由后整体错位（「路线图」打开训练计划页、「训练计划」打开表现趋势页、「表现趋势」打开更新日志，赛段详情页 `/segments/:id` 还被挂成了路线图页）。新增页面：先在 `ROUTES` 加具名字段 → `App.tsx` 注册 → 需要入口时加进 `NAV_ITEMS`，并跑 `tests/app/router.test.ts`
- **回放覆盖层禁止用内联 props（v2.52.3 起，硬约束）**：React 组件**不得**直接命令式操作 Leaflet 图层后，又给该图层传内联的 `positions={[]}` / `center={[...]}` / `pathOptions={{...}}`——react-leaflet 对 `positions`/`center` 做 `!==` 身份比较，新对象会触发 `setLatLngs([])` / `setLatLng(起点)`，把帧广播写入的状态**打回初始态**（播放中 10Hz 快照重渲染 + 拖动进度暂停态都会命中，实测拖动后圆点弹回起点、橙线消失）。覆盖层的这些 props 一律用模块级常量或 `useMemo` 稳定引用，几何状态只经帧广播命令式更新
- **回放时间轴的两条不变量（v2.52.6 起）**：`buildMovingTimeline` 的单段时钟增量 = `clamp(位移 / MAX_CURSOR_SPEED_MPS, 运动时长, 该段真实间隔)`，因此恒有 **运动时长 ≤ 回放总时长 ≤ 活动总耗时**。下限折叠暂停；上限保证光标不瞬移——设备停记/丢 GPS 期间真骑出去的距离会落在「被判为暂停的记录缺口」里（实测单段最大 3153m），补时后光标平滑滑过，且 GPS 抖出的假位移因真实间隔极短而不会被补时。全量 165 份真实轨迹回归：异常段（等效光标速度 >30m/s 或时钟增量为 0）旧 8640 → 新 0；最大单段跳 3153m → 38.9m（唯一残留为 1 秒内 38.9m 的 GPS 飞点，真实间隔已用满无从补时）
- **底图与定位合规（v2.53.0 起，硬约束）**：合规白名单＝**腾讯 / 高德 / 百度 / 天地图**；OSM、OpenTopoMap、Google、Bing 海外版、Mapbox 等一律不作为面向用户的主底图。现状：默认源与全部地图模式都用高德（GCJ-02），OSM 仅作「高德连续 3 次瓦片失败」时的可用性兜底（**用户 2026-09-10 决定保留**，面向国内发布时需重新评估）。地图模式 `MAP_MODES`（`src/map/tileSources.ts`）三档，全部同坐标系，**切换模式不触发轨迹重新投影**：
  - 「正常」＝`webrd0{1-4}` + `style=8`（不透明矢量底图 + 路网 + 注记，与默认瓦片源同址）；
  - 「卫星」＝`webst0{1-4}` + `style=6`（JPEG 影像，无注记）；
  - 「卫星+路网」＝影像底图 + `webst0{1-4}` + `style=8`（**透明**注记叠加层，实测 80% 像素 alpha=0；注意同名 `style=8` 在 webst 域才是透明注记层，在 webrd 域是不透明矢量底图）。
  **已移除 OpenTopoMap 地形层**：境外 OSM 系服务国内基本加载不出（表现为「点了没反应」），且其为 WGS-84 而底图/轨迹为 GCJ-02，即便加载成功也会整体错位数百米。瓦片降级到 OSM 后模式按钮置灰（`mapModeEnabled`），避免再次出现「点了没反应」。**底图模式不持久化（2.63.0 起）**：默认恒为「正常」，切换只在当前页面生效，刷新/换页回到正常（用户指定：卫星影像上轨迹常看不清，不该被记住后带到每个地图页）；旧键 `cycling-map-mode` 由 `clearLegacyMapModeMemory()` 在启动时清理。`FallbackTileLayer` 的 `mapMode` 为可选参数，未开放切换的用图组件（CompareSection / SegmentMiniMap）保持缺省「正常」
- **回放控制栏布局约定（v2.53.0 起）**：控制栏**通栏贴地图底部**（`bottom/left/right: 0`，只有上圆角）。它压在右下角 `.leaflet-bottom.leaflet-right`（缩放 + 版权署名）之上，因此 `TrackReplay` 用 ResizeObserver **实测自身高度**写入地图容器的 `--replay-bar-height`，`ActivityMap.css` 据此给该角加 `margin-bottom` 把控件抬上去——窄屏按钮换行导致控制栏变高也不会被挡；署名只上移不隐藏（底图版权必须可见）。播放中整条控制栏淡出到 `opacity: 0.2`（`.track-replay--playing`），`:hover` / `:focus-within` 恢复——触摸设备无 hover，但透明度不挡点击，点按带来的 focus 同样能恢复。以后改控制栏尺寸/位置时注意别再压住这两个控件

- **主内容区纵向 flex 与地图页自适应（v2.64.0 起）**：`AppLayout.css` 的 `.app-layout__content` 为纵向 flex（子项统一 `flex-shrink: 0` 防长页被 flex 压扁）；热力图页与路线图页根节点 `flex: 1`（**basis 必须为 0 不能 auto**——basis auto 时 Leaflet 内部超大 scrollHeight 会沿自动高度链向上传导，把地图撑出数千 px 异常高度，实测 1962px）。地图高度一律走「包裹层纵向 flex + 地图 `flex: 1`」，不要用 `height: 100%`（百分比在自动高度链上循环解析同样失控）。路线图列表靠 `align-items: stretch` 与右列（地图 + 信息区）同高、独立滚动；移动端（≤768px）两页退出撑满模式回退自然文档流。侧边栏「更多」= 原设置页：`changelog`/`acknowledgments` 是合法区块锚点（`/settings#changelog`、`/settings#acknowledgments`），`/changelog`、`/acknowledgments` 路由保留兼容旧链接，时间线与名单本体抽为 `ChangelogTimeline`/`AcknowledgmentList`（各自页面文件内导出）供设置页区块复用
- **真实界面分享卡（v2 起，硬约束）**：分享弹窗有两条出图链路，**都不要删**——
  1. **真实界面**（`ShareStageShell` + `ShareStageCard` / `ShareStageXhsPage` + `shareStageCapture`）：朋友圈 1 张、小红书 4 页（封面/路线/洞察/图表），页面通过 `SHARE_STAGE_PAGES` 单一来源登记。舞台根节点恒 **1080×1440 布局尺寸**，预览缩放只能挂在弹窗插槽的 `transform` 上，**绝不能缩舞台自身或外层容器的布局尺寸**（Leaflet 的 `getSize()` 读 `clientWidth`，布局被缩会按小视口取瓦片层级，成图糊成一片）；出图时必须 `style: { transform: 'none' }` 清掉缩放并按 1080×1440/2 倍导出，且**先等瓦片稳定**（`waitForStageTiles` 轮询舞台内 `.leaflet-tile-loaded` 计数连续不变；该页没有 `.leaflet-tile` 时立即放行，套图逐页出图不为无地图页白等），否则成片是空底图；
  2. **极简手绘**（`shareCanvas`，两平台通用）：纯 Canvas 绘制、无底图零网络请求；**快照不可用（旧浏览器/无 canvas 环境）时自动降级到它**（按平台与页码对应到同序的绘制页），用户必须仍能拿到图。
  **套图四页常驻挂载**（当前页在画框内、其余页 `left: -20000px` 移出视口）：出图按页节点直接取，不依赖「切页 → 等 React 渲染 → 抢时序」，翻页也不会重新加载瓦片；**必须保留布局**（不要用 `display: none` / `visibility: hidden`，前者 Leaflet/Recharts 量不到尺寸，后者会被快照克隆成隐藏）。**复用站内组件页**（洞察 = `RideInsightsSection`、图表 = `MultiMetricChart`）只改字号/间距，且**全部作用域限定在 `.share-stage` 内**（如 `--chart-height` 只在舞台子树里放大）——站内组件按卡片尺寸设计，直接搬上 1080 宽画布会小得看不清，但结构与配色必须保持原样。`MultiMetricChart` 的 `staticView` 会隐藏轴切换与指标开关（按钮不该印进静态图），并保证 `zoomControl` 类交互控件不出现在成片里；图表动画站内本就 `isAnimationActive={false}`，无需额外处理。
  舞台通过 `ActivityMap` 的 `staticView` 复用真实地图（隐藏全屏/缩放/底图模式角标/高度拖拽把手、禁用地图交互、高度撑满容器）；静态视图下 `zoomControl` 已关，**不能再挂 `ZoomControlBottomRight`**（`map.zoomControl` 不存在会报错）。底图版权署名照常显示（合规，不随视图模式隐藏）。把底图整屏画进 canvas 的场景（分享出图）必须给瓦片层传 `crossOrigin`（`FallbackTileLayer` → `CachingTileLayer` 落到 img 上），否则跨域瓦片一旦 `drawImage` 即污染画布、`toBlob` 直接抛错。卡片颜色全部取语义令牌，成图跟随站点主题；`modern-screenshot` 走动态 `import()`，只有打开分享弹窗才下载。**注意文件名大小写**：`shareStageMetrics.ts`（纯函数）与 `ShareStageMetricCards.tsx`（组件）刻意不重名，Windows 大小写不敏感，别再改成只差大小写的两个名字。
- **地图视野适配（v2.56.0 起）**：`ActivityMap` 的 `FitBounds` 除「轨迹点变化」外还监听 Leaflet 的 `resize` 事件重新 `fitBounds`——`invalidateSize()` 只保持 center + zoom、**不重算缩放级别**，全屏进出 / 窗口缩放 / 拖动地图高度后必须重算，否则轨迹缩成画面中间一小团（实测横向仅占 44%，按 fitBounds 本应约 96%）。尊重用户操作：`dragstart`（纯用户行为）与自动适配之外的 `zoomstart` 会置用户操作标记，此后尺寸变化不再自动适配；换活动（points 变化）时重置。改这里注意别把「自动 fitBounds 自身触发的 zoomstart」误判成用户操作
- **导出回放视频（v2.56.0 起）**：`features/activity/trackVideoExport.ts` 的画布比例/时长/字幕全部参数化（`VIDEO_ASPECT_SIZES` 短边统一 1080；`canvasLayoutOf` 按短边算安全边距与各号字号）。底图恒用高德栅格瓦片（`mapModeOf()` 的图层栈，含「卫星+路网」双层叠加），**因此轨迹必须先经 `@/geo/projection` 的 `projectPoint` 投影到 GCJ-02**，否则整条轨迹整体偏移。时长档位 15/30/60 秒或「跟随里程」（每 5 km 1 秒，夹在 15~60 秒）；字幕取活动真实数据，缺失项整行省略。选项面板 `VideoExportDialog` + `videoExportSettings.ts`（选项模型 + localStorage 记忆）只负责收集参数，录制由详情页 `handleExportVideo` 执行并展示整秒进度
- **导出视频双路线：优先录真实页面，失败回退内置绘制（v2.58.0 起，硬约束）**：详情页「生成竖屏视频」有两条链路，**都不要删**：
  1. **录制真实页面**（`features/activity/pageCaptureExport.ts`）——`requestTabCaptureStream()` 在**用户手势内**调 `getDisplayMedia`（`preferCurrentTab` + `selfBrowserSurface: 'include'`）拿标签页视频流，随后地图切成 **CSS 录制舞台**（`.map-export-stage` 全屏黑底 + `.map-export-frame` 居中竖屏画框，`ActivityMap` 用 `ExportFrameSync` 子组件 `classList.toggle` 挂摘，因为 `MapContainer` 的 className 只在首挂生效），按目标时长反推倍速（`speed = max(1, round(movingSeconds / durationSeconds))`）经 `ReplayExportSession` 自动开播；rAF 合成循环用 `cropSourceOf()` 只裁画框区域 → 成片里不带两侧黑边。**必须避开 Fullscreen API**：`requestFullscreen` 与 `getDisplayMedia` 都消耗用户手势，同一手势连续调用后者必失败；瓦片要等 `waitForTilesSettled` 稳定再开播，否则片头是空白底图。
  2. **内置 canvas 自绘**（`trackVideoExport.ts`，v2.56.0 那条）作为兜底——浏览器不支持、用户拒绝授权、或非安全上下文时自动回退（`handleExportVideo` 用 `??` 串起来），功能与观感同 2.56.0。
  **两条路线字幕同源**：`trackVideoExport.ts` 导出的 `drawVideoCaptions()` 与 `pickVideoMimeType()` 供录制链路复用，改字幕内容只需改一处。**字幕可自定义（v2.60.0 起）**：`buildVideoCaptionTexts` 接受 `hookText` / `dataLineText`，非空时**整块覆盖**自动生成、空串回退自动（`splitCaptionLines` 按换行拆行）；面板 `VideoExportDialog` 预填自动文案供改，清空或点「恢复默认」回到自动，存储里「与自动文案一致」按空串记（否则换活动会带串味数字）。**画框两边只靠比例对齐，不锁像素**：CSS 侧 `.map-export-frame` 用 `aspect-ratio: 9/16` + `height: calc(100% - var(--export-status-height, 64px))` 随窗口高度自适应（顶部给录制状态条让位），合成侧 `canvasLayoutOf('9:16')` 固定 1080×1920，`cropSourceOf()` 按 `videoWidth / documentElement.clientWidth` 缩放换算裁剪矩形——**改任一侧比例时必须同步改另一侧**（当前同为 9:16）。
  **录制性能与中断（v2.60.0 起，硬约束）**：合成循环**必须节流到录制帧率**（`DRAW_INTERVAL_MS = 1000/30`，别用全速 rAF 白烧 CPU）；画框矩形用 `cropSourceOfWithRect` + `FRAME_CACHE_TTL_MS` 缓存，别每帧 `getBoundingClientRect`（会 layout thrash）。会话额外暴露 `interrupted` Promise——用户在浏览器「停止共享」提示条点停止时 resolve，页面据此 `Promise.race`（回放终态 vs 中断）**立即收尾回到原页面**，否则会空等回放终态而卡死。录制舞台顶部状态条 `.activity-map__export-status` 位于画框外黑边区、不进成片（`cropSourceOf` 只裁画框），改其高度需同步改 `--export-status-height`。
- **本地预缓存瓦片只服务「正常」模式（v2.56.0 起，硬约束）**：`public/author-data/tiles/` 清单 key 只有 `"z/x/y"`、不含底图模式，故 `CachingTileLayer` 的 `allowLocalTile` 必须由 `FallbackTileLayer` 按 `mapMode === 'normal'` 传入；否则卫星与注记请求会命中本地矢量瓦片，作者快照覆盖区域出现「矢量/卫星混杂」。备选方案（清单 key 加模式前缀）需预缓存两套瓦片、体积翻倍，不采用
- **瓦片缓存性能约定（v2.63.1 起，勿回退）**：`tileCache.ts` 的淘汰检查按写入节流（每 `TILE_CACHE_EVICT_INTERVAL`=16 次写入一次；最坏少量超上限可忽略），`evictIfNeeded` 是**单次**按 `lastAccess` 升序的流式遍历（统计 + 淘汰定位一趟完成，逐条反序列化不整表载内存）——不要改回「每次 put 都 `getTileCacheStats` 全表统计 + `toArray()` 整表载内存」的双重扫描（每张瓦片都触发，上限 2 万条时是瓦片链路最大性能坑）；`getCachedTile` 的 lastAccess 刷新按 `TILE_CACHE_ACCESS_REFRESH_MS`=60s 节流（分钟级精度对 LRU 顺序几乎无影响，命中路径省一个写事务）；`CachingTileLayer.loadTile` 本地清单检查与 IndexedDB 缓存读取**必须并行**（`Promise.all`，本地命中时多付一次缓存读的代价可接受），串行会让在线 fetch 比原生 `<img>` 晚一大截起步。`index.html` 的 preconnect（webrd01-04，crossorigin 必带）与 dns-prefetch（webst01-04）预热勿删
- **AI 接入硬约束（v2.76.0 起）**：BYOK 架构，无后端代理——AI 请求由用户浏览器直连服务商（OpenAI 兼容 `/chat/completions`）。三条红线：
  1. **API Key 只存 localStorage 独立 store（`aiConfigStore`，键 `cycling-ai-config`），绝不入 Dexie settings 表**——settings 表会被「导出数据」整表写进 JSON 备份，Key 不能跟着备份文件走；解读缓存同理（`insightCache`，键 `cycling-ai-insight-cache`）
  2. **上行数据只有聚合指标**：prompt 组装唯一入口是 `aiPrompts.buildAiMetricsPayload`（距离/爬升/功率等汇总数字 + buildRideSummary 本地结论），严禁把 GPS 轨迹点、逐点心率/功率序列塞进任何请求
  3. **未配置/未启用任何配置时全部 AI 入口不渲染**（默认关闭，按需开启）；AI 生成的文案只是填入编辑框的草稿，用户可改——不破坏 Share Studio 「模板数字全部可复算」的确定性口径（AI 文案独立于模板，且提示词硬性禁止编造数据）
  4. **v2（2.78.0 起）供应商多配置**：`profiles` 数组 + `activeProfileId`，各 AI 功能经 `resolveAiConfig` 只取生效配置；厂商附加请求头（如 Claude 的 `anthropic-dangerous-direct-browser-access`）由 `AiVendorPreset.extraHeaders` 声明、`buildHeaders` 合并，不要在调用点手工拼头；预设库数据源自 cc-switch（MIT），更新名单时保持「OpenAI 兼容端点」口径并逐条实测
- **AI 流式请求的闸门口径与失败留档（v2.93.2 起，硬约束）**：`aiClient.attemptStream` 的闸门按**绝对截止时刻**判定，且**只有真实 `data:` 行才续期**——SSE 注释 / keep-alive（OpenRouter 排队时会持续发 `: OPENROUTER PROCESSING`）只证明连接活着、不代表模型在输出，**不得**重置闸门。旧实现是「每次 read 重新计时」，注释每 0.8 秒一条就能把两道闸门无限顶掉、请求永不失败（2026-09-22 实测：6 秒后仍 pending，界面永久停在「AI 解读中…」）。三道闸门：首字节 15s（完全没字节）/ 排队 60s（只收到注释）/ 静默 20s（已开始输出后停住），测试与特殊供应商可用 `streamTimeoutsMs: { first, queue, idle }` 覆盖。**空正文一律按失败抛出**（与非流式 `chatCompleteOnce` 同口径，`emptyContentOk` 仅连接测试放行）：流式曾静默返回空串，上层进 `done` 态且不写 `insightCache`，界面就停在「正在生成…」且没有任何提示（表现为「点了没反应」）。改这两处前先跑 `tests/features/ai/aiClient.test.ts` 的「闸门口径」回归用例。配套两条留档约定：① SW 更新检查统一走 `useSWUpdate.requestUpdate`（内部 `.catch()` 静默）——`void registration.update()` **不吞 rejection**，漏 catch 会把「Failed to update a ServiceWorker」这类网络抖动噪音灌进用户导出的错误日志；② 所有 AI 调用失败经 `aiClient.logAiFailure` 同时写诊断日志与 `logError`（只记功能标签/模型/域名与中文原因，**不含 Key 与提示词**），此前 AI 失败完全不进错误日志、排障时查不到任何线索
- **⚠️ 测试环境约定**：`tests/setup.ts` 全局 mock 了 `@/map/CachingTileLayer`（避免全量渲染时真实发包）；需要真实实现的测试文件必须用 `vi.mock(..., importOriginal)` 覆盖回原样（见 `tests/map/cachingTileLayer.test.tsx`）
- **地图模式切换的多处入口（v2.57.0 起，v2.59.0 补详情页非回放态，v2.63.0 去掉持久化）**：共享实现为 `src/map/MapModeSwitcher.tsx`（悬浮分段控件）+ `src/map/useMapMode.ts`（`[模式, 切换回调]`，初值取 `DEFAULT_MAP_MODE` 即「正常」、**不写 localStorage**；详情页另有自己的 `mapMode` state，同样初值 `DEFAULT_MAP_MODE`）。热力图、路线图、详情页各自记住本页选择，互不影响。**详情页有两处入口且互斥**：非回放态用 `ActivityMap` 右下角的角标（`{!replayEnabled && <MapModeSwitcher/>}`），回放态由 `TrackReplay` 控制条内的紧凑版负责——两处同时出现会重复，且角标贴右下角会与通栏控制栏堆在一起，故判据取 `replayEnabled`（是否启用回放）而非「是否正在播放」。`ActivityMap` 目前只有详情页一个生产调用方，父级必须同时传 `mapMode` + `onMapModeChange`（不传时角标点了无反应）。热力图、路线图、详情页、视频导出「跟随当前」共用同一份记忆，任一处切换其余立即沿用。底图降级到 OSM 时整组禁用（`enabled={isGcjSource(sourceIndex)}`）。`MapModeSwitcher` **只提供地图角标形态**；控制条里的紧凑版仍由 `TrackReplay` 自行渲染，别把角标样式套到控制条上。角标贴地图右下角，`mapModeSwitcher.css` 用 `:has()` 把 Leaflet 右下角控件（缩放 + 署名）整组上抬 56px 让位——**改控件高度时必须同步改这个值**（与回放控制栏用 `--replay-bar-height` 抬升是同一思路的静态版）。导出录制舞台 `.map-export-stage` 需隐藏角标（连同拖拽把手、全屏按钮），否则控件会进成片。热力图在卫星模式下热力线换亮紫 `#c084fc` 且不透明度 0.45 → 0.7（`isSatellite` 派生自 `mapMode !== 'normal'`），矢量底图维持深紫 `#9333ea`
- **地图悬浮控件的字色一律写死浅色（v2.57.0 起）**：底图角标类控件（全屏按钮、模式切换、回放控制栏）压在矢量底图与卫星影像上，配色固定为「深色半透明底 + 浅色字」，**不要用 `var(--text)` / `var(--border)`**——`mapFullscreen.css` 曾用主题变量，浅色主题下是深字压深底、按钮几乎看不见

- **运动类型与骑行统计口径（v2.55.0 起，硬约束）**：`src/types/activityType.ts` 是类型归一化的唯一入口——**判断是否为骑行一律用 `isCyclingType()`，禁止在业务代码里比 `=== 'cycling'`**，因为库里可能存有各平台原始写法（佳明 `road_biking`、Strava 中文「骑行」；实测佳明 GDPR 摘要 85 条中 84 条为 `road_biking`）。判据优先级：Strava `activities.csv` 活动类型 > FIT `session.sport` > GPX `<trk><type>` > 速度特征兜底（`features/activity/activityTypeInference.ts`，导入与作者快照构建共用 `resolveActivityType`）。
  - **速度只能单向使用**：「快」是封闭的（马拉松世界纪录 ≈21.0 km/h、竞走 ≈13.5），故高速可可靠排除跑步；「慢」是开放的（共享单车 10~13、带娃 8~10、山地爬坡 9~12、折叠车 12~15），**低速不能判定为非骑行**。落进 10~20 km/h 重叠区一律保守判骑行（误判会让用户骑行里程凭空消失，比统计偏大严重得多），灰区只列进复核弹窗且默认不勾选。
  - **分析类页面取数必须走 `listCyclingSummaries(repository)`**（`features/activity/cyclingScope.ts`），不得直接 `listAllSummaries()`。**过滤必须发生在 `summariesScanKey()` 之前**：热力图/路线图/赛段/统计页的抽稀缓存以该指纹为键、缓存在 IndexedDB 跨会话存活，若先按全量算指纹再过滤，会永久命中「混了非骑行轨迹」的旧缓存且刷新不自愈。不做过滤的例外仅两处：骑行记录列表页（数据管理入口）与导出/清空/补算等维护任务。
  - **不得静默改写用户数据的类型**：导入期按上面判据定稿（属新数据初始化，并在导入汇总 `nonCyclingCounts` 中告知）；存量修正是**只读检测 → 用户确认 → 才写入**（`features/activity/suspectTypes.ts` + `BatchActivityTypeDialog`），理由是静默改历史统计会让用户看到「上次 3000km 今天 2400km」却无操作痕迹。
  - 作者快照 `scripts/buildAuthorData.ts` 对非骑行 **fail-fast**（快照是所有访客的首屏，混入即污染且访客无从察觉）。设置项 `data.includeOtherSports`（默认关）可让分析页计入全部运动，切换后整页刷新一次（运行时镜像在 `cyclingScope`，模块级变量，各页面挂载时取数）。

- **赛段成绩扫描：落库直出 + 增量补扫（v2.89.0 起，硬约束）**：赛段页**不再**每次挂载都全量拉逐点重扫——此前成绩榜只在模块级内存缓存，刷新即失效，进一次要重扫全部活动（几十万点级）是「进赛段要等」的根因。现行流程固定为：① `listEffortsBySegments()` 读 `segment_efforts` 直出渲染（从未扫过且库里无成绩时才留「成绩计算中…」，避免先闪一帧空榜）；② 后台 `refreshBoards()` 用 `src/storage/segmentScanState.ts` 的持久化状态 diff 决定扫不扫、扫哪些——**新增赛段才全量扫，仅活动新增/纠偏时只扫变化的那些活动**，扫完 `mergeEffortsForActivities()` 合并落库并从库里读回合并结果（增量结果只含被扫活动，直接拿来渲染会丢掉未涉及活动的旧成绩）。状态存 `scan_cache`（name `segments-leaderboard`，fingerprint 为结构版本），**活动删除/清空必须同步 `pruneSegmentScanState()` / `clearSegmentScanState()`**（已在 `activityRepository.deleteActivities/deleteAll` 接线），否则同一活动重新导入时 id 与坐标态都没变会被判成「无需扫描」，而它的成绩已在删除时级联清理，永远补不回来。
- **⚠️ 录屏技能会临时改源码，提交前必须扫「补丁残留」（v2.59.0 记，已真实污染过一次）**：`.workbuddy/skills/replay-video-record` 录制前替换 `src/map/TrackReplay.tsx` 的 `SPEED_OPTIONS` 与 `followCursor`（留下 `[replay-video-record]` 标记），还原靠**进程内快照**，被 Ctrl+C 硬杀时不执行。曾因此在 main 上留下 `SPEED_OPTIONS = [1, 8, 32, 600]` 与注释掉的 `followCursor`——症状是本地测试全绿、直到下次拉取才冒出来（找不到「128×」按钮 + lint 报 `followCursor` 未使用）。**提交前自查**：`grep -rn "\[replay-video-record\]" src/ tests/` 为空（扫标记本身，别扫技能名——文档里描述这个坑的文字会误报）且 `SPEED_OPTIONS` 为 5 档 `[1, 8, 32, 64, 128]`；清理用 `node .workbuddy/skills/replay-video-record/scripts/record-replay.mjs --restore-only`（脚本每次启动也会先自愈）。

- **首屏图表与 PWA 预缓存（2.93.3 起，硬约束）**：Dashboard 的 `TrendChart` / `TrainingStatusSection` 必须同时保留 `lazy()` + `DeferredMount`——`DeferredMount` 只延迟挂载，不延迟模块下载；只包它不包 lazy 时 Recharts 仍会进入首屏依赖图。`vite.config.ts` 的 `codeSplitting.groups` 中 **React 分组必须排在 recharts 之前**，否则 React 会被吸进 recharts chunk，所有页面都得下载图表库。PWA `globIgnores` 已排除 `recharts-*.js` 与 `tutorial/**`，由 `src/sw.ts` 的 SWR 运行时缓存兜底；新增懒加载大 chunk 时同步评估是否预缓存（首访后台流量与离线可用性的权衡）。
- **精选路线几何为 polyline 编码（2.93.3 起，硬约束）**：`beijingTracks.ts` / `nationalTracks.ts` 是生成物，内部以 Google Polyline（precision 1e5，约 1m）存储，模块加载时解码为 `[纬度, 经度][][]`；解码器 `src/features/curatedRoutes/polyline.ts`，测试覆盖 Google 标准样例与往返误差。**不要手改数据文件**；新增/修改路线走 `scripts/generate-curated-routes.mjs` 或 `scripts/curate-route.mjs`，两者共用的 `renderTracksFile` / `readExistingOutput` 已同时兼容编码字符串与旧坐标数组。

### 测试约定

- Vitest + jsdom；DB 测试用 `fake-indexeddb`（tests/setup.ts 已全局注册）+ 真 Dexie 实例注入
- FIT 样例在 `tests/fixtures/`（Garmin 官方公开样例 + 合成带 GPS 文件，`generate-samples.mjs` 可复现）
- 用户真实数据在 `private-fixtures/`（**gitignored，严禁提交**）
- 关键规则：纯函数优先可测；组件渲染测试用 MemoryRouter 包裹；页面数据加载支持注入

### 代码规范（全局 CLAUDE.md）

- 注释中文；日志/异常消息英文；React 组件 `function` 声明；`@/` 别名导入
- 提交信息 `[NF]`/`[BF]`/`[IM]`/`[CU]` 前缀 + 中文 Subject；**无 AI 署名**
- 提交身份固定为 `999bug <999bug@users.noreply.github.com>`（项目级 git config 已设，勿改）
- 完成后执行 `codegraph sync`

### 常用命令

```bash
npm run dev        # 本地开发
npm run test       # 测试（vitest run）
npm run lint       # ESLint
npm run build      # tsc + vite build
node tests/fixtures/generate-samples.mjs   # 重新生成合成 FIT 样例
```

---

- **训练配置与数据缺失必须显式说明（v2.89.1 起，硬约束）**：依赖 `UserProfile`（FTP / 最大心率）的区块在配置缺失时按规格 §26 返回空结果，但**空结果必须配一句说明**，禁止整块 `return null` 让用户以为没有这个功能。统一走 `src/components/ProfileSetupHint.tsx`（`field` 指定缺哪一项，`source` 决定口径）：本地源给「未设置 X，…无法计算。」+ `<Link to="/settings#settings-profile">去「更多 → 个人信息」填写</Link>`；作者源 profile 来自快照（`features/settings/effectiveProfile`），改本地设置不会生效，故只说「作者数据未提供 X」且**不给跳转链接**。文案写整句常量、不要 JSX 插值拼接——插值会把一句话拆成多个文本节点，测试 `getByText(/未设置 FTP/)` 会匹配不到。另：「数据缺失」（本活动无心率/功率）与「配置缺失」是两回事，必须分开提示，不能共用一句笼统引导。已接入：详情页训练区间、仪表盘训练状态、表现趋势页 TSS、训练计划页 CTL。

## 6. UI 体验改造任务队列（2026-08-21 评审立项）

> **背景**：用户提供外部评审《骑了么_网站改造评审 2026-08-20》（md 版 `E:\downloads\骑了么_网站改造评审.md`），
> 结合线上站 8 页截图实测（`scripts/capture-screenshots.mjs`）交叉判断后立项。当前优化方向锁定 **UI/体验**。
>
> **核心结论**（评审原话）：功能丰富度已足够，下一阶段 KPI 不是"新增多少功能"，
> 而是"用户打开一次活动后，能否更快理解这次骑行"。
>
> **工作方式**：本节为跨会话工作队列——每开始一项先在 §0 登记，完成后更新 §6.2 状态表；
> 每个 P0 级任务单独 commit；技术约束见 §6.4。

### 6.1 评审项与现状对照（2026-08-21 核实，避免重复劳动）

| 评审项 | 状态 | 现状说明 |
|---|---|---|
| P0-03 图表/地图统一游标 | ✅ **已完成，勿重做** | 2026-08 提交 `9250ae5`：`src/charts/timeline.ts` + 六图/地图/爬坡剖面共享 `hoverTimestamp`/`onHover` 联动，参考线 + 地图圆点同步 |
| P0-04 Design Token | ⚠️ 半成品 | `index.css` 已有 `--bg/--bg-surface/--text/--text-secondary/--primary/--on-primary/--border`；**缺语义色**（成功/警告/异常/info）、间距/圆角/阴影 token 分散在各组件 CSS 硬编码；图表调色板未与品牌色体系对齐 |
| P0-01 详情页报告化 | ❌ 真问题 | `ActivityDetailPage.tsx` 顺序：标题→12 指标卡→质量评分→成就→地图→7 图表→splits→分段→相似→对比→训练效果→区间。**无一句话总结、无洞察区**，首屏是"数据墙" |
| P0-02 动态骑行洞察 | ❌ 真问题 | 已有 `climbInsights`/`qualityScore`/`segments` 洞察均为结构化数据，**无自然语言洞察层**（评审要求 3~5 条真实数据驱动文案，严禁写死） |
| P0-05 移动端 | ⚠️ 部分 | `AppLayout` 抽屉侧边栏已完成；日历页 375px 下大量留白、详情页指标卡/图表未做窄屏适配、hover 交互无 touch 方案待核 |
| P1 隐私可信度 | ⚠️ 藏在 README | "本地解析、不上传"未进首屏/导入页文案；数据存储位置说明、清空数据影响提示待补 |
| P1 四态补齐 | ⚠️ 部分 | 详情页有 loading/notFound/error 三态；作者源空态、导入失败详情态不完整 |

### 6.2 任务队列（按优先级排序，跨会话推进）

> 优先级依据「用户感知价值 ÷ 改造成本」排序。每个任务完成时把 ⏳ 改 ✅ 并附 commit 号。

| 编号 | 任务 | 优先级 | 状态 | 内容与验收标准 | 预计规模 |
|---|---|---|---|---|---|
| UI-1 | **动态骑行洞察（P0-02）** | ⭐ 最高 | ✅ 已实现 | `src/features/insights/rideInsights.ts` 纯函数（输入 `Activity + Record[]`，输出 `Insight[]`）+ `RideInsightsSection` 组件挂详情页（质量评分后、地图前）。已实现 8 类洞察：后半程衰减（前 30% vs 后 30% 速度/功率）、爬升占比/爬坡日、心率漂移、心率-功率耦合、配速波动、长距离、强度档位（IF）、GPS 漂移数——全部真实数据条件生成，不足 3 条用概览兜底；无写死示例文案。测试 19 新增（rideInsights 12 + section 7） | ~330 行 + 19 测试 |
| UI-2 | **详情页报告化（P0-01）** | ⭐ 高 | ✅ 已实现 | 新增 `rideSummary.ts` 纯函数 `buildRideSummary`：骑行类型推断（长距离/爬坡/恢复骑/耐力骑/节奏骑/高强度/长骑行/骑行）+ 质量档位短语 + 数据驱动总结文案；新增 `RideSummaryBanner` 组件挂详情页顶部（标题下、指标前）；核心指标精选 4 固定（距离/运动时长/爬升/平均速度）+ 至多 2 动态（标准化功率/平均功率/平均心率/平均踏频，缺失值 '—' 不入选），其余指标折叠为「更多指标」`<details>`。验收：5 秒内回答"骑多久、多少公里、骑得怎么样"。测试 14 新增（rideSummary 10 + banner 4），全量 830/830 + lint/build 绿 | ~280 行 + 14 测试 |
| UI-3 | **Design Token 体系化（P0-04）** | 高 | ✅ 已实现 | `index.css` 扩充语义 token：`--success/--warning/--danger/--info`（含 on-* 前景与深浅双主题）、`--bg-elevated/--text-tertiary`、`--space-*/--radius-*/--shadow-*`；新增 `src/theme/colors.ts` 统一图表调色板（ZONE_COLORS/TRAINING_LINE_COLORS/PERFORMANCE_SERIES_COLORS/SEGMENT_BAND_COLORS/COMPARE_COLORS），详情页/训练状态/表现趋势/分段/对比 5 处 TS 硬编码色改引用；9 个 CSS 文件硬编码色改 `var(--token)`（含 `color-mix` 替代 rgba）；作者模式横幅改 info 中性配色（弱化警告感）。验收：深浅主题下语义色一致 | 1 commit |
| UI-4 | **移动端重构（P0-05）** | 中高（依赖 UI-2/3） | ✅ 已实现 | 详情页新增 ≤480px 断点：标题区纵向堆叠 + 操作按钮组换行 + meta 换行 + 标题缩字号 + 总结条质量短语全宽（指标卡 2 列由既有 auto-fit 覆盖）；日历页新增**年度汇总统计卡**（`buildYearSummary` 纯函数：骑行天数/次数/总距离/总时长/总爬升/最长单日 6 卡，填充热力图下方留白，桌面/移动双受益）。既有断点复核：768px 抽屉/16px 边距、600px 卡片堆叠、760px 图表单列均已就位。测试 3 新增（buildYearSummary 2 + CalendarPage 年度卡 1），全量 833/833 + lint/build 绿 | 1 commit |
| UI-5 | **隐私可信度（P1）** | 中 | ✅ 已实现 | 导入弹窗首屏加「文件在本浏览器内解析，不会上传到任何服务器」提示（info 中性配色 + 盾牌图标）；仪表盘空态（首次访客）加隐私文案；设置页数据管理区补「数据存哪/清空浏览器数据会怎样」说明与备份建议；清空全部数据确认文案补影响范围（删除活动/赛段/训练配置，不含作者数据）。作者模式提示条配色已在 UI-3 改中性 info 色。测试同步更新，全量 833/833 + lint/build 绿 | 1 commit，纯文案+样式 |
| UI-6 | **杂项修复** | 中 | ✅ 已实现 | §6.3 遗留问题清理：①统计卡「最高功率 0 W」→ `—`（`StatisticsMetrics.maxPower` 改 `number \| undefined`，聚合仅活动有功率时比较，规格 §25 违例修复）；②仪表盘新增「最近骑行」区块（`buildDashboardData.recentActivities` 最近 5 条 + `RecentRidesSection` 卡片列表，填下半屏留白，§6.3 问题 4）；③日历可点击格子 hover 主题色描边 + 轻微放大 + tooltip 追加「（点击查看当日骑行）」（§6.3 问题 5）；④§6.3 问题 7 侧边栏 logo 已有通栏横幅 + 边框阴影 + hover 微动效，无需再改。测试 4 新增（statistics 2 + DashboardPage 1 + 纯函数 1），全量 838/838 + lint/build 绿 | 1 commit |
| UI-7 | 高级指标 tooltip | 中 | ✅ 已实现 | 新增可复用组件 `src/components/MetricHelp.tsx`（原生 `<details>` 折叠 + `MetricHelpItem[]` 条目，深浅主题 token 化样式）：①仪表盘训练状态区块图例下补 6 条（CTL=42 天 EWMA/ATL=7 天 EWMA/TSB=CTL−ATL 正负解读/TSS 公式/NP 30 秒滑动四次方/IF=NP÷FTP）；②表现趋势页图表下补 4 条（EF=Σ(NP×时长)÷Σ(心率×时长)/TSS/NP/4 周移动平均）；③设置页 FTP/VO2Max 估算与详情页区间说明已有 inline 文案，无需重复。测试：TrainingStatusSection 同名文本断言改 getAllByText/findAllByText + 新增说明断言，PerformancePage 新增 EF 说明断言 | 小，1 commit |
| UI-9 | 骑行记录页筛选栏改版 | 高 | ✅ 已实现 | 文件清单：`ActivityFilters.tsx`（重排）、`CustomFilterDialog.tsx`（新增，替代删除的 `CustomFilterPanel.tsx`）、`ActivityPagination.tsx`（每页条数）、`activityFilterStore.ts`（+year/+pageSize，清理 activityType/minDistanceKm/minElevationGain/minAvgPower）、`activityRepository.ts`（+year 查询选项）、`activity-page.css`。要点：①第一行左起年份→月份→搜索（月份选项按年份过滤，下拉恒降序「最新在前」），右侧操作组从右到左为批量重命名/轨迹纠偏/重置，自定义筛选在重置左侧；②移除类型筛选与距离/爬升/功率三个数值输入；③自定义筛选弹窗 = 预设列表（勾选/名称/自动生成说明/修改/删除）+ 新建/修改条件行（字段/比较/值/至），多选套用为条件 AND 叠加，已生效条件以 chips 展示在工具栏；④轨迹纠偏口径改为「当前筛选命中的全部记录」（原需逐条勾选），作者快照源仍禁用；⑤分页 = 总条数 + 每页条数下拉（10/20/50/100/200/500）+ 页码省略号，pageSize 持久化。测试：activitiesPage 改版（27 例含年份筛选/弹窗预设增删/每页条数）+ activityRepository 年份筛选新增，全量 1132/1132 + lint/build 绿 | 1 commit |
| UI-10 | 骑行记录筛选栏二次优化（用户 7 点需求，原型评审后实施） | 高 | ✅ 已实现 | 文件清单：`ActivityFilters.tsx`（+预设下拉/自定义筛选组）、`ActivitiesPage.tsx`（排序条精简、`handleApplyPreset`）、`CustomFilterDialog.tsx`（默认名/初始条件/行内操作列）、`activity-page.css`、`changelogData.ts`。要点：①去掉「排序：日期 降序」状态文案，仅排序偏离默认（日期降序）时显示「重置排序」按钮，表头点击排序保留；②弹窗名称留空保存自动按条件生成默认名（`defaultPresetName`），去掉「请输入名称」报错，撞名仍确认覆盖；③条件行每行操作列放等大等高「添加/删除」按钮（info/danger 描边，`.filter-dialog__row-btn`），表头不再放添加；④「自定义筛选」按钮左侧新增预设下拉（`选择预设` aria-label，无预设时禁用显示「暂无预设」），选中即套用该预设条件（与弹窗多选同口径：条件并集 AND）；⑤预设下拉 + 自定义筛选按钮 + chips 与搜索输入框同一行（`.activity-filters__custom-group/-row`，工具栏 `align-items: flex-end` 对齐）；⑥按钮语义色：自定义筛选/预设下拉/chips = info 蓝、轨迹纠偏 = warning 橙、重置/重置排序 = 中性灰、批量重命名 = 品牌绿实底不变（符合「品牌绿仅主按钮」规范）；⑦新建预设预填初始条件「距离 > 20 km」「平均速度 > 20 km/h」（`defaultRows()`，可删改）。测试：activitiesPage 29 例（新增默认名/预设下拉套用/重置排序显隐 3 例，改造新建用例适配预填；预设名断言限定 `td` 选择器避免与下拉 option 冲突），全量 1175/1175 + lint/build 绿 | 1 commit |
| UI-8 | 统计页叙事化（P1 页面结构建议） | 低（收益大但改动大） | ✅ 已实现 | 统计页按三个用户问题分章重排：①「我进步了吗？」= 范围指标卡 + 个人纪录；②「我骑什么路线？」= 路线分析；③「我用什么设备？」= 设备统计 + 自行车统计。每章一句导语（`statistics-chapter` 样式，语义 token）；五个子组件标题 h2 → h3（类名样式不变），章节标题升为 h2；区块顺序从「指标/纪录/设备/自行车/路线」调整为「进步/路线/设备」。子区块 aria-label 不变，既有测试零破坏；新增分章顺序断言用例，全量 839/839 + lint/build 绿 | 1 commit |
| UI-11 | 全站反馈窗口（纯飞书表单方案） | 中 | ✅ 已实现 | 文件清单：`src/components/FeedbackButton.tsx`（右下角常驻悬浮按钮，复用 CSS 变量、深浅自适应）、`FeedbackModal.tsx`（弹窗展示飞书表单二维码 + 打开链接按钮，Esc/遮罩关闭，role=dialog）、`feedback.css`、`src/config.ts`（`FEEDBACK_FORM_URL` / `FEEDBACK_QR_PATH` 常量，后者用 `import.meta.env.BASE_URL` 拼接以适配 `/cycling-analyzer/` 子路径部署）、`public/feedback-form-qr.png`（飞书表单二维码）、`vite.config.ts`（`includeAssets` 加入二维码以加入 PWA 预缓存）。方案：用户点击悬浮按钮 → 弹窗展示二维码与「打开飞书表单」按钮 → 扫码或点击即可填写「客户需求收集表」，无需 GitHub 账户、国内直连可达；反馈汇总到飞书后台后再整理进 GitHub Issues。测试：`FeedbackModal.test.tsx` 3 例（展示二维码与按钮 / 点击打开飞书表单链接 / 关闭回调），全量绿 | 版本 2.51.0 → 2.51.1（[BF] 修复 GitHub Pages 子路径下二维码 404） |

| UI-12 | UI 优化六项（用户 2026-09-11 需求，原型 `docs/prototypes/ui-optimization-2026-09-11.html` 评审后实施） | 高 | ✅ 已实现 | ①骑行记录空态：新增 `ActivityEmptyState.tsx`（筛选无结果时给卡片：主文案 + 「当前条件下 0 条，库里有 N 条」+ 生效条件 chips + 「重置筛选，查看全部 N 条」；非筛选空态保持原导入引导），`ActivitiesPage` 的 `hasFilter` 改为 `activeConditions`（含类型条件，文案由 `ACTIVITY_TYPE_OPTIONS` 取 label）；②作者数据「自动」hint 改「（默认）」；③**设置页分区切换**：目录项由 `<a>` 锚点改 `<button>`，选中区块由 URL hash 派生（单一数据源），右侧一次只渲染一个区块，「关于」纳入目录（10 项），操作提示条移到内容区顶部常驻，个人信息/单位各带保存按钮，CSS 双栏栅格与 `@container` 规则拆除、移动端目录改横向滚动胶囊；④路线图页取消 `margin:-24px` 贴边铺满（同步拆除 `AppLayout.css` 的 `:has(.routes-map-page)` 两条规则），地图 `height: clamp(320px,56vh,620px)` + 完整圆角，底部新增信息区（路线数/累计次数/覆盖里程/当前选中，里程用 `haversineMeters` 按抽稀轨迹累加）；⑤**底图模式不再持久化**：`tileSources` 删除 `loadStoredMapMode`/`storeMapMode`/`MAP_MODE_STORAGE_KEY`，改导出 `DEFAULT_MAP_MODE` 与 `clearLegacyMapModeMemory()`（`main.tsx` 启动时清理旧键），`useMapMode` 与详情页 `mapMode` 初值恒为「正常」，导出视频「跟随当前」改为 `trackVideoExport` 新增 `currentMapMode` 选项由详情页传入；⑥导出视频文件名改活动标题（`buildVideoFileName(title, extension, fallbackTitle)`，清洗非法字符、截断 60 字、空标题回退「日期 + 骑行」）。测试：settingsPage 27（新增分区切换 3 例、其余改 hash 深链进入）、routesMapPage 6（新增底部信息区 1 例、模式断言改不写记忆）、heatmapPage 模式断言改不写记忆、mapModeSwitcher/tileSources 改测不持久化与旧键清理、trackVideoExport 文件名 4 例、activitiesPage 空态卡片 1 例；全量 148 文件全绿 + lint/build 绿 | 版本 2.62.2 → 2.63.0 |

| UI-13 | 日历悬浮详情卡升级（用户 2026-09-11 需求） | 中 | ✅ 已实现 | `CalendarHeatmap.tsx` 原生 `title` 换成浮动详情卡（`onMouseEnter/Move/Leave` + fixed 定位跟随光标，贴近视口右/下缘自动翻转，不受横向滚动容器裁剪）；`calendarData.ts` 的 `DayActivitySummary` 扩展 `avgSpeed/avgHeartRate/avgPower`（多活动按活动时长加权平均，当日无数据 = undefined）与 `elevationGain` 改可选（当日全部活动无海拔 = undefined，缺失≠0 口径对齐规格 §25）；新增 `buildDayTooltipRows` 纯函数（标题「日期 · N 次骑行」+ 距离/时长/爬升/均速/心率/功率行，**缺失指标不出行**），替代 `formatDayTooltip`；tooltip 末尾可点击格子保留「点击查看当日骑行」提示；样式 `.calendar-heatmap__tooltip*` 入 `calendar.css`（深浅主题 token）。测试：calendarData（加权聚合 3 + tooltip 行 2）、CalendarHeatmap（悬浮显隐 + 指标行显隐）、CalendarPage（hover 断言改详情卡），`npm run check` 绿 | 版本 2.64.1 → 2.65.0 |

### 6.3 截图实测发现的问题（2026-08-21，评审外补充）

1. **详情页打开 = 12 指标卡铺面**：地图在折叠线以下，无结论性内容（并入 UI-2）
2. **质量评分 89 分被埋在指标卡与地图之间**：最有价值的"一句话结论"位置太靠后（并入 UI-2）
3. **统计页后台 Dashboard 气质**：10 指标 + 7 纪录全是 4 卡/行平铺，无叙事结构；设备/自行车统计两行近空白（并入 UI-8）
4. **仪表盘下半屏 ~30% 留白**：缺"最近活动"卡片或引导入口（可并入 UI-2 或单独做）
5. **日历页右半屏大量留白**：格子可点击展开但无任何可点击暗示（并入 UI-4）
6. **统计页功率纪录显示「0 W」**：作者源无功率数据时应显示 `—` 而非 0（**规格 §25 违例**，查 `personalRecords.ts`/`RecordCards.tsx` 退化路径，应属 UI-6 bug 修复）
7. **侧边栏 logo 小、视觉锚点弱**（品牌区已是 Link，但识别度低，可并入 UI-3）
8. **作者模式提示条配色偏警告感**（并入 UI-5）

### 6.4 技术约束（评审 §11 原则 + 本项目补充）

- 优先复用现有 FIT 数据模型、stores、charts、map、features，**不为 UI 改造大面积重写数据层**
- 新分析逻辑（洞察/骑行类型推断）写成**纯函数**：输入 Activity/Record[]，输出结构化结果，Vitest 单测
- UI 组件不重复计算 NP/TSS/区间等指标（复用 `features/analysis/*` 现有实现，避免多实现漂移）
- 所有新功能覆盖"有数据/数据缺失/空活动/解析失败/大数据量"场景；**缺失字段显示 `—` 不伪造**（规格 §25）
- 每个任务单独 commit（前缀 `[NF]`/`[IM]` + 中文 Subject），改前先在 §0 登记、改后更新本节状态表
- 完成后全绿：`npm run lint && npm run test && npm run build`；涉及主链路补 E2E；push 前升 minor 版本
