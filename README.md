<div align="center">
  <img src="docs/assets/readme/hero.svg" alt="骑了么 Cycling Analyzer · 看懂你的每一次骑行" width="100%" />
  <br /><br />

  <a href="https://github.com/999bug/cycling-analyzer/actions/workflows/deploy.yml"><img alt="GitHub Pages" src="https://img.shields.io/github/actions/workflow/status/999bug/cycling-analyzer/deploy.yml?branch=main&style=flat-square&label=GitHub%20Pages"></a>
  <a href="https://react.dev/"><img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-6.0-3178C6?style=flat-square&logo=typescript&logoColor=white"></a>
  <a href="https://vite.dev/"><img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white"></a>
  <a href="https://leafletjs.com/"><img alt="Leaflet" src="https://img.shields.io/badge/Leaflet-1.9-199900?style=flat-square&logo=leaflet&logoColor=white"></a>
  <a href="https://developer.mozilla.org/docs/Web/API/IndexedDB_API"><img alt="IndexedDB" src="https://img.shields.io/badge/Storage-IndexedDB-FF6F00?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-yellow?style=flat-square"></a>
</div>

<br />

<p align="center">
  <strong>纯前端骑行数据分析工作台 · Strava Lite</strong><br />
  FIT 本地解析 · 地图与训练分析 · 赛段与热门路线 · AI BYOK · PWA
</p>

> 把 Garmin / Wahoo / COROS 等码表的 `.fit` 文件拖进浏览器，在本地完成解析、统计、地图与训练分析。访客数据只写入 IndexedDB，AI 采用 BYOK 直连服务商；站点默认展示作者公开的骑行数据快照。

**在线体验**：<https://999bug.github.io/cycling-analyzer/> —— 无需注册，打开即看。

骑了么是一个纯前端骑行数据分析网站（**Strava Lite**）：默认展示作者公开的骑行数据（只读），你也可以导入自己的 FIT 文件，在浏览器本地完成 FIT 解析、数据统计、轨迹展示、骑行记录管理和历史趋势分析。没有后端、没有账号体系，**访客数据永不离开你的设备**。

## ✨ 项目亮点

- 🔒 **本地解析，数据不上传**：`.fit` / `.fit.gz` / ZIP / 佳明 GDPR 导出包在 Web Worker 内解析，访客数据写入浏览器 IndexedDB，与作者数据完全隔离。
- 📊 **打开即懂的仪表盘**：本周 / 本月 / 总计、30 / 90 / 365 天距离趋势、训练状态与最近骑行；活动详情先给一句话总结和核心指标，把「这次骑得怎么样」放在首屏。
- 🗺️ **轨迹按指标着色**：Leaflet 地图支持速度 / 心率 / 功率 / 海拔分段着色，多指标曲线与地图联动缩放，悬浮游标跨图表同步。
- 📅 **把历史骑明白了**：统计、个人纪录、骑行日历、热力图、路线图与年度回顾；跨活动全量扫描在构建时预计算，访客端无需下载全部逐点数据。
- 🏁 **赛段与热门路线**：起终点圆穿越匹配自动计时、个人最好成绩对比、地图框选建段、本地挖掘高频路段；17 个地区 258 条精选路线可直接参考。
- 🧪 **训练负荷成套**：NP / IF / TSS / TE、心率与功率区间、CTL / ATL / Form、功率曲线、有氧效率 EF 与 4 周移动平均。
- 🤖 **AI BYOK，可选开启**：自带 Key 浏览器直连 DeepSeek / 智谱 GLM / Kimi / OpenRouter / OpenAI / Claude 等；只发聚合指标与本地结论，**GPS 轨迹点不出本机**。
- 📤 **分享与导出**：朋友圈 / 小红书分享图、9:16 竖屏回放视频、GPX 导出，全部在本机生成。
- 📱 **PWA 与移动端**：可安装、离线可用；抽屉导航、窄屏图表重排与地图伪全屏已适配。
- ⚡ **工程化**：React 19 + TypeScript strict + Vite，Vitest / Playwright / GitHub Actions，推 main 自动部署到 GitHub Pages。

