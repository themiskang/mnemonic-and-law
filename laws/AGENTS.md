# laws
> L2 | Parent: [站点入口](../AGENTS.md)

- laws-app.js 读取清单和法规数据，呈现目录、法条、搜索结果及引用弹窗。路由支持长形式 `#/laws/<fid>`（fid 为完整中文标题）与短形式 `#/laws/~<序号>`（序号按 manifest 顺序，1-based），两者及纯数字均兼容。
- laws-manifest.js 提供法规标识、标题、分类和引用路径。
- laws-all.js 提供全库数据供全文搜索按需加载。
- laws-刑法.js 提供刑法分卷。
- laws-刑诉.js 提供刑诉分卷。
- laws-劳动法.js 提供劳动法分卷。
- laws-商法.js 提供商法分卷。
- laws-国际法.js 提供国际法分卷。
- laws-宪法.js 提供宪法分卷。
- laws-总览.js 提供总览分卷。
- laws-民法典.js 提供民法典分卷。
- laws-民诉.js 提供民诉分卷。
- laws-环境资源法.js 提供环境资源法分卷。
- laws-知识产权法.js 提供知识产权法分卷。
- laws-经济法.js 提供经济法分卷。
- laws-罪名解释.js 提供罪名解释分卷。
- laws-职业道德.js 提供职业道德分卷。
- laws-行政法.js 提供行政法分卷。
- AGENTS.md 记录本模块成员及依赖。

法规数据由源站导出。

[PROTOCOL]: Update this header on change, then check AGENTS.md
