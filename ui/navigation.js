/*
 * [INPUT]: index.html 的导航、法规目录、原生弹窗和法规引用遮罩。
 * [OUTPUT]: 同步导航状态、目录抽屉、弹窗外侧关闭和法规引用焦点。
 * [POS]: 在 study.js 切换视图后执行口诀快捷入口。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
(function(){
  var byId = function(id){ return document.getElementById(id); };
  var library = document.querySelector(".library-index");
  var navList = byId("lib-list");
  var navToc = byId("lib-toc");
  var chapters = byId("laws-mid");
  var compact = matchMedia("(max-width:930px)");
  var studyView = byId("view-koujue");
  var lawsView = byId("view-laws");
  var pendingAction = null;

  function setPane(pane) {
    if(!library) return;
    library.dataset.pane = pane;
    if(navList) navList.setAttribute("aria-expanded", String(pane === "list"));
    if(navToc){
      navToc.setAttribute("aria-expanded", String(pane === "toc"));
      navToc.hidden = !chapters || chapters.hidden;
    }
  }

  function togglePane(pane) {
    if(library) setPane(compact.matches && library.dataset.pane === pane ? "none" : pane);
  }

  function syncRoute() {
    var hash = location.hash;
    var law = /^#\/laws\/.+$/i.test(hash) && hash.length > 7;
    document.body.classList.toggle("law-detail", law);
    document.querySelectorAll("#sidebar a").forEach(function(link){
      if(link.classList.contains("active")) link.setAttribute("aria-current","page");
      else link.removeAttribute("aria-current");
    });
    if(library && (!law || compact.matches || !library.dataset.pane)) setPane(compact.matches ? "none" : "list");
    if(pendingAction && studyView && !studyView.hidden){
      var action = pendingAction;
      pendingAction = null;
      action();
    }
  }

  if(navList){
    navList.onclick = function(){ togglePane("list"); };
    navList.setAttribute("aria-controls","laws-left");
  }
  if(navToc){
    navToc.onclick = function(){ togglePane("toc"); };
    navToc.setAttribute("aria-controls","laws-mid");
  }
  if(chapters && navToc) new MutationObserver(function(){
    if(chapters.hidden && library?.dataset.pane === "toc") setPane(compact.matches ? "none" : "list");
    navToc.hidden = chapters.hidden;
  }).observe(chapters,{attributes:true,attributeFilter:["hidden"]});
  library?.addEventListener("click",function(event){
    if(compact.matches && event.target.closest("a")) setPane("none");
  });
  compact.addEventListener("change",function(){ setPane(compact.matches ? "none" : "list"); });
  window.addEventListener("hashchange",syncRoute);
  syncRoute();

  var tocToggle = byId("toc-toggle");
  var toc = byId("chapters");
  if(tocToggle && toc) tocToggle.onclick = function(){
    toc.hidden = !toc.hidden;
    tocToggle.setAttribute("aria-expanded",String(!toc.hidden));
  };
  var findLaw = byId("find-law");
  if(findLaw) findLaw.onclick = function(){
    byId("library-search")?.scrollIntoView();
    byId("laws-q")?.focus({preventScroll:true});
  };

  function fromStudy(action) {
    if(!studyView) return;
    if(!studyView.hidden){ action(); return; }
    pendingAction = action;
    location.hash = "#/koujue";
  }

  function bindShortcut(id, targetId){
    var shortcut = byId(id);
    if(shortcut) shortcut.onclick = function(){ fromStudy(function(){ byId(targetId)?.click(); }); };
  }
  var openStars = byId("open-stars");
  if(openStars) openStars.onclick = function(){
    fromStudy(function(){
      var toggle = byId("btn-starred");
      if(toggle && !toggle.classList.contains("active")) toggle.click();
      byId("lookup")?.scrollIntoView();
    });
  };
  bindShortcut("open-stats", "btn-stats");
  bindShortcut("mobile-stats", "btn-stats");
  bindShortcut("open-backup", "btn-export");
  bindShortcut("mobile-backup", "btn-export");

  var needsClosedByFallback = window.HTMLDialogElement &&
    !("closedBy" in HTMLDialogElement.prototype);
  var outsidePress = null;
  function containsPoint(element, event){
    var rect = element.getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX <= rect.right &&
      event.clientY >= rect.top && event.clientY <= rect.bottom;
  }
  function isOutsidePanel(event){
    var dialog = event.target;
    if(!dialog.matches?.('dialog.quiz-mask[open][closedby="any"]')) return false;
    var panel = dialog.querySelector(".quiz-panel");
    // 全屏 dialog 的空白仍在 dialog 边界内，由面板边界判断外侧。
    return panel && !containsPoint(panel, event) &&
      (needsClosedByFallback || containsPoint(dialog, event));
  }
  document.addEventListener("pointerdown",function(event){
    if(event.isPrimary && event.button === 0) outsidePress = isOutsidePanel(event) ? event : null;
  });
  document.addEventListener("pointerup",function(event){
    if(!outsidePress || outsidePress.pointerId !== event.pointerId) return;
    var dialog = outsidePress.target;
    outsidePress = null;
    if(dialog === event.target && isOutsidePanel(event)) dialog.close();
  });
  document.addEventListener("pointercancel",function(event){
    if(outsidePress?.pointerId === event.pointerId) outsidePress = null;
  });

  var lawsMask = byId("laws-modal-mask");
  var lawsClose = byId("laws-modal-close");
  var lawsOpener = null;
  if(lawsMask) new MutationObserver(function(){
    if(lawsMask.hidden){
      if(lawsOpener?.isConnected && !lawsOpener.closest("[hidden],[inert]")) lawsOpener.focus({preventScroll:true});
      lawsOpener = null;
    }else if(!lawsMask.contains(document.activeElement)){
      lawsOpener = document.activeElement;
      lawsClose?.focus({preventScroll:true});
    }
  }).observe(lawsMask,{attributes:true,attributeFilter:["hidden"]});

  document.addEventListener("click",function(event){
    document.querySelectorAll(".settings[open]").forEach(function(menu){
      if(!menu.contains(event.target)) menu.open = false;
      else if(event.target.closest(".menu-action")){
        menu.querySelector("summary")?.focus({preventScroll:true});
        menu.open = false;
      }
    });
  },true);
  // 在法规模块的捕获监听器关闭弹窗之前读取弹窗状态。
  window.addEventListener("keydown",function(event){
    if(event.key !== "Escape") return;
    if(document.querySelector("dialog[open], #laws-modal-mask:not([hidden])")) return;
    var menus = document.querySelectorAll(".settings[open]");
    if(menus.length) menus.forEach(function(menu){ menu.open = false; });
    else if(compact.matches && lawsView && !lawsView.hidden) setPane("none");
  },true);
})();