## 🧭 功能地图

| 模块 | 能力 |
| --- | --- |
| **数据导入** | 目录 / 单文件 / 拖拽；Strava 批量导出、佳明 GDPR 包、`.fit.gz` 自动解压；SHA-256 指纹去重；失败文件可重试。 |
| **仪表盘** | 本周 / 本月 / 总计核心指标；30 / 90 / 365 天距离趋势；训练状态；最近骑行。 |
| **骑行记录** | 排序、搜索、年份 / 月份筛选、自定义筛选预设、批量修正运动类型、分页与每页条数记忆。 |
| **活动详情** | 报告化首屏、骑行洞察、综合评分、地图、速度 / 心率 / 海拔 / 功率 / 踏频图表、功率曲线、分段、爬坡、训练效果、相似骑行。 |
| **数据地图** | 轨迹按默认 / 速度 / 心率 / 功率 / 海拔分段着色；多指标曲线联动；全屏与底图模式切换。 |
| **统计与回顾** | 6 种时间范围、个人纪录、设备与路线分析；年度回顾；骑行日历；年度汇总卡。 |
| **热力图 / 路线图** | 全部轨迹叠加 + 1km 网格覆盖统计；相似轨迹自动归组，按骑行次数配色。 |
| **赛段** | 起终点圆穿越匹配、成绩榜、个人最好成绩对比、地图框选建段、本地高频路段推荐。 |
| **热门路线** | 17 个地区 258 条精选路线；地图 + 地区筛选 + 卡片网格 + 详情侧栏；三级来源标注。 |
| **训练分析** | NP / IF / TSS / TE、心率 / 功率区间、训练状态、训练计划、表现趋势、FTP / VO2Max 估算。 |
| **AI 智能解读** | 骑行洞察 / 综合评分 / 本次赛段 / 分享文案四类；多供应商配置；流式思考；按活动缓存。 |
| **分享与导出** | 朋友圈 1 图、小红书 4 页、极简手绘；9:16 竖屏视频；GPX；年度分享图。 |
| **设置与 PWA** | 单位 / 主题 / 训练配置 / AI 服务 / 离线地图 / 数据备份 / 安装应用 / 更新日志。 |

## 🖥️ 界面预览

> 截图基于作者 Saul 的真实骑行数据（深色主题）。更多页面见下方折叠相册。

<p align="center">
  <img src="docs/screenshots/骑了么/1-首页.png" alt="仪表盘：本周 / 本月 / 总计与 30 天趋势" width="49%" />
  <img src="docs/screenshots/骑了么/3-数据地图.png" alt="数据地图：轨迹分段着色与多指标曲线联动" width="49%" />
</p>
<p align="center"><sub>仪表盘 · 周 / 月 / 总计与距离趋势 &nbsp;|&nbsp; 数据地图 · 轨迹着色与海拔曲线联动</sub></p>

<p align="center">
  <img src="docs/screenshots/骑了么/5-训练区间.png" alt="训练区间：心率 Z1–Z5 时长与占比" width="49%" />
  <img src="docs/screenshots/骑了么/9-骑行热力图.png" alt="骑行热力图：全部轨迹叠加与 1km 网格覆盖" width="49%" />
</p>
<p align="center"><sub>训练区间 · 心率 Z1–Z5 时长与占比 &nbsp;|&nbsp; 骑行热力图 · 87 条轨迹与 1km 网格</sub></p>

<p align="center">
  <img src="docs/screenshots/骑了么/4-分段详情和爬坡与分段分析.png" alt="分段详情与爬坡分析：5km 分段表与 HC 坡段识别" width="49%" />
  <img src="docs/screenshots/骑了么/16-AI解读.png" alt="骑行洞察与 AI 解读入口" width="49%" />
