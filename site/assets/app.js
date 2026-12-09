"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  const currentDay = () =>
    new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  let today = currentDay();
  const events = [
    ...window.EDITORIAL,
    ...Object.values(window.COLLECTION).flatMap((feed) => feed.items),
  ];
  const frontPage = ["glazes", "moon", "hong-kong"];
  const rank = (e) => (frontPage.includes(e.id) ? frontPage.indexOf(e.id) : frontPage.length);
  events.sort((a, b) => rank(a) - rank(b));
  const byId = new Map(events.map((item) => [item.id, item]));
  const storageKey = "shanghai-exhibition-index:saved:v1";
  function readSaved() {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return new Set(Array.isArray(value) ? value.filter((id) => typeof id === "string") : []);
    } catch {
      return new Set();
    }
  }
  let saved = readSaved(),
    view = "index",
    limit = 9,
    slide = 0,
    selectedDay = today;
  let visibleMonth = new Date(selectedDay + "T12:00:00Z");
  const states = { live: "正在展出", soon: "即将开幕", past: "已结束", permanent: "常设展览" };
  const categories = ["当代艺术", "文物考古", "建筑设计", "摄影视像", "绘画书法"];
  const displayDate = (d) => d.replaceAll("-", ".");
  const safeSource = (url) => {
    try {
      return new URL(url).protocol === "https:" ? esc(url) : "#";
    } catch {
      return "#";
    }
  };
  const plates = new Set([
    "glaze",
    "architecture",
    "light",
    "computer",
    "archaeology",
    "jewel",
    "ink",
    "studio",
    "sound",
  ]);
  const art = (e) => "assets/" + (plates.has(e.art) ? e.art : "studio") + ".webp";
  function state(e) {
    if (e.permanent) return "permanent";
    if (e.end < today) return "past";
    return e.start && e.start > today ? "soon" : "live";
  }
  function dates(e) {
    if (e.permanent) return "常设陈列";
    return e.start ? displayDate(e.start) + " — " + displayDate(e.end) : "展至 " + displayDate(e.end);
  }
  function covers(e, day) {
    return e.permanent || ((e.start || e.knownFrom) <= day && day <= e.end);
  }
  const venue = (e) => e.venue + (e.hall && !e.hall.includes(e.venue) ? " · " + e.hall : "");
  function tag(e) {
    const s = state(e);
    return '<span class="tag ' + s + '">' + states[s] + "</span>";
  }
  function addOptions(id, items) {
    for (const text of items) $(id).add(new Option(text, text));
  }
  addOptions("category", categories);
  addOptions(
    "district",
    [...new Set(events.map((e) => e.district))].sort((a, b) => a.localeCompare(b, "zh-CN")),
  );
  function featureList() {
    const preferred = ["1615-event-computer-worlds", "E00004238", "moon"]
      .map((id) => byId.get(id))
      .filter((e) => e && state(e) === "live");
    return preferred.length
      ? preferred
      : events.filter((e) => ["live", "permanent"].includes(state(e))).slice(0, 3);
  }
  function drawFeature() {
    const picks = featureList();
    $("feature").hidden = !picks.length;
    if (!picks.length) return;
    slide = (slide + picks.length) % picks.length;
    const e = picks[slide];
    const plateName =
      { "1615-event-computer-worlds": "COMPUTER WORLDS", E00004238: "古代文明", moon: "建筑研究" }[
        e.id
      ] || e.category;
    $("feature").innerHTML =
      '<div class="feature-copy"><div class="feature-kicker"><b>精选展览</b> FIELD NOTES</div>' +
      '<h2 class="feature-title">' +
      esc(e.title.split(/[：:]/)[0]) +
      '</h2><p class="feature-venue">' +
      esc(venue(e)) +
      '</p><div class="feature-date">' +
      dates(e) +
      "</div>" +
      (e.summary ? '<p class="feature-desc">' + esc(e.summary) + "</p>" : "") +
      '<a class="dark-button" href="#exhibit/' +
      encodeURIComponent(e.id) +
      '">查看展览 <span aria-hidden="true">↗</span></a></div>' +
      '<figure class="feature-art"><img src="' +
      art(e) +
      '" alt=""><figcaption class="plate-caption">' +
      esc(plateName) +
      " / 主题图形</figcaption>" +
      (picks.length > 1
        ? '<div class="feature-controls"><button data-step="-1" aria-label="上一项精选展览">‹</button><span>' +
          String(slide + 1).padStart(2, "0") +
          " / " +
          String(picks.length).padStart(2, "0") +
          '</span><button data-step="1" aria-label="下一项精选展览">›</button></div>'
        : "") +
      "</figure>";
  }
  function card(e) {
    return (
      '<article class="card"><a class="card-link" href="#exhibit/' +
      encodeURIComponent(e.id) +
      '">' +
      '<div class="thumb"><img loading="lazy" src="' +
      art(e) +
      '" alt=""></div><div class="card-meta">' +
      tag(e) +
      "<span>" +
      esc(e.category) +
      "</span></div>" +
      "<h2>" +
      esc(e.title) +
      "</h2><p>" +
      esc(e.venue) +
      " · " +
      esc(e.district) +
      '</p><p class="card-date">' +
      dates(e) +
      "</p></a>" +
      '<button class="save-card" aria-pressed="' +
      saved.has(e.id) +
      '" aria-label="' +
      (saved.has(e.id) ? "取消收藏" : "收藏") +
      "《" +
      esc(e.title) +
      '》" data-save="' +
      esc(e.id) +
      '"><span class="bookmark" aria-hidden="true"></span></button></article>'
    );
  }
  function filterItems() {
    const term = $("query").value.trim().toLocaleLowerCase();
    const category = $("category").value,
      district = $("district").value,
      status = $("status").value;
    return events.filter((e) => {
      if (view === "saved" && !saved.has(e.id)) return false;
      if (view === "calendar" && !covers(e, selectedDay)) return false;
      if (
        view !== "calendar" &&
        status !== "all" &&
        (status === "available" ? state(e) === "past" : state(e) !== status)
      )
        return false;
      if ((category && e.category !== category) || (district && e.district !== district)) return false;
      return (
        !term ||
        [e.title, e.venue, e.address, e.district, e.category, e.hall]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase()
          .includes(term)
      );
    });
  }
  function resetFilters() {
    $("query").value = "";
    $("category").value = "";
    $("district").value = "";
    $("status").value = view === "saved" ? "all" : "available";
    limit = 9;
  }
  function drawCards() {
    const list = filterItems();
    $("saved-count").textContent = [...saved].filter((id) => byId.has(id)).length || "";
    $("result-count").innerHTML =
      (view === "calendar" ? esc(selectedDay.slice(5).replace("-", "/")) + " · " : "") +
      "共 <b>" +
      list.length +
      "</b> 项展览";
    const filtered =
      $("query").value ||
      $("category").value ||
      $("district").value ||
      (view !== "calendar" && $("status").value !== (view === "saved" ? "all" : "available"));
    $("reset").hidden = !filtered;
    const emptyMessage =
      view === "saved" && !filtered
        ? "点击展览卡片右上角的书签，保存想去的展览。"
        : "试试其他区域、日期或关键词。";
    $("cards").innerHTML = list.length
      ? list.slice(0, limit).map(card).join("")
      : '<div class="empty"><h2>' +
        (view === "saved" && !filtered ? "还没有收藏展览" : "没有符合条件的展览") +
        "</h2>" +
        emptyMessage +
        "</div>";
    $("more").hidden = list.length <= limit;
  }
  function toggleSaved(id) {
    if (!byId.has(id)) return;
    saved.has(id) ? saved.delete(id) : saved.add(id);
    try {
      localStorage.setItem(storageKey, JSON.stringify([...saved]));
    } catch {
      /* Memory-only storage remains available. */
    }
    drawCards();
    const current = $("detail-body").querySelector("[data-save]");
    if (current?.dataset.save === id) {
      current.textContent = saved.has(id) ? "已收藏 · 取消" : "收藏展览";
      current.setAttribute("aria-pressed", saved.has(id));
    }
  }
  const dayString = (date) => date.toISOString().slice(0, 10);
  function drawCalendar() {
    const y = visibleMonth.getUTCFullYear(),
      m = visibleMonth.getUTCMonth();
    const monthStart = new Date(Date.UTC(y, m, 1)),
      last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    $("month-title").textContent = y + " 年 " + (m + 1) + " 月";
    let cells = '<span aria-hidden="true"></span>'.repeat((monthStart.getUTCDay() + 6) % 7);
    for (let day = 1; day <= last; day++) {
      const d = dayString(new Date(Date.UTC(y, m, day)));
      const starts = events.filter((e) => e.start === d).length,
        ends = events.filter((e) => e.end === d).length;
      cells +=
        '<button class="month-day ' +
        (d === today ? "is-today" : "") +
        '" data-day="' +
        d +
        '" aria-label="' +
        d +
        (starts ? "，" + starts + " 项开幕" : "") +
        (ends ? "，" + ends + " 项截止" : "") +
        '" aria-pressed="' +
        (selectedDay === d) +
        '">' +
        day +
        '<span class="dots">' +
        (starts ? "<i></i>" : "") +
        (ends ? '<i class="end"></i>' : "") +
        "</span></button>";
    }
    $("month-grid").innerHTML = cells;
  }
  function shiftMonth(delta) {
    const y = visibleMonth.getUTCFullYear(),
      m = visibleMonth.getUTCMonth() + delta;
    const day = Math.min(Number(selectedDay.slice(8)), new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
    visibleMonth = new Date(Date.UTC(y, m, day));
    selectedDay = dayString(visibleMonth);
    limit = 9;
    drawCalendar();
    drawCards();
  }
  function setView(next, scroll) {
    if (view !== next) {
      view = next;
      resetFilters();
    }
    $("home").hidden = view !== "index";
    $("month-panel").hidden = view !== "calendar";
    $("status-wrap").hidden = view === "calendar";
    const labels = {
      index: ["展览索引", "EXHIBITION INDEX"],
      calendar: ["展期日历", "EXHIBITION CALENDAR"],
      saved: ["我的收藏", "SAVED EXHIBITIONS"],
    };
    $("section-title").textContent = labels[view][0];
    $("section-kicker").textContent = labels[view][1];
    document.querySelectorAll("[data-view]").forEach((a) => {
      if (a.dataset.view === view) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    if (view === "calendar") drawCalendar();
    drawCards();
    if (scroll)
      requestAnimationFrame(() =>
        view === "index" ? $("directory").scrollIntoView() : window.scrollTo(0, 0),
      );
  }
  function showDetails(e) {
    $("detail-body").innerHTML =
      '<img class="detail-img" src="' +
      art(e) +
      '" alt="展览主题图形"><div class="detail-text">' +
      '<div class="card-meta">' +
      tag(e) +
      " " +
      esc(e.category) +
      '</div><h2 id="dialog-title">' +
      esc(e.title) +
      "</h2>" +
      (e.summary ? "<p>" + esc(e.summary) + "</p>" : "") +
      "<dl><dt>展期</dt><dd>" +
      dates(e) +
      "</dd><dt>场馆</dt><dd>" +
      esc(e.venue) +
      "</dd>" +
      (e.hall ? "<dt>展厅</dt><dd>" + esc(e.hall) + "</dd>" : "") +
      "<dt>地址</dt><dd>" +
      esc(e.address) +
      "</dd><dt>来源</dt><dd>" +
      esc(e.sourceName) +
      "</dd></dl>" +
      '<div class="detail-actions"><a class="dark-button" href="' +
      safeSource(e.source) +
      '" target="_blank" rel="noopener noreferrer">查看原始展讯 ↗</a>' +
      '<button class="outline" data-save="' +
      esc(e.id) +
      '" aria-pressed="' +
      saved.has(e.id) +
      '">' +
      (saved.has(e.id) ? "已收藏 · 取消" : "收藏展览") +
      "</button></div></div>";
    $("detail").setAttribute("aria-labelledby", "dialog-title");
    if (!$("detail").open) $("detail").showModal();
    $("detail").scrollTop = 0;
  }
  function showSources() {
    const list = [
      [
        "shanghai-specials",
        "上海博物馆 · 特别展览",
        "https://www.shanghaimuseum.net/mu/frontend/pg/m/display/offline-exhibit",
      ],
      [
        "shanghai-east",
        "上海博物馆 · 东馆常设展",
        "https://www.shanghaimuseum.net/mu/frontend/pg/m/display/gallery-east",
      ],
      ["west-bund", "西岸美术馆 · 展览目录", "https://wbmshanghai.com/zh-hans/exhibition"],
      ["fotografiska", "Fotografiska 上海 · 展览目录", "https://shanghai.fotografiska.com/zh/current"],
    ];
    $("detail-body").innerHTML =
      '<div class="detail-text source-info"><p class="eyebrow">SOURCES</p><h2 id="dialog-title">数据来源与更新</h2><h3>馆方目录</h3><p>网站每天尝试同步下列公开目录。各来源最近一次成功同步的日期如下。</p><ul>' +
      list
        .map(
          ([k, n, u]) =>
            '<li><a target="_blank" rel="noopener noreferrer" href="' +
            u +
            '">' +
            n +
            " ↗</a> · " +
            displayDate(window.COLLECTION[k].checked) +
            "</li>",
        )
        .join("") +
      "</ul><h3>编辑收录</h3>" +
      "<p>其他展览根据上海市文旅推广网、市文化和旅游局及馆方展讯整理，首批资料于 2026.12.10 核对。每项展览在详情中列出来源。</p><p>日历展示公布的展期，休馆日、预约方式和临时调整请以场馆公告为准。配图为本站绘制的主题图形。</p></div>";
    $("detail").setAttribute("aria-labelledby", "dialog-title");
    $("detail").showModal();
  }
  let returnHash = "",
    detailOpenedHere = false;
  function closeDetails() {
    if (location.hash.startsWith("#exhibit/")) {
      if (detailOpenedHere) {
        history.back();
        return;
      }
      history.replaceState(null, "", location.pathname + location.search + (returnHash || ""));
    }
    if ($("detail").open) $("detail").close();
  }
  function route(scroll = false) {
    const hash = location.hash;
    if (hash.startsWith("#exhibit/")) {
      let id = "";
      try {
        id = decodeURIComponent(hash.slice(9));
      } catch {
        /* Invalid links fall through to the index. */
      }
      const e = byId.get(id);
      if (e) {
        showDetails(e);
        return;
      }
    }
    if ($("detail").open) $("detail").close();
    detailOpenedHere = false;
    returnHash = hash.startsWith("#exhibit/") ? "" : hash;
    setView(hash === "#saved" ? "saved" : hash === "#calendar" ? "calendar" : "index", scroll);
  }
  document.addEventListener("click", (ev) => {
    const saver = ev.target.closest("[data-save]");
    if (saver) {
      const id = saver.dataset.save;
      toggleSaved(id);
      if (!saver.isConnected) {
        const next = [...$("cards").querySelectorAll("[data-save]")].find((b) => b.dataset.save === id);
        (next || $("query")).focus({ preventScroll: true });
      }
      return;
    }
    if (ev.target.closest('a[href^="#exhibit/"]')) {
      returnHash = location.hash;
      detailOpenedHere = true;
    }
    const step = ev.target.closest("[data-step]");
    if (step) {
      slide += Number(step.dataset.step);
      drawFeature();
      $("feature")
        .querySelector('[data-step="' + step.dataset.step + '"]')
        .focus({ preventScroll: true });
    }
    const day = ev.target.closest("[data-day]");
    if (day) {
      selectedDay = day.dataset.day;
      limit = 9;
      drawCalendar();
      drawCards();
      $("month-grid")
        .querySelector('[data-day="' + selectedDay + '"]')
        .focus({ preventScroll: true });
    }
  });
  $("query").addEventListener("input", () => {
    limit = 9;
    drawCards();
  });
  for (const id of ["category", "district", "status"])
    $(id).addEventListener("change", () => {
      limit = 9;
      drawCards();
    });
  $("reset").onclick = () => {
    resetFilters();
    drawCards();
  };
  $("more").onclick = () => {
    const previous = limit;
    limit += 9;
    drawCards();
    $("cards").children[previous]?.querySelector("a")?.focus({ preventScroll: true });
  };
  $("month-prev").onclick = () => shiftMonth(-1);
  $("month-next").onclick = () => shiftMonth(1);
  $("month-today").onclick = () => {
    selectedDay = today;
    visibleMonth = new Date(today + "T12:00:00Z");
    limit = 9;
    drawCalendar();
    drawCards();
  };
  $("sources").onclick = showSources;
  $("detail").querySelector(".close").onclick = closeDetails;
  $("detail").addEventListener("cancel", (ev) => {
    ev.preventDefault();
    closeDetails();
  });
  $("detail").addEventListener("click", (ev) => {
    if (ev.target === $("detail")) closeDetails();
  });
  window.addEventListener("hashchange", () =>
    route(!location.hash.startsWith("#exhibit/") && !detailOpenedHere),
  );
  window.addEventListener("storage", (ev) => {
    if (ev.key === storageKey) {
      saved = readSaved();
      drawCards();
      if (location.hash.startsWith("#exhibit/")) route();
    }
  });
  function refreshDate() {
    const now = currentDay();
    if (today !== now) {
      today = now;
      drawFeature();
      drawCards();
      if (view === "calendar") drawCalendar();
    }
    $("today").textContent = "上海 / " + displayDate(today);
  }
  window.addEventListener("focus", refreshDate);
  refreshDate();
  drawFeature();
  setView("index", false);
  route(Boolean(location.hash && !location.hash.startsWith("#exhibit/")));
})();
