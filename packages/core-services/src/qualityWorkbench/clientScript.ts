export const WORKBENCH_SCRIPT = `
(async function () {
  "use strict";
  async function loadWorkbenchData() {
    var dataEl = document.getElementById("rfe-workbench-data");
    if (!dataEl) return {};
    var encoding = dataEl.getAttribute("data-encoding");
    if (encoding === "gzip-base64") {
      var cleaned = (dataEl.textContent || "").replace(/\\s/g, "");
      var binary = atob(cleaned);
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      var text = await new Response(stream).text();
      return JSON.parse(text || "{}");
    }
    return JSON.parse(dataEl.textContent || "{}");
  }
  var DATA = await loadWorkbenchData();
  var DETAILS = null;
  function loadDetailsData() {
    if (DETAILS) return Promise.resolve(DETAILS);
    var el = document.getElementById("rfe-workbench-details");
    var text = el ? (el.textContent || "{}") : "{}";
    if (typeof Worker === "undefined") {
      DETAILS = JSON.parse(text);
      return Promise.resolve(DETAILS);
    }
    return new Promise(function (resolve) {
      var blob = new Blob([
        "self.onmessage=function(e){try{self.postMessage({ok:true,data:JSON.parse(e.data)});}catch(err){self.postMessage({ok:false,error:String(err)});}};"
      ], { type: "application/javascript" });
      var worker = new Worker(URL.createObjectURL(blob));
      worker.onmessage = function (e) {
        if (e.data && e.data.ok) DETAILS = e.data.data;
        else DETAILS = JSON.parse(text);
        worker.terminate();
        resolve(DETAILS);
      };
      worker.onerror = function () {
        worker.terminate();
        DETAILS = JSON.parse(text);
        resolve(DETAILS);
      };
      worker.postMessage(text);
    });
  }
  var RAW_DETAILS = null;
  function loadRawDetails() {
    if (RAW_DETAILS) return RAW_DETAILS;
    var el = document.getElementById("rfe-workbench-raw");
    RAW_DETAILS = el ? JSON.parse(el.textContent || "{}") : {};
    return RAW_DETAILS;
  }
  var SARIF_DATA = DATA.sarif || null;
  function loadSarifData() {
    if (SARIF_DATA) return SARIF_DATA;
    var el = document.getElementById("rfe-workbench-sarif");
    SARIF_DATA = el ? JSON.parse(el.textContent || "{}") : {};
    return SARIF_DATA;
  }
  var VIEW_IDS = ["gate", "complexity", "solid", "dead_code", "coupling", "patterns", "tests", "cycles", "sarif"];
  var FILTER_KEYS = ["gateSeverity", "gateCategory", "complexityMetric", "solidPrinciple", "deadKind", "deadConfidence", "couplingKind", "patternName", "patternConfidence", "testMode"];
  var state = { view: "gate", query: "", filters: {} };
  FILTER_KEYS.forEach(function (key) { state.filters[key] = ""; });
  var activeDetail = null;
  function $(selector, root) { return (root || document).querySelector(selector); }
  function $$(selector, root) { return Array.prototype.slice.call((root || document).querySelectorAll(selector)); }
  function esc(value) {
    return String(value === undefined || value === null ? "" : value).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }

  function applyTheme(theme) {
    var next = ["noir", "parchment", "carbon"].indexOf(theme) >= 0 ? theme : "noir";
    document.documentElement.setAttribute("data-theme", next);
    $$("[data-theme-set]").forEach(function (button) { button.classList.toggle("is-on", button.getAttribute("data-theme-set") === next); });
    try { localStorage.setItem("rfe-workbench-theme", next); } catch (error) { /* storage can be unavailable on file URLs */ }
  }
  var savedTheme = "noir";
  try { savedTheme = localStorage.getItem("rfe-workbench-theme") || "noir"; } catch (error) { savedTheme = "noir"; }

  function matchesFilters(el) {
    if (state.query && (el.getAttribute("data-search") || "").indexOf(state.query) < 0) return false;
    var view = state.view;
    if (view === "gate") {
      if (state.filters.gateSeverity && el.getAttribute("data-severity") !== state.filters.gateSeverity) return false;
      if (state.filters.gateCategory && el.getAttribute("data-category") !== state.filters.gateCategory) return false;
    } else if (view === "complexity") {
      if (state.filters.complexityMetric && el.getAttribute("data-metric") !== state.filters.complexityMetric) return false;
    } else if (view === "solid") {
      if (state.filters.solidPrinciple && el.getAttribute("data-principle") !== state.filters.solidPrinciple) return false;
    } else if (view === "dead_code") {
      if (state.filters.deadKind && el.getAttribute("data-kind") !== state.filters.deadKind) return false;
      if (state.filters.deadConfidence && el.getAttribute("data-confidence") !== state.filters.deadConfidence) return false;
    } else if (view === "coupling") {
      if (state.filters.couplingKind && el.getAttribute("data-kind") !== state.filters.couplingKind) return false;
    } else if (view === "patterns") {
      if (state.filters.patternName && el.getAttribute("data-pattern") !== state.filters.patternName) return false;
      if (state.filters.patternConfidence && el.getAttribute("data-confidence") !== state.filters.patternConfidence) return false;
    } else if (view === "tests") {
      if (state.filters.testMode && el.hasAttribute("data-smells") && el.getAttribute("data-smells") !== state.filters.testMode) return false;
    }
    return true;
  }

  function updateCount(viewEl, view, items) {
    var countEl = $("[data-filter-count]", viewEl);
    if (!countEl) return;
    var total = items.length;
    var shown = items.filter(function (item) { return !item.hidden; }).length;
    if (view === "coupling") {
      var rows = $$(".table-row[data-filterable]", viewEl);
      total = rows.length;
      shown = rows.filter(function (row) { return !row.hidden; }).length;
    } else if (view === "tests") {
      var files = $$('[data-kind="test-file"]', viewEl);
      total = files.length;
      shown = files.filter(function (file) { return !file.hidden; }).length;
    }
    countEl.textContent = "Showing " + shown + " of " + total;
  }

  function applyFilters() {
    var viewEl = $('.view[data-view="' + state.view + '"]');
    if (!viewEl) return;
    var items = $$("[data-filterable]", viewEl);
    items.forEach(function (el) { el.hidden = !matchesFilters(el); });
    updateCount(viewEl, state.view, items);
    var emptyEl = $('[data-empty-for="' + state.view + '"]', viewEl);
    if (emptyEl) emptyEl.hidden = !(items.length > 0 && items.every(function (item) { return item.hidden; }));
  }

  function syncControls() {
    $$("[data-filter-key]").forEach(function (select) {
      var key = select.getAttribute("data-filter-key");
      select.value = state.filters[key] || "";
    });
    $$("[data-chip-key]").forEach(function (chip) {
      var key = chip.getAttribute("data-chip-key");
      chip.classList.toggle("is-on", (state.filters[key] || "") === (chip.getAttribute("data-chip-value") || ""));
    });
  }

  function resetFilters() {
    FILTER_KEYS.forEach(function (key) { state.filters[key] = ""; });
    state.query = "";
    var search = $("#global-search");
    if (search) search.value = "";
    syncControls();
    applyFilters();
  }

  function ensureView(id) {
    if ($('.view[data-view="' + id + '"]')) return;
    var template = $('template[data-deferred-view="' + id + '"]');
    if (!template || !template.content) return;
    var main = $("#main");
    if (!main) return;
    main.appendChild(template.content.cloneNode(true));
    template.remove();
  }

  function setView(id, options) {
    var next = VIEW_IDS.indexOf(id) >= 0 ? id : "gate";
    ensureView(next);
    state.view = next;
    $$(".view").forEach(function (panel) {
      var on = panel.getAttribute("data-view") === next;
      panel.hidden = !on;
      panel.classList.toggle("is-active", on);
    });
    $$(".tab").forEach(function (tab) {
      var on = tab.getAttribute("data-tab") === next;
      tab.classList.toggle("is-active", on);
      tab.setAttribute("aria-selected", String(on));
      if (on && tab.scrollIntoView) { try { tab.scrollIntoView({ block: "nearest", inline: "nearest" }); } catch (error) { /* older scrollIntoView options */ } }
    });
    if (!options || options.updateHash !== false) { try { history.replaceState(null, "", "#" + next); } catch (error) { /* file URL history may be restricted */ } }
    applyFilters();
  }

  function setInspectorTab(name) {
    $$(".insp-tab").forEach(function (tab) {
      var on = tab.getAttribute("data-insp-tab") === name;
      tab.classList.toggle("is-on", on);
      tab.setAttribute("aria-selected", String(on));
    });
    $$("[data-insp-pane]").forEach(function (pane) { pane.hidden = pane.getAttribute("data-insp-pane") !== name; });
  }

  function clearSelection() {
    $$(".is-selected").forEach(function (el) { el.classList.remove("is-selected"); });
  }

  function closeInspector() {
    activeDetail = null;
    var inspector = $("#inspector");
    if (inspector) inspector.classList.remove("is-open");
    document.body.classList.remove("has-inspector");
    clearSelection();
    var empty = $("[data-inspector-empty]");
    var body = $("[data-inspector-body]");
    if (empty) empty.hidden = false;
    if (body) body.hidden = true;
  }

  function locationMarkup(detail) {
    var rows = [];
    if (detail.file) rows.push('<div class="kv-row"><span>File</span><code>' + esc(detail.file) + '</code></div>');
    if (detail.line !== undefined) rows.push('<div class="kv-row"><span>Line</span><code>' + esc(detail.line) + '</code></div>');
    if (detail.rule) rows.push('<div class="kv-row"><span>Rule</span><code>' + esc(detail.rule) + '</code></div>');
    return rows.length ? '<div class="kv-grid">' + rows.join("") + '</div>' : "";
  }

  async function openDetail(id, trigger) {
    var detailsMap = await loadDetailsData();
    var detail = detailsMap[id];
    if (!detail) return;
    activeDetail = detail;
    var empty = $("[data-inspector-empty]");
    var body = $("[data-inspector-body]");
    if (empty) empty.hidden = true;
    if (body) body.hidden = false;
    $("#inspector-category").textContent = detail.categoryLabel + " · " + detail.tool;
    $("#inspector-title").textContent = detail.title || "Finding";
    $("#inspector-subtitle").textContent = detail.subtitle || "";
    $("#inspector-badges").innerHTML = (detail.badges || []).map(function (item) {
      return '<span class="pill tone-' + esc(item.tone) + '">' + esc(item.text) + '</span>';
    }).join("");
    $("#inspector-summary").textContent = detail.summary || "";
    $("#inspector-location").innerHTML = locationMarkup(detail);
    $("#inspector-metrics").innerHTML = (detail.metrics || []).map(function (metric) {
      return '<div class="kv-row"><span>' + esc(metric.label) + '</span><code>' + esc(metric.value) + '</code></div>';
    }).join("");
    $("#inspector-tool").textContent = "Record type: " + detail.kind + " · source tool: " + detail.tool;
    var evidence = (detail.evidence && detail.evidence.length) ? detail.evidence : ["No additional evidence entries were recorded."];
    $("#inspector-evidence").innerHTML = evidence.map(function (entry) { return "<li>" + esc(entry) + "</li>"; }).join("");
    var location = detail.file ? (detail.line !== undefined ? detail.file + ":" + detail.line : detail.file) : "";
    $("#inspector-source-note").textContent = location
      ? "Source excerpts are not embedded in this static report. Open " + location + " in your editor to inspect the code."
      : "Source excerpts are not embedded in this static report; evidence strings and raw analyzer data are shown instead.";
    var rawValue = detail.raw;
    if (rawValue === null || rawValue === undefined) {
      var rawMap = loadRawDetails();
      rawValue = Object.prototype.hasOwnProperty.call(rawMap, detail.id) ? rawMap[detail.id] : null;
    }
    $("#inspector-raw").textContent = JSON.stringify(rawValue, null, 2);
    setInspectorTab("detail");
    clearSelection();
    if (trigger) trigger.classList.add("is-selected");
    var inspector = $("#inspector");
    if (inspector) inspector.classList.add("is-open");
    document.body.classList.add("has-inspector");
  }

  function copyTextFallback(text) {
    var area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (error) { ok = false; }
    area.remove();
    return ok;
  }

  function flashButton(button, label) {
    var original = button.getAttribute("data-original-label") || button.textContent;
    button.setAttribute("data-original-label", original);
    button.textContent = label;
    window.setTimeout(function () { button.textContent = original; }, 1600);
  }

  function copySarif(button) {
    var text = JSON.stringify(loadSarifData(), null, 2);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { flashButton(button, "Copied JSON"); }, function () {
        flashButton(button, copyTextFallback(text) ? "Copied JSON" : "Copy failed");
      });
      return;
    }
    flashButton(button, copyTextFallback(text) ? "Copied JSON" : "Copy failed");
  }

  function downloadSarif(button) {
    var blob = new Blob([JSON.stringify(loadSarifData(), null, 2) + "\\n"], { type: "application/sarif+json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = button.getAttribute("data-filename") || "quality.sarif";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function focusSearch() {
    var search = $("#global-search");
    if (!search) return;
    search.focus();
    search.select();
  }

  document.addEventListener("click", function (event) {
    var target = event.target;
    if (!(target instanceof Element)) return;
    var detailEl = target.closest("[data-detail]");
    if (detailEl) { openDetail(detailEl.getAttribute("data-detail"), detailEl); return; }
    var gotoEl = target.closest("[data-goto]");
    if (gotoEl) { setView(gotoEl.getAttribute("data-goto")); return; }
    var tabEl = target.closest("[data-tab]");
    if (tabEl) { setView(tabEl.getAttribute("data-tab")); return; }
    var themeEl = target.closest("[data-theme-set]");
    if (themeEl) { applyTheme(themeEl.getAttribute("data-theme-set")); return; }
    var chipEl = target.closest("[data-chip-key]");
    if (chipEl) { state.filters[chipEl.getAttribute("data-chip-key")] = chipEl.getAttribute("data-chip-value") || ""; syncControls(); applyFilters(); return; }
    if (target.closest("[data-reset-filters]")) { resetFilters(); return; }
    if (target.closest("[data-close-inspector]")) { closeInspector(); return; }
    var inspTab = target.closest("[data-insp-tab]");
    if (inspTab) { setInspectorTab(inspTab.getAttribute("data-insp-tab")); return; }
    var copyBtn = target.closest("[data-copy-sarif]");
    if (copyBtn) { copySarif(copyBtn); return; }
    var downloadBtn = target.closest("[data-download-sarif]");
    if (downloadBtn) { downloadSarif(downloadBtn); }
  });

  document.addEventListener("change", function (event) {
    var target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    var key = target.getAttribute("data-filter-key");
    if (!key) return;
    state.filters[key] = target.value;
    applyFilters();
  });

  document.addEventListener("input", function (event) {
    var target = event.target;
    if (!(target instanceof HTMLInputElement) || target.id !== "global-search") return;
    state.query = target.value.trim().toLowerCase();
    applyFilters();
  });

  document.addEventListener("keydown", function (event) {
    var target = event.target;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); focusSearch(); return; }
    if (event.key === "Escape") {
      var inspector = $("#inspector");
      if (inspector && inspector.classList.contains("is-open") && activeDetail) { closeInspector(); return; }
      if (target instanceof HTMLInputElement && target.id === "global-search" && target.value) { target.value = ""; state.query = ""; applyFilters(); return; }
    }
    if (event.key === "/" && !(target instanceof HTMLInputElement) && !(target instanceof HTMLTextAreaElement) && !(target instanceof HTMLSelectElement)) {
      event.preventDefault(); focusSearch(); return;
    }
    if ((event.key === "Enter" || event.key === " ") && target instanceof Element) {
      var detailEl = target.closest(".scatter-dot[data-detail]");
      if (detailEl) { event.preventDefault(); openDetail(detailEl.getAttribute("data-detail"), detailEl); }
    }
  });

  window.addEventListener("hashchange", function () { setView(location.hash.replace(/^#/, ""), { updateHash: false }); });
  applyTheme(savedTheme);
  syncControls();
  var hashView = location.hash.replace(/^#/, "");
  setView(VIEW_IDS.indexOf(hashView) >= 0 ? hashView : "gate", { updateHash: false });
  applyFilters();
})();
`;