</p>
<p align="center"><sub>分段与爬坡 · 5km 分段表与 HC 坡段 &nbsp;|&nbsp; 骑行洞察 · 本地结论与 AI 解读入口</sub></p>

<details>
<summary><strong>更多界面截图（13 张）</strong> · 骑行记录 / 统计 / 日历 / 路线图 / 年度回顾 / 导入 / 回放 / 导出 / 分享 / 赛段 / 训练计划 / 表现趋势 / 设置</summary>

<br />

<p align="center">
  <img src="docs/screenshots/骑了么/2-骑行记录页.png" alt="骑行记录：筛选、预设与批量管理" width="49%" />
  <img src="docs/screenshots/骑了么/8-日历.png" alt="骑行日历：距离热力与悬浮详情" width="49%" />
</p>
<p align="center"><sub>骑行记录 · 年份 / 月份筛选、自定义预设与批量修正 &nbsp;|&nbsp; 骑行日历 · 距离 5 档着色与当日详情</sub></p>

<p align="center">
  <img src="docs/screenshots/骑了么/7-统计页面.png" alt="统计：个人纪录、路线分析与设备统计" width="49%" />
  <img src="docs/screenshots/骑了么/10-路线图.png" alt="骑行路线图：相似轨迹归组与次数配色" width="49%" />
</p>
<p align="center"><sub>统计 · 个人纪录 / 路线 / 设备三章（截图时本周无记录） &nbsp;|&nbsp; 骑行路线图 · 相似轨迹归组</sub></p>

<p align="center">
  <img src="docs/screenshots/骑了么/11-年度回顾.png" alt="年度回顾：年度指标与月度距离" width="49%" />
  <img src="docs/screenshots/骑了么/12-同步骑行数据.png" alt="数据导入：Strava / 佳明 / 行者等平台指引" width="49%" />
</p>
<p align="center"><sub>年度回顾 · 年度指标与月度分布 &nbsp;|&nbsp; 数据导入 · 多平台导出指引</sub></p>

<p align="center">
  <img src="docs/screenshots/骑了么/13-在线回放.png" alt="在线回放：1x–128x 变速与实时数据" width="49%" />
  <img src="docs/screenshots/骑了么/14-导出GPX和导出回放视频.png" alt="导出：GPX 与竖屏回放视频参数面板" width="49%" />
</p>
<p align="center"><sub>在线回放 · 1x–128x 变速与实时数据 &nbsp;|&nbsp; 导出 · GPX / 竖屏回放视频</sub></p>

<p align="center">
  <img src="docs/screenshots/骑了么/15-分享素材.png" alt="分享素材：朋友圈 / 小红书规格" width="49%" />
  <img src="docs/screenshots/骑了么/18-赛段页面.png" alt="赛段：作者源空状态" width="49%" />
</p>
<p align="center"><sub>分享素材 · 朋友圈 / 小红书规格与文案 &nbsp;|&nbsp; 赛段 · 作者源空状态（本地建段后可导出 segments.json 发布）</sub></p>

<p align="center">
  <img src="docs/screenshots/骑了么/19-训练计划.png" alt="训练计划：目标赛事与每周投入" width="49%" />
  <img src="docs/screenshots/骑了么/20-表现趋势.png" alt="表现趋势：周训练量、EF 与移动平均" width="49%" />
</p>
<p align="center"><sub>训练计划 · 目标赛事与每周投入 &nbsp;|&nbsp; 表现趋势 · 周训练量、EF 与 4 周移动平均</sub></p>

<p align="center">
  <img src="docs/screenshots/骑了么/21-更多设置页.png" alt="设置：个人信息、AI 服务与离线地图等分区" width="49%" />
</p>
<p align="center"><sub>设置 · 个人信息 / AI 服务 / 离线地图 / 数据管理</sub></p>

</details>

## 🧱 技术栈

