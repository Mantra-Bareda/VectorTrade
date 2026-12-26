(function () {
  const {
    apiFetch,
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
    history: loadHistory(),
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
        els.quotaText.textContent = `Member · ${rem}/${lim} left / min`;
      } else {
        els.quotaPill.classList.add("is-exhausted");
        els.quotaDot.classList.add("amber");
        const sec = quota.retryAfterSeconds || 60;
        els.quotaText.textContent = `Rate limit · wait ${sec}s`;
      }
    } else {
      const rem = quota.remaining ?? 0;
      const lim = quota.limit ?? 1;
      if (rem > 0) {
        els.quotaPill.classList.add("is-ok");
        els.quotaText.textContent = `Free IP · ${rem}/${lim} left today`;
      } else {
        els.quotaPill.classList.add("is-exhausted");
        els.quotaDot.classList.add("amber");
        els.quotaText.textContent = `Free IP · 0/${lim} left · Sign in for 3/min`;
      }
    }
  }

  async function refreshQuota() {
    const res = await apiFetch("/api/quota", { method: "GET" });
    if (res.ok && res.data) {
      state.auth = {
        authenticated: Boolean(res.data.authenticated),
        user: res.data.user || null,
        quota: res.data.quota || null,
      };
      renderAuthAndQuota();
    }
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

    // Track
    addEl("rect", { x: 40, y: 56, width: 720, height: 8, rx: 4, fill: "rgba(255,255,255,0.08)" });

    // Risk Zone (SL <-> Entry)
    const riskX = Math.min(xSl, xEntry);
    const riskW = Math.max(Math.abs(xEntry - xSl), 2);
    addEl("rect", { x: riskX, y: 56, width: riskW, height: 8, rx: 4, fill: "rgba(255,69,58,0.45)" });

    // Reward Zone (Entry <-> Target)
    const rewX = Math.min(xEntry, xTarget);
    const rewW = Math.max(Math.abs(xTarget - xEntry), 2);
    addEl("rect", { x: rewX, y: 56, width: rewW, height: 8, rx: 4, fill: "rgba(48,209,88,0.45)" });

    const points = [
      { label: "STOP LOSS", val: sl, x: xSl, color: "#FF453A", row: "top" },
      { label: "ENTRY", val: entry, x: xEntry, color: "#0A84FF", row: "bottom" },
      { label: "CLOSE", val: close, x: xClose, color: "#F5F5F7", row: "top" },
      { label: "TARGET", val: target, x: xTarget, color: "#30D158", row: "bottom" },
    ].sort((p, q) => p.x - q.x);

    // Alternate top/bottom automatically by sorted X so adjacent labels never collide
    points.forEach((pt, idx) => {
      const isTop = idx % 2 === 0;
      const labelY = isTop ? 22 : 94;
      const valY = isTop ? 36 : 108;
      const lineY1 = isTop ? 42 : 64;
      const lineY2 = isTop ? 56 : 78;

      addEl("line", { x1: pt.x, y1: lineY1, x2: pt.x, y2: lineY2, stroke: pt.color, "stroke-width": 1.5, "stroke-opacity": 0.8 });
      addEl("circle", { cx: pt.x, cy: 60, r: 6, fill: "#000000", stroke: pt.color, "stroke-width": 2.5 });
      addEl(
        "text",
        {
          x: pt.x,
          y: labelY,
          "text-anchor": "middle",
          fill: pt.color,
          "font-size": 10,
          "font-family": "JetBrains Mono, monospace",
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
          fill: "#E5E5EA",
          "font-size": 11,
          "font-family": "JetBrains Mono, monospace",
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

    // Signal Hero
    document.getElementById("resSymbol").textContent = a.symbol || stock.symbol;
    document.getElementById("resName").textContent = stock.name || "";
    document.getElementById("resSector").textContent = stock.sector || "NSE Equity";

    const sig = String(a.signal || "HOLD").toUpperCase();
    const badge = document.getElementById("resSignalBadge");
    badge.className = "vt-signal-badge " + (sig === "BUY" ? "buy" : sig === "SELL" ? "sell" : "hold");
    const arrow = a.direction === "UP" ? "▲" : a.direction === "DOWN" ? "▼" : "●";
    badge.textContent = `${arrow} ${sig}`;

    document.getElementById("resDirectionText").textContent = `Direction: ${escapeText(a.direction)}`;
    document.getElementById("resStrategyText").textContent = `${escapeText(a.strategy)} · v${escapeText(a.model_version)}`;
    document.getElementById("resSignalDate").textContent = escapeText(a.signal_date || "--");
    document.getElementById("resExecDate").textContent = escapeText(a.execution_date || "--");
    document.getElementById("resMarketPhase").textContent = String(a.market_phase || "--").replace(/_/g, " ");

    // Price Ladder
    const ladderContainer = document.getElementById("resPriceLadder");
    ladderContainer.innerHTML = "";
    const svg = buildPriceLadderSvg(a);
    if (svg) ladderContainer.appendChild(svg);

    // 4 Execution KPIs
    document.getElementById("resClosePrice").textContent = formatInr(a.close_price);
    document.getElementById("resEntryPrice").textContent = formatInr(a.entry_price);
    document.getElementById("resSlPrice").textContent = formatInr(a.sl_price);
    document.getElementById("resSlPct").textContent = `-${Number(a.pred_sl_pct ?? 0).toFixed(2)}% risk from entry`;
    document.getElementById("resTargetPrice").textContent = formatInr(a.target_price);
    document.getElementById("resGainPct").textContent = `+${Number(a.pred_gain_pct ?? 0).toFixed(2)}% predicted gain`;

    document.getElementById("resRiskShare").textContent = formatInr(a.risk_per_share);
    const rr = Number(a.rr_ratio ?? 0);
    const rrEl = document.getElementById("resRrRatio");
    rrEl.textContent = `1 : ${rr.toFixed(2)}`;
    rrEl.style.color = rr >= 1.5 ? "var(--status-green)" : rr >= 1.0 ? "var(--status-amber)" : "var(--status-red)";

    // Probabilities
    const probs = [
      { id: "probUp", val: Number(a.prob_up_pct ?? 0), color: "#30D158" },
      { id: "consensus", val: Number(a.consensus_pct ?? 0), color: "#0A84FF" },
      { id: "probOverall", val: Number(a.prob_overall_pct ?? 0), color: "#5E6AD2" },
      { id: "probSlSafe", val: Number(a.prob_sl_safe_pct ?? 0), color: "#FF9F0A" },
    ];
    probs.forEach((p) => {
      const clamped = Math.max(0, Math.min(100, p.val));
      document.getElementById(`${p.id}Val`).textContent = `${p.val.toFixed(1)}%`;
      const bar = document.getElementById(`${p.id}Bar`);
      bar.style.width = `${clamped}%`;
      bar.style.background = p.color;
    });

    // Telemetry Footer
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

    const res = await apiFetch("/api/analyze", {
      method: "POST",
      body: JSON.stringify({ symbol }),
    });

    els.analyzeBtn.disabled = false;
    els.analyzeBtnText.textContent = "Analyze Stock";

    if (res.status === 429 && res.data) {
      els.loadingSkeleton.classList.add("hidden");
      if (state.lastResult) els.resultsContainer.classList.remove("hidden");
      else els.emptyState.classList.remove("hidden");

      if (res.data.quota) {
        state.auth.quota = res.data.quota;
        renderAuthAndQuota();
      }

      if (res.data.require_auth) {
        openGateModal(symbol);
      } else {
        const retrySec = (res.data.quota && res.data.quota.retryAfterSeconds) || 60;
        showAlert(res.data.message, retrySec, true);
      }
      return;
    }

    if (!res.ok || !res.data || res.data.status !== "SUCCESS") {
      els.loadingSkeleton.classList.add("hidden");
      if (state.lastResult) els.resultsContainer.classList.remove("hidden");
      else els.emptyState.classList.remove("hidden");
      showAlert((res.data && res.data.message) || "Analysis failed. Please try again.");
      await refreshQuota();
      return;
    }

    state.auth.authenticated = Boolean(res.data.authenticated);
    if (res.data.quota) state.auth.quota = res.data.quota;
    renderAuthAndQuota();

    const entry = { stock: res.data.stock, analysis: res.data.analysis };
    state.history = saveHistoryItem(entry);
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
      await apiFetch("/api/auth/logout", { method: "POST" });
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

    const [stocksRes] = await Promise.all([apiFetch("/api/stocks", { method: "GET" }), refreshQuota()]);
    if (stocksRes.ok && stocksRes.data && Array.isArray(stocksRes.data.stocks)) {
      state.stocks = stocksRes.data.stocks;
      state.filteredStocks = state.stocks;
      populateSectorFilter();
      selectStock("RELIANCE", true);
    }

    renderHistory();

    // Auto-analyze pending symbol if user just returned from login/register
    const pending = consumePendingSymbol();
    if (pending && state.auth.authenticated) {
      await runAnalysis(pending);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
