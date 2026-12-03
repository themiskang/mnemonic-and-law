/* [INPUT]: index.html 的口诀卡、工具面板、URL 哈希和 localStorage 学习记录。
 * [OUTPUT]: 卡片索引支持搜索、键盘抽背和学习状态更新。路由切换口诀与法规视图。
 * [POS]: ui 的口诀交互模块。navigation.js 的导航快捷入口触发本模块的工具按钮。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md */
(function(){
  const byId = function(id){ return document.getElementById(id); };
  const search = byId("search");
  const cardById = Object.create(null);
  const parts = document.querySelectorAll(".part,.group");
  const subjects = Array.from(document.querySelectorAll(".subject"), function(el){
    return {el, sid: el.dataset.sid, name: el.querySelector("h2").textContent, cards: []};
  });
  const subjectById = new Map(subjects.map(function(subject){ return [subject.sid, subject]; }));
  const chips = document.querySelectorAll(".subject-tile");
  const cards = Array.from(document.querySelectorAll(".kou"), function(el){
    const uid = el.id;
    const sid = el.dataset.sid;
    const jueEl = el.querySelector(".kou-jue");
    const yiEl = el.querySelector(".kou-yi");
    const srcEl = el.querySelector(".src");
    const markEl = el.querySelector(".mark");
    const starEl = el.querySelector(".star");
    const noteBtnEl = el.querySelector(".note-btn");
    const noteSlotEl = el.querySelector(".note-slot");
    const walker = document.createTreeWalker(jueEl, NodeFilter.SHOW_TEXT);
    let jueText = "";
    while(walker.nextNode()){
      if(!srcEl || !srcEl.contains(walker.currentNode)) jueText += walker.currentNode.nodeValue;
    }
    jueText = jueText.trim();
    const yiText = yiEl.textContent;
    const srcText = srcEl ? srcEl.textContent : "";
    const baseSearchText = (jueText + " " + yiText + " " + srcText).toLowerCase();
    const card = { el, uid, sid, jueEl, yiEl, srcEl, markEl, starEl, noteBtnEl, noteSlotEl,
      jueText, yiText, srcText, baseSearchText, searchText: baseSearchText };
    cardById[uid] = card;
    subjectById.get(sid).cards.push(card);
    return card;
  });
  let visibleCards = cards;
  let curFilter = "all";
  let curQuery = "";
  let unknownOnly = false;
  let starOnly = false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  function scrollBehavior(){ return reducedMotion.matches ? "auto" : "smooth"; }
  // 掌握、收藏、笔记共用卡片索引。保留原有存储键和记录格式。
  const KEY_DONE = "koujue-done-v1";
  const KEY_STAR = "koujue-star-v1";
  const KEY_NOTE = "koujue-notes-v1";
  function isPlainObject(obj){
    if(!obj || typeof obj !== "object") return false;
    const proto = Object.getPrototypeOf(obj);
    return proto === Object.prototype || proto === null;
  }
  function isCardId(uid){ return Object.prototype.hasOwnProperty.call(cardById, uid); }
  function sanitizeImportedMap(obj, kind){
    const clean = Object.create(null);
    if(!isPlainObject(obj)) return clean;
    Object.entries(obj).forEach(function([uid, value]){
      if(uid === "__proto__" || uid === "constructor" || uid === "prototype" || !isCardId(uid)) return;
      if(kind !== "notes") clean[uid] = Boolean(value);
      else if(typeof value === "string" && value.length) clean[uid] = value;
    });
    return clean;
  }
  function readStorage(key){
    try{ return localStorage.getItem(key); }catch(e){ return null; }
  }
  function readJSON(key){
    try{ return JSON.parse(readStorage(key)); }catch(e){ return null; }
  }
  function writeStorage(key, value){
    try{ localStorage.setItem(key, value); }catch(e){}
  }
  let done = sanitizeImportedMap(readJSON(KEY_DONE), "done");
  let starred = sanitizeImportedMap(readJSON(KEY_STAR), "starred");
  let notes = sanitizeImportedMap(readJSON(KEY_NOTE), "notes");
  let doneCount = 0;
  function countRecords(records){
    return Object.keys(records).filter(function(uid){ return isCardId(uid) && records[uid]; }).length;
  }
  function syncCardDone(uid){
    const card = cardById[uid];
    const active = !!done[uid];
    card.el.classList.toggle("done", active);
    card.markEl.setAttribute("aria-pressed", String(active));
    card.markEl.setAttribute("aria-label", active ? "取消已掌握" : "标记已掌握");
  }
  function syncCardStar(uid){
    const card = cardById[uid];
    const active = !!starred[uid];
    card.el.classList.toggle("starred", active);
    card.starEl.textContent = active ? "★" : "☆";
    card.starEl.setAttribute("aria-pressed", String(active));
    card.starEl.setAttribute("aria-label", active ? "取消收藏" : "收藏");
  }
  function syncCardNote(uid){
    const card = cardById[uid];
    const text = notes[uid] || "";
    card.el.classList.toggle("has-note", !!text);
    card.noteBtnEl.setAttribute("aria-pressed", String(!!text));
    card.noteBtnEl.setAttribute("aria-label", "添加或编辑笔记");
    card.searchText = text ? card.baseSearchText + " " + text.toLowerCase() : card.baseSearchText;
    if(!text){ card.noteSlotEl.replaceChildren(); return; }
    const note = document.createElement("div");
    note.className = "note-text";
    note.textContent = text;
    card.noteSlotEl.replaceChildren(note);
  }
  function applyDone(){
    cards.forEach(function(card){ syncCardDone(card.uid); });
    doneCount = countRecords(done);
    updateProgress();
  }
  function updateProgress(){
    byId("stat-done").textContent = doneCount;
    byId("progress-bar").style.width = (cards.length ? doneCount/cards.length*100 : 0).toFixed(1) + "%";
  }
  function setDone(uid, active){
    if(!!done[uid] === active) return;
    done[uid] = active;
    doneCount += active ? 1 : -1;
    writeStorage(KEY_DONE, JSON.stringify(done));
    syncCardDone(uid);
    updateProgress();
    if(unknownOnly) applyFilter();
  }
  document.addEventListener("click", function(e){
    const button = e.target.closest(".kou-jue,.mark,.star,.note-btn");
    const card = button && cardById[button.closest(".kou")?.id];
    if(!card) return;
    const uid = card.uid;
    if(button === card.jueEl){
      setUserOpen(card, !card.el.classList.contains("open"));
    }else if(button === card.markEl){
      setDone(uid, !done[uid]);
    }else if(button === card.starEl){
      starred[uid] = !starred[uid];
      writeStorage(KEY_STAR, JSON.stringify(starred));
      syncCardStar(uid);
      if(starOnly) applyFilter();
    }else if(button === card.noteBtnEl){
      let value = prompt("为这张口诀添加笔记（留空删除）：", notes[uid] || "");
      if(value === null) return;
      value = value.trim();
      if(value) notes[uid] = value;
      else delete notes[uid];
      writeStorage(KEY_NOTE, JSON.stringify(notes));
      syncCardNote(uid);
      if(curQuery.trim()) applyFilter();
    }
  });
  // 卡片折叠。手动展开独立于搜索命中解释的临时展开。
  function setCardOpen(card, expanded){
    card.el.classList.toggle("open", expanded);
    card.jueEl.setAttribute("aria-expanded", String(expanded));
  }
  function setUserOpen(card, expanded){
    card.el.toggleAttribute("data-user-open", expanded);
    card.el.removeAttribute("data-auto-open");
    setCardOpen(card, expanded);
  }
  byId("btn-expand").onclick = function(){
    cards.forEach(function(card){ setUserOpen(card, true); });
  };
  byId("btn-collapse").onclick = function(){
    cards.forEach(function(card){ setUserOpen(card, false); });
  };
  // 多关键词 AND 匹配，搜索范围含口诀、解释、出处和笔记。
  function applyFilter(){
    const query = curQuery.trim().toLowerCase();
    const terms = query ? query.split(/\s+/) : [];
    visibleCards = cards.filter(function(card){
      const visible = (curFilter === "all" || curFilter === card.sid) &&
        (!unknownOnly || !done[card.uid]) && (!starOnly || !!starred[card.uid]) &&
        terms.every(function(term){ return card.searchText.includes(term); });
      card.el.classList.toggle("hide", !visible);
      return visible;
    });
    parts.forEach(function(container){ container.hidden = !container.querySelector(".kou:not(.hide)"); });
    const visibleSubjects = new Set(visibleCards.map(function(card){ return card.sid; }));
    subjects.forEach(function(subject){ subject.el.classList.toggle("hide", !visibleSubjects.has(subject.sid)); });
    highlight(terms);
    updateCount();
  }
  const highlightedCards = new Set();
  let explanationMatches = new Set();
  function clearMarks(root){
    const marks = root.querySelectorAll("mark");
    marks.forEach(function(mark){ mark.replaceWith(mark.textContent); });
    if(marks.length) root.normalize();
  }
  // 保留嵌套节点，只在命中的文本节点内插入 <mark>。
  function highlightTextNodes(root, terms){
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while(walker.nextNode()) nodes.push(walker.currentNode);
    let marked = false;
    nodes.forEach(function(node){
      const value = node.nodeValue;
      const lower = value.toLowerCase();
      const ranges = [];
      terms.forEach(function(term){
        for(let i = lower.indexOf(term); i !== -1; i = lower.indexOf(term, i + 1)){
          ranges.push([i, i + term.length]);
        }
      });
      if(!ranges.length) return;
      ranges.sort(function(a, b){ return a[0] - b[0]; });
      const fragment = document.createDocumentFragment();
      let cursor = 0;
      let [start, end] = ranges[0];
      function appendMark(){
        fragment.append(value.slice(cursor, start));
        const mark = document.createElement("mark");
        mark.textContent = value.slice(start, end);
        fragment.append(mark);
        cursor = end;
      }
      for(let i = 1; i < ranges.length; i++){
        const [nextStart, nextEnd] = ranges[i];
        if(nextStart < end) end = Math.max(end, nextEnd);
        else{
          appendMark();
          start = nextStart;
          end = nextEnd;
        }
      }
      appendMark();
      fragment.append(value.slice(cursor));
      node.replaceWith(fragment);
      marked = true;
    });
    return marked;
  }
  function highlight(terms){
    highlightedCards.forEach(function(card){
      clearMarks(card.jueEl);
      clearMarks(card.yiEl);
    });
    highlightedCards.clear();
    const matches = new Set();
    if(terms.length){
      visibleCards.forEach(function(card){
        const jueMarked = highlightTextNodes(card.jueEl, terms);
        const yiMarked = highlightTextNodes(card.yiEl, terms);
        if(jueMarked || yiMarked) highlightedCards.add(card);
        if(!yiMarked) return;
        matches.add(card);
        if(!explanationMatches.has(card) && !card.el.hasAttribute("data-user-open")){
          card.el.setAttribute("data-auto-open", "");
          setCardOpen(card, true);
        }
      });
    }
    explanationMatches.forEach(function(card){
      if(!matches.has(card) && card.el.hasAttribute("data-auto-open")){
        card.el.removeAttribute("data-auto-open");
        setCardOpen(card, card.el.hasAttribute("data-user-open"));
      }
    });
    explanationMatches = matches;
  }
  function updateCount(){
    const visible = visibleCards.length;
    byId("no-cards").hidden = visible > 0;
    byId("search-count").textContent = visible ? " 显示 " + visible + " / " + cards.length + " 条" : " 无匹配";
  }
  function selectSubject(sid){
    const subject = subjectById.get(sid);
    if(sid !== "all" && !subject) return;
    curFilter = sid;
    chips.forEach(function(chip){ chip.setAttribute("aria-pressed", String(chip.dataset.sid === sid)); });
    const reset = byId("reset-subject");
    reset.hidden = sid === "all";
    if(subject) reset.textContent = subject.name + "　×";
    applyFilter();
  }
  chips.forEach(function(chip){
    chip.onclick = function(){
      selectSubject(chip.dataset.sid);
      byId("lookup").scrollIntoView({block: "start", behavior: scrollBehavior()});
    };
  });
  byId("reset-subject").onclick = function(){ selectSubject("all"); };
  const btnUnknown = byId("btn-unknown");
  const btnStarred = byId("btn-starred");
  function syncFilterButtons(){
    btnUnknown.classList.toggle("active", unknownOnly);
    btnStarred.classList.toggle("active", starOnly);
  }
  btnUnknown.onclick = function(){
    unknownOnly = !unknownOnly;
    syncFilterButtons();
    applyFilter();
  };
  btnStarred.onclick = function(){
    starOnly = !starOnly;
    syncFilterButtons();
    applyFilter();
  };
  byId("reset-filters").onclick = function(){
    cancelSearchTimers();
    search.value = curQuery = "";
    unknownOnly = starOnly = false;
    syncFilterButtons();
    selectSubject("all");
  };
  // 随机跳转一张。
  byId("btn-random").onclick = function(){
    if(!visibleCards.length) return;
    const card = visibleCards[Math.floor(Math.random()*visibleCards.length)];
    setUserOpen(card, true);
    card.el.scrollIntoView({block: "center", behavior: scrollBehavior()});
    // 短暂高亮
    card.el.style.boxShadow = "0 0 0 3px var(--accent)";
    setTimeout(function(){ card.el.style.boxShadow = ""; }, 1500);
  };
  // 字号由 CSS 变量 --fz 驱动。
  const KEY_FONT = "koujue-font";
  let fontSize = parseInt(readStorage(KEY_FONT), 10);
  if(!Number.isFinite(fontSize)) fontSize = 14;
  function applyFont(){
    fontSize = Math.max(11, Math.min(20, fontSize));
    document.documentElement.style.setProperty("--fz", fontSize + "px");
    writeStorage(KEY_FONT, String(fontSize));
  }
  byId("btn-font-up").onclick = function(){ fontSize += 1; applyFont(); };
  byId("btn-font-down").onclick = function(){ fontSize -= 1; applyFont(); };
  applyFont();
  // CSS 主题属性和浏览器原生配色使用同一个主题值。
  const KEY_THEME = "koujue-theme";
  const themeBtn = byId("btn-theme");
  const themeIcon = document.createElement("i");
  themeIcon.setAttribute("aria-hidden", "true");
  themeBtn.replaceChildren(themeIcon);
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  let savedTheme = readStorage(KEY_THEME);
  function applyTheme(t){
    const dark = t === "dark";
    const root = document.documentElement;
    const scheme = document.querySelector('meta[name="color-scheme"]');
    const label = dark ? "切换到浅色主题" : "切换到深色主题";
    root.dataset.theme = t;
    if(scheme) scheme.content = t;
    themeIcon.className = dark ? "bi bi-sun" : "bi bi-moon";
    themeBtn.title = label;
    themeBtn.setAttribute("aria-label", label);
  }
  function preferredTheme(){ return systemTheme.matches ? "dark" : "light"; }
  function syncTheme(){
    applyTheme(savedTheme === "dark" || savedTheme === "light" ? savedTheme : preferredTheme());
  }
  themeBtn.onclick = function(){
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    savedTheme = next === preferredTheme() ? null : next;
    if(savedTheme === null){
      try{ localStorage.removeItem(KEY_THEME); }catch(e){}
    }else writeStorage(KEY_THEME, next);
    syncTheme();
  };
  window.addEventListener("storage", function(e){
    if(e.key !== KEY_THEME && e.key !== null) return;
    if(e.storageArea && e.storageArea !== localStorage) return;
    savedTheme = e.newValue;
    syncTheme();
  });
  systemTheme.addEventListener("change", syncTheme);
  syncTheme();
  // 抽背只使用弹窗的科目和掌握状态筛选。
  const quizMask = byId("quiz-mask");
  const quizJue = byId("quiz-jue");
  quizJue.tabIndex = -1;
  const quizYi = byId("quiz-yi");
  const quizSrc = byId("quiz-src");
  const quizSubj = byId("quiz-subj");
  const quizCount = byId("quiz-count");
  const quizMark = byId("quiz-mark");
  const quizShow = byId("quiz-show");
  const quizNext = byId("quiz-next");
  const quizAgain = byId("quiz-again");
  const quizUnmark = byId("quiz-unmark");
  const quizActions = [quizShow, quizMark, quizUnmark, quizNext, quizAgain];
  const qchips = document.querySelectorAll("#quiz-range .chip");
  const skipDone = byId("quiz-skip-done");
  const onlyDone = byId("quiz-only-done");
  const quizSeen = new Set();
  let quizPool = [];
  let quizCur = null;
  let quizRange = "all";
  let quizNextTimer = null;
  function cancelQuizNext(){ clearTimeout(quizNextTimer); quizNextTimer = null; }
  function selectQuizRange(range){
    quizRange = range;
    qchips.forEach(function(chip){
      const active = chip.dataset.q === range;
      chip.classList.toggle("active", active);
      chip.setAttribute("aria-pressed", String(active));
    });
  }
  function restartQuiz(){
    const scope = quizRange === "all" ? cards : subjectById.get(quizRange).cards;
    quizPool = scope.filter(function(card){
      const isDone = !!done[card.uid];
      return !(skipDone.checked && isDone) && !(onlyDone.checked && !isDone);
    });
    quizSeen.clear();
    showQuiz();
  }
  function pickRandom(){
    if(!quizPool.length) return null;
    // 从未抽过的里面随机，全部抽完后开启新一轮。
    let fresh = quizPool.filter(function(card){ return !quizSeen.has(card); });
    if(!fresh.length){ quizSeen.clear(); fresh = quizPool; }
    const card = fresh[Math.floor(Math.random()*fresh.length)];
    quizSeen.add(card);
    return card;
  }
  function showQuiz(emptyMessage){
    cancelQuizNext();
    quizCur = pickRandom();
    const moveFocus = !quizCur && quizActions.includes(document.activeElement);
    quizActions.forEach(function(button){ button.disabled = !quizCur; });
    quizYi.hidden = true;
    if(!quizCur){
      quizSubj.textContent = quizYi.textContent = quizSrc.textContent = "";
      quizCount.textContent = "0 张可抽";
      quizJue.textContent = emptyMessage || "当前范围没有可抽的卡片。切换科目或调整掌握状态筛选。";
      if(moveFocus) quizJue.focus({preventScroll: true});
      updateQuizMark();
      return;
    }
    const subject = subjectById.get(quizCur.sid);
    const group = quizCur.el.closest(".group");
    quizSubj.textContent = subject.name + " · " + group.querySelector(".group-h").textContent.trim();
    quizJue.textContent = quizCur.jueText;
    quizYi.textContent = quizCur.yiText;
    quizSrc.textContent = quizCur.srcText ? "出处：" + quizCur.srcText : "";
    quizCount.textContent = "已抽 " + quizSeen.size + " / 池 " + quizPool.length + " 张（随机）";
    updateQuizMark();
  }
  function updateQuizMark(){
    const active = !!(quizCur && done[quizCur.uid]);
    quizMark.textContent = active ? "✓ 已记住" : "✓ 记住";
    quizMark.classList.toggle("active", active);
  }
  function removeCurrentFromPool(){
    quizPool = quizPool.filter(function(card){ return card !== quizCur; });
    quizSeen.delete(quizCur);
  }
  qchips.forEach(function(chip){
    chip.onclick = function(){ selectQuizRange(chip.dataset.q); restartQuiz(); };
  });
  selectQuizRange(quizRange);
  skipDone.onchange = function(){ if(skipDone.checked) onlyDone.checked = false; restartQuiz(); };
  onlyDone.onchange = function(){ if(onlyDone.checked) skipDone.checked = false; restartQuiz(); };
  byId("btn-quiz").onclick = function(){
    selectQuizRange(curFilter);
    restartQuiz();
    openModal(quizMask);
  };
  quizShow.onclick = function(){ quizYi.hidden = false; };
  quizNext.onclick = function(){ showQuiz(); };
  quizAgain.onclick = restartQuiz;
  quizMark.onclick = function(){
    if(!quizCur) return;
    cancelQuizNext();
    setDone(quizCur.uid, true);
    updateQuizMark();
    if(skipDone.checked){
      removeCurrentFromPool();
      if(!quizPool.length){ showQuiz("本轮全部掌握。切换科目或调整筛选后可以继续抽背。"); return; }
    }
    // 标记后自动进下一张（若未勾选“只抽已掌握”）。
    if(!onlyDone.checked){
      quizNextTimer = setTimeout(function(){ if(isModalOpen(quizMask)) showQuiz(); }, 350);
    }
  };
  quizUnmark.onclick = function(){
    if(!quizCur) return;
    cancelQuizNext();
    setDone(quizCur.uid, false);
    if(onlyDone.checked){
      removeCurrentFromPool();
      showQuiz();
      return;
    }
    if(skipDone.checked && !quizPool.includes(quizCur)){
      quizPool.push(quizCur);
      quizSeen.add(quizCur);
    }
    updateQuizMark();
  };
  // 返回顶部与打印。
  const backtop = byId("backtop");
  window.addEventListener("scroll", function(){ backtop.hidden = window.scrollY < 400; });
  backtop.onclick = function(){ window.scrollTo({top: 0, behavior: scrollBehavior()}); };
  byId("btn-print").onclick = function(){ window.print(); };
  // 搜索框下方历史下拉。
  const KEY_HIST = "koujue-hist-v1";
  const storedHist = readJSON(KEY_HIST);
  let hist = Array.isArray(storedHist) ? storedHist.filter(function(value){ return typeof value === "string"; }) : [];
  let searchTimer = null;
  let histTimer = null;
  let composing = false;
  const histBox = document.createElement("div");
  histBox.className = "hist-box";
  histBox.style.display = "none";
  histBox.id = "hist-box";
  document.querySelector(".tb-search").append(histBox);
  function addHist(query){
    query = query.trim();
    if(!query) return;
    hist = [query, ...hist.filter(function(value){ return value !== query; })].slice(0, 12);
    writeStorage(KEY_HIST, JSON.stringify(hist));
  }
  function renderHist(){
    const query = search.value.trim().toLowerCase();
    const list = hist.filter(function(value){ return value.toLowerCase().includes(query); }).slice(0, 8);
    if(!search.matches(":focus") || !list.length){ histBox.style.display = "none"; return; }
    const items = list.map(function(value){
      const item = document.createElement("button");
      item.type = "button";
      item.className = "hist-item";
      item.textContent = value;
      return item;
    });
    histBox.replaceChildren(...items);
    histBox.style.display = "block";
  }
  function cancelSearchTimers(){ clearTimeout(searchTimer); clearTimeout(histTimer); }
  function commitSearch(){
    clearTimeout(searchTimer);
    curQuery = search.value;
    applyFilter();
  }
  function scheduleSearch(){
    cancelSearchTimers();
    searchTimer = setTimeout(commitSearch, 120);
    histTimer = setTimeout(function(){ addHist(search.value); }, 1200);
    renderHist();
  }
  search.addEventListener("compositionstart", function(){ composing = true; cancelSearchTimers(); });
  search.addEventListener("compositionend", function(){ composing = false; scheduleSearch(); });
  search.addEventListener("input", function(e){ if(!composing && !e.isComposing) scheduleSearch(); });
  search.addEventListener("focus", renderHist);
  function hideHistoryOnBlur(e){
    if(e.relatedTarget !== search && !histBox.contains(e.relatedTarget)) histBox.style.display = "none";
  }
  search.addEventListener("blur", hideHistoryOnBlur);
  histBox.addEventListener("focusout", hideHistoryOnBlur);
  function selectHistory(e){
    const item = e.target.closest(".hist-item");
    if(!item) return;
    e.preventDefault();
    cancelSearchTimers();
    search.value = item.textContent;
    commitSearch();
    search.focus({preventScroll: true});
    histBox.style.display = "none";
  }
  histBox.addEventListener("mousedown", function(e){ if(e.button === 0) selectHistory(e); });
  histBox.addEventListener("click", function(e){ if(e.detail === 0) selectHistory(e); });
  byId("btn-clear").onclick = function(){
    cancelSearchTimers();
    search.value = "";
    commitSearch();
    search.focus();
    renderHist();
  };
  // 统计面板和各科进度条。
  const statsMask = byId("stats-mask");
  function refreshStats(){
    byId("st-total").textContent = cards.length;
    byId("st-done").textContent = countRecords(done);
    byId("st-star").textContent = countRecords(starred);
    byId("st-note").textContent = countRecords(notes);
    const rows = subjects.map(function(subject){
      const mastered = subject.cards.filter(function(card){ return done[card.uid]; }).length;
      const pct = (subject.cards.length ? Math.round(mastered/subject.cards.length*100) : 0) + "%";
      const row = document.createElement("div");
      row.className = "stats-bar-row";
      const name = document.createElement("span");
      name.className = "nm";
      name.textContent = subject.name;
      const track = document.createElement("div");
      track.className = "stats-bar-track";
      const fill = document.createElement("div");
      fill.className = "stats-bar-fill";
      fill.style.width = pct;
      track.append(fill);
      const percent = document.createElement("span");
      percent.className = "pc";
      percent.textContent = pct;
      row.append(name, track, percent);
      return row;
    });
    const bars = byId("stats-bars");
    bars.replaceChildren(...rows);
  }
  byId("btn-stats").onclick = function(){ refreshStats(); openModal(statsMask); };

  // 备份先校验，再在面板内确认覆盖已有记录。
  const exportMask = byId("export-mask");
  const importStatus = document.createElement("p");
  importStatus.setAttribute("role", "status");
  const importActions = document.createElement("div");
  importActions.className = "quiz-actions";
  const cancelImport = document.createElement("button");
  const confirmImport = document.createElement("button");
  [cancelImport, confirmImport].forEach(function(button){ button.type = "button"; button.className = "tb-btn"; });
  cancelImport.textContent = "取消";
  confirmImport.textContent = "确认覆盖";
  importActions.append(cancelImport, confirmImport);
  exportMask.querySelector(".export-body").append(importStatus, importActions);
  let pendingBackup = null;
  let backupReadId = 0;
  function setImportStatus(message, backup){
    pendingBackup = backup || null;
    importStatus.textContent = message;
    importActions.hidden = !pendingBackup;
  }
  function resetImport(){
    backupReadId += 1;
    setImportStatus("");
  }
  resetImport();
  byId("btn-export").onclick = function(){ openModal(exportMask); };
  function downloadBackup(){
    const data = { done, starred, notes, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], {type: "application/json"});
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "法考口诀总集-学习数据-" + data.exportedAt.slice(0, 10) + ".json";
    link.click();
    setTimeout(function(){ URL.revokeObjectURL(link.href); }, 2000);
  }
  function importBackup(backup){
    if(backup.done) done = backup.done;
    if(backup.starred) starred = backup.starred;
    if(backup.notes) notes = backup.notes;
    writeStorage(KEY_DONE, JSON.stringify(done));
    writeStorage(KEY_STAR, JSON.stringify(starred));
    writeStorage(KEY_NOTE, JSON.stringify(notes));
    syncCards();
    applyFilter();
    setImportStatus("导入成功，已恢复学习数据。");
    byId("export-download").focus({preventScroll: true});
  }
  confirmImport.onclick = function(){ if(pendingBackup) importBackup(pendingBackup); };
  cancelImport.onclick = function(){
    setImportStatus("已取消导入，学习数据未改动。");
    byId("export-download").focus({preventScroll: true});
  };
  byId("export-download").onclick = downloadBackup;
  byId("export-file").addEventListener("change", async function(e){
    const file = e.target.files[0];
    if(!file) return;
    e.target.value = "";
    const readId = ++backupReadId;
    setImportStatus("正在读取备份…");
    try{
      const data = JSON.parse(await file.text());
      if(readId !== backupReadId || !isModalOpen(exportMask)) return;
      const backup = Object.create(null);
      if(isPlainObject(data)){
        ["done", "starred", "notes"].forEach(function(kind){
          if(isPlainObject(data[kind])) backup[kind] = sanitizeImportedMap(data[kind], kind);
        });
      }
      if(!Object.keys(backup).length){ setImportStatus("导入失败，备份里没有可识别的学习记录。"); return; }
      if(doneCount || countRecords(starred) || countRecords(notes)){
        setImportStatus("导入会覆盖备份中包含的学习记录。请确认是否继续。", backup);
        cancelImport.focus({preventScroll: true});
      }else importBackup(backup);
    }catch(e){
      if(readId === backupReadId) setImportStatus("导入失败，无法读取或识别此 JSON 文件。");
    }
  });
  // 四个面板共用关闭流程，兼容 div 遮罩和原生 dialog。
  const helpMask = byId("help-mask");
  const masks = [quizMask, statsMask, exportMask, helpMask];
  const modalOpeners = new WeakMap();
  function isNativeDialog(mask){ return typeof mask.showModal === "function"; }
  function isModalOpen(mask){ return isNativeDialog(mask) ? mask.open : !mask.hidden; }
  function openModal(mask){
    if(isModalOpen(mask)) return;
    mask.hidden = false;
    const native = isNativeDialog(mask);
    if(native) mask.showModal();
    else modalOpeners.set(mask, document.activeElement);
    if(mask === quizMask) quizJue.focus({preventScroll: true});
    else if(!native) mask.querySelector("button").focus({preventScroll: true});
  }
  function finishModalClose(mask){
    mask.hidden = true;
    if(mask === quizMask) cancelQuizNext();
    if(mask === exportMask) resetImport();
  }
  function closeModal(mask){
    if(!isModalOpen(mask)) return;
    if(isNativeDialog(mask)){
      mask.close();
    }else{
      const opener = modalOpeners.get(mask);
      if(opener && mask.contains(document.activeElement)) opener.focus({preventScroll: true});
      modalOpeners.delete(mask);
    }
    finishModalClose(mask);
  }
  masks.forEach(function(mask){
    byId(mask.id.replace("-mask", "-close")).onclick = function(){ closeModal(mask); };
    mask.addEventListener("click", function(e){ if(e.target === mask) closeModal(mask); });
    mask.addEventListener("cancel", function(e){ e.preventDefault(); closeModal(mask); });
    mask.addEventListener("close", function(){ if(!mask.open && !mask.hidden) finishModalClose(mask); });
  });
  byId("btn-help").onclick = function(){ openModal(helpMask); };
  // 抽背快捷键与全局快捷键共用一次 Escape 处理。
  document.addEventListener("keydown", function(e){
    if(document.body.classList.contains("laws-mode") || e.defaultPrevented ||
       e.isComposing || e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && e.key !== "?")) return;
    const target = e.target instanceof Element ? e.target : document.activeElement;
    const typing = target.isContentEditable ||
      target.matches("textarea,select,input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=reset])");
    const openMasks = masks.filter(isModalOpen);
    if(e.key === "Escape"){
      const overlays = openMasks.filter(function(mask){ return !isNativeDialog(mask); });
      if(overlays.length){
        e.preventDefault();
        overlays.forEach(closeModal);
      }else if(!openMasks.length && typing) target.blur();
      return;
    }
    if(openMasks.length === 1 && openMasks[0] === quizMask && !typing &&
       (target === document.body || target === document.documentElement || quizMask.contains(target))){
      const interactive = target.closest("button,input,select,textarea,a,[role='button']");
      if(e.key === "ArrowRight" || (e.key === "Enter" && !interactive)){
        e.preventDefault();
        quizNext.click();
      }else if((e.code === "Space" || e.key === " ") && !interactive){
        e.preventDefault();
        if(quizYi.hidden) quizShow.click();
      }
      return;
    }
    if(openMasks.length || typing) return;
    if(e.key === "/"){
      e.preventDefault();
      byId("lookup").scrollIntoView({behavior: scrollBehavior()});
      search.focus({preventScroll: true});
    }else if(e.key === "?") openModal(helpMask);
  });
  function syncCards(){
    applyDone();
    cards.forEach(function(card){ syncCardStar(card.uid); syncCardNote(card.uid); });
  }
  syncCards();
  updateCount();
  // 双视图路由。法规条文锚点由法规模块定位。
  const studyView = byId("view-koujue");
  const lawsView = byId("view-laws");
  function switchView(v){
    const isLaws = v === "laws";
    const changed = studyView.hidden !== isLaws;
    if(changed) masks.forEach(closeModal);
    studyView.hidden = isLaws;
    lawsView.hidden = !isLaws;
    document.body.classList.toggle("laws-mode", isLaws);
    document.body.classList.toggle("law-detail", isLaws && /^#\/laws\/.+/.test(location.hash));
    document.querySelectorAll(".nav-btn").forEach(function(button){
      button.classList.toggle("active", button.dataset.view === v);
    });
    byId("crumb-current").textContent = isLaws ? "法律法规库" : "口诀总集";
    return changed;
  }
  function scrollToChapter(hash){
    if(!/^#s[1-8](?:-g[0-9]+)?$/.test(hash)) return false;
    const target = byId(hash.slice(1));
    if(!target) return false;
    if(target.closest("[hidden],.subject.hide")) byId("reset-filters").click();
    target.scrollIntoView({block: "start", behavior: scrollBehavior()});
    return true;
  }
  function routeView(){
    const hash = location.hash;
    const isLaws = /^#\/laws(?:\/|$)/i.test(hash);
    const changed = switchView(isLaws ? "laws" : "koujue");
    if(!isLaws && scrollToChapter(hash)) return;
    if(isLaws && /^#\/laws\/[^/]+\/[^/]+/i.test(hash)) return;
    if(changed || !hash || hash.startsWith("#/")) window.scrollTo({top: 0, behavior: scrollBehavior()});
  }
  document.addEventListener("click", function(e){
    if(e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const link = e.target.closest(".toc-groups a");
    if(link && link.hash === location.hash && scrollToChapter(link.hash)) e.preventDefault();
  });
  window.addEventListener("hashchange", routeView);
  routeView();
})();