| 层 | 选型 |
| --- | --- |
| **前端** | React 19.2 · TypeScript 6（strict）· Vite 8 · React Router 7 |
| **状态管理** | Zustand 5 |
| **本地存储** | Dexie 4（IndexedDB，库名 `cycling-data`） |
| **解析管线** | @garmin/fitsdk 21 · fflate（zip / gzip）· Web Worker · GPX |
| **地图与图表** | Leaflet 1.9 + react-leaflet 5（高德 GCJ-02，OSM 兜底）· Recharts 3 |
| **分享与导出** | modern-screenshot · Canvas · `getDisplayMedia` 标签页录制 |
| **AI** | BYOK · OpenAI 兼容 `/chat/completions` · SSE 流式 |
| **PWA** | vite-plugin-pwa 1（injectManifest + 自研 `src/sw.ts`） |
| **质量保障** | Vitest 4 · Playwright 1.62 · Testing Library · ESLint · GitHub Actions |

## 🏗️ 架构

```mermaid
flowchart LR
  subgraph B["浏览器 · 无后端"]
    F["FIT / FIT.GZ / ZIP"] --> S["归档展开 · fflate"]
    S --> W["Web Worker<br/>@garmin/fitsdk 解析 + 指标计算"]
    W --> D[("IndexedDB · Dexie<br/>activities / activity_chunks / segments")]
    D --> R["React 页面<br/>仪表盘 · 地图 · 统计 · 训练 · 赛段"]
    D --> AI["AI 解读 · BYOK<br/>仅聚合指标"]
    R --> E["分享图 / 竖屏视频 / GPX"]
  end
  AI -->|"直连 /chat/completions"| P["DeepSeek · GLM · Kimi<br/>OpenRouter · OpenAI · Claude"]
  A["构建时作者快照<br/>scripts/build-author-data.ts"] -->|"public/author-data/"| R
  M["push main"] --> CI["GitHub Actions<br/>verify · e2e · 体积门禁 · build"]
  CI --> PG["GitHub Pages"]
```

UI 只依赖 `src/types/activity.ts` 领域模型与 repository 接口；作者源只读、本地源可写，组件统一经 `useActivityRepository()` 取数。FIT SDK 只出现在 `src/fit/`，React 组件不直接调用。

## 🚀 本地运行

环境要求：**Node.js 22+**（CI 使用 Node 22；jsdom 30 依赖的 undici 8 需要 22+）与 npm。

```bash
git clone https://github.com/999bug/cycling-analyzer.git
cd cycling-analyzer
npm install
npm run dev
```

打开 <http://localhost:5173/>。生产环境 basename 为 `/cycling-analyzer/`，开发环境为 `/`。

可选：本地生成作者数据快照，直接体验线上同款「作者的数据」：

```bash
npm run build:author-data   # 解析 author-data/fit/ → public/author-data/，实测约 7s
```

未生成快照时，本地会自动回退到「我的数据」源。

线上地址：<https://999bug.github.io/cycling-analyzer/>

## 🧪 构建与测试

```bash
npm run check               # 提交前快速验证：tsc -b + 改动文件 lint + 相关测试（约 30s）
npm run check:full          # 全量 lint + 全量测试（大改动 / 排查时用）
npm run test                # Vitest 全量：约 180 个测试文件 / 1700+ 用例
npm run lint                # ESLint
npm run build               # tsc -b + vite build
npm run test:e2e            # Playwright 2 条冒烟；首次需 npx playwright install chromium
npm run build:author-data   # 作者数据快照全量重建
npm run check:snapshot-size # 快照产物体积门禁
npm run bench:data-layer    # 数据层基线测量（IndexedDB 实际解出行数 / 点数）
```

测试使用 Vitest + jsdom + fake-indexeddb + Testing Library；页面测试用 MemoryRouter，数据加载支持注入。用户真实骑行数据位于 **gitignored** 的 `private-fixtures/`，不会提交或进入测试。

## 🚀 部署

推送 `main` 自动触发 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)：

