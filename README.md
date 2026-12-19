# 声忆 · 初中历史 / 道法开口背诵闪卡

一款纯前端、零后端依赖、专为手机 / 平板 / 电脑打造的“主动口述式”背诵闪卡应用。核心流程：**读题 → 输入法语音口述（或直接翻卡自查）→ 按采分点自动比对与雷区辨析 → 人工修正 → 本地间隔复习与学习报告**。

---

## 核心特性

1. **一屏实体闪卡体验（移动端优先）**
   - `h-dvh` 单屏锁定，无需反复下拉；支持学科（历史 / 道法）、单元下拉、可点击 `#标签` 三级筛选。
   - **上滑跳过，留到最后**：遇到陌生题上滑（或点「留到最后」），自动排到当前队列末尾并标记「留后攻克」，彻底避开手机浏览器左右滑触发后退的误操作。
   - **双轨背诵**：既可直接点输入框用系统 / 微信 / 讯飞输入法语音听写并自动判分，也可读题后直接翻卡对照标准采分点自查。

2. **离线口语去噪与采分点比对引擎**（[src/engine/](file:///home/ysbg/deps/review/src/engine/)）
   - 本地打包 `pinyin-pro`，核心算法 100% 离线运行。
   - 符号清洗 + 智能数字归一化（4 位年份逐位转如 `1898 → 一八九八`，届次按读法转如 `11届 → 十一届`）+ 口语水词过滤（严禁误删“不、非、无、没有”等否定词）。
   - 平翘舌（`zh/ch/sh → z/c/s`）与前后鼻音（`ang/eng/ing → an/en/in`）默认容错；设置中提供「南方口音容错（`l/n` 不分）」开关。
   - **雷区词优先拦截 + 口误自纠**：命中易混词给出红波浪线与辨析说明；若学生改口说出正确表述且位置在雷区词之后，自动解除拦截。
   - **防误杀人工修正**：任意漏背或雷区条目可一键点击「背对了」，实时重算得分率。

3. **本地存储、间隔复习与学习报告**
   - 基于 `Dexie (IndexedDB)` + `localStorage`，零登录即开即用，支持一键导出 / 导入（合并或覆盖）JSON 备份。
   - 间隔调度：存在漏点或雷区则 1 天后巩固；全部掌握按 `1 → 3 → 7 → 14` 天递增。
   - **防挂机背诵计时 & 成果报告**：仅前台活跃时累计今日 / 总时长，点击顶栏时长徽章即可查看分学科正确率、Top 5 薄弱踩雷榜（支持一键「去攻克」）并一键复制今日战报。

4. **内置八年级上册全量题库（153 题）**
   - **历史**：75 题（第 1 课 ~ 第 21 课，7 个单元全覆盖）— [src/data/subjects/history.json](file:///home/ysbg/deps/review/src/data/subjects/history.json)
   - **道法**：78 题（第 1 课 ~ 第 12 课，4 个单元全覆盖）— [src/data/subjects/ethics.json](file:///home/ysbg/deps/review/src/data/subjects/ethics.json)

---

## 目录结构

```text
├── index.html
├── vite.config.ts                     # Vite + Tailwind v4 + Vitest（base: './'）
├── scripts/build-single.mjs           # 单文件离线 HTML 打包脚本
├── .github/workflows/deploy.yml       # GitHub Pages 自动构建发布工作流
├── docs/
│   └── 题库制作规范与AI拆题提示词.md    # 题库 JSON 规范、避坑经验与 AI 拆题模板
└── src/
    ├── main.ts                        # 闪卡主界面、上滑手势、计时器、学习报告弹窗
    ├── style.css                      # Tailwind 样式与雷区红波浪线样式
    ├── types.ts                       # 核心数据模型定义
    ├── engine/
    │   ├── normalizer.ts              # 口语去噪、数字归一化、拼音映射与原文位置追踪
    │   ├── matcher.ts                 # 雷区词拦截、口误自纠、短词精确/长词滑动窗口 LCS 匹配
    │   └── matcher.test.ts            # 12 项自动化单元测试（含全量题库 100% 命中自检）
    ├── data/
    │   ├── demoCards.ts               # 内置题库聚合与版本升级标记（SEED_VERSION）
    │   └── subjects/
    │       ├── history.json           # 八上历史全量 75 题
    │       └── ethics.json            # 八上道法全量 78 题
    └── storage/
        └── db.ts                      # IndexedDB 存储、复习间隔调度、时长持久化、JSON 导入导出
```

---

## 本地开发、测试与发布

```bash
# 安装依赖
npm install

# 启动本地开发服务器（局域网手机/iPad 可访问）
npx vite --host

# 运行单元测试（含全量题库自检）
npm test

# 构建生产静态文件（输出至 dist/）
npm run build

# 构建单文件离线版（生成 dist/声忆.html，双击即可打开无需服务器）
npm run build:single
```

### 在线托管建议（私有仓库友好）
- **Cloudflare Pages（推荐）**：直接连接本 Git 仓库，构建命令填 `npm run build`，输出目录填 `dist`，免费支持私有仓库与自动 HTTPS。
- **自有 Linux 主机 + Caddy 2**：将 `dist/` 目录交给 Caddy 静态托管即可。

---

## 扩展新学期 / 新章节题库

新材料转题库的完整规范与可直接复用的 AI 提示词模板见：[docs/题库制作规范与AI拆题提示词.md](file:///home/ysbg/deps/review/docs/题库制作规范与AI拆题提示词.md)。
