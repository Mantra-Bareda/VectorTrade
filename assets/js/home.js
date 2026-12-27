(function () {
  const { logoutUser, getQuotaState } = window.VectorTradeAPI;

  async function renderHeaderAuth() {
    const data = await getQuotaState();
    const guestEl = document.getElementById("authGuestActions");
    const userEl = document.getElementById("authUserActions");
    const userLabel = document.getElementById("authUserLabel");
    const quotaPill = document.getElementById("quotaPill");
    const quotaDot = document.getElementById("quotaDot");
    const quotaText = document.getElementById("quotaText");

    if (data.authenticated && data.user) {
      guestEl.classList.add("hidden");
      userEl.classList.remove("hidden");
      userLabel.textContent = `@${data.user.username}`;
      quotaPill.classList.add("is-ok");
      quotaText.textContent = `${data.quota.remaining}/${data.quota.limit} left per min`;
    } else {
      guestEl.classList.remove("hidden");
      userEl.classList.add("hidden");
      const rem = data.quota ? data.quota.remaining : 1;
      const lim = data.quota ? data.quota.limit : 1;
      quotaPill.classList.toggle("is-ok", rem > 0);
      quotaPill.classList.toggle("is-exhausted", rem === 0);
      quotaDot.classList.toggle("amber", rem === 0);
      quotaText.textContent = rem > 0 ? `Guest · ${rem}/${lim} today` : `Guest · 0/${lim} today`;
    }
  }

  function renderEquityChart(curve) {
    const container = document.getElementById("equityChartContainer");
    const tooltip = document.getElementById("chartTooltip");
    if (!container || !Array.isArray(curve) || curve.length < 2) return;

    const W = 640;
    const H = 224;
    const padL = 44;
    const padR = 12;
    const padT = 16;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const vals = curve.map((p) => Number(p.equity_pct || 0));
    const minY = Math.min(0, ...vals);
    const maxY = Math.max(10, ...vals);
    const ySpan = Math.max(maxY - minY, 1);

    const toX = (i) => padL + (i / (curve.length - 1)) * plotW;
    const toY = (v) => padT + (1 - (v - minY) / ySpan) * plotH;

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "224");
    svg.style.display = "block";

    const addEl = (tag, attrs, text) => {
      const el = document.createElementNS(svgNS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      if (text !== undefined) el.textContent = text;
      svg.appendChild(el);
      return el;
    };

    const ticks = [0, Math.round(maxY / 2), Math.round(maxY)];
    ticks.forEach((t) => {
      const y = toY(t);
      addEl("line", { x1: padL, y1: y, x2: W - padR, y2: y, stroke: "#2B2B28", "stroke-width": 1 });
      addEl(
        "text",
        { x: padL - 8, y: y + 4, "text-anchor": "end", fill: "#73726B", "font-size": 10.5, "font-family": "IBM Plex Mono, monospace" },
        `${t > 0 ? "+" : ""}${t}%`
      );
    });

    // Flat crisp equity line (no glow, no gradient fill)
    const pts = curve.map((p, i) => `${toX(i).toFixed(1)},${toY(Number(p.equity_pct || 0)).toFixed(1)}`);
    addEl("path", { d: "M " + pts.join(" L "), fill: "none", stroke: "#5BB98B", "stroke-width": 1.8 });

    addEl(
      "text",
      { x: padL, y: H - 6, "text-anchor": "start", fill: "#73726B", "font-size": 10.5, "font-family": "IBM Plex Mono, monospace" },
      curve[0].time
    );
    addEl(
      "text",
      { x: W - padR, y: H - 6, "text-anchor": "end", fill: "#73726B", "font-size": 10.5, "font-family": "IBM Plex Mono, monospace" },
      curve[curve.length - 1].time
    );

    const crossLine = addEl("line", {
      x1: 0,
      y1: padT,
      x2: 0,
      y2: padT + plotH,
      stroke: "#73726B",
      "stroke-width": 1,
      "stroke-dasharray": "3 3",
      visibility: "hidden",
    });
    const dot = addEl("circle", { cx: 0, cy: 0, r: 4, fill: "#5BB98B", stroke: "#191917", "stroke-width": 2, visibility: "hidden" });

    const last = curve[curve.length - 1];
    tooltip.textContent = `${last.time} · +${Number(last.equity_pct).toFixed(2)}%`;

    svg.addEventListener("mousemove", (e) => {
      const rect = svg.getBoundingClientRect();
      const relX = ((e.clientX - rect.left) / rect.width) * W;
      const clamped = Math.max(padL, Math.min(W - padR, relX));
      const idx = Math.round(((clamped - padL) / plotW) * (curve.length - 1));
      const pt = curve[Math.max(0, Math.min(curve.length - 1, idx))];
      const px = toX(idx);
      const py = toY(Number(pt.equity_pct || 0));
      crossLine.setAttribute("x1", px);
      crossLine.setAttribute("x2", px);
      crossLine.setAttribute("visibility", "visible");
      dot.setAttribute("cx", px);
      dot.setAttribute("cy", py);
      dot.setAttribute("visibility", "visible");
      tooltip.textContent = `${pt.time} · ${pt.equity_pct >= 0 ? "+" : ""}${Number(pt.equity_pct).toFixed(2)}% · DD ${Number(pt.drawdown_pct).toFixed(2)}%`;
    });

    svg.addEventListener("mouseleave", () => {
      crossLine.setAttribute("visibility", "hidden");
      dot.setAttribute("visibility", "hidden");
      tooltip.textContent = `${last.time} · +${Number(last.equity_pct).toFixed(2)}%`;
    });

    container.appendChild(svg);
  }

  async function loadPerformance() {
    try {
      const res = await fetch("data/performance.json", { cache: "force-cache" });
      if (!res.ok) return;
      const data = await res.json();
      const s = data.summary || {};

      document.getElementById("perfGain").textContent = `+${Number(s.end_of_year_gain_pct || 0).toFixed(2)}%`;
      document.getElementById("perfDd").textContent = `-${Number(s.max_drawdown_pct || 0).toFixed(2)}%`;
      document.getElementById("perfRetDd").textContent = `${Number(s.return_to_dd_ratio || 0).toFixed(2)}x`;
      document.getElementById("perfWindow").textContent = `${data.test_start_date} to ${data.test_end_date}`;

      document.getElementById("ledWinRate").textContent = `${Number(s.sim_win_rate_pct || 0).toFixed(2)}% (${s.sim_wins}W / ${s.sim_losses}L)`;
      document.getElementById("ledProfitFactor").textContent = Number(s.sim_profit_factor || 0).toFixed(2);
      document.getElementById("ledAvgRr").textContent = `1 : ${Number(s.avg_rr_ratio || 0).toFixed(2)}`;
      document.getElementById("ledUpPrec").textContent = `${Number(s.up_win_rate_pct || 0).toFixed(2)}%`;
      document.getElementById("ledAvgSl").textContent = `-${Number(s.avg_pred_sl_pct || 0).toFixed(2)}%`;
      document.getElementById("ledUniverse").textContent = `${data.stocks_tested || 207} stocks`;

      renderEquityChart(data.equity_curve || []);
    } catch {}
  }

  document.addEventListener("DOMContentLoaded", () => {
    const logoutBtn = document.getElementById("logoutBtn");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", async () => {
        logoutUser();
        await renderHeaderAuth();
      });
    }
    renderHeaderAuth();
    loadPerformance();
  });
})();