| 阶段 | 内容 |
| --- | --- |
| **verify** | `npm ci` → lint → 全量单测 → `npm audit`（非阻塞，只打印结论） |
| **e2e** | 先构建作者快照，再跑 Playwright 2 条冒烟（路由可达 + 深链渲染） |
| **build** | 重建作者快照 → **体积门禁** → `tsc -b && vite build` |
| **deploy** | `build` 与 `e2e` 都通过后发布到 GitHub Pages |

SPA 深链由 `public/404.html` 还原；部署失败时线上保持旧版。e2e 先构建快照，测的是站点真实的作者模式，而不是「无快照降级模式」。

**回滚**：Actions → Deploy GitHub Pages → Run workflow → `ref` 填上一个正常发布的提交 SHA（或标签），即可重新发布那一版，无需 revert 提交。

## 🔒 数据与隐私

| 数据 | 位置 | 是否离开设备 |
| --- | --- | --- |
| **作者 FIT / 快照** | `author-data/` → `public/author-data/` | **公开**（有意分享，含 GPS 轨迹） |
| **访客骑行数据** | 浏览器 IndexedDB（Dexie `cycling-data`） | 否 |
| **AI 请求** | 浏览器 → 你配置的服务商 | 仅聚合指标，无 GPS 点 |
| **AI Key / 解读缓存 / 诊断日志** | localStorage 独立键 | 否，且不随备份导出 |

- **作者数据公开是设计选择**：站点默认展示作者 Saul 的骑行数据，`author-data/` 下的 FIT 原始文件与生成快照（含 GPS 轨迹）随仓库和站点公开可下载。
- **访客数据只在本地**：导入的骑行数据只存于当前浏览器 IndexedDB，与作者数据完全隔离，**永不离开你的设备**。
- **AI 三条红线**：① 请求由你的浏览器直连你自己配置的服务商，无后端代理；② 上文只有聚合指标与本地结论，**GPS 轨迹点与逐点序列绝不出本机**；③ API Key 只存 localStorage 独立键 `cycling-ai-config`，绝不进入 Dexie settings 表，也不随「导出数据」备份外流。未配置 Key 时所有 AI 入口不渲染。
- **构建时预计算**：跨活动全量扫描类功能（热力图轨迹、赛段成绩榜、功率纪录、路线分组）是构建时预计算产物，访客无需下载全部逐点数据。
- **作者数据更新**：向 `author-data/fit/` 提交 `.fit` / `.fit.gz`（可选同步 `activities.csv` 还原标题、描述与估算功率），push 后 CI 自动重建快照。单个坏 FIT 会跳过并告警，全部解析失败才中止。

## 🧰 更多细节

<details>
<summary><strong>数据导入与去重</strong>：目录 / 拖拽 / Strava / 佳明 GDPR</summary>

<br />

- 三种导入方式：选择目录（File System Access API）/ 单文件上传 / 拖拽，支持 `.fit`、`.fit.gz`、`.gpx`、`.zip`。
- **Strava 批量导出**：`.fit.gz` 自动解压，按 `activities.csv` 还原活动原标题、描述与估算功率。
- **佳明 GDPR 导出包**：递归展开内层 `UploadedFiles_*.zip`，按摘要 JSON 的开始时间与 FIT 匹配标题。
- **SHA-256 内容指纹去重**：`.fit` 与 `.fit.gz` 同一活动判重一致；失败文件进入 `files` 台账，可重试。
- Web Worker 后台解析，不阻塞页面；导入期完成运动类型判定（骑行 / 跑步 / 其他），误判可在列表页批量修正。

</details>

<details>
<summary><strong>骑行洞察与活动详情</strong>：报告化首屏 + 十余类数据结论</summary>

<br />

