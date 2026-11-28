/* [INPUT]: 法规清单与本地法规脚本。
 * [OUTPUT]: 法规阅读、按需加载、条文检索与引用弹窗。
 * [POS]: laws 的界面控制器，读取同目录数据。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md */
/* laws-app.js — 法律法规库前端逻辑（独立 IIFE，与口诀页 JS 完全隔离）
 * 数据加载：<script> 标签按需注入（file:// 双击可用，零 fetch）
 * 路由：    #/laws / #/laws/<fid> / #/laws/<fid>/<anchor>
 *          短形式：#/laws/~<序号> / #/laws/~<序号>/<anchor>（序号按 manifest 顺序，
 *          因 fid 是完整中文标题、URL 编码后过长；长形式继续兼容，纯数字也支持）
 * 双链：    wikilink [[path#^anchor|label]] → 可点击跳转（法规内部）
 */
(function () {
  var state = {
    manifest: window.LAWS_MANIFEST || { groups: {}, order: [] },
    loadedDirs: {},       // dir -> 1
    lawData: {},          // fid -> law
    dirOf: {},            // fid -> dir
    pathFid: {},          // vault path -> fid
    entries: [],          // 条文原文和对应锚点
    q: "",
    scope: "all",         // "all" 全库 | "law" 当前法规
    curFid: ""            // 当前打开的法规 fid（law 模式搜索范围）
  };
  var el = {};
  var loading = {};       // dir -> Promise

  // ---------- 短链接：fid ↔ ~序号（按 manifest 固定顺序，1-based）----------
  // 目的：法规 fid 是完整中文标题，URL 编码后极长；对外分享用 #/laws/~12 这种短形式。
  // 长链接完全兼容，不作废。
  var fidToShort = {};    // fid -> "~12"
  var shortToFid = {};    // "~12" -> fid
  function buildShortMap() {
    var n = 0;
    (state.manifest.order || []).forEach(function (d) {
      (state.manifest.groups[d] || []).forEach(function (m) {
        if (!m || !m.fid) return;
        n++;
        var key = "~" + n;
        if (fidToShort[m.fid]) return;   // 同名只取第一次
        fidToShort[m.fid] = key;
        shortToFid[key] = m.fid;
      });
    });
  }
  // 生成对外短形式；找不到则回退原 fid
  function shortOf(fid) { return fidToShort[fid] || fid; }
  // 解析用户输入：支持 ~12 / 12 / 原 fid
  function resolveShort(input) {
    if (!input) return input;
    if (shortToFid[input]) return shortToFid[input];
    if (/^\d+$/.test(input)) { var k = "~" + input; if (shortToFid[k]) return shortToFid[k]; }
    return input;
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
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function normKey(s) { return String(s).replace(/\s+/g, ""); }
  function debounce(fn, ms) {
    var t = null;
    return function () { var a = arguments, c = this; clearTimeout(t); t = setTimeout(function () { fn.apply(c, a); }, ms); };
  }
  // 反向索引：fid -> path（多数罪名解释 fid = 文件名原文，vault wikilink 经常直接用 fid）
  function buildFidIndex() {
    state.pathByFid = {};
    state.titleToFid = {};
    var order = state.manifest.order || [];
    for (var i = 0; i < order.length; i++) {
      var items = state.manifest.groups[order[i]] || [];
      for (var j = 0; j < items.length; j++) {
        var m = items[j];
        if (m.fid) state.pathByFid[m.fid] = m.path;
        if (m.title && !state.titleToFid[m.title]) state.titleToFid[m.title] = m.fid;
      }
    }
  }

  // ---------- 按目录读取，保留 file:// 离线入口 ----------
  function scriptData(path, read) {
    return new Promise(function(resolve, reject){
      var script = document.createElement("script");
      script.src = path;
      script.onload = function(){
        var data = read();
        if(data) resolve(data); else reject(new Error("数据缺失"));
      };
      script.onerror = function(){ reject(new Error("无法读取 " + path)); };
      document.head.appendChild(script);
    });
  }
  function register(dir, data) {
    if(state.loadedDirs[dir]) return;
    data.laws.forEach(function(law){
      state.lawData[law.fid] = law;
      state.dirOf[law.fid] = dir;
      if(law.path) state.pathFid[law.path] = law.fid;
      var rows = law.type === "law" ? law.articles : law.blocks;
      (rows || []).forEach(function(row, index){
        var text = law.type === "law" ? (row.num || "") + (row.title || "") + (row.paras || []).join("") : row.text;
        if(text) state.entries.push({fid:law.fid, id:row.id || "p" + (index+1), text:text, query:text.toLowerCase(), num:row.num || ""});
      });
    });
    state.loadedDirs[dir] = 1;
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
  function subOf(fid, dir) {
    if (dir === "总览") return "总览";
    return SUBJECT_MAP[dir] || dir;
  }
  function renderLeft() {
    var bucket = {}; // sub -> [manifest items]
    (state.manifest.order || []).forEach(function (d) {
      (state.manifest.groups[d] || []).forEach(function (m) {
        var s = subOf(m.fid, d);
        (bucket[s] = bucket[s] || []).push(m);
      });
    });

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

    function liHtml(m) {
      var badge = m.type === "index" ? '<span class="laws-badge idx">索引</span>'
        : m.type === "short" ? '<span class="laws-badge sh">短</span>'
        : m.type === "fulltext" ? '<span class="laws-badge ft">全文</span>' : "";
      return '<a class="laws-li' + (state.loadedDirs[m.dir] ? "" : " lazy") + '" href="#/laws/' + esc(shortOf(m.fid)) + '" data-fid="' + esc(m.fid) + '">' +
        badge + '<span>' + esc(m.title) + '</span></a>';
    }

    var html = "";
    SUBJECT_ORDER.forEach(function (sub) {
      var laws = bucket[sub] || [];
      if (!laws.length) return;

      // 「总览」组特殊布局：法律法规总览置顶 + 14 个分科总览按学科 laws-sub 展开平铺
      // （子目录默认全部展开，用户进站可见全 8 学科总览）
      if (sub === "总览") {
        var main = null, others = [];
        for (var i = 0; i < laws.length; i++) {
          if (laws[i].fid === "法律法规总览") main = laws[i];
          else others.push(laws[i]);
        }
        var bySubj = {};
        others.forEach(function (m) {
          var s = OVERVIEW_SUBJ[m.fid] || "其他";
          (bySubj[s] = bySubj[s] || []).push(m);
        });
        // 按 SUBJECT_ORDER 顺序展开各 laws-sub（默认 expanded）
        html += '<div class="laws-grp closed"><div class="laws-grp-h" data-subj="总览">' +
          '<span class="laws-grp-arrow">▾</span>总览 <em>' + laws.length + '</em></div><div class="laws-grp-list">';
        if (main) html += liHtml(main);
        SUBJECT_ORDER.forEach(function (s) {
          if (s === "总览") return;
          var ls = bySubj[s];
          if (!ls || !ls.length) return;
          ls.sort(function (a, b) { return a.fid.localeCompare(b.fid, "zh"); });
          html += '<div class="laws-sub"><div class="laws-sub-h" data-subj="' + esc(s) + '">' +
            '<span class="laws-sub-arrow">▾</span>' + esc(s) + ' <em>' + ls.length + '</em></div><div class="laws-sub-list">';
          ls.forEach(function (m) { html += liHtml(m); });
          html += '</div></div>';
        });
        if (bySubj["其他"] && bySubj["其他"].length) {
          html += '<div class="laws-sub"><div class="laws-sub-h" data-subj="其他">' +
            '<span class="laws-sub-arrow">▾</span>其他 <em>' + bySubj["其他"].length + '</em></div><div class="laws-sub-list">';
          bySubj["其他"].forEach(function (m) { html += liHtml(m); });
          html += '</div></div>';
        }
        html += '</div></div>';
        return;
      }

      // 普通学组平铺（默认折叠）
      var open = " closed";
      html += '<div class="laws-grp' + open + '"><div class="laws-grp-h" data-subj="' + esc(sub) + '">' +
        '<span class="laws-grp-arrow">▾</span>' + esc(sub) + ' <em>' + laws.length + '</em></div><div class="laws-grp-list">';
      laws.forEach(function (m) { html += liHtml(m); });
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
    if (state.dirOf[fid]) return state.dirOf[fid];
    for (var i = 0; i < state.manifest.order.length; i++) {
      var d = state.manifest.order[i];
      var hit = (state.manifest.groups[d] || []).some(function (m) { return m.fid === fid; });
      if (hit) return d;
    }
    return "";
  }

  // ---------- 渲染：法规阅读 ----------
  function renderLaw(fid) {
    var law = state.lawData[fid];
    if (!law) { el.mid.hidden = true; el.right.innerHTML = '<div class="laws-ph">法规数据未加载。</div>'; return; }
    el.mid.hidden = false;
    // 中栏：目录树
    var midHtml = '<div class="laws-mid-title">' + esc(law.title) + "</div>";
    var toc = law.toc && law.toc.length ? law.toc : null;
    if (toc) {
      midHtml += renderToc(toc, fid, 0);
    } else if (law.sections && law.sections.length) {
      midHtml += '<div class="laws-sec-tree">';
      law.sections.forEach(function (s) {
        var pad = s.kind === "编" || s.kind === "分编" ? 0 : s.kind === "章" ? 12 : s.kind === "节" ? 24 : 36;
        midHtml += '<a class="laws-sec" href="#/laws/' + esc(shortOf(fid)) + "/" + esc(s.id) + '" style="padding-left:' + pad + 'px">' + esc(s.label) + "</a>";
      });
      midHtml += "</div>";
    }
    el.mid.innerHTML = midHtml;
    // 右栏
    var head = '<div class="laws-head"><h2>' + esc(law.title) + "</h2>" + metaChips(law.meta) + "</div>";
    var body = "";
    if (law.type === "law") {
      // 按章节顺序输出：每节先出 banner（锚点容器）再出该节条文，保证编/章/节任意目录项都能定位
      var artBySec = {};
      law.articles.forEach(function (a) { (artBySec[a.sec || ""] = artBySec[a.sec || ""] || []).push(a); });
      var artHtml = function (a) {
        return '<article class="laws-art" id="l-' + esc(fid) + "-" + esc(a.id) + '">' +
          (a.num ? '<span class="laws-num">' + esc(a.num) + "</span>" : "") +
          (a.title ? '<span class="laws-atitle">【' + esc(a.title) + "】</span>" : "") +
          a.paras.map(function (p) { return '<p class="laws-p">' + renderText(p, fid) + "</p>"; }).join("") +
          "</article>";
      };
      (law.sections || []).forEach(function (s) {
        body += '<div class="laws-sec-banner" id="l-' + esc(fid) + "-" + esc(s.id) + '">' + esc(s.label) + "</div>";
        (artBySec[s.id] || []).forEach(function (a) { body += artHtml(a); });
        delete artBySec[s.id];
      });
      (artBySec[""] || []).forEach(function (a) { body += artHtml(a); }); // 无章节归属的条文
    } else {
      law.blocks.forEach(function (b, i) {
        var id = b.id || ("p" + (i + 1));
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
    if (!secId) return null;
    return (law.sections || []).find(function (s) { return s.id === secId; });
  }
  function renderToc(nodes, fid, depth) {
    var html = "";
    nodes.forEach(function (n) {
      var anchor = tocAnchor(n.target, fid);
      var href = anchor ? '#/laws/' + esc(shortOf(fid)) + "/" + esc(anchor) : "#/laws/" + esc(shortOf(fid));
      html += '<div class="laws-toc-item" style="padding-left:' + (depth * 14 + 8) + 'px">' +
        '<a href="' + href + '">' + esc(n.label) + "</a></div>";
      if (n.children && n.children.length) html += renderToc(n.children, fid, depth + 1);
    });
    return html;
  }
  function tocAnchor(target, fid) {
    if (!target) return null;
    var law = state.lawData[fid];
    var m = target.match(/^#\^([\w-]+)$/);
    if (m) return m[1];
    var m2 = target.match(/^#(.+)$/);
    if (m2) {
      var last = m2[1].split("#").pop();
      var key = normKey(last);
      if (law && law.anchors && law.anchors[key]) return law.anchors[key]; // 标题文本 → section id
      return key || null;
    }
    return null;
  }
  function metaChips(meta) {
    var keys = ["文号", "制定机关", "发布日期", "施行日期", "时效性", "效力状态", "条数"];
    var html = "";
    keys.forEach(function (k) {
      var v = meta[k];
      if (v) html += '<span class="laws-chip">' + esc(k) + "：" + esc(String(v).slice(0, 60)) + "</span>";
    });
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
  function resolveTarget(target, fromFid) {
    var m1 = target.match(/^#\^([\w-]+)$/);
    if (m1) {
      var law1 = state.lawData[fromFid];
      if (law1 && law1.anchors[m1[1]]) return { fid: fromFid, anchor: m1[1], label: m1[1] };
      return null;
    }
    var m2 = target.match(/^#(.+)$/);
    if (m2) {
      var last = m2[1].split("#").pop();
      var law2 = state.lawData[fromFid];
      if (law2 && law2.anchors[normKey(last)]) return { fid: fromFid, anchor: law2.anchors[normKey(last)], label: last };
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
    if (path) {
      var fid = state.pathFid[path];
      if (!fid) {
        // m5: bare-fid（target 直接是文件名原文 = 多数罪名解释的 fid）
        return state.pathByFid && state.pathByFid[target]
          ? { fid: target, anchor: "", label: target } : null;
      }
      if (/^\^[\w-]+$/.test(tail)) {
        var anc = tail.slice(1);
        return { fid: fid, anchor: anc, label: anc };
      }
      if (tail) {
        var last2 = tail.split("#").pop();
        var law3 = state.lawData[fid];
        if (law3 && law3.anchors[normKey(last2)]) return { fid: fid, anchor: law3.anchors[normKey(last2)], label: last2 };
      }
      return { fid: fid, anchor: "", label: path.split("/").pop() };
    }
    // 直接 bare-fid（不含路径、无锚点）
    if (state.pathByFid && state.pathByFid[target]) {
      return { fid: target, anchor: "", label: target };
    }
    // bare-title（vault 少数条目 wikilink 用完整官方通知标题，比简短文件名长）
    if (state.titleToFid && state.titleToFid[target]) {
      return { fid: state.titleToFid[target], anchor: "", label: target };
    }
    return null;
  }
  function renderText(txt, fromFid) {
    if (!txt) return "";
    var out = txt.replace(WLINK_RE, function (m, target, label) {
      var link = resolveTarget(target, fromFid);
      if (!link) return esc(m);
      if (!link.anchor) {
        // 跨法规链接无锚点（指向法规首页）→ 仍可点击跳转
        return '<a class="law-link" href="#/laws/' + esc(shortOf(link.fid)) + '"' +
          ' data-fid="' + esc(link.fid) + '" data-anchor="">' + esc(label || link.label) + "</a>";
      }
      return '<a class="law-link" href="#/laws/' + esc(shortOf(link.fid)) + "/" + esc(link.anchor) + '"' +
        ' data-fid="' + esc(link.fid) + '" data-anchor="' + esc(link.anchor) + '">' + esc(label || link.label) + "</a>";
    });
    return out;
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
      jumpToFid(fid, anc);
    });
  }
  function jumpToFid(fid, anc) {
    var dir = dirOfFid(fid);
    function go() {
      if (anc) openModal(fid, anc);
      else location.hash = "#/laws/" + encodeURIComponent(shortOf(fid));
    }
    if (dir && !state.loadedDirs[dir]) {
      loadDir(dir).then(go).catch(go);
    } else {
      go();
    }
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
      if (e.target.closest && e.target.closest("#laws-modal-close")) return;
      drag = { sx: e.clientX, sy: e.clientY, lx: modalEl.box.offsetLeft, ly: modalEl.box.offsetTop };
      e.preventDefault();
    });
    document.addEventListener("mousemove", function (e) {
      if (!drag) return;
      modalEl.box.style.left = (drag.lx + e.clientX - drag.sx) + "px";
      modalEl.box.style.top = (drag.ly + e.clientY - drag.sy) + "px";
      modalEl.box.style.transform = "none";
    });
    document.addEventListener("mouseup", function () { drag = null; });
  }
  function openModal(fid, anchor) {
    if (!modalEl || !modalEl.mask) return;
    var dir = dirOfFid(fid);
    if (!state.loadedDirs[dir]) {
      loadDir(dir).then(function () { renderModal(fid, anchor); });
      return;
    }
    renderModal(fid, anchor);
  }
  function renderModal(fid, anchor) {
    var law = state.lawData[fid];
    if (!law) {
      modalEl.title.textContent = "未找到该法规";
      modalEl.body.innerHTML = '<p class="laws-modal-p">目标法规尚未加载或不存在。</p>';
      modalEl.mask.hidden = false;
      return;
    }
    var title = law.title, content = "";
    if (law.type === "law") {
      var art = (law.articles || []).find(function (a) { return a.id === anchor; });
      if (!art) {
        // 锚点不存在（可能是示例占位链接）→ 明确提示而非静默失败
        modalEl.title.textContent = law.title + " · " + (anchor || "");
        modalEl.body.innerHTML = '<p class="laws-modal-p">未找到该条文（此链接可能为示例占位）。</p>';
        modalEl.mask.hidden = false;
        return;
      }
      var sec = findSec(law, art.sec);
      content = '<div class="laws-modal-num">' + esc(art.num) + "</div>" +
        (art.title ? '<div class="laws-modal-atitle">【' + esc(art.title) + "】</div>" : "") +
        art.paras.map(function (p) { return '<p class="laws-modal-p">' + renderText(p, fid) + "</p>"; }).join("") +
        (sec ? '<div class="laws-modal-sec">所属章节：' + esc(sec.label) + "</div>" : "");
      title = law.title + " · " + art.num;
    } else {
      var blk = (law.blocks || []).find(function (b) { return (b.id || b.text) === anchor; });
      if (blk) content = '<p class="laws-modal-p">' + renderText(blk.text, fid) + "</p>";
      else {
        modalEl.title.textContent = law.title;
        modalEl.body.innerHTML = '<p class="laws-modal-p">未找到对应内容（此链接可能为示例占位）。</p>';
        modalEl.mask.hidden = false;
        return;
      }
    }
    modalEl.title.textContent = title;
    modalEl.body.innerHTML = content;
    // 模态框内链接 → 同样弹窗
    modalEl.body.querySelectorAll("a.law-link").forEach(function (a) {
      a.onclick = function (e) { e.preventDefault(); openModal(a.getAttribute("data-fid"), a.getAttribute("data-anchor")); };
    });
    // 居中复位
    modalEl.box.style.left = "50%";
    modalEl.box.style.top = "50%";
    modalEl.box.style.transform = "translate(-50%,-50%)";
    modalEl.body.scrollTop = 0;
    modalEl.mask.hidden = false;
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
    state.q = q;
    if(!q){ route(); return; }
    if(state.scope === "all" && !state.allLoaded){
      el.right.textContent = "正在加载全库条文…";
      try{ await loadAll(); }
      catch(e){ if(state.q === q) el.right.textContent = "读取失败，请点击「加载全库」重试。"; return; }
    }
    if(state.q !== q || el.q.value.trim() !== q || !document.body.classList.contains("laws-mode")) return;
    var term = q.toLowerCase();
    var hits = state.entries.filter(function(row){
      return (state.scope === "all" || row.fid === state.curFid) && row.query.includes(term);
    });
    var pageSize = limit || resultLimit;
    var html = '<div class="laws-res-head">匹配 ' + hits.length + ' 条</div>';
    if(!hits.length) html += '<div class="laws-ph">没有匹配的条文。请缩短关键词或更换搜索范围。</div>';
    hits.slice(0,pageSize).forEach(function(row){
      var pos = row.query.indexOf(term);
      var frag = row.text.slice(Math.max(0,pos-18), pos + q.length + 38);
      html += '<a class="laws-res" href="#/laws/' + encodeURIComponent(shortOf(row.fid)) + '/' + encodeURIComponent(row.id) + '"><b>' +
        esc(state.lawData[row.fid].title) + '</b> <span class="laws-res-num">' + esc(row.num) + '</span><p>' + highlight(frag,q) + '</p></a>';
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
    if (!q) return esc(text);
    var out = esc(text);
    var lower = out.toLowerCase(), ql = q.toLowerCase();
    var i = lower.indexOf(ql);
    if (i < 0) return out;
    return out.slice(0, i) + "<mark>" + out.slice(i, i + ql.length) + "</mark>" + out.slice(i + ql.length);
  }

  // ---------- 路由 ----------
  function route() {
    var h = location.hash || "";
    if (h.indexOf("/laws") < 0) return; // 不在法规视图
    document.body.classList.add("laws-mode");
    if(!el.left.firstElementChild) renderLeft();
    var parts = h.replace("#/laws", "").replace(/^\//, "").split("/").filter(Boolean);
    if (!parts.length) {
      el.mid.hidden = true;
      state.curFid = "";
      setScope("all");
      el.scopeLaw.disabled = true;
      el.right.replaceChildren(document.getElementById("law-home").content.cloneNode(true));
      return;
    }
    var fid = resolveShort(decodeURIComponent(parts[0]));
    var anc = parts.length > 1 ? decodeURIComponent(parts[1]) : "";
    var dir = dirOfFid(fid);
    if (state.loadedDirs[dir]) {
      showLaw(fid, anc);
      noteCurFid(fid);   // 当前法规（law 模式搜索范围）
    } else {
      el.scopeLaw.disabled = true;
      el.mid.hidden = true;
      el.right.textContent = "正在读取法规…";
      loadDir(dir).then(function () {
        if(location.hash !== h || state.q) return;
        showLaw(fid, anc);
        noteCurFid(fid);
      }).catch(function () {
        if(location.hash !== h) return;
        el.right.innerHTML = '<div class="laws-ph">加载失败：' + esc(dir) + "</div>";
      });
    }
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
    renderLaw(fid);
    document.querySelectorAll(".laws-li[aria-current]").forEach(function(a){a.removeAttribute("aria-current");});
    var link = Array.from(el.left.querySelectorAll(".laws-li")).find(function(a){return a.dataset.fid === fid;});
    if(link) link.setAttribute("aria-current","page");
    if(!anc) document.getElementById("library-search").scrollIntoView({behavior:"instant"});
    if (anc) {
      Array.from(el.mid.querySelectorAll("a")).forEach(function(a){
        var current = a.hash === location.hash;
        a.classList.toggle("cur",current);
        if(current) a.setAttribute("aria-current","location");
      });
      var node = document.getElementById("l-" + fid + "-" + anc);
      if (node) {
        node.scrollIntoView({ block: "start" });
        node.classList.add("flash");
        setTimeout(function () { node.classList.remove("flash"); }, 1600);
      }
    }
  }
  function onHash() {
    var h = location.hash || "";
    state.q = ""; el.q.value = "";
    if (h.indexOf("/laws") >= 0) {
      document.body.classList.add("laws-mode");
      route();
    } else {
      document.body.classList.remove("laws-mode");
    }
  }

  // ---------- 键盘 ----------
  function onKey(e) {
    var inLaws = document.body.classList.contains("laws-mode");
    if (inLaws && e.key === "/" && document.activeElement !== el.q) {
      e.preventDefault();
      el.q.focus();
    }
    if (inLaws && e.key === "Escape") {
      if (modalEl && modalEl.mask && !modalEl.mask.hidden) { modalEl.mask.hidden = true; return; }
      el.q.blur();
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
    buildShortMap();   // 建短链接映射（fid ↔ ~序号）
    initModal();
    initLawLinkDelegation();
    // 搜索范围切换（当前法规 / 全库）
    el.scopeLaw = document.getElementById("scope-law");
    el.scopeAll = document.getElementById("scope-all");
    if (el.scopeLaw) el.scopeLaw.onclick = function () { setScope("law"); };
    if (el.scopeAll) el.scopeAll.onclick = function () { setScope("all"); };
    // pathFid 预建（manifest 即可）
    (state.manifest.order || []).forEach(function (d) {
      (state.manifest.groups[d] || []).forEach(function (m) { if (m.path) state.pathFid[m.path] = m.fid; });
    });
    // 反向索引（bare-fid wikilink 解析）
    buildFidIndex();
    el.q.addEventListener("input", debounce(function () { doSearch(el.q.value.trim()); }, 200));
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
