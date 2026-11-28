/* [INPUT]: index.html 的口诀卡、筛选器和本地学习记录。
 * [OUTPUT]: 搜索、抽背、掌握状态、笔记、备份与视图切换。
 * [POS]: ui 的口诀交互模块。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md */
(function(){
  function escapeHtml(s){
    return s.replace(/&/g, "&" + "amp;").replace(/</g, "&" + "lt;")
            .replace(/>/g, "&" + "gt;").split(String.fromCharCode(10)).join("<br>");
  }
  var search = document.getElementById("search");
  var kous = Array.prototype.slice.call(document.querySelectorAll(".kou"));
  var subjects = Array.prototype.slice.call(document.querySelectorAll(".subject"));
  var chips = Array.prototype.slice.call(document.querySelectorAll(".subject-tile"));
  var curFilter = "all";
  var curQuery = "";
  var unknownOnly = false;
  var starOnly = false;

  // 掌握标记（localStorage）
  var KEY = "koujue-done-v1";
  var done = {};
  try{ done = JSON.parse(localStorage.getItem(KEY) || "{}"); }catch(e){}
  function saveDone(){ try{ localStorage.setItem(KEY, JSON.stringify(done)); }catch(e){} }
  function applyDone(){
    kous.forEach(function(k){
      var uid = k.id;
      if(done[uid]) k.classList.add("done"); else k.classList.remove("done");
    });
    var n = Object.keys(done).filter(function(u){return done[u];}).length;
    var el = document.getElementById("stat-done");
    if(el) el.textContent = n;
    updateProgress();
  }
  function updateProgress(){
    var total = kous.length, n = Object.keys(done).filter(function(u){return done[u];}).length;
    var bar = document.getElementById("progress-bar");
    if(bar) bar.style.width = (total? (n/total*100):0).toFixed(1) + "%";
  }
  document.addEventListener("click", function(e){
    var m = e.target.closest(".mark");
    if(!m) return;
    var uid = m.getAttribute("data-uid");
    done[uid] = !done[uid];
    saveDone(); applyDone(); if(unknownOnly) applyFilter();
  });

  // 统一更新解释的可见状态和按钮状态。
  function setCardOpen(card, expanded){
    card.classList.toggle("open",expanded);
    card.querySelector(".kou-jue").setAttribute("aria-expanded",String(expanded));
  }
  // 卡片折叠
  document.addEventListener("click", function(e){
    var j = e.target.closest(".kou-jue");
    if(j){ setCardOpen(j.parentElement,!j.parentElement.classList.contains("open")); }
  });
  document.getElementById("btn-expand").onclick = function(){
    kous.forEach(function(k){ setCardOpen(k,true); });
  };
  document.getElementById("btn-collapse").onclick = function(){
    kous.forEach(function(k){ setCardOpen(k,false); });
  };

  // 搜索 + 筛选（多关键词 AND 匹配：空格分隔，命中 口诀/解释/出处 任一）
  var qParts = [];
  function applyFilter(){
    var raw = curQuery.trim().toLowerCase();
    qParts = raw ? raw.split(/[\s]+/) : [];
    kous.forEach(function(k){
      var text = (k.textContent||"").toLowerCase();
      var hit = true;
      for(var i=0;i<qParts.length;i++){
        if(text.indexOf(qParts[i]) < 0){ hit = false; break; }
      }
      var inSub = curFilter === "all" || k.getAttribute("data-sid") === curFilter;
      var inDone = !unknownOnly || !done[k.id];
      var inStar = !starOnly || !!starred[k.id];
      k.classList.toggle("hide", !(hit && inSub && inDone && inStar));
    });
    document.querySelectorAll(".part,.group").forEach(function(container){
      container.hidden = !container.querySelector(".kou:not(.hide)");
    });
    subjects.forEach(function(s){
      var any = s.querySelectorAll(".kou:not(.hide)").length > 0;
      s.classList.toggle("hide", !any);
    });
    highlight();
    updateCount();
  }
  // 高亮：对元素内所有文本节点中匹配的关键词包 <mark>（jue 与 yi 均生效，安全处理嵌套 HTML）
  var NF_SHOW_TEXT = (typeof NodeFilter !== "undefined" && NodeFilter.SHOW_TEXT) || 4;
  function clearMarks(root){
    root.querySelectorAll("mark").forEach(function(mark){ mark.replaceWith(mark.textContent); });
    root.normalize();
  }
  function highlightTextNodes(root, kw){
    var walker = document.createTreeWalker(root, NF_SHOW_TEXT);
    var nodes = [];
    while(walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function(node){
      if(node.parentElement.closest("mark")) return;
      var value = node.nodeValue, lower = value.toLowerCase(), start = 0, index = lower.indexOf(kw);
      if(index < 0) return;
      var frag = document.createDocumentFragment();
      while(index >= 0){
        frag.append(value.slice(start, index));
        var mark = document.createElement("mark");
        mark.textContent = value.slice(index, index + kw.length);
        frag.append(mark);
        start = index + kw.length;
        index = lower.indexOf(kw, start);
      }
      frag.append(value.slice(start));
      node.replaceWith(frag);
    });
  }
  function highlight(){
    // 清除旧高亮
    kous.forEach(function(k){
      var j = k.querySelector(".kou-jue"), y = k.querySelector(".kou-yi");
      clearMarks(j); clearMarks(y);
    });
    if(!qParts.length) return;
    kous.forEach(function(k){
      if(k.classList.contains("hide")) return;
      var j = k.querySelector(".kou-jue"), y = k.querySelector(".kou-yi");
      qParts.forEach(function(kw){
        if(!kw) return;
        if(j) highlightTextNodes(j, kw);
        if(y) highlightTextNodes(y, kw);
      });
      // 命中解释时自动展开该卡，让高亮可见
      if(y && y.textContent && qParts.some(function(kw){ return kw && y.textContent.toLowerCase().indexOf(kw) >= 0; })){
        setCardOpen(k,true);
      }
    });
  }
  function updateCount(){
    var vis = kous.filter(function(k){ return !k.classList.contains("hide"); }).length;
    var el = document.getElementById("search-count");
    document.getElementById("no-cards").hidden = vis > 0;
    if(el) el.textContent = vis ? " 显示 " + vis + " / " + kous.length + " 条" : " 无匹配";
  }
  search.addEventListener("input", function(){ curQuery = search.value; applyFilter(); });
  document.getElementById("btn-clear").onclick = function(){ search.value=""; curQuery=""; applyFilter(); search.focus(); };
  function selectSubject(sid) {
    curFilter = sid;
    chips.forEach(function(c){ c.setAttribute("aria-pressed", String(c.dataset.sid === sid)); });
    var reset = document.getElementById("reset-subject");
    reset.hidden = sid === "all";
    if (!reset.hidden) reset.textContent = subjects.find(function(s){return s.dataset.sid === sid;}).querySelector("h2").textContent + "　×";
    applyFilter();
  }
  chips.forEach(function(c){
    c.onclick = function(){
      selectSubject(c.dataset.sid);
      document.getElementById("lookup").scrollIntoView({block:"start"});
    };
  });
  document.getElementById("reset-subject").onclick = function(){ selectSubject("all"); };
  document.getElementById("reset-filters").onclick = function(){
    search.value = curQuery = "";
    unknownOnly = starOnly = false;
    btnUnknown.classList.remove("active"); btnStarred.classList.remove("active");
    selectSubject("all");
  };
  // 只看未掌握
  var btnUnknown = document.getElementById("btn-unknown");
  btnUnknown.onclick = function(){
    unknownOnly = !unknownOnly;
    btnUnknown.classList.toggle("active", unknownOnly);
    applyFilter();
  };

  // 随机跳转一张
  document.getElementById("btn-random").onclick = function(){
    var vis = kous.filter(function(k){ return !k.classList.contains("hide"); });
    if(!vis.length) return;
    var k = vis[Math.floor(Math.random()*vis.length)];
    setCardOpen(k,true);
    k.scrollIntoView({behavior:"smooth", block:"center"});
    // 短暂高亮
    k.style.boxShadow = "0 0 0 3px var(--accent)";
    setTimeout(function(){ k.style.boxShadow = ""; }, 1500);
  };

  // 字号调节（CSS 变量 --fz 驱动，正文/卡片/标题整体缩放）
  var fontSize = 14;
  try{ fontSize = parseInt(localStorage.getItem("koujue-font") || "14", 10); }catch(e){}
  function applyFont(){
    fontSize = Math.max(11, Math.min(20, fontSize));
    document.documentElement.style.setProperty("--fz", fontSize + "px");
    try{ localStorage.setItem("koujue-font", String(fontSize)); }catch(e){}
  }
  document.getElementById("btn-font-up").onclick = function(){ fontSize += 1; applyFont(); };
  document.getElementById("btn-font-down").onclick = function(){ fontSize -= 1; applyFont(); };
  applyFont();

  // 主题切换
  var themeBtn = document.getElementById("btn-theme");
  function applyTheme(t){
    document.documentElement.setAttribute("data-theme", t);
    themeBtn.innerHTML = t === "dark" ? '<i class="bi bi-sun" aria-hidden="true"></i>' : '<i class="bi bi-moon" aria-hidden="true"></i>';
    try{ localStorage.setItem("koujue-theme", t); }catch(e){}
  }
  themeBtn.onclick = function(){
    var cur = document.documentElement.getAttribute("data-theme");
    applyTheme(cur === "dark" ? "light" : "dark");
  };
  var savedTheme = null;
  try{ savedTheme = localStorage.getItem("koujue-theme"); }catch(e){}
  applyTheme(savedTheme === "dark" ? "dark" : "light");

  // 抽背（随机抽，不按顺序遍历；支持科目筛选 + 跳过/只抽已掌握）
  var quizMask = document.getElementById("quiz-mask");
  var quizPool = [];
  var quizCur = null;
  var quizRange = "all";   // 科目范围
  var quizSeen = [];       // 本轮已抽过（防重复）

  function quizEnabled(k){
    if(k.classList.contains("hide")) return false;
    var inRange = quizRange === "all" || k.getAttribute("data-sid") === quizRange;
    if(!inRange) return false;
    var isDone = !!done[k.id];
    var skip = document.getElementById("quiz-skip-done").checked && isDone;
    var only = document.getElementById("quiz-only-done").checked && !isDone;
    if(skip || only) return false;
    return true;
  }
  function buildPool(){
    quizPool = kous.filter(quizEnabled);
    quizSeen = [];
    quizCur = null;
  }
  function pickRandom(){
    if(!quizPool.length) return null;
    // 从未抽过的里面随机；全部抽完则重置
    var fresh = quizPool.filter(function(k){ return quizSeen.indexOf(k) < 0; });
    if(!fresh.length){ quizSeen = []; fresh = quizPool; }
    var k = fresh[Math.floor(Math.random()*fresh.length)];
    quizSeen.push(k);
    return k;
  }
  function showQuiz(){
    quizCur = pickRandom();
    if(!quizCur){ alert("当前范围没有可抽的卡片"); return; }
    var sid = quizCur.getAttribute("data-sid");
    var sname = subjects.find(function(s){return s.getAttribute("data-sid")===sid;});
    var g = quizCur.closest(".group");
    document.getElementById("quiz-subj").textContent =
      (sname? sname.querySelector("h2").textContent : "") + " · " + (g? g.querySelector(".group-h").textContent.trim() : "");
    document.getElementById("quiz-jue").textContent = quizCur.querySelector(".kou-jue").textContent;
    var yi = quizCur.querySelector(".kou-yi");
    document.getElementById("quiz-yi").textContent = yi ? yi.textContent : "";
    document.getElementById("quiz-yi").hidden = true;
    var s = quizCur.querySelector(".src");
    document.getElementById("quiz-src").textContent = s ? "出处：" + s.textContent : "";
    document.getElementById("quiz-count").textContent =
      "已抽 " + quizSeen.length + " / 池 " + quizPool.length + " 张（随机）";
    quizMask.hidden = false;
    updateQuizMark();
  }
  function updateQuizMark(){
    if(!quizCur) return;
    var markBtn = document.getElementById("quiz-mark");
    markBtn.textContent = done[quizCur.id] ? "✓ 已记住" : "✓ 记住";
    markBtn.classList.toggle("active", !!done[quizCur.id]);
  }
  // 抽背范围 chips
  var qchips = Array.prototype.slice.call(document.querySelectorAll("#quiz-range .chip"));
  qchips.forEach(function(c){
    c.onclick = function(){
      qchips.forEach(function(x){x.classList.remove("active");});
      c.classList.add("active");
      quizRange = c.dataset.q;
      buildPool(); if(!quizMask.hidden) showQuiz();
    };
  });
  var skipDone = document.getElementById("quiz-skip-done");
  var onlyDone = document.getElementById("quiz-only-done");
  skipDone.onchange = function(){ if(skipDone.checked) onlyDone.checked = false; buildPool(); if(!quizMask.hidden) showQuiz(); };
  onlyDone.onchange = function(){ if(onlyDone.checked) skipDone.checked = false; buildPool(); if(!quizMask.hidden) showQuiz(); };
  document.getElementById("btn-quiz").onclick = function(){
    buildPool();
    if(!quizPool.length){ alert("当前筛选/搜索下没有可抽的卡片（试试切换范围或取消'跳过已掌握'）"); return; }
    showQuiz();
  };
  document.getElementById("quiz-close").onclick = function(){ quizMask.hidden = true; };
  document.getElementById("quiz-show").onclick = function(){
    document.getElementById("quiz-yi").hidden = false;
  };
  document.getElementById("quiz-next").onclick = function(){ showQuiz(); };
  document.getElementById("quiz-again").onclick = function(){ buildPool(); if(quizPool.length) showQuiz(); };
  document.getElementById("quiz-mark").onclick = function(){
    if(!quizCur) return;
    done[quizCur.id] = true;
    saveDone(); applyDone(); updateQuizMark();
    // 标记后自动进下一张（若未勾选"只抽已掌握"）
    if(!document.getElementById("quiz-only-done").checked){
      setTimeout(function(){ if(!quizMask.hidden) showQuiz(); }, 350);
    }
  };
  document.getElementById("quiz-unmark").onclick = function(){
    if(!quizCur) return;
    done[quizCur.id] = false;
    saveDone(); applyDone(); updateQuizMark();
  };
  quizMask.addEventListener("click", function(e){ if(e.target === quizMask) quizMask.hidden = true; });

  // 键盘快捷键：抽背中 空格=显示解释，→ 或 Enter=下一张，Esc=关闭
  document.addEventListener("keydown", function(e){
    if(quizMask.hidden) return;
    if(e.key === "Escape"){ quizMask.hidden = true; return; }
    if(e.target.closest("button,input")) return;
    if(e.key === " "){ e.preventDefault(); document.getElementById("quiz-show").click(); }
    else if(e.key === "Enter" || e.key === "ArrowRight"){ e.preventDefault(); document.getElementById("quiz-next").click(); }
  });

  // 返回顶部 + 打印
  var bt = document.getElementById("backtop");
  window.addEventListener("scroll", function(){
    bt.hidden = window.scrollY < 400;
  });
  bt.onclick = function(){ window.scrollTo({top:0, behavior:"smooth"}); };
  document.getElementById("btn-print").onclick = function(){ window.print(); };

  // ===== 收藏（☆）=====
  var KEY_STAR = "koujue-star-v1";
  var starred = {};
  try{ starred = JSON.parse(localStorage.getItem(KEY_STAR) || "{}"); }catch(e){}
  function saveStar(){ try{ localStorage.setItem(KEY_STAR, JSON.stringify(starred)); }catch(e){} }
  function applyStars(){
    kous.forEach(function(k){
      k.classList.toggle("starred", !!starred[k.id]);
      var s = k.querySelector(".star");
      if(s) s.textContent = starred[k.id] ? "★" : "☆";
    });
  }
  document.addEventListener("click", function(e){
    var st = e.target.closest("button.star");
    if(!st) return;
    var uid = st.getAttribute("data-uid");
    starred[uid] = !starred[uid];
    saveStar(); applyStars(); applyFilter();
  });

  // ===== 笔记（📝）=====
  var KEY_NOTE = "koujue-notes-v1";
  var notes = {};
  try{ notes = JSON.parse(localStorage.getItem(KEY_NOTE) || "{}"); }catch(e){}
  function saveNotes(){ try{ localStorage.setItem(KEY_NOTE, JSON.stringify(notes)); }catch(e){} }
  function applyNotes(){
    kous.forEach(function(k){
      var txt = notes[k.id] || "";
      k.classList.toggle("has-note", !!txt);
      var slot = k.querySelector(".note-slot");
      if(slot) slot.innerHTML = txt ? '<div class="note-text">' + escapeHtml(txt) + '</div>' : "";
    });
  }
  document.addEventListener("click", function(e){
    var nb = e.target.closest(".note-btn");
    if(!nb) return;
    var uid = nb.getAttribute("data-uid");
    var cur = notes[uid] || "";
    var val = prompt("为这张口诀添加笔记（留空删除）：", cur);
    if(val === null) return;
    val = val.trim();
    if(val) notes[uid] = val; else delete notes[uid];
    saveNotes(); applyNotes();
  });

  // ===== 只看收藏过滤 =====
  var btnStarred = document.getElementById("btn-starred");
  btnStarred.onclick = function(){
    starOnly = !starOnly;
    btnStarred.classList.toggle("active", starOnly);
    applyFilter();
  };

  // 扩展 applyFilter 支持收藏过滤：starOnly 为全局变量，原始 applyFilter 已引用它（见下）
  // 注意：starOnly 在 applyFilter 定义之前用 var 声明过，此处直接复用

  // ===== 历史搜索 =====
  var KEY_HIST = "koujue-hist-v1";
  var hist = [];
  try{ hist = JSON.parse(localStorage.getItem(KEY_HIST) || "[]"); }catch(e){}
  if(!Array.isArray(hist)) hist = [];
  function saveHist(){
    hist = hist.slice(0, 12);
    try{ localStorage.setItem(KEY_HIST, JSON.stringify(hist)); }catch(e){}
  }
  function addHist(q){
    q = (q||"").trim();
    if(!q) return;
    hist = hist.filter(function(h){ return h !== q; });
    hist.unshift(q);
    saveHist();
  }
  // 搜索输入时记录（防抖）
  var histTimer = null;
  search.addEventListener("input", function(){
    clearTimeout(histTimer);
    histTimer = setTimeout(function(){ addHist(search.value); }, 1200);
  });
  // 搜索框下方历史下拉
  var histBox = document.createElement("div");
  histBox.className = "hist-box";
  histBox.style.display = "none";
  histBox.id = "hist-box";
  document.querySelector(".tb-search").appendChild(histBox);
  function renderHist(){
    var q = (search.value||"").trim().toLowerCase();
    var list = hist.filter(function(h){ return h.toLowerCase().indexOf(q) >= 0; }).slice(0, 8);
    if(!search.matches(":focus") || !list.length){ histBox.style.display = "none"; return; }
    histBox.replaceChildren();
    list.forEach(function(h){
      var item=document.createElement("button");
      item.className="hist-item"; item.dataset.h=h; item.textContent=h;
      histBox.append(item);
    });
    histBox.style.display = "block";
  }
  search.addEventListener("focus", renderHist);
  search.addEventListener("input", renderHist);
  search.addEventListener("blur", function(){ setTimeout(function(){ histBox.style.display = "none"; }, 150); });
  histBox.addEventListener("click", function(e){
    var it = e.target.closest(".hist-item");
    if(!it) return;
    search.value = it.getAttribute("data-h");
    curQuery = search.value; applyFilter(); renderHist();
  });

  // ===== 统计面板 =====
  var statsMask = document.getElementById("stats-mask");
  function refreshStats(){
    var total = kous.length;
    var nd = Object.keys(done).filter(function(u){return done[u];}).length;
    var ns = Object.keys(starred).filter(function(u){return starred[u];}).length;
    var nn = Object.keys(notes).filter(function(u){return notes[u];}).length;
    document.getElementById("st-total").textContent = total;
    document.getElementById("st-done").textContent = nd;
    document.getElementById("st-star").textContent = ns;
    document.getElementById("st-note").textContent = nn;
    // 各科进度条
    var bars = document.getElementById("stats-bars");
    bars.innerHTML = "";
    subjects.forEach(function(s){
      var sidn = s.getAttribute("data-sid");
      var cards = kous.filter(function(k){ return k.getAttribute("data-sid") === sidn; });
      var n = cards.length, d = cards.filter(function(k){ return done[k.id]; }).length;
      var pct = n ? Math.round(d/n*100) : 0;
      var name = s.querySelector("h2").textContent;
      var row = document.createElement("div");
      row.className = "stats-bar-row";
      row.innerHTML = '<span class="nm">' + name + '</span>' +
        '<div class="stats-bar-track"><div class="stats-bar-fill" style="width:' + pct + '%"></div></div>' +
        '<span class="pc">' + pct + '%</span>';
      bars.appendChild(row);
    });
  }
  document.getElementById("btn-stats").onclick = function(){ refreshStats(); statsMask.hidden = false; };
  document.getElementById("stats-close").onclick = function(){ statsMask.hidden = true; };
  statsMask.addEventListener("click", function(e){ if(e.target === statsMask) statsMask.hidden = true; });

  // ===== 导出 / 导入 =====
  var exportMask = document.getElementById("export-mask");
  document.getElementById("btn-export").onclick = function(){ exportMask.hidden = false; };
  document.getElementById("export-close").onclick = function(){ exportMask.hidden = true; };
  exportMask.addEventListener("click", function(e){ if(e.target === exportMask) exportMask.hidden = true; });
  function downloadBackup(){
    var data = { done: done, starred: starred, notes: notes, exportedAt: new Date().toISOString() };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "法考口诀总集-学习数据-" + new Date().toISOString().slice(0,10) + ".json";
    a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 2000);
  }
  document.getElementById("export-download").onclick = downloadBackup;
  document.getElementById("export-file").addEventListener("change", function(ev){
    var f = ev.target.files[0];
    if(!f) return;
    var rd = new FileReader();
    rd.onload = function(){
      try{
        var data = JSON.parse(rd.result);
        if(data.done) done = Object.assign({}, data.done);
        if(data.starred) starred = Object.assign({}, data.starred);
        if(data.notes) notes = Object.assign({}, data.notes);
        saveDone(); saveStar(); saveNotes(); applyDone(); applyStars(); applyNotes(); applyFilter();
        alert("导入成功！已恢复学习数据。");
      }catch(e){ alert("导入失败：文件格式不正确"); }
    };
    rd.readAsText(f);
    ev.target.value = "";
  });

  // ===== 快捷键帮助 =====
  var helpMask = document.getElementById("help-mask");
  document.getElementById("btn-help").onclick = function(){ helpMask.hidden = false; };
  document.getElementById("help-close").onclick = function(){ helpMask.hidden = true; };
  helpMask.addEventListener("click", function(e){ if(e.target === helpMask) helpMask.hidden = true; });
  // 全局快捷键：/ 聚焦搜索，? 帮助，Esc 关浮层
  var masks = [quizMask, statsMask, exportMask, helpMask];
  document.addEventListener("keydown", function(e){
    if(document.body.classList.contains("laws-mode")) return;
    var tag = (e.target.tagName || "").toLowerCase();
    var typing = tag === "input" || tag === "textarea";
    if(e.key === "/" && !typing){ e.preventDefault(); document.getElementById("lookup").scrollIntoView(); search.focus({preventScroll:true}); }
    else if(e.key === "?" && !typing){ helpMask.hidden = false; }
    else if(e.key === "Escape"){
      var open = masks.filter(function(m){ return m && !m.hidden; });
      if(open.length){ open.forEach(function(m){ m.hidden = true; }); }
      else if(typing && tag === "input"){ search.blur(); }
    }
  });

  applyDone();
  applyStars();
  applyNotes();
  updateCount();

  // ===== 双视图路由（口诀页面 / 法律法规库）=====
  function switchView(v){
    var k = document.getElementById("view-koujue");
    var l = document.getElementById("view-laws");
    if(!k || !l) return;
    var isLaws = v === "laws";
    k.hidden = isLaws;
    l.hidden = !isLaws;
    document.body.classList.toggle("law-detail", isLaws && /^#\/laws\/.+/.test(location.hash));
    document.querySelectorAll(".nav-btn").forEach(function(b){
      b.classList.toggle("active", b.getAttribute("data-view") === (isLaws ? "laws" : "koujue"));
    });
    document.getElementById("crumb-current").textContent = isLaws ? "法律法规库" : "口诀总集";
    if(!location.hash || location.hash.startsWith("#/")) window.scrollTo({top:0,behavior:"instant"});
  }
  function routeView(){
    var hash = location.hash;
    switchView(/^#\/laws(?:\/|$)/i.test(hash) ? "laws" : "koujue");
    if(/^#s[1-8](?:-g[0-9]+)?$/.test(hash)){
      var target = document.getElementById(hash.slice(1));
      if(target && target.closest("[hidden],.subject.hide")){
        document.getElementById("reset-filters").click();
        target.scrollIntoView();
      }
    }
  }
  window.addEventListener("hashchange", routeView);
  routeView();
})();