- 报告化首屏：一句话总结 + 4 个固定核心指标 + 至多 2 个动态指标，其余指标折叠为「更多指标」。
- 洞察覆盖后半程衰减、爬升占比、心率漂移、心率-功率耦合、配速波动、长距离、强度档位、GPS 漂移、踏频、变动指数 VI、峰值功率、阈值以上时间、停走与地形构成等，全部由真实数据条件生成。
- 综合评分、成就栏、相似骑行、本次赛段、训练效果、功率曲线（11 档标准时长）、分段 splits、爬坡分析（UCI 分级：HC / 1–4 级）、重命名、GPX 导出。
- 地图支持抽稀、起终点标记、分段着色与全屏；速度 / 心率 / 海拔 / 功率 / 踏频 / 组合图表与地图共享游标。

</details>

<details>
<summary><strong>分享素材</strong>：朋友圈 1 图 / 小红书 4 页 / 两种样式</summary>

<br />

- 一键生成朋友圈（1 图）与小红书（4 页套图：封面 / 路线 / 洞察 / 图表）两种规格。
- 两种样式：**真实界面**直接复用站内真实地图、轨迹与卡片排版（跟随主题）；**极简手绘**纯 Canvas 绘制、无底图零网络请求，快照不可用时自动降级到后者。
- 舞台恒 1080×1440 布局、2× 导出；出图前等待瓦片稳定，成图在本机绘制。

</details>

<details>
<summary><strong>视频导出</strong>：网页内竖屏视频 + 回放录屏技能</summary>

<br />

**网页内生成（访客可用）**：活动详情页 →「生成竖屏视频」，浏览器内录制真实页面并合成 9:16 竖屏 1080×1920；比例 / 时长 / 底图 / 字幕均可选，字幕文案可自定义。优先录制真实页面，失败自动回退内置 Canvas 自绘，无需安装额外工具。

**回放录屏技能（开发工具）**：`.workbuddy/skills/replay-video-record/` 用 Playwright 驱动真实页面全屏回放并录屏，再由 ffmpeg 切片、变速、烧中文字幕成 H.264 MP4。

```bash
npm install
npm run build:author-data   # 生成 public/author-data/activities.json
npx playwright install chromium ffmpeg
npm run dev

# 1) 查活动 ID（作者快照里的活动都可用）
node -e "const a=require('./public/author-data/activities.json');a.slice(0,10).forEach(x=>console.log(x.id,(x.distance/1000).toFixed(1)+'km',x.name))"

# 2) 录屏（30 秒成片 ≈ 运动时长 ÷ 450）
node .workbuddy/skills/replay-video-record/scripts/record-replay.mjs --activity <活动id> --speed 450 --mode 卫星

# 3) 合成成片
node .workbuddy/skills/replay-video-record/scripts/render-video.mjs --take .workbuddy/exports/take-<时间戳> --duration 30
```

录制脚本会临时修改 `src/map/TrackReplay.tsx` 并在结束时自动还原；进程被硬杀留下补丁时，用 `--restore-only` 清理。

</details>

<details>
<summary><strong>热门路线添加工具</strong>：<code>npm run curate</code> 半自动入库</summary>

<br />

站点「热门路线」的几何全部由脚本从 OSM 路网产出（Dijkstra 选路 + 抽稀），路线数据带三级来源标注。添加一条新路线不需要手写坐标：

```bash
# 1) 写需求单 JSON（字段见 scripts/curate-route.mjs 头部注释）
# 2) 试运行：只写 .tmp/curate/<id>/，不动网站代码
npm run curate -- 我的需求单.json --dry

# 3) 打开 .tmp/curate/<id>/preview.html 审核线形
# 4) 确认后正式入库（自动合并几何 + 追加数据条目 + 登记测试断言）
npm run curate -- 我的需求单.json

# 5) 验证并提交
npx tsc -b && npx vitest run tests/features/curatedRoutes/

# 批量添加：需求单数组文件，支持 --only / --from / --dry / --delay
node scripts/curate-batch.mjs --specs 我的需求单数组.json
```

需求单示例：

