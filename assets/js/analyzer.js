(function () {
  const {
    getStocks,
    logoutUser,
    getQuotaState,
    analyzeStock,
    setPendingSymbol,
    consumePendingSymbol,
    loadHistory,
    saveHistoryItem,
    formatInr,
  } = window.VectorTradeAPI;

  const state = {
    stocks: [],
    filteredStocks: [],
    selectedSymbol: "RELIANCE",
    selectedSector: "ALL",
    dropdownOpen: false,
    activeIndex: 0,
    auth: { authenticated: false, user: null, quota: null },
    lastResult: null,
    history: [],
    cooldownTimer: null,
  };

  const els = {};

  function cacheElements() {
    [
      "quotaPill",
      "quotaDot",
      "quotaText",
      "authGuestActions",
      "authUserActions",
      "authUserLabel",
      "logoutBtn",
      "stockSearchInput",
      "clearSearchBtn",
      "toggleDropdownBtn",
      "stockDropdown",
      "dropdownCountText",
      "stockDropdownList",
      "sectorFilter",
      "analyzeBtn",
      "analyzeBtnText",
      "alertBanner",
      "alertBannerText",
      "alertCountdown",
      "emptyState",
      "loadingSkeleton",
      "resultsContainer",
      "historySection",
      "historyChips",
      "gateModal",
      "gateStockName",
      "gateCloseBtn",
      "gateLoginLink",
      "gateRegisterLink",
      "copyJsonBtn",
    ].forEach((id) => {
      els[id] = document.getElementById(id);
    });
  }

  function escapeText(str) {
    return String(str ?? "");
  }

  // ========================================================================
  // QUOTA & AUTH UI
  // ========================================================================

  function renderAuthAndQuota() {
    const { authenticated, user, quota } = state.auth;
    if (authenticated && user) {
      els.authGuestActions.classList.add("hidden");
      els.authUserActions.classList.remove("hidden");
      els.authUserLabel.textContent = `@${user.username}`;
    } else {
      els.authGuestActions.classList.remove("hidden");
      els.authUserActions.classList.add("hidden");
    }

    if (!quota) return;
    els.quotaPill.classList.remove("is-ok", "is-exhausted");
    els.quotaDot.classList.remove("amber", "red");

    if (authenticated) {
      const rem = quota.remaining ?? 0;
      const lim = quota.limit ?? 3;
      if (rem > 0) {
        els.quotaPill.classList.add("is-ok");
        els.quotaText.textContent = `Member · ${rem}/${lim} per min`;
      } else {
        els.quotaPill.classList.add("is-exhausted");
        els.quotaDot.classList.add("amber");
        const sec = quota.retryAfterSeconds || 60;
        els.quotaText.textContent = `Wait ${sec}s`;
      }
    } else {
      const rem = quota.remaining ?? 0;
      const lim = quota.limit ?? 1;
      if (rem > 0) {
        els.quotaPill.classList.add("is-ok");
        els.quotaText.textContent = `Guest · ${rem}/${lim} today`;
      } else {
        els.quotaPill.classList.add("is-exhausted");
        els.quotaDot.classList.add("amber");
        els.quotaText.textContent = `Guest · 0/${lim} today`;
      }
    }
  }

  async function refreshQuota() {
    const data = await getQuotaState();
    state.auth = {
      authenticated: Boolean(data.authenticated),
      user: data.user || null,
      quota: data.quota || null,
    };
    renderAuthAndQuota();
  }

  // ========================================================================
  // SEARCHABLE 207-STOCK DROPDOWN
  // ========================================================================

  function populateSectorFilter() {
    const sectors = Array.from(new Set(state.stocks.map((s) => s.sector))).sort();
    els.sectorFilter.innerHTML = "";
    const allOpt = document.createElement("option");
    allOpt.value = "ALL";
    allOpt.textContent = `All Sectors (${state.stocks.length})`;
    els.sectorFilter.appendChild(allOpt);
    for (const sec of sectors) {
      const opt = document.createElement("option");
      opt.value = sec;
      const count = state.stocks.filter((s) => s.sector === sec).length;
      opt.textContent = `${sec} (${count})`;
      els.sectorFilter.appendChild(opt);
    }
  }

  function applyFilter(queryText = "") {
    const q = String(queryText || "").trim().toLowerCase();
    state.filteredStocks = state.stocks.filter((s) => {
      if (state.selectedSector !== "ALL" && s.sector !== state.selectedSector) return false;
      if (!q) return true;
      return (
        s.symbol.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q) ||
        s.sector.toLowerCase().includes(q)
      );
    });
    state.activeIndex = 0;
    renderDropdown();
  }

  function renderDropdown() {
    const list = els.stockDropdownList;
    list.innerHTML = "";
    els.dropdownCountText.textContent = `${state.filteredStocks.length} matching stocks`;

    if (!state.filteredStocks.length) {
      const emptyLi = document.createElement("li");
      emptyLi.className = "vt-dropdown-item";
      emptyLi.style.cursor = "default";
      emptyLi.textContent = "No matching NSE stocks found.";
      list.appendChild(emptyLi);
      return;
    }

    state.filteredStocks.forEach((stock, idx) => {
      const li = document.createElement("li");
      li.className = "vt-dropdown-item";
      if (idx === state.activeIndex) li.classList.add("active");
      if (stock.symbol === state.selectedSymbol) li.classList.add("selected");
      li.setAttribute("role", "option");
      li.setAttribute("data-symbol", stock.symbol);

      const left = document.createElement("div");
      left.className = "vt-stock-left";
      const sym = document.createElement("span");
      sym.className = "vt-stock-sym";
      sym.textContent = stock.symbol;
      const name = document.createElement("span");
      name.className = "vt-stock-name";
      name.textContent = stock.name;
      left.appendChild(sym);
      left.appendChild(name);

      const sec = document.createElement("span");
      sec.className = "vt-stock-sector";
      sec.textContent = stock.sector;

      li.appendChild(left);
      li.appendChild(sec);

      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        selectStock(stock.symbol, true);
      });

      list.appendChild(li);
    });
  }

  function openDropdown() {
    state.dropdownOpen = true;
    els.stockDropdown.classList.add("open");
    els.stockSearchInput.setAttribute("aria-expanded", "true");
  }

  function closeDropdown() {
    state.dropdownOpen = false;
    els.stockDropdown.classList.remove("open");
    els.stockSearchInput.setAttribute("aria-expanded", "false");
  }

  function selectStock(symbol, closeAfter = true) {
    const clean = String(symbol || "").toUpperCase();
    const found = state.stocks.find((s) => s.symbol === clean);
    if (!found) return;
    state.selectedSymbol = found.symbol;
    els.stockSearchInput.value = `${found.symbol} — ${found.name}`;
    document.querySelectorAll("[data-quick-pick]").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-quick-pick") === found.symbol);
    });
    if (closeAfter) closeDropdown();
    renderDropdown();
  }

  function resolveSymbolFromInput() {
    const raw = els.stockSearchInput.value.trim();
    if (!raw) return state.selectedSymbol;
    const prefix = raw.split("—")[0].trim().toUpperCase();
    const exact = state.stocks.find((s) => s.symbol === prefix || s.symbol === raw.toUpperCase());
    if (exact) return exact.symbol;
    if (state.filteredStocks.length > 0) return state.filteredStocks[0].symbol;
    return state.selectedSymbol;
  }

  // ========================================================================
  // SVG PRICE LADDER & ANALYSIS RENDERING
  // ========================================================================

  function buildPriceLadderSvg(a) {
    const sl = Number(a.sl_price);
    const entry = Number(a.entry_price);
    const close = Number(a.close_price);
    const target = Number(a.target_price);
    const vals = [sl, entry, close, target].filter((v) => Number.isFinite(v));
    if (vals.length < 4) return null;

    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals);
    const span = Math.max(maxVal - minVal, 0.01);
    const pad = span * 0.14;
    const axisMin = minVal - pad;
    const axisMax = maxVal + pad;
    const toX = (val) => 40 + ((val - axisMin) / (axisMax - axisMin)) * 720;

    const xSl = toX(sl);
    const xEntry = toX(entry);
    const xClose = toX(close);
    const xTarget = toX(target);

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 800 120");
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "120");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Price ladder showing Stop Loss, Entry, Close, and Target prices");

    const addEl = (tag, attrs, textContent) => {
      const el = document.createElementNS(svgNS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      if (textContent !== undefined) el.textContent = textContent;
      svg.appendChild(el);
      return el;
    };

    addEl("rect", { x: 40, y: 56, width: 720, height: 8, rx: 4, fill: "rgba(255,255,255,0.08)" });

    const riskX = Math.min(xSl, xEntry);
    const riskW = Math.max(Math.abs(xEntry - xSl), 2);
    addEl("rect", { x: riskX, y: 56, width: riskW, height: 8, rx: 2, fill: "rgba(224,108,101,0.38)" });

    const rewX = Math.min(xEntry, xTarget);
    const rewW = Math.max(Math.abs(xTarget - xEntry), 2);
    addEl("rect", { x: rewX, y: 56, width: rewW, height: 8, rx: 2, fill: "rgba(91,185,139,0.38)" });

    const points = [
      { label: "Stop loss", val: sl, x: xSl, color: "#E06C65" },
      { label: "Entry", val: entry, x: xEntry, color: "#D8B878" },
      { label: "Close", val: close, x: xClose, color: "#ECEBE4" },
      { label: "Target", val: target, x: xTarget, color: "#5BB98B" },
    ].sort((p, q) => p.x - q.x);

    points.forEach((pt, idx) => {
      const isTop = idx % 2 === 0;
      const labelY = isTop ? 22 : 94;
      const valY = isTop ? 36 : 108;
      const lineY1 = isTop ? 42 : 64;
      const lineY2 = isTop ? 56 : 78;

      addEl("line", { x1: pt.x, y1: lineY1, x2: pt.x, y2: lineY2, stroke: pt.color, "stroke-width": 1.5, "stroke-opacity": 0.8 });
      addEl("circle", { cx: pt.x, cy: 60, r: 5.5, fill: "#191917", stroke: pt.color, "stroke-width": 2.2 });
      addEl(
        "text",
        {
          x: pt.x,
          y: labelY,
          "text-anchor": "middle",
          fill: pt.color,
          "font-size": 10.5,
          "font-family": "IBM Plex Mono, monospace",
          "font-weight": 600,
        },
        pt.label
      );
      addEl(
        "text",
        {
          x: pt.x,
          y: valY,
          "text-anchor": "middle",
          fill: "#ECEBE4",
          "font-size": 11,
          "font-family": "IBM Plex Mono, monospace",
        },
        `₹${pt.val.toFixed(2)}`
      );
    });

    return svg;
  }

  function renderResults(payload) {
    state.lastResult = payload;
    const stock = payload.stock;
    const a = payload.analysis;

    els.emptyState.classList.add("hidden");
    els.loadingSkeleton.classList.add("hidden");
    els.resultsContainer.classList.remove("hidden");

    document.getElementById("resSymbol").textContent = a.symbol || stock.symbol;
    document.getElementById("resName").textContent = stock.name || "";
    document.getElementById("resSector").textContent = stock.sector || "NSE Equity";

    const sig = String(a.signal || "HOLD").toUpperCase();
    const badge = document.getElementById("resSignalBadge");
    badge.className = "vt-signal-badge " + (sig === "BUY" ? "buy" : sig === "SELL" ? "sell" : "hold");
    badge.textContent = sig === "BUY" ? "BUY · Take trade" : sig === "SELL" ? "SELL · Bearish" : "HOLD · No trade";

    const confPct = Number(a.consensus_pct ?? 0);
    const probUp = Number(a.prob_up_pct ?? 0);
    const probOverall = Number(a.prob_overall_pct ?? 0);
    const probSlSafe = Number(a.prob_sl_safe_pct ?? 0);
    const rr = Number(a.rr_ratio ?? 0);

    const gates = [
      { id: "ProbUp", pass: probUp >= 56.0, actualText: `${probUp.toFixed(1)}%`, barPct: Math.max(0, Math.min(100, probUp)) },
      { id: "Overall", pass: probOverall >= 26.0, actualText: `${probOverall.toFixed(1)}%`, barPct: Math.max(0, Math.min(100, probOverall)) },
      { id: "SlSafe", pass: probSlSafe >= 44.0, actualText: `${probSlSafe.toFixed(1)}%`, barPct: Math.max(0, Math.min(100, probSlSafe)) },
      { id: "Rr", pass: rr >= 1.7, actualText: `1 : ${rr.toFixed(2)}`, barPct: Math.max(0, Math.min(100, (rr / 3.0) * 100)) },
    ];

    const passedCount = gates.filter((g) => g.pass).length;
    const confColor = sig === "BUY" ? "var(--gain)" : sig === "SELL" ? "var(--loss)" : "var(--hold)";

    const heroConfEl = document.getElementById("heroConfidenceVal");
    heroConfEl.textContent = `${confPct.toFixed(1)}%`;
    heroConfEl.style.color = confColor;
    document.getElementById("heroTriggerSummary").textContent = `${passedCount}/4 buy gates passed`;

    const trigBig = document.getElementById("triggerConfidenceBig");
    trigBig.textContent = `${confPct.toFixed(1)}%`;
    trigBig.style.color = confColor;

    const verdictEl = document.getElementById("triggerVerdictText");
    if (sig === "BUY") {
      verdictEl.textContent = "Trade triggered — all 4 ML & risk-reward gates passed.";
      verdictEl.style.color = "var(--gain)";
    } else if (sig === "SELL") {
      verdictEl.textContent = `No buy trade — bearish trigger active (${passedCount}/4 buy gates passed).`;
      verdictEl.style.color = "var(--loss)";
    } else {
      verdictEl.textContent = `No trade — ${passedCount}/4 buy trigger gates passed.`;
      verdictEl.style.color = "var(--hold)";
    }

    gates.forEach((g) => {
      const statusEl = document.getElementById(`gate${g.id}Status`);
      statusEl.textContent = g.pass ? "PASS" : "FAIL";
      statusEl.className = `vt-gate-status ${g.pass ? "pass" : "fail"}`;
      document.getElementById(`gate${g.id}Actual`).textContent = g.actualText;
      const bar = document.getElementById(`gate${g.id}Bar`);
      bar.style.width = `${g.barPct}%`;
      bar.style.background = g.pass ? "var(--gain)" : "var(--loss)";
    });

    document.getElementById("resDirectionText").textContent = `Direction: ${escapeText(a.direction)}`;
    document.getElementById("resStrategyText").textContent = `${escapeText(a.strategy)} · v${escapeText(a.model_version)}`;
    document.getElementById("resSignalDate").textContent = escapeText(a.signal_date || "--");
    document.getElementById("resExecDate").textContent = escapeText(a.execution_date || "--");
    document.getElementById("resMarketPhase").textContent = String(a.market_phase || "--").replace(/_/g, " ");

    const ladderContainer = document.getElementById("resPriceLadder");
    ladderContainer.innerHTML = "";
    const svg = buildPriceLadderSvg(a);
    if (svg) ladderContainer.appendChild(svg);

    document.getElementById("resClosePrice").textContent = formatInr(a.close_price);
    document.getElementById("resEntryPrice").textContent = formatInr(a.entry_price);
    document.getElementById("resSlPrice").textContent = formatInr(a.sl_price);
    document.getElementById("resSlPct").textContent = `-${Number(a.pred_sl_pct ?? 0).toFixed(2)}% risk from entry`;
    document.getElementById("resTargetPrice").textContent = formatInr(a.target_price);
    document.getElementById("resGainPct").textContent = `+${Number(a.pred_gain_pct ?? 0).toFixed(2)}% predicted gain`;

    document.getElementById("resRiskShare").textContent = formatInr(a.risk_per_share);
    const rrEl = document.getElementById("resRrRatio");
    rrEl.textContent = `1 : ${rr.toFixed(2)}`;
    rrEl.style.color = rr >= 1.7 ? "var(--gain)" : rr >= 1.0 ? "var(--hold)" : "var(--loss)";

    const probs = [
      { id: "probUp", val: Number(a.prob_up_pct ?? 0), color: "#5BB98B" },
      { id: "consensus", val: Number(a.consensus_pct ?? 0), color: "#D8B878" },
      { id: "probOverall", val: Number(a.prob_overall_pct ?? 0), color: "#A3A29A" },
      { id: "probSlSafe", val: Number(a.prob_sl_safe_pct ?? 0), color: "#D8A24A" },
    ];
    probs.forEach((p) => {
      const clamped = Math.max(0, Math.min(100, p.val));
      document.getElementById(`${p.id}Val`).textContent = `${p.val.toFixed(1)}%`;
      const bar = document.getElementById(`${p.id}Bar`);
      bar.style.width = `${clamped}%`;
      bar.style.background = p.color;
    });

    document.getElementById("resDataSource").textContent = escapeText(a.data_source || "--");
    document.getElementById("resSavedDate").textContent = escapeText(a.saved_date || "--");
    const isCached = Boolean(a.cached || a.from_daily_cache);
    document.getElementById("resCacheStatus").textContent = isCached ? "Daily Cache Hit" : "Fresh ML Inference";
    document.getElementById("resLatency").textContent = `${Number(a.latency_ms ?? 0).toFixed(0)} ms`;

    renderHistory();
  }

  function renderHistory() {
    if (!state.history.length) {
      els.historySection.classList.add("hidden");
      return;
    }
    els.historySection.classList.remove("hidden");
    els.historyChips.innerHTML = "";

    state.history.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "vt-history-chip";
      const sig = String(item.analysis.signal || "HOLD").toUpperCase();
      const dot = document.createElement("span");
      dot.className = "vt-dot " + (sig === "BUY" ? "" : sig === "SELL" ? "red" : "amber");
      const label = document.createElement("span");
      label.textContent = `${item.stock.symbol} · ${sig} · ${formatInr(item.analysis.close_price)}`;
      btn.appendChild(dot);
      btn.appendChild(label);
      btn.addEventListener("click", () => {
        selectStock(item.stock.symbol, true);
        renderResults(item);
      });
      els.historyChips.appendChild(btn);
    });
  }

  // ========================================================================
  // ALERTS, RATE LIMIT GATE & ANALYSIS EXECUTION
  // ========================================================================

  function hideAlert() {
    if (state.cooldownTimer) {
      clearInterval(state.cooldownTimer);
      state.cooldownTimer = null;
    }
    els.alertBanner.classList.add("hidden");
  }

  function showAlert(message, retrySeconds = 0, isAmber = false) {
    hideAlert();
    els.alertBanner.classList.remove("hidden", "amber");
    if (isAmber) els.alertBanner.classList.add("amber");
    els.alertBannerText.textContent = message;
    if (retrySeconds > 0) {
      let rem = retrySeconds;
      els.alertCountdown.textContent = `Retry in ${rem}s`;
      els.alertCountdown.classList.remove("hidden");
      state.cooldownTimer = setInterval(() => {
        rem -= 1;
        if (rem <= 0) {
          hideAlert();
          refreshQuota();
          return;
        }
        els.alertCountdown.textContent = `Retry in ${rem}s`;
      }, 1000);
    } else {
      els.alertCountdown.classList.add("hidden");
    }
  }

  function openGateModal(symbol) {
    setPendingSymbol(symbol);
    els.gateStockName.textContent = symbol;
    els.gateModal.classList.add("open");
  }

  function closeGateModal() {
    els.gateModal.classList.remove("open");
  }

  async function runAnalysis(symbolOverride) {
    const symbol = symbolOverride || resolveSymbolFromInput();
    if (!symbol) return;

    selectStock(symbol, true);
    hideAlert();

    els.analyzeBtn.disabled = true;
    els.analyzeBtnText.textContent = "Analyzing...";
    els.emptyState.classList.add("hidden");
    els.resultsContainer.classList.add("hidden");
    els.loadingSkeleton.classList.remove("hidden");

    const res = await analyzeStock(symbol);

    els.analyzeBtn.disabled = false;
    els.analyzeBtnText.textContent = "Analyze Stock";

    if (res.status === 429) {
      els.loadingSkeleton.classList.add("hidden");
      if (state.lastResult) els.resultsContainer.classList.remove("hidden");
      else els.emptyState.classList.remove("hidden");

      if (res.quota) {
        state.auth.quota = res.quota;
        renderAuthAndQuota();
      }

      if (res.require_auth) {
        openGateModal(symbol);
      } else {
        const retrySec = (res.quota && res.quota.retryAfterSeconds) || 60;
        showAlert(res.message, retrySec, true);
      }
      return;
    }

    if (!res.ok) {
      els.loadingSkeleton.classList.add("hidden");
      if (state.lastResult) els.resultsContainer.classList.remove("hidden");
      else els.emptyState.classList.remove("hidden");
      showAlert(res.message || "Analysis failed. Please try again.");
      await refreshQuota();
      return;
    }

    state.auth.authenticated = Boolean(res.authenticated);
    if (res.quota) state.auth.quota = res.quota;
    renderAuthAndQuota();

    const entry = { stock: res.stock, analysis: res.analysis };
    state.history = await saveHistoryItem(entry);
    renderResults(entry);
  }

  // ========================================================================
  // BOOTSTRAP & EVENT BINDINGS
  // ========================================================================

  function bindEvents() {
    els.stockSearchInput.addEventListener("focus", () => {
      els.stockSearchInput.select();
      applyFilter("");
      openDropdown();
    });

    els.stockSearchInput.addEventListener("input", () => {
      applyFilter(els.stockSearchInput.value);
      openDropdown();
    });

    els.stockSearchInput.addEventListener("keydown", (e) => {
      if (!state.dropdownOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        openDropdown();
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        state.activeIndex = Math.min(state.activeIndex + 1, Math.max(0, state.filteredStocks.length - 1));
        renderDropdown();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.activeIndex = Math.max(state.activeIndex - 1, 0);
        renderDropdown();
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (state.dropdownOpen && state.filteredStocks[state.activeIndex]) {
          selectStock(state.filteredStocks[state.activeIndex].symbol, true);
        } else {
          runAnalysis();
        }
      } else if (e.key === "Escape") {
        closeDropdown();
      }
    });

    els.clearSearchBtn.addEventListener("click", () => {
      els.stockSearchInput.value = "";
      applyFilter("");
      openDropdown();
      els.stockSearchInput.focus();
    });

    els.toggleDropdownBtn.addEventListener("click", () => {
      if (state.dropdownOpen) closeDropdown();
      else {
        applyFilter("");
        openDropdown();
        els.stockSearchInput.focus();
      }
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".vt-combobox")) closeDropdown();
    });

    els.sectorFilter.addEventListener("change", () => {
      state.selectedSector = els.sectorFilter.value;
      applyFilter("");
      openDropdown();
    });

    document.querySelectorAll("[data-quick-pick]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const sym = chip.getAttribute("data-quick-pick");
        selectStock(sym, true);
      });
    });

    els.analyzeBtn.addEventListener("click", () => runAnalysis());

    els.gateCloseBtn.addEventListener("click", closeGateModal);
    els.gateModal.addEventListener("click", (e) => {
      if (e.target === els.gateModal) closeGateModal();
    });

    els.logoutBtn.addEventListener("click", async () => {
      logoutUser();
      await refreshQuota();
    });

    els.copyJsonBtn.addEventListener("click", async () => {
      if (!state.lastResult) return;
      try {
        await navigator.clipboard.writeText(JSON.stringify(state.lastResult.analysis, null, 2));
        els.copyJsonBtn.textContent = "Copied!";
        setTimeout(() => {
          els.copyJsonBtn.textContent = "Copy JSON";
        }, 1600);
      } catch {}
    });
  }

  async function init() {
    cacheElements();
    bindEvents();

    const [stocks, hist] = await Promise.all([getStocks(), loadHistory(), refreshQuota()]);
    state.stocks = stocks;
    state.filteredStocks = stocks;
    state.history = hist || [];
    populateSectorFilter();
    selectStock("RELIANCE", true);
    renderHistory();

    const pending = consumePendingSymbol();
    if (pending && state.auth.authenticated) {
      await runAnalysis(pending);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
