# 法考知识库
HTML + CSS + JavaScript。通过 URL 哈希在口诀总集和法律法规库之间切换。将完整目录作为静态站点提供，或直接打开 index.html。

- README.md 说明站点功能、运行方式、目录结构和许可范围。
- LICENSE 提供前端代码和脚本的 MIT 许可文本。
- index.html 提供站点入口、847 张口诀卡及两页的交互控件。
- ui/ 提供界面样式、站点导航及口诀交互。见 [ui 模块](ui/AGENTS.md)。
- laws/ 提供法规清单、分卷数据及法规交互。见 [laws 模块](laws/AGENTS.md)。
- tests/ 包含零依赖回归脚本。运行 `node tests/verify-site.mjs` 校验站点。
- .gitignore 排除 `.DS_Store`。