```json
{
  "id": "wts",
  "region": "shenzhen",
  "name": "梧桐山",
  "area": "罗湖",
  "via": ["梧桐山北路@深圳", "好汉坡@深圳"],
  "declaredKm": 6.3,
  "declaredElevM": 533,
  "difficulty": 4,
  "source": { "text": "野途网爬坡赛段", "grade": "B" },
  "desc": "深圳市区最近的硬核爬坡。",
  "tips": "夏季高温建议清晨出发。"
}
```

脚本内置地名定位（Nominatim / Photon 双源 + 地区偏置消歧）、Overpass 路网拉取（缓存优先 + 镜像轮询重试）、隧道 / 土路 / 干线例外自动探测；无权威爬升口径时走 SRTM 90m 高程估算并在来源行注明口径。人工只需把关两件事：**来源等级真实性**（A 官方 / B 权威媒体 / C 社区码表，没有来源的里程不允许上线）与**预览线形审核**。

</details>

<details>
<summary><strong>数据管理与 PWA</strong>：备份 / 双数据源 / 离线安装</summary>

<br />

- IndexedDB 本地持久化，刷新不丢失；JSON 数据导出 / 导入备份（迁移到其他电脑；AI Key 与解读缓存不随备份外流）。
- 公里 / 英里、12h / 24h 单位偏好；深色 / 浅色主题；可选保存原始 FIT 文件字节。
- 删除单条记录 / 清空全部数据（二次确认，并说明影响范围）。
- **双数据源切换**：侧边栏「Saul 的数据 / 我的数据」；作者数据可设为「有本地数据时自动隐藏」（默认），把它当空状态示例。
- PWA 可安装、离线可用；底部导航直达仪表盘 / 记录 / 统计 / 路线，其余页面收进「更多」；移动端抽屉侧边栏、指标卡与图表窄屏重排、地图伪全屏。
- SW 静默更新：导航网络优先，刷新一次必得最新版本。
- 右下角常驻反馈入口，扫码或点击填写在线表单（无需 GitHub 账户，国内直连可达）。

</details>

## 📁 项目结构

```text
cycling-analyzer/
├─ src/
│  ├─ app/            # App 壳与 15 条路由
│  ├─ pages/          # 15 个页面组件
│  ├─ features/       # 20 个业务功能域（导入 / 分析 / AI / 分享…）
│  ├─ fit/            # decoder → normalizer → calculator + Web Worker
│  ├─ storage/        # Dexie 仓库、作者快照客户端、缓存与迁移
│  ├─ map/ charts/    # Leaflet 与 Recharts 封装
│  ├─ stores/         # Zustand 状态
│  └─ types/          # 领域模型（唯一跨层契约）
├─ author-data/       # 作者 FIT / activities.csv（公开数据源）
├─ scripts/           # 快照构建、路线策展、体积门禁
├─ tests/ e2e/        # Vitest 单测 + Playwright 冒烟
├─ public/            # 静态资源与构建期作者快照
└─ docs/              # 架构、进度、设计、截图
```

## 📚 项目文档

| 文档 | 内容 |
| --- | --- |
| [功能状态与开发进度](docs/PROGRESS.md) | 进行中任务、未实现工作项、架构约定 |
| [架构总览](docs/架构总览.md) | 分层架构、导入数据流、AI 与分享出图链路、存储模型、地图与瓦片 |
| [产品规格说明](docs/个人骑行数据分析网站——Agent%20开发规格说明.md) | 产品目标、功能规格与验收口径 |
| [设计系统规划](docs/设计系统规划.md) | 设计令牌、组件与视觉规范 |
| [数据层重构方案](docs/数据层重构方案.md) | IndexedDB 分片、迁移与性能实测 |
| [历史归档 2026-08](docs/archive/PROGRESS-archive-2026-08.md) · [2026-09](docs/archive/PROGRESS-archive-2026-09.md) | 已完成功能明细 |

## 📄 License

[MIT](LICENSE) © 2026 999bug —— 本项目为个人开源项目，仅供学习与个人使用。

---

<p align="center">
  如果骑了么对你有帮助，欢迎点一个 ⭐ Star。
</p>
