/*
 * [INPUT]: index.html 的导航、快捷入口和法规目录面板。
 * [OUTPUT]: 菜单行为、目录折叠及页面定位。
 * [POS]: 连接站点级控件与两页各自的交互模块。
 * [PROTOCOL]: Update this header on change, then check AGENTS.md
 */
(function(){
  var byId = function(id){ return document.getElementById(id); };
  var library = document.querySelector(".library-index");
  var navList = byId("lib-list");
  var navToc = byId("lib-toc");
  var chapters = byId("laws-mid");
  var compact = matchMedia("(max-width:930px)");

  function setPane(pane) {
    library.dataset.pane = pane;
    navList.setAttribute("aria-expanded", String(pane === "list"));
    navToc.setAttribute("aria-expanded", String(pane === "toc"));
    navToc.hidden = chapters.hidden;
  }

  function togglePane(pane) {
    setPane(compact.matches && library.dataset.pane === pane ? "none" : pane);
  }

  function syncRoute() {
    var hash = location.hash;
    var law = /^#\/laws\//.test(hash) && hash.length > 7;
    document.body.classList.toggle("law-detail", law);
    document.querySelectorAll("#sidebar a").forEach(function(link){
      if(link.classList.contains("active")) link.setAttribute("aria-current","page");
      else link.removeAttribute("aria-current");
    });
    if(!law || compact.matches || !library.dataset.pane) setPane(compact.matches ? "none" : "list");
  }

  navList.onclick = function(){ togglePane("list"); };
  navToc.onclick = function(){ togglePane("toc"); };
  navList.setAttribute("aria-controls","laws-left");
  navToc.setAttribute("aria-controls","laws-mid");
  new MutationObserver(function(){
    if(chapters.hidden && library.dataset.pane === "toc") setPane(compact.matches ? "none" : "list");
    navToc.hidden = chapters.hidden;
  }).observe(chapters,{attributes:true,attributeFilter:["hidden"]});
  library.addEventListener("click",function(event){
    if(compact.matches && event.target.closest("a")) setPane("none");
  });
  compact.addEventListener("change",function(){ setPane(compact.matches ? "none" : "list"); });
  window.addEventListener("hashchange",syncRoute);
  syncRoute();

  var tocToggle = byId("toc-toggle");
  var toc = byId("chapters");
  tocToggle.onclick = function(){
    toc.hidden = !toc.hidden;
    tocToggle.setAttribute("aria-expanded",String(!toc.hidden));
  };
  byId("find-law").onclick = function(){
    byId("library-search").scrollIntoView();
    byId("laws-q").focus({preventScroll:true});
  };

  function fromStudy(action) {
    if(!byId("view-koujue").hidden){ action(); return; }
    location.hash = "#/koujue";
    window.addEventListener("hashchange",action,{once:true});
  }

  function trigger(id){ return function(){ fromStudy(function(){byId(id).click();}); }; }
  byId("open-stars").onclick = function(){
    fromStudy(function(){
      var toggle = byId("btn-starred");
      if(!toggle.classList.contains("active")) toggle.click();
      byId("lookup").scrollIntoView();
    });
  };
  byId("open-stats").onclick = byId("mobile-stats").onclick = trigger("btn-stats");
  byId("open-backup").onclick = byId("mobile-backup").onclick = trigger("btn-export");

  document.addEventListener("click",function(event){
    document.querySelectorAll(".settings[open]").forEach(function(menu){
      if(!menu.contains(event.target) || event.target.closest(".menu-action")) menu.open = false;
    });
  });
  document.addEventListener("keydown",function(event){
    if(event.key !== "Escape") return;
    document.querySelectorAll(".settings[open]").forEach(function(menu){menu.open=false;});
    if(compact.matches && !byId("view-laws").hidden) setPane("none");
  });
})();
