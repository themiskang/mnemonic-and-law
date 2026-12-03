# 法考知识库 · 口诀总集与法律法规库

`mnemonic-and-law` 是面向法考复习的纯静态站点，使用 HTML、CSS 和 JavaScript，零构建、零外部依赖。可双击 `index.html` 通过 `file://` 离线打开，也可托管在 GitHub Pages。

## 核心功能

- **口诀总集**覆盖八科，共 **847 张**口诀卡。刑法 154 张、民法 95 张、刑诉 109 张、民诉 59 张、行政法 176 张、理论法 96 张、三国法 88 张、商经知 70 张。支持关键词搜索、按未掌握或收藏筛选、多行站内笔记和学习进度统计。抽背时按 `空格` 显示释义，按 `回车` 或 `→` 切到下一张。学习数据仅保存在当前浏览器的 `localStorage`，支持导出和导入 JSON 备份。
- **法律法规库**收录 **370 份**法规资料，分为 **15 个**按需加载的分卷，共 **22,418 条**检索索引。支持全文检索、当前法规内检索和多关键词组合搜索。点击条文双链可打开弹窗对照阅读，也可用本法目录跳转。
- **阅读体验**支持浅色和深色主题，防止深色主题首屏闪白。可用 `A−` 和 `A+` 调节字号。两种主题均以白底黑字排版打印。站点提供基础键盘操作和无障碍支持。

## 快速使用

1. **离线打开**。下载并解压完整目录，双击其中的 `index.html`。
2. **本地 HTTP**。用任意静态 HTTP 服务提供项目根目录。例如在项目根目录运行 `python3 -m http.server 8000 --bind 127.0.0.1`，然后打开 `http://127.0.0.1:8000/`。
3. **GitHub Pages**。在仓库的 **Settings → Pages** 中选择 **Deploy from a branch**，将发布源设为 `main` 分支的 `/(root)` 并保存。部署完成后，从 Pages 设置页打开站点链接。[GitHub Pages 配置指南](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

在项目根目录运行回归门禁。

```sh
node tests/verify-site.mjs
```

## 目录结构

| 路径 | 用途 |
| --- | --- |
| `index.html` | 站点入口、口诀卡和两页的界面控件 |
| `ui/` | 阅读样式、站点导航、口诀交互和本地图标字体 |
| `laws/` | 法规清单、分卷数据、法规阅读和检索 |
| `tests/verify-site.mjs` | 零依赖回归门禁 |
| `AGENTS.md` | 项目结构和模块索引 |

## 许可

项目前端代码和脚本采用 [MIT License](LICENSE)。图标字体使用 Bootstrap Icons 1.11.3，许可见 [ui/icons-LICENSE.txt](ui/icons-LICENSE.txt)。口诀和法条学习资料仅用于个人学习交流，不作任何商业用途。
