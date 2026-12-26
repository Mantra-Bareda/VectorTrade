(function () {
  const PENDING_KEY = "vt_pending_symbol";
  const HISTORY_KEY = "vt_session_history";

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      ...options,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, headers: res.headers, data };
  }

  function setPendingSymbol(symbol) {
    try {
      if (symbol) localStorage.setItem(PENDING_KEY, String(symbol).toUpperCase());
      else localStorage.removeItem(PENDING_KEY);
    } catch {}
  }

  function consumePendingSymbol() {
    try {
      const val = localStorage.getItem(PENDING_KEY);
      if (val) localStorage.removeItem(PENDING_KEY);
      return val || "";
    } catch {
      return "";
    }
  }

  function peekPendingSymbol() {
    try {
      return localStorage.getItem(PENDING_KEY) || "";
    } catch {
      return "";
    }
  }

  function loadHistory() {
    try {
      const raw = sessionStorage.getItem(HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveHistoryItem(entry) {
    try {
      const list = loadHistory().filter((item) => item.stock.symbol !== entry.stock.symbol);
      list.unshift(entry);
      const trimmed = list.slice(0, 12);
      sessionStorage.setItem(HISTORY_KEY, JSON.stringify(trimmed));
      return trimmed;
    } catch {
      return [];
    }
  }

  function formatInr(num) {
    const val = Number(num);
    if (!Number.isFinite(val)) return "--";
    return "₹" + val.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  window.VectorTradeAPI = {
    apiFetch,
    setPendingSymbol,
    consumePendingSymbol,
    peekPendingSymbol,
    loadHistory,
    saveHistoryItem,
    formatInr,
  };
})();
