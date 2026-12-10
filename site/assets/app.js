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
  const isStage = (e) => e.kind === "stage";
  const playTitle = (e) => e.title.match(/《([^》]+)》/)?.[1] || e.title;
  const venuePositions = new Map(window.VENUES.map((venue, index) => [venue.name, index]));
  const officialShows = ["culture-square", "grand-stage", "oriental-arts"].flatMap(
    (key) => window.COLLECTION[key]?.items || [],
  );
  // Retain the official venue's listing and curtain times when the presenter lists the same run.
  const events = [
    ...window.EDITORIAL,
    ...Object.values(window.COLLECTION).flatMap((feed) => feed.items),
  ].filter(
    (e) =>
      venuePositions.has(e.venue) &&
      !(
        e.id.startsWith("smg-") &&
        officialShows.some(
          (other) =>
            other.venue === e.venue &&
            playTitle(other) === playTitle(e) &&
            e.start <= other.end &&
            other.start <= e.end,
        )
      ),
  );
  const frontPage = ["E00004238", "moon", "long-decade"];
  const rank = (e) => (frontPage.includes(e.id) ? frontPage.indexOf(e.id) : frontPage.length);
  const venueRank = (e) => venuePositions.get(e.venue);
  events.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(Boolean(a.permanent)) - Number(Boolean(b.permanent)) ||
      venueRank(a) - venueRank(b),
  );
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
    view = null,
    limit = 9,
    slide = 0,
    selectedDay = today;
  let visibleMonth = new Date(selectedDay + "T12:00:00Z");
  const states = { live: "正在展出", soon: "即将开幕", past: "已结束", permanent: "常设展览" };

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
    "musical",
    "opera",
    "drama",
  ]);
  const art = (e) => "assets/" + (plates.has(e.art) ? e.art : "studio") + ".webp";
  // Record failures for this page so rebuilding cards does not retry a broken remote image.
  const failedImages = new Set();
  function choicesFor(e) {
    const images = [];
    if (!isStage(e)) {
      if (e.image && safeSource(e.image.url) !== "#")
        images.push({ ...e.image, kind: "exhibition", source: e.image.source || e.source });
      const photo = window.VENUE_PHOTOS?.[e.venue];
      if (photo && /^assets\/venues\/[a-z0-9-]+\.webp$/.test(photo.url))
        images.push({ ...photo, kind: "venue" });
    }
    images.push({ url: art(e), kind: "default" });
    return images;
  }
  function availableImage(e) {
    const choices = choicesFor(e);
    return choices.find((image) => !failedImages.has(image.url)) || choices[choices.length - 1];
  }
  function imageDescription(e, image) {
    if (image.kind === "venue") return e.venue + "场馆照片";
    if (image.kind === "exhibition") return e.title + "展览配图";
    return "本站绘制的主题图形";
  }
  function activityImage(e, location) {
    const image = availableImage(e);
    return (
      '<img class="' +
      (location === "detail" ? "detail-img" : "activity-img") +
      '" data-image-event="' +
      esc(e.id) +
      '" data-image-kind="' +
      image.kind +
      '" ' +
      (location === "card" || image.kind === "exhibition" ? 'loading="lazy" ' : "") +
      'decoding="async" src="' +
      esc(image.url) +
      '" alt="' +
      (location === "card" ? "" : esc(imageDescription(e, image))) +
      '">'
    );
  }
  function imageLabel(e, image) {
    return image.kind === "venue"
      ? e.venue + " · 场馆照片"
      : image.kind === "exhibition"
        ? "展览配图"
        : "主题图形";
  }
  function imageCredit(e, image) {
    if (image.kind === "default") return "";
    const source = safeSource(image.source);
    const label = imageLabel(e, image);
    const license =
      image.license && safeSource(image.licenseUrl) !== "#"
        ? ' · <a href="' +
          safeSource(image.licenseUrl) +
          '" target="_blank" rel="noopener noreferrer">' +
          esc(image.license) +
          "</a>"
        : "";
    return (
      esc(label) +
      ' · <a href="' +
      source +
      '" target="_blank" rel="noopener noreferrer">' +
      esc(image.credit || e.sourceName) +
      "</a>" +
      license
    );
  }
  function replaceFailedImage(img) {
    if (
      !(img instanceof HTMLImageElement) ||
      !img.dataset.imageEvent ||
      img.dataset.imageKind === "default"
    )
      return;
    const e = byId.get(img.dataset.imageEvent);
    if (!e) return;
    failedImages.add(img.getAttribute("src"));
    const replacement = availableImage(e);
    img.dataset.imageKind = replacement.kind;
    if (img.hasAttribute("alt") && img.alt) img.alt = imageDescription(e, replacement);
    const frame = img.closest(".feature-art");
    if (frame) frame.querySelector("figcaption").textContent = imageLabel(e, replacement);
    const detail = img.closest("#detail-body");
    if (detail) {
      const credit = detail.querySelector(".image-credit");
      if (credit) credit.innerHTML = imageCredit(e, replacement);
    }
    img.src = replacement.url;
  }
  document.addEventListener("error", (event) => replaceFailedImage(event.target), true);
  document.addEventListener("load", (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || img.dataset.imageKind !== "exhibition") return;
    if (img.naturalHeight > img.naturalWidth && img.classList.contains("activity-img")) {
      img.classList.add("poster");
      img.parentElement.style.setProperty("--poster-image", "url(" + JSON.stringify(img.src) + ")");
    }
  }, true);

  const imageObservers = new WeakMap();
  function watchRemoteImages(container) {
    imageObservers.get(container)?.disconnect();
    const images = container.querySelectorAll('img[data-image-kind="exhibition"]');
    if (!images.length) return;
    const observer = new IntersectionObserver((entries) => {
      for (const { target: img, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(img);
        if (img.complete) continue;
        const src = img.getAttribute("src");
        // Only time an external image once it is visible, when native lazy loading has started.
        setTimeout(() => {
          if (img.isConnected && !img.complete && img.getAttribute("src") === src)
            replaceFailedImage(img);
        }, 10000);
      }
    });
    imageObservers.set(container, observer);
    images.forEach((img) => observer.observe(img));
  }
  function state(e) {
    if (e.permanent) return "permanent";
    if (e.end < today) return "past";
    return e.start && e.start > today ? "soon" : "live";
  }
  function dates(e) {
    if (e.permanent) return "常设陈列";
    if (e.start === e.end && e.start) return displayDate(e.start);
    return e.start ? displayDate(e.start) + " — " + displayDate(e.end) : "展至 " + displayDate(e.end);
  }
  function covers(e, day) {
    if (isStage(e)) return (e.sessions || []).some((t) => t.slice(0, 10) === day);
    return e.permanent || ((e.start || e.knownFrom) <= day && day <= e.end);
  }
  const venue = (e) => e.venue + (e.hall && !e.hall.includes(e.venue) ? " · " + e.hall : "");
  function tag(e) {
    const s = state(e);
    const stageStatus = {
      live: covers(e, today) ? "今日演出" : "演期中",
      soon: "即将上演",
      past: "已结束",
    };
    return '<span class="tag ' + s + '">' + (isStage(e) ? stageStatus[s] : states[s]) + "</span>";
  }
  function addOptions(id, items) {
    for (const text of items) $(id).add(new Option(text, text));
  }
  function inSection(e) {
    if (view === "stage") return isStage(e);
    if (view === "index") return !isStage(e);
    return !$("kind").value || ($("kind").value === "stage") === isStage(e);
  }
  function setChoices(id, first, choices) {
    const old = $(id).value;
    $(id).replaceChildren(new Option(first, ""));
    addOptions(
      id,
      [...new Set(choices)].sort((a, b) => a.localeCompare(b, "zh-CN")),
    );
    if ([...$(id).options].some((o) => o.value === old)) $(id).value = old;
  }
  function updateChoices() {
    const items = events.filter(inSection);
    setChoices(
      "category",
      "全部类型",
      items.map((e) => e.category),
    );
    setChoices(
      "district",
      "全部区域",
      items.map((e) => e.district),
    );
    const venues = items.filter((e) => !$("district").value || e.district === $("district").value);
    setChoices(
      "venue-filter",
      "全部场馆",
      venues.map((e) => e.venue),
    );
  }
  function featureList() {
    if (view === "stage") {
      const picks = events.filter((e) => isStage(e) && state(e) !== "past");
      const spotlight = [
        picks.find((e) => e.title.includes("剧院魅影")),
        picks.find((e) => e.category === "话剧" && e.sessions.length),
        picks.find((e) => e.category === "歌剧"),
      ].filter(Boolean);
      return spotlight.length ? spotlight : picks.slice(0, 3);
    }
    const preferred = ["1615-event-computer-worlds", "E00004238", "moon"]
      .map((id) => byId.get(id))
      .filter((e) => e && state(e) === "live");
    return preferred.length
      ? preferred
      : events.filter((e) => !isStage(e) && ["live", "permanent"].includes(state(e))).slice(0, 3);
  }
  function drawFeature() {
    const picks = featureList();
    $("feature").hidden = !picks.length;
    if (!picks.length) return;
    slide = (slide + picks.length) % picks.length;
    const e = picks[slide];
    const stage = isStage(e);
    $("feature").innerHTML =
      (stage
        ? '<div class="feature-copy"><div class="feature-kicker"><b>剧场精选</b> ON STAGE</div>'
        : '<div class="feature-copy"><div class="feature-kicker"><b>精选展览</b> FIELD NOTES</div>') +
      '<h2 class="feature-title">' +
      esc(stage ? playTitle(e) : e.title.split(/[：:]/)[0]) +
      '</h2><p class="feature-venue">' +
      esc(venue(e)) +
      '</p><div class="feature-date">' +
      dates(e) +
      "</div>" +
      (e.summary ? '<p class="feature-desc">' + esc(e.summary) + "</p>" : "") +
      '<a class="dark-button" href="#exhibit/' +
      encodeURIComponent(e.id) +
      '">' +
      (stage ? "查看演出" : "查看展览") +
      ' <span aria-hidden="true">↗</span></a></div>' +
      '<figure class="feature-art">' +
      activityImage(e, "feature") +
      '<figcaption class="plate-caption">' +
      esc(imageLabel(e, availableImage(e))) +
      "</figcaption>" +
      (picks.length > 1
        ? '<div class="feature-controls"><button data-step="-1" aria-label="上一项精选活动">‹</button><span>' +
          String(slide + 1).padStart(2, "0") +
          " / " +
          String(picks.length).padStart(2, "0") +
          '</span><button data-step="1" aria-label="下一项精选活动">›</button></div>'
        : "") +
      "</figure>";
    watchRemoteImages($("feature"));
  }
  function card(e) {
    return (
      '<article class="card"><a class="card-link" href="#exhibit/' +
      encodeURIComponent(e.id) +
      '">' +
      '<div class="thumb">' +
      activityImage(e, "card") +
      (isStage(e) ? "" : '<span class="venue-caption">场馆照片</span>') +
      '</div><div class="card-meta">' +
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
      (isStage(e) && view === "calendar" ? esc(sessionLabel(e, selectedDay)) : dates(e)) +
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
    const filtered = events.filter((e) => {
      if (!inSection(e) || ($("venue-filter").value && $("venue-filter").value !== e.venue))
        return false;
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
        [e.title, e.venue, e.address, e.district, e.category, e.hall, ...(e.aliases || [])]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase()
          .includes(term)
      );
    });
    if (view === "stage") {
      const nextDate = (e) =>
        (e.sessions || []).find((t) => t.slice(0, 10) >= today) || (e.start < today ? today : e.start);
      return filtered.sort(
        (a, b) => nextDate(a).localeCompare(nextDate(b)) || a.title.localeCompare(b.title, "zh-CN"),
      );
    }
    if (view === "calendar") return filtered.sort((a, b) => Number(isStage(b)) - Number(isStage(a)));
    return filtered;
  }
  function resetFilters() {
    $("query").value = "";
    $("venue-type").value = "";
    $("kind").value = "";
    $("venue-filter").value = "";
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
      "</b> " +
      (view === "stage" ? "部剧目" : view === "index" ? "项展览" : "项活动");
    const filtered =
      $("kind").value ||
      $("venue-filter").value ||
      $("query").value ||
      $("category").value ||
      $("district").value ||
      (view !== "calendar" && $("status").value !== (view === "saved" ? "all" : "available"));
    $("reset").hidden = !filtered;
    const emptyMessage =
      view === "saved" && !filtered
        ? "点击卡片右上角的书签，保存想去的活动。"
        : "试试其他区域、日期或关键词。";
    $("cards").innerHTML = list.length
      ? list.slice(0, limit).map(card).join("")
      : '<div class="empty"><h2>' +
        (view === "saved" && !filtered ? "还没有收藏活动" : "没有符合条件的活动") +
        "</h2>" +
        emptyMessage +
        "</div>";
    $("more").hidden = list.length <= limit;
    watchRemoteImages($("cards"));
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
      current.textContent = saved.has(id) ? "已收藏 · 取消" : "收藏活动";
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
      const starts = events.filter((e) => !isStage(e) && e.start === d).length,
        ends = events.filter((e) => !isStage(e) && e.end === d).length;
      const performances = events.filter((e) => isStage(e) && covers(e, d)).length;
      cells +=
        '<button class="month-day ' +
        (d === today ? "is-today" : "") +
        '" data-day="' +
        d +
        '" aria-label="' +
        d +
        (starts ? "，" + starts + " 项开幕" : "") +
        (ends ? "，" + ends + " 项截止" : "") +
        (performances ? "，" + performances + " 部剧目演出" : "") +
        '" aria-pressed="' +
        (selectedDay === d) +
        '">' +
        day +
        '<span class="dots">' +
        (starts ? "<i></i>" : "") +
        (ends ? '<i class="end"></i>' : "") +
        (performances ? '<i class="performance-dot"></i>' : "") +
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
  const activityCounts = new Map();
  for (const event of events) {
    activityCounts.set(event.venue, (activityCounts.get(event.venue) || 0) + 1);
  }
  addOptions("venue-type", new Set(window.VENUES.map((venue) => venue.type)));
  function drawVenues() {
    const selectedType = $("venue-type").value;
    const query = $("query").value.trim().toLowerCase();
    const matches = window.VENUES.filter(
      ({ name, type, district }) =>
        (!selectedType || type === selectedType) &&
        [name, type, district].join(" ").toLowerCase().includes(query),
    );
    $("venue-total").textContent = matches.length + " 处场馆";
    $("venue-list").innerHTML =
      matches
        .map(({ name, type, district }) => {
          const count = activityCounts.get(name) || 0;
          const info =
            "<div><small>" +
            esc(type) +
            " · " +
            esc(district) +
            "</small><strong>" +
            esc(name) +
            "</strong></div>";
          if (!count) return '<div class="venue-entry">' + info + "<span>暂无活动</span></div>";
          return (
            '<a class="venue-entry" href="#venue/' +
            encodeURIComponent(name) +
            '">' +
            info +
            "<span>" +
            count +
            " 项 ↗</span></a>"
          );
        })
        .join("") || '<p class="empty">没有匹配的场馆，试试其他名称或类型。</p>';
  }
  function setView(next, scroll) {
    if (view !== next) {
      view = next;
      slide = 0;
      resetFilters();
    }
    const directory = view === "venues";
    $("venue-directory").hidden = !directory;
    document.querySelector(".filters").hidden = directory;
    $("cards").hidden = directory;
    document.querySelector(".more-wrap").hidden = directory;
    $("home").hidden = view !== "index" && view !== "stage";
    $("feature").classList.toggle("stage-feature", view === "stage");
    $("kind-wrap").hidden = view === "stage" || view === "index";
    const stage = view === "stage";
    for (const [value, label] of Object.entries({
      available: stage ? "在演与预告" : view === "index" ? "在展与预告" : "当前与预告",
      live: stage ? "演期中" : view === "index" ? "正在展出" : "正在进行",
      soon: stage ? "即将上演" : view === "index" ? "即将开幕" : "即将开始",
    }))
      $("status").querySelector('[value="' + value + '"]').textContent = label;
    $("status").querySelector('[value="permanent"]').hidden = stage;
    $("query").placeholder = stage
      ? "搜索剧名、场馆或地址"
      : view === "index"
        ? "搜索展览、场馆或地址"
        : "搜索活动、场馆或地址";
    if (directory) $("query").placeholder = "搜索场馆名称或区域";
    $("query").setAttribute("aria-label", $("query").placeholder);
    updateChoices();
    if (!$("home").hidden) drawFeature();
    $("month-panel").hidden = view !== "calendar";
    $("status-wrap").hidden = view === "calendar";
    const labels = {
      index: ["展览索引", "EXHIBITION INDEX"],
      stage: ["戏剧演出", "THEATRE PROGRAMME"],
      venues: ["场馆名录", "VENUE DIRECTORY"],
      calendar: ["活动日历", "ARTS CALENDAR"],
      saved: ["我的收藏", "SAVED EVENTS"],
    };
    $("section-title").textContent = labels[view][0];
    $("section-kicker").textContent = labels[view][1];
    document.querySelectorAll("[data-view]").forEach((a) => {
      if (a.dataset.view === view) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    if (view === "calendar") drawCalendar();
    if (directory) drawVenues();
    else drawCards();
    if (scroll)
      requestAnimationFrame(() =>
        view === "index" ? $("directory").scrollIntoView() : window.scrollTo(0, 0),
      );
  }
  function sessionLabel(e, day) {
    const times = e.sessions
      .filter((t) => t.startsWith(day))
      .map((t) => t.slice(11))
      .filter(Boolean);
    return displayDate(day) + (times.length ? " · " + times.join(" / ") : " · 时间见演出公告");
  }
  function schedule(e) {
    if (!isStage(e)) return "";
    const days = [...new Set(e.sessions.map((t) => t.slice(0, 10)))];
    if (!days.length)
      return '<p class="schedule-note">来源公布了演期，具体场次请查看原始演出信息。</p>';
    return (
      '<details class="schedule"' +
      (days.length <= 5 ? " open" : "") +
      "><summary>已公布场次（" +
      days.length +
      " 天）</summary><ul>" +
      days.map((day) => "<li>" + esc(sessionLabel(e, day)) + "</li>").join("") +
      "</ul></details>"
    );
  }
  function showDetails(e) {
    $("detail-body").innerHTML =
      activityImage(e, "detail") +
      '<div class="image-credit">' +
      imageCredit(e, availableImage(e)) +
      '</div><div class="detail-text"><div class="card-meta">' +
      tag(e) +
      " " +
      esc(e.category) +
      '</div><h2 id="dialog-title">' +
      esc(e.title) +
      "</h2>" +
      (e.summary ? "<p>" + esc(e.summary) + "</p>" : "") +
      "<dl><dt>" +
      (isStage(e) ? "演期" : "展期") +
      "</dt><dd>" +
      dates(e) +
      "</dd><dt>场馆</dt><dd>" +
      esc(e.venue) +
      "</dd>" +
      (e.hall ? "<dt>" + (isStage(e) ? "演出厅" : "展厅") + "</dt><dd>" + esc(e.hall) + "</dd>" : "") +
      "<dt>地址</dt><dd>" +
      esc(e.address) +
      "</dd><dt>来源</dt><dd>" +
      esc(e.sourceName) +
      "</dd></dl>" +
      schedule(e) +
      '<div class="detail-actions"><a class="dark-button" href="' +
      safeSource(e.source) +
      '" target="_blank" rel="noopener noreferrer">' +
      (isStage(e) ? "查看演出信息" : "查看原始展讯") +
      " ↗</a>" +
      '<button class="outline" data-save="' +
      esc(e.id) +
      '" aria-pressed="' +
      saved.has(e.id) +
      '">' +
      (saved.has(e.id) ? "已收藏 · 取消" : "收藏活动") +
      "</button></div></div>";
    $("detail").setAttribute("aria-labelledby", "dialog-title");
    if (!$("detail").open) $("detail").showModal();
    watchRemoteImages($("detail-body"));
    $("detail").scrollTop = 0;
  }
  function showSources() {
    const list = [
      ["grand-stage", "上海大剧院 · 节目与场次", "https://www.shgtheatre.com/shtheatre/index.html"],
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
      [
        "culture-square",
        "上海文化广场 · 节目与场次",
        "https://www.shcstheatre.com/Program/programList.aspx",
      ],
      ["oriental-arts", "上海东方艺术中心 · 演出日历", "https://www.shoac.com.cn/"],
      ["smg-stage", "演际 · 上海文广演艺剧目", "https://smg.culture.cn/"],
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
      "<p>其他活动依据市文旅推广网、文旅局、场馆与演出方公告整理。每项活动的详情列有原始来源。</p><p>日历按公布展期和已确认的演出场次展示，休馆日、余票和临时调整请查阅场馆公告。展览优先展示对应展讯里的图片，其次使用该馆舍的照片。图片来源和摄影署名可在详情中查看，缺图时显示本站绘制的主题图形。</p></div>";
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
        if (!detailOpenedHere && !returnHash && isStage(e)) {
          returnHash = "#stage";
          setView("stage", false);
        } else if (!view) setView("index", false);
        showDetails(e);
        return;
      }
    }
    if ($("detail").open) $("detail").close();
    detailOpenedHere = false;
    const leavingVenue = returnHash.startsWith("#venue/") && !hash.startsWith("#venue/");
    returnHash = hash.startsWith("#exhibit/") ? "" : hash;
    if (hash.startsWith("#venue/")) {
      let name = "";
      try {
        name = decodeURIComponent(hash.slice(7));
      } catch {}
      const event = events.find((e) => e.venue === name);
      if (event) {
        setView(isStage(event) ? "stage" : "index", false);
        resetFilters();
        updateChoices();
        $("venue-filter").value = name;
        $("status").value = "all";
        drawCards();
        if (scroll) requestAnimationFrame(() => $("directory").scrollIntoView());
        return;
      }
    }
    const listing =
      { "#stage": "stage", "#venues": "venues", "#saved": "saved", "#calendar": "calendar" }[hash] ||
      "index";
    if (leavingVenue && view === listing) resetFilters();
    setView(listing, scroll);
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
  $("venue-type").onchange = drawVenues;
  $("query").addEventListener("input", () => {
    if (view === "venues") {
      drawVenues();
      return;
    }
    limit = 9;
    drawCards();
  });
  for (const id of ["kind", "venue-filter", "category", "district", "status"])
    $(id).addEventListener("change", () => {
      if (id === "kind" || id === "district") updateChoices();
      limit = 9;
      drawCards();
    });
  $("reset").onclick = () => {
    resetFilters();
    updateChoices();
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
  $("saved-count").textContent = [...saved].filter((id) => byId.has(id)).length || "";
  route(Boolean(location.hash && !location.hash.startsWith("#exhibit/")));
})();
