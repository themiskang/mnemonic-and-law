/* [INPUT]: 法规清单、本地法规脚本、位置哈希和搜索输入。
 * [OUTPUT]: 法规阅读、按需加载、条文检索、目录定位与引用弹窗。
 * [POS]: laws 的界面控制器。以清单标识统一分卷数据。按视图保留阅读 DOM。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 * laws-app.js — 法律法规库前端逻辑（独立 IIFE，与口诀页 JS 完全隔离）
 * 数据加载：<script> 标签按需注入（file:// 双击可用，零 fetch）
 * 路由：    #/laws / #/laws/<fid> / #/laws/<fid>/<anchor>
 *          短形式：#/laws/~<序号> / #/laws/~<序号>/<anchor>（序号按 manifest 顺序，
 *          因 fid 是完整中文标题、URL 编码后过长；长形式继续兼容，纯数字也支持）
 * 双链：    wikilink [[path#^anchor|label]] → 可点击跳转（法规内部）
 */
(function () {
  var state = {
    manifest: window.LAWS_MANIFEST || { groups: {}, order: [] },
    loadedDirs: Object.create(null),    // dir -> 1
    lawData: Object.create(null),       // fid -> law
    dirOf: Object.create(null),         // fid -> 已加载目录
    manifestDirOf: Object.create(null), // fid -> 清单目录
    pathFid: Object.create(null),       // vault path -> fid
    fidAlias: Object.create(null),      // 分卷旧 fid -> 清单 fid
    entries: [],          // 条文可读文本和对应锚点
    renderedFid: "",
    viewMode: "",
    q: "",
    scope: "all",         // "all" 全库 | "law" 当前法规
    curFid: ""            // 当前打开的法规 fid（law 模式搜索范围）
  };
  var el = {};
  var loading = {};       // dir -> Promise
  var isComposing = false;
  var LAWS_HASH_RE = /^#\/laws(?:\/|$)/i;
  // ---------- 短链接：fid ↔ ~序号（按 manifest 固定顺序，1-based）----------
  // 目的：法规 fid 是完整中文标题，URL 编码后极长；对外分享用 #/laws/~12 这种短形式。
  // 长链接完全兼容，不作废。
  var fidToShort = Object.create(null); // fid -> "~12"
  var shortToFid = Object.create(null); // "~12" -> fid
  // 生成对外短形式；找不到则回退原 fid
  function shortOf(fid) { return fidToShort[fid] || fid; }
  // 解析用户输入：支持 ~12 / 12 / 原 fid
  function resolveShort(input) {
    if (!input) return input;
    var key = /^\d+$/.test(input) ? "~" + input : input;
    return shortToFid[key] || state.fidAlias[input] || input;
  }
  // ---------- 左侧目录：目录组 → 八学科 ----------
  var SUBJECT_ORDER = ["总览", "刑法", "民法", "刑事诉讼法", "民事诉讼法",
    "行政法与行政诉讼法", "理论法", "三国法", "商经知"];
  // 16 个目录组 → 8 学科映射；同主题的"XX总览"归到对应学科，"法律法规总览"留"总览"组
  // 「刑事附件」目录已在 build_laws.py 中合并到「刑法」（同一数据文件），此处只保留剩下的 16 个 dir。
  var SUBJECT_MAP = {
    "总览": "总览", "法律法规总览": "总览",
    "刑法": "刑法", "罪名解释": "刑法", "量刑": "刑法",
    "刑法总览": "刑法", "刑事附件总览": "刑法", "量刑总览": "刑法",
    "民法典": "民法", "民法典总览": "民法",
    "刑诉": "刑事诉讼法", "刑诉总览": "刑事诉讼法",
    "民诉": "民事诉讼法", "民诉总览": "民事诉讼法",
    "行政法": "行政法与行政诉讼法", "行政法总览": "行政法与行政诉讼法",
    "宪法": "理论法", "宪法总览": "理论法", "职业道德": "理论法", "职业道德总览": "理论法",
    "国际法": "三国法", "国际法总览": "三国法",
    "商法": "商经知", "经济法": "商经知", "知识产权法": "商经知",
    "劳动法": "商经知", "环境资源法": "商经知",
    "商法总览": "商经知", "经济法总览": "商经知", "知识产权法总览": "商经知",
    "劳动法总览": "商经知", "环境资源法总览": "商经知"
  };
  // ---------- 工具 ----------
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function safeDecode(s) {
    try { return decodeURIComponent(s); }
    catch (e) { return s; }
  }
  function normKey(s) { return String(s).replace(/\s+/g, ""); }
  function blockId(block, index) { return block.id || "p" + (index + 1); }
  function groupByKey(list, fn) {
    if (typeof Object.groupBy === "function") return Object.groupBy(list, fn);
    var groups = Object.create(null);
    for (var i = 0; i < list.length; i++) {
      var key = fn(list[i], i);
      (groups[key] = groups[key] || []).push(list[i]);
    }
    return groups;
  }
  function debounce(fn, ms) {
    var t = null;
    return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms); };
  }
  // 反向索引：fid -> path（多数罪名解释 fid = 文件名原文，vault wikilink 经常直接用 fid）
  function buildFidIndex() {
    state.pathByFid = Object.create(null);
    state.titleToFid = Object.create(null);
    var n = 0;
    (state.manifest.order || []).forEach(function (dir) {
      (state.manifest.groups[dir] || []).forEach(function (m) {
        if (!m || !m.fid) return;
        var key = "~" + (++n);
        if (!fidToShort[m.fid]) { // 同名只取第一次
          fidToShort[m.fid] = key;
          shortToFid[key] = m.fid;
        }
        state.pathByFid[m.fid] = m.path;
        state.manifestDirOf[m.fid] = dir;
        if (m.path) state.pathFid[m.path] = m.fid;
        if (m.title && !state.titleToFid[m.title]) state.titleToFid[m.title] = m.fid;
      });
    });
  }
  // ---------- 按目录读取，保留 file:// 离线入口 ----------
  function scriptData(path, read) {
    return new Promise(function(resolve, reject){
      var script = document.createElement("script");
      script.src = path;
      script.onload = script.onerror = function(e){
        script.remove();
        if (e.type === "error") { reject(new Error("无法读取 " + path)); return; }
        var data = read();
        if(data) resolve(data); else reject(new Error("数据缺失"));
      };
      document.head.appendChild(script);
    });
  }
  function register(dir, data) {
    if(state.loadedDirs[dir]) return;
    data.laws.forEach(function(law){
      var fid = (law.path && state.pathFid[law.path]) || law.fid;
      if (law.fid !== fid) state.fidAlias[law.fid] = fid;
      if (state.lawData[fid]) return;
      state.lawData[fid] = law;
      state.dirOf[fid] = dir;
      if (law.path && !state.pathFid[law.path]) state.pathFid[law.path] = fid;
      var rows = law.type === "law" ? law.articles : law.blocks;
      (rows || []).forEach(function(row, index){
        var text = law.type === "law" ? (row.num || "") + (row.title || "") + (row.paras || []).join("") : row.text;
        if (!text) return;
        text = stripWikiMarkup(text);
        state.entries.push({fid:fid, id:blockId(row, index), text:text, query:text.toLowerCase(), num:row.num || ""});
      });
    });
    state.loadedDirs[dir] = 1;
    if (state.manifest.order.every(function (d) { return state.loadedDirs[d]; })) state.allLoaded = true;
    el.left.querySelectorAll(".laws-li.lazy").forEach(function (a) {
      if (a.dataset.dir === dir) a.classList.remove("lazy");
    });
    updateSearchInfo();
  }
  function loadDir(dir) {
    if(state.loadedDirs[dir]) return Promise.resolve();
    if(!dir) return Promise.reject(new Error("目录不存在"));
    if(!loading[dir]){
      loading[dir] = scriptData("laws/laws-" + dir + ".js", function(){return window["LAWS_" + dir];})
        .then(function(data){ register(dir, data); })
        .finally(function(){delete loading[dir];});
    }
    return loading[dir];
  }
  function loadAll() {
    if(state.allLoaded) return Promise.resolve();
    if(!state.loadingAll){
      state.loadingAll = scriptData("laws/laws-all.js", function(){return window.LAWS_ALL;})
        .then(function(all){Object.keys(all.dirs).forEach(function(d){register(d, all.dirs[d]);});})
        .catch(function(){ return Promise.all(state.manifest.order.map(loadDir)); })
        .then(function(){state.allLoaded=true; updateSearchInfo();})
        .finally(function(){state.loadingAll=null;});
    }
    return state.loadingAll;
  }
  // ---------- 渲染：左列表（按八学科分组，总览置顶）----------
  // 所有"X总览"散件（不论学科）一律归到「总览」组，不再分散到各学科
  // 「总览」组按子目录折叠：法律法规总览放最前 + 其他分科总览放 laws-sub
  function renderLeft() {
    var items = (state.manifest.order || []).flatMap(function (dir) {
      return (state.manifest.groups[dir] || []).map(function (law) { return { law: law, dir: dir }; });
    });
    var bucket = groupByKey(items, function (item) { return SUBJECT_MAP[item.dir] || item.dir; });
    // 「分科总览」fid → 所属学科（用于「总览」组内按学科排序 + 学组徽标）
    var OVERVIEW_SUBJ = {
      "刑事附件总览": "刑法", "刑法总览": "刑法", "量刑总览": "刑法", "罪名解释总览": "刑法",
      "刑诉总览": "刑事诉讼法",
      "民诉总览": "民事诉讼法",
      "行政法总览": "行政法与行政诉讼法",
      "宪法总览": "理论法", "职业道德总览": "理论法",
      "国际法总览": "三国法",
      "商法总览": "商经知", "经济法总览": "商经知",
      "知识产权法总览": "商经知", "劳动法总览": "商经知",
      "环境资源法总览": "商经知",
      "民法典总览": "民法"
    };
    function itemHtml(item) {
      var m = item.law, dir = item.dir;
      var badge = m.type === "index" ? '<span class="laws-badge idx">索引</span>'
        : m.type === "short" ? '<span class="laws-badge sh">短</span>'
        : m.type === "fulltext" ? '<span class="laws-badge ft">全文</span>' : "";
      return '<a class="laws-li' + (state.loadedDirs[dir] ? "" : " lazy") + '" href="#/laws/' + esc(shortOf(m.fid)) +
        '" data-fid="' + esc(m.fid) + '" data-dir="' + esc(dir) + '">' +
        badge + '<span>' + esc(m.title) + '</span></a>';
    }
    var html = "";
    SUBJECT_ORDER.forEach(function (sub) {
      var laws = bucket[sub];
      if (!laws) return;
      // 学组默认折叠。普通学组平铺法规。
      html += '<div class="laws-grp closed"><div class="laws-grp-h" data-subj="' + esc(sub) + '">' +
        '<span class="laws-grp-arrow">▾</span>' + esc(sub) + ' <em>' + laws.length + '</em></div><div class="laws-grp-list">';
      // 「总览」组特殊布局：法律法规总览置顶 + 14 个分科总览按学科 laws-sub 展开平铺
      // （子目录默认全部展开，用户进站可见全 8 学科总览）
      if (sub === "总览") {
        var bySubj = groupByKey(laws, function (item) {
          var fid = item.law.fid;
          return fid === "法律法规总览" ? "总览" : OVERVIEW_SUBJ[fid] || "其他";
        });
        var main = bySubj["总览"];
        if (main) html += itemHtml(main[main.length - 1]);
        // 按 SUBJECT_ORDER 顺序展开各 laws-sub（默认 expanded）
        SUBJECT_ORDER.slice(1).concat("其他").forEach(function (s) {
          var ls = bySubj[s];
          if (!ls) return;
          if (s !== "其他") ls.sort(function (a, b) { return a.law.fid.localeCompare(b.law.fid, "zh"); });
          html += '<div class="laws-sub"><div class="laws-sub-h" data-subj="' + esc(s) + '">' +
            '<span class="laws-sub-arrow">▾</span>' + esc(s) + ' <em>' + ls.length + '</em></div><div class="laws-sub-list">';
          html += ls.map(itemHtml).join("") + '</div></div>';
        });
      } else {
        html += laws.map(itemHtml).join("");
      }
      html += "</div></div>";
    });
    el.left.innerHTML = html;
    el.left.querySelectorAll(".laws-grp-h, .laws-sub-h").forEach(function(h){
      h.setAttribute("role","button");
      h.tabIndex = 0;
      h.setAttribute("aria-expanded", String(!h.parentNode.classList.contains("closed")));
      h.onclick = function(){h.setAttribute("aria-expanded", String(!h.parentNode.classList.toggle("closed")));};
      h.onkeydown = function(e){if(e.key === "Enter" || e.key === " "){e.preventDefault();h.click();}};
    });
  }
  function dirOfFid(fid) {
    return state.dirOf[fid] || state.manifestDirOf[fid] || "";
  }
  // ---------- 渲染：法规阅读 ----------
  function renderLaw(fid) {
    var law = state.lawData[fid];
    if (!law) { el.mid.hidden = true; el.right.innerHTML = '<div class="laws-ph">法规数据未加载。</div>'; return; }
    var articles = law.articles || [], blocks = law.blocks || [], sections = law.sections || [];
    var hasBody = articles.length || blocks.length;
    // 中栏：目录树
    var midHtml = '<div class="laws-mid-title">' + esc(law.title) + "</div>";
    var toc = hasBody ? renderToc(law.toc || [], fid, 0) : { html: "", anchor: null };
    midHtml += toc.html;
    if (!toc.anchor && hasBody && sections.length) {
      midHtml += '<div class="laws-sec-tree">' + sections.map(function (s) {
        var pad = s.kind === "编" || s.kind === "分编" ? 0 : s.kind === "章" ? 12 : s.kind === "节" ? 24 : 36;
        return '<a class="laws-sec" href="#/laws/' + esc(shortOf(fid)) + "/" + esc(s.id) +
          '" data-anchor="' + esc(s.id) + '" style="padding-left:' + pad + 'px">' + esc(s.label) + "</a>";
      }).join("") + "</div>";
    }
    el.mid.hidden = !(hasBody && (toc.anchor || sections.length));
    el.mid.innerHTML = midHtml;
    // 右栏
    var head = '<div class="laws-head"><h2>' + esc(law.title) + "</h2>" + metaChips(law.meta || {}, law) + "</div>";
    var body = "";
    if (!hasBody) {
      body = '<div class="laws-ph">该法规当前仅收录目录与元信息，正文条文暂未导入。</div>';
    } else if (law.type === "law") {
      // 按章节顺序输出：每节先出 banner（锚点容器）再出该节条文，保证编/章/节任意目录项都能定位
      var artBySec = groupByKey(articles, function (a) { return a.sec || ""; });
      var artHtml = function (a) {
        return '<article class="laws-art" id="l-' + esc(fid) + "-" + esc(a.id) + '">' +
          (a.num ? '<span class="laws-num">' + esc(a.num) + "</span>" : "") +
          (a.title ? '<span class="laws-atitle">【' + esc(a.title) + "】</span>" : "") +
          a.paras.map(function (p) { return '<p class="laws-p">' + renderText(p, fid) + "</p>"; }).join("") +
          "</article>";
      };
      sections.forEach(function (s) {
        body += '<div class="laws-sec-banner" id="l-' + esc(fid) + "-" + esc(s.id) + '">' + esc(s.label) + "</div>";
        (artBySec[s.id] || []).forEach(function (a) { body += artHtml(a); });
        delete artBySec[s.id];
      });
      (artBySec[""] || []).forEach(function (a) { body += artHtml(a); }); // 无章节归属的条文
    } else {
      blocks.forEach(function (b, i) {
        var id = blockId(b, i);
        if (b.kind === "heading") {
          body += '<h3 class="laws-blk-h" id="l-' + esc(fid) + "-" + esc(id) + '">' + esc(b.text) + "</h3>";
        } else if (b.kind === "table") {
          body += '<div class="table-scroll" id="l-' + esc(fid) + '-' + esc(id) + '">' + renderTable(b.text, fid) + '</div>';
        } else {
          body += '<p class="laws-p" id="l-' + esc(fid) + "-" + esc(id) + '">' + renderText(b.text, fid) + "</p>";
        }
      });
    }
    el.right.innerHTML = head + body;
    el.right.scrollTop = 0;
  }
  function findSec(law, secId) {
    return secId && (law.sections || []).find(function (s) { return s.id === secId; });
  }
  function renderToc(nodes, fid, depth) {
    var html = "", firstAnchor = null;
    nodes.forEach(function (n) {
      var children = renderToc(n.children || [], fid, depth + 1);
      var anchor = tocAnchor(n.target, fid, n.label) || children.anchor;
      var label = esc(n.label);
      var item = anchor ? '<a class="laws-sec" href="#/laws/' + esc(shortOf(fid)) + "/" + esc(anchor) +
        '" data-anchor="' + esc(anchor) + '">' + label + "</a>"
        : '<span class="laws-toc-label">' + label + "</span>";
      html += '<div class="laws-toc-item" style="padding-left:' + (depth * 14 + 8) + 'px">' +
        item + "</div>" + children.html;
      firstAnchor = firstAnchor || anchor;
    });
    return { html: html, anchor: firstAnchor };
  }
  function namedAnchor(law, label) {
    var key = normKey(label);
    return (law.anchors && law.anchors[key]) || key;
  }
  function hasAnchor(law, anchor) {
    return !!anchor && ((law.articles || []).some(function (a) { return a.id === anchor; }) ||
      !!findSec(law, anchor) || (law.blocks || []).some(function (b, i) { return blockId(b, i) === anchor; }));
  }
  function tocAnchor(target, fid, label) {
    var law = state.lawData[fid];
    if (!law) return null;
    var ref = (target || "").match(/^#(\^)?(.+)$/);
    var anchor = ref && (ref[1] ? ref[2] : namedAnchor(law, ref[2].split("#").pop()));
    if (hasAnchor(law, anchor)) return anchor;
    var key = normKey(label);
    var article = (law.articles || []).find(function (a) { return normKey(a.num) === key; });
    if (article) return article.id;
    var section = (law.sections || []).find(function (s) { return normKey(s.label) === key; });
    if (section) return section.id;
    var blocks = law.blocks || [];
    var index = blocks.findIndex(function (b) { return b.kind === "heading" && normKey(b.text) === key; });
    if (index !== -1) return blockId(blocks[index], index);
    // 源目录和正文标题的截断位置不同。前缀必须唯一，防止跳到同名章节。
    var prefix = key.split("[[")[0].replace(/…$/, "");
    if (!prefix || prefix === key) return null;
    var matches = blocks.map(function (b, i) {
      var name = normKey(b.text);
      return b.kind === "heading" && name && (name.startsWith(prefix) || prefix.startsWith(name)) ? blockId(b, i) : null;
    }).filter(Boolean);
    return matches.length === 1 ? matches[0] : null;
  }
  function metaChips(meta, law) {
    var keys = [["发文字号", "文号"], ["制定机关"], ["发布日期", "发布", "通过日期"],
      ["施行日期", "施行"], ["效力状态", "效力", "时效性"], ["版本"]];
    var html = keys.map(function (aliases) {
      var key = aliases.find(function (k) { return meta[k]; });
      return key ? '<span class="laws-chip">' + esc(key) + "：" + esc(String(meta[key]).slice(0, 60)) + "</span>" : "";
    }).join("");
    if (law.type === "law") html += '<span class="laws-chip">条数：' + (law.articles || []).length + "</span>";
    return html ? '<div class="laws-chips">' + html + "</div>" : "";
  }
  function renderTable(text, fid) {
    var lines = text.split("\n").filter(function (l) { return l.trim().startsWith("|"); });
    if (!lines.length) return "";
    // 关键：markdown 表格 cell 内字面 | 以 \| 转义存储（build_laws.py 保留原样）。
    // 切分前先用占位符保护 \|，避免 wikilink 的 alias 分隔符被误当列分隔符拆断。
    var PLACE = "\u0001";
    var protect = function (l) { return l.replace(/\\\|/g, PLACE); };
    var unprotect = function (c) { return c.replace(new RegExp(PLACE, "g"), "|"); };
    var html = '<table class="laws-table"><thead><tr>';
    protect(lines[0]).split("|").slice(1, -1).forEach(function (c) { html += "<th>" + esc(unprotect(c.trim())) + "</th>"; });
    html += "</tr></thead><tbody>";
    for (var i = 1; i < lines.length; i++) {
      var l = lines[i];
      if (l.replace(/[|\s:—-]/g, "") === "") continue; // 跳过分隔行 |---|
      var cells = protect(l).split("|").slice(1, -1);
      if (!cells.length) continue;
      html += "<tr>";
      cells.forEach(function (c) {
        var cell = unprotect(c.trim()).replace(/\*\*/g, ""); // 去 markdown 粗体标记
        html += "<td>" + renderText(cell, fid) + "</td>";
      });
      html += "</tr>";
    }
    return html + "</tbody></table>";
  }
  // ---------- wikilink 解析 ----------
  var WLINK_RE = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
  function stripWikiMarkup(s) {
    return s.replace(/\\\|/g, "|").replace(WLINK_RE, function (_, target, label) {
      return label || target.split("#")[0].split("/").pop() || target.split("#").pop().replace(/^\^/, "");
    });
  }
  function cnToInt(str) {
    if (/^\d+$/.test(str)) return Number(str);
    var digits = "零一二三四五六七八九";
    var units = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
    var total = 0, group = 0, digit = 0;
    for (var c of str.replace(/〇/g, "零").replace(/两/g, "二")) {
      if (c === "万") {
        total += (group + digit || 1) * units[c];
        group = digit = 0;
      } else if (units[c]) {
        group += (digit || 1) * units[c];
        digit = 0;
      } else {
        digit = digits.indexOf(c);
        if (digit < 0) return NaN;
      }
    }
    return total + group + digit;
  }
  function findArticleByAnchor(law, anchor) {
    var articles = law.articles || [];
    var exact = articles.find(function (a) { return a.id === anchor; });
    if (exact || !anchor || findSec(law, anchor)) return exact;
    var tail = anchor.match(/(\d+)(?:-(\d+))?$/);
    if (!tail) return null;
    var main = Number(tail[1]), sub = Number(tail[2] || 0);
    return articles.find(function (a) {
      var num = normKey(a.num).match(/^第(.+?)条(?:之(.+))?$/);
      return num && cnToInt(num[1]) === main && cnToInt(num[2] || "0") === sub;
    });
  }
  function resolveAnchor(law, anchor) {
    if (!law) return null;
    if (hasAnchor(law, anchor)) return anchor;
    var article = findArticleByAnchor(law, anchor);
    return article ? article.id : null;
  }
  function resolveTarget(target, fromFid) {
    var m1 = target.match(/^#\^([\w-]+)$/);
    if (m1) {
      var anchor = resolveAnchor(state.lawData[fromFid], m1[1]);
      return anchor ? { fid: fromFid, anchor: anchor, label: m1[1] } : null;
    }
    var m2 = target.match(/^#(.+)$/);
    if (m2) {
      var last = m2[1].split("#").pop();
      var law2 = state.lawData[fromFid];
      var named = law2 && namedAnchor(law2, last);
      if (law2 && hasAnchor(law2, named)) return { fid: fromFid, anchor: named, label: last };
      return null;
    }
    var m3 = target.match(/^法律法规\/(.+?)(?:#(.+))?$/);
    var path = null, tail = "";
    if (m3) {
      path = m3[1]; tail = m3[2] || "";
    } else {
      var m4 = target.match(/^([^/\s]+)\/(.+?)(?:#(.+))?$/);
      if (m4) { path = m4[1] + "/" + m4[2]; tail = m4[3] || ""; }
    }
    var fid = path && state.pathFid[path];
    if (fid) {
      var law = state.lawData[fid];
      if (/^\^[\w-]+$/.test(tail)) {
        var anc = tail.slice(1);
        return { fid: fid, anchor: resolveAnchor(law, anc) || anc, label: anc };
      }
      if (tail && law) {
        var last2 = tail.split("#").pop();
        var named2 = namedAnchor(law, last2);
        if (hasAnchor(law, named2)) return { fid: fid, anchor: named2, label: last2 };
      }
      return { fid: fid, anchor: "", label: path.split("/").pop() };
    }
    // 文件名或完整官方标题（不含锚点）。
    var bareFid = state.fidAlias[target] || (state.pathByFid[target] && target) || state.titleToFid[target];
    return bareFid ? { fid: bareFid, anchor: "", label: target } : null;
  }
  function renderText(txt, fromFid) {
    if (!txt) return "";
    var out = "", last = 0, match;
    WLINK_RE.lastIndex = 0;
    while ((match = WLINK_RE.exec(txt))) {
      out += esc(txt.slice(last, match.index));
      last = WLINK_RE.lastIndex;
      var link = resolveTarget(match[1], fromFid);
      if (!link) {
        out += esc(match[0]);
        continue;
      }
      var href = "#/laws/" + esc(shortOf(link.fid)) + (link.anchor ? "/" + esc(link.anchor) : "");
      out += '<a class="law-link" href="' + href + '" data-fid="' + esc(link.fid) +
        '" data-anchor="' + esc(link.anchor) + '">' + esc(match[2] || link.label) + "</a>";
    }
    return out + esc(txt.slice(last));
  }
  // 全局 law-link 事件委托：表格/正文/弹窗内任何 <a class="law-link"> 点击都生效
  // 替代旧的 querySelectorAll+onclick：用 document.body 一次性委托，避免重渲染漏绑
  function initLawLinkDelegation() {
    document.body.addEventListener("click", function (e) {
      var a = e.target && e.target.closest && e.target.closest("a.law-link");
      if (!a) return;
      if (!document.body.classList.contains("laws-mode")) return;
      var fid = a.getAttribute("data-fid");
      if (!fid) return;
      var anc = a.getAttribute("data-anchor") || "";
      e.preventDefault();
      e.stopPropagation();
      if (anc) {
        openModal(fid, anc);
      } else {
        if (modalEl && modalEl.mask && modalEl.mask.contains(a)) modalEl.mask.hidden = true;
        location.hash = "#/laws/" + encodeURIComponent(shortOf(fid));
      }
    });
  }
  // ---------- 链接弹窗（模态框，支持拖拽 / 遮罩关闭 / 关闭按钮）----------
  var modalEl = null;
  function initModal() {
    modalEl = {
      mask: document.getElementById("laws-modal-mask"),
      box: document.getElementById("laws-modal"),
      title: document.getElementById("laws-modal-title"),
      body: document.getElementById("laws-modal-body"),
      close: document.getElementById("laws-modal-close")
    };
    if (!modalEl.mask) return;
    modalEl.close.onclick = function () { modalEl.mask.hidden = true; };
    modalEl.mask.addEventListener("click", function (e) { if (e.target === modalEl.mask) modalEl.mask.hidden = true; });
    // 拖拽
    var drag = null;
    var head = document.getElementById("laws-modal-head");
    head.addEventListener("mousedown", function (e) {
      if (e.button !== 0 || (e.target.closest && e.target.closest("#laws-modal-close"))) return;
      var rect = modalEl.box.getBoundingClientRect();
      drag = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      e.preventDefault();
    });
    document.addEventListener("mousemove", function (e) {
      if (!drag || modalEl.mask.hidden) return;
      modalEl.box.style.animation = "none"; // 入场动画的 transform 会覆盖拖拽定位。
      modalEl.box.style.left = Math.max(0, Math.min(e.clientX - drag.x, window.innerWidth - 80)) + "px";
      modalEl.box.style.top = Math.max(0, Math.min(e.clientY - drag.y, window.innerHeight - 48)) + "px";
      modalEl.box.style.transform = "none";
    });
    function endDrag() { drag = null; }
    document.addEventListener("mouseup", endDrag);
    window.addEventListener("blur", endDrag);
  }
  function openModal(fid, anchor) {
    if (!modalEl || !modalEl.mask) return;
    var dir = dirOfFid(fid);
    if (state.lawData[fid] || !dir) return renderModal(fid, anchor);
    var h = location.hash;
    loadDir(dir).then(function () {
      if (location.hash === h) renderModal(fid, anchor);
    }).catch(function () {
      if (location.hash === h) showModal("加载法规失败", '<p class="laws-modal-p">无法读取目标法规，请稍后重试。</p>');
    });
  }
  function renderModal(fid, anchor) {
    var law = state.lawData[fid];
    if (!law) {
      showModal("未找到该法规", '<p class="laws-modal-p">目标法规尚未加载或不存在。</p>');
      return;
    }
    var title = law.title, content = "";
    if (law.type === "law") {
      var art = findArticleByAnchor(law, anchor);
      if (!art) {
        // 锚点不存在（可能是示例占位链接）→ 明确提示而非静默失败
        showModal(law.title + " · " + (anchor || ""), '<p class="laws-modal-p">未找到该条文（此链接可能为示例占位）。</p>');
        return;
      }
      var sec = findSec(law, art.sec);
      content = '<div class="laws-modal-num">' + esc(art.num) + "</div>" +
        (art.title ? '<div class="laws-modal-atitle">【' + esc(art.title) + "】</div>" : "") +
        art.paras.map(function (p) { return '<p class="laws-modal-p">' + renderText(p, fid) + "</p>"; }).join("") +
        (sec ? '<div class="laws-modal-sec">所属章节：' + esc(sec.label) + "</div>" : "");
      title = law.title + " · " + art.num;
    } else {
      var blk = (law.blocks || []).find(function (b, i) { return blockId(b, i) === anchor || (b.id || b.text) === anchor; });
      if (blk) content = '<p class="laws-modal-p">' + renderText(blk.text, fid) + "</p>";
      else {
        showModal(law.title, '<p class="laws-modal-p">未找到对应内容（此链接可能为示例占位）。</p>');
        return;
      }
    }
    showModal(title, content);
  }
  function showModal(title, content) {
    modalEl.title.textContent = title;
    modalEl.body.innerHTML = content;
    // 居中复位
    modalEl.box.style.left = "50%";
    modalEl.box.style.top = "50%";
    modalEl.box.style.transform = "translate(-50%,-50%)";
    modalEl.box.style.animation = "";
    modalEl.mask.hidden = false;
    modalEl.body.scrollTop = 0;
  }
  // ---------- 搜索 UI ----------
  var resultLimit = 60;
  function updateSearchInfo() {
    el.loadall.hidden = !!state.allLoaded;
    el.qinfo.textContent = state.scope === "law" && state.lawData[state.curFid]
      ? "检索范围 · " + state.lawData[state.curFid].title
      : "全库收录 " + Object.values(state.manifest.groups).reduce(function(n,list){return n + list.length;},0) + " 份资料";
  }
  async function doSearch(q, limit) {
    if (isComposing || !LAWS_HASH_RE.test(location.hash || "")) return;
    state.q = q;
    if(!q){ route(); return; }
    state.viewMode = "search";
    if(state.scope === "all" && !state.allLoaded){
      el.right.textContent = "正在加载全库条文…";
      try{ await loadAll(); }
      catch(e){ if(state.q === q) el.right.textContent = "读取失败，请点击「加载全库」重试。"; return; }
    }
    if(isComposing || state.q !== q || el.q.value.trim() !== q || !LAWS_HASH_RE.test(location.hash || "")) return;
    var terms = q.toLowerCase().split(/\s+/);
    var hits = state.entries.filter(function(row){
      return (state.scope === "all" || row.fid === state.curFid) && terms.every(function (term) { return row.query.includes(term); });
    });
    var pageSize = limit || resultLimit;
    var html = '<div class="laws-res-head">匹配 ' + hits.length + ' 条</div>';
    if(!hits.length) html += '<div class="laws-ph">没有匹配的条文。请缩短关键词或更换搜索范围。</div>';
    hits.slice(0,pageSize).forEach(function(row){
      var pos = row.query.indexOf(terms[0]);
      var frag = row.text.slice(Math.max(0,pos-18), pos + terms[0].length + 38);
      html += '<a class="laws-res" href="#/laws/' + encodeURIComponent(shortOf(row.fid)) + '/' + encodeURIComponent(row.id) + '"><b>' +
        esc(state.lawData[row.fid].title) + '</b> <span class="laws-res-num">' + esc(row.num) + '</span><p>' + highlight(frag,terms) + '</p></a>';
    });
    el.right.innerHTML = html;
    if(pageSize < hits.length){
      var more = document.createElement("button");
      more.className="tb-btn"; more.textContent="显示更多结果";
      more.onclick=function(){doSearch(q, pageSize+resultLimit);};
      el.right.append(more);
    }
  }
  function highlight(text, q) {
    var ranges = [];
    [].concat(q || []).filter(Boolean).forEach(function (term) {
      var matcher = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      var match;
      while ((match = matcher.exec(text))) {
        ranges.push([match.index, matcher.lastIndex]);
        matcher.lastIndex = match.index + 1;
      }
    });
    ranges.sort(function (a, b) { return a[0] - b[0]; });
    var merged = [];
    ranges.forEach(function (range) {
      var prev = merged[merged.length - 1];
      if (prev && range[0] < prev[1]) prev[1] = Math.max(prev[1], range[1]);
      else merged.push(range);
    });
    var out = "", last = 0;
    merged.forEach(function (range) {
      out += esc(text.slice(last, range[0])) + "<mark>" + esc(text.slice(range[0], range[1])) + "</mark>";
      last = range[1];
    });
    return out + esc(text.slice(last));
  }
  // ---------- 路由 ----------
  function route() {
    var h = location.hash || "";
    if (!LAWS_HASH_RE.test(h)) return; // 不在法规视图
    document.body.classList.add("laws-mode");
    if(!el.left.firstElementChild) renderLeft();
    var parts = h.replace(/^#\/laws\/?/i, "").split("/").filter(Boolean);
    if (!parts.length) {
      state.viewMode = "home";
      el.mid.hidden = true;
      state.curFid = "";
      setScope("all");
      el.scopeLaw.disabled = true;
      el.right.replaceChildren(document.getElementById("law-home").content.cloneNode(true));
      return;
    }
    var fid = resolveShort(safeDecode(parts[0]));
    var anc = parts.length > 1 ? safeDecode(parts[1]) : "";
    var dir = dirOfFid(fid);
    if (state.loadedDirs[dir]) {
      showLaw(fid, anc);
      return noteCurFid(fid);   // 当前法规（law 模式搜索范围）
    }
    state.viewMode = "";
    el.mid.hidden = true;
    if (!dir) {
      el.right.innerHTML = '<div class="laws-ph">未找到法规，请从左侧目录选择。</div>';
      return noteCurFid("");
    }
    el.scopeLaw.disabled = true;
    el.right.textContent = "正在读取法规…";
    loadDir(dir).then(function () {
      if(location.hash !== h || state.q) return;
      showLaw(fid, anc);
      noteCurFid(fid);
    }).catch(function () {
      if(location.hash === h && !state.q) el.right.innerHTML = '<div class="laws-ph">加载失败：' + esc(dir) + "</div>";
    });
    updateSearchInfo();
  }
  function noteCurFid(fid) {
    // 记录当前法规，供「当前法规」范围检索。
    var cur = state.lawData[fid];
    state.curFid = cur ? fid : "";
    el.scopeLaw.disabled = !cur;
    updateSearchInfo();
  }
  function showLaw(fid, anc) {
    if (state.viewMode !== "law" || state.renderedFid !== fid) {
      renderLaw(fid);
      state.renderedFid = fid;
      state.viewMode = "law";
    }
    el.left.querySelectorAll(".laws-li[aria-current]").forEach(function(a){a.removeAttribute("aria-current");});
    var link = Array.from(el.left.querySelectorAll(".laws-li")).find(function(a){return a.dataset.fid === fid;});
    if (link) {
      link.setAttribute("aria-current", "page");
      for (var group = link.parentElement; group !== el.left; group = group.parentElement) {
        if (!group.matches(".laws-grp, .laws-sub")) continue;
        group.classList.remove("closed");
        group.firstElementChild.setAttribute("aria-expanded", "true");
      }
      link.scrollIntoView({ block: "nearest" });
    }
    el.mid.querySelectorAll("a[data-anchor]").forEach(function (a) {
      var current = a.dataset.anchor === anc;
      a.classList.toggle("cur", current);
      if (current) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    });
    if (!anc) return document.getElementById("library-search").scrollIntoView({behavior:"instant"});
    var node = document.getElementById("l-" + fid + "-" + anc);
    if (!node) return;
    node.scrollIntoView({ block: "start" });
    node.classList.add("flash");
    setTimeout(function () { node.classList.remove("flash"); }, 1600);
  }
  function onHash() {
    state.q = ""; el.q.value = "";
    if (LAWS_HASH_RE.test(location.hash || "")) return route();
    document.body.classList.remove("laws-mode");
    state.viewMode = "";
    if (modalEl && modalEl.mask) modalEl.mask.hidden = true;
  }
  // ---------- 键盘 ----------
  function onKey(e) {
    if (!document.body.classList.contains("laws-mode")) return;
    if (e.key === "/") {
      var target = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey || (target &&
          (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable))) return;
      e.preventDefault();
      el.q.focus();
    } else if (e.key === "Escape") {
      if (modalEl && modalEl.mask && !modalEl.mask.hidden) {
        modalEl.mask.hidden = true;
        e.stopPropagation();
      } else el.q.blur();
    }
  }
  function setScope(s) {
    state.scope = s;
    el.scopeLaw.classList.toggle("active", s === "law");
    el.scopeAll.classList.toggle("active", s === "all");
    el.scopeLaw.setAttribute("aria-pressed",String(s === "law"));
    el.scopeAll.setAttribute("aria-pressed",String(s === "all"));
    el.q.placeholder = s === "law" ? "在当前法规中搜索条文" : "搜索条文，如「正当防卫」";
    updateSearchInfo();
    if(el.q.value.trim()) doSearch(el.q.value.trim());
  }
  // ---------- 初始化 ----------
  function init() {
    el.left = document.getElementById("laws-left");
    el.mid = document.getElementById("laws-mid");
    el.right = document.getElementById("laws-right");
    el.q = document.getElementById("laws-q");
    el.qinfo = document.getElementById("laws-qinfo");
    el.qclear = document.getElementById("laws-qclear");
    el.loadall = document.getElementById("laws-loadall");
    if (!el.left || !el.right) return;
    buildFidIndex();   // 从清单预建短链接、路径、所属目录和标题索引。
    initModal();
    initLawLinkDelegation();
    // 搜索范围切换（当前法规 / 全库）
    el.scopeLaw = document.getElementById("scope-law");
    el.scopeAll = document.getElementById("scope-all");
    if (el.scopeLaw) el.scopeLaw.onclick = function () { setScope("law"); };
    if (el.scopeAll) el.scopeAll.onclick = function () { setScope("all"); };
    var searchInput = debounce(function () { if (!isComposing) doSearch(el.q.value.trim()); }, 200);
    el.q.addEventListener("input", searchInput);
    el.q.addEventListener("compositionstart", function () { isComposing = true; });
    el.q.addEventListener("compositionend", function () { isComposing = false; searchInput(); });
    el.qclear.onclick = function () { el.q.value = ""; doSearch(""); el.q.focus(); };
    el.right.addEventListener("click", function(e){
      var a = e.target.closest(".laws-res");
      if(a && a.hash === location.hash){ e.preventDefault(); onHash(); }
    });
    el.loadall.onclick = async function(){
      el.loadall.disabled = true;
      el.loadall.textContent = "加载中…";
      try{ await loadAll(); if(el.q.value.trim()) doSearch(el.q.value.trim()); }
      catch(e){ el.loadall.textContent = "重试加载"; }
      finally{ el.loadall.disabled = false; }
    };
    window.addEventListener("hashchange", onHash);
    document.addEventListener("keydown", onKey, true);
    onHash();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
