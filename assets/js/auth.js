(function () {
  const {
    getCurrentUser,
    loginUser,
    registerUser,
    peekPendingSymbol,
  } = window.VectorTradeAPI;

  function initPasswordToggles() {
    document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("data-toggle-password");
        const input = document.getElementById(targetId);
        if (!input) return;
        const isPw = input.type === "password";
        input.type = isPw ? "text" : "password";
        btn.setAttribute("aria-label", isPw ? "Hide password" : "Show password");
        btn.textContent = isPw ? "Hide" : "Show";
      });
    });
  }

  function showError(msg) {
    const box = document.getElementById("authError");
    const text = document.getElementById("authErrorText");
    if (!box || !text) return;
    text.textContent = msg;
    box.classList.remove("hidden");
  }

  function hideError() {
    const box = document.getElementById("authError");
    if (box) box.classList.add("hidden");
  }

  function showPendingBanner() {
    const pending = peekPendingSymbol();
    const banner = document.getElementById("pendingBanner");
    const symEl = document.getElementById("pendingSymbolName");
    if (pending && banner && symEl) {
      symEl.textContent = pending;
      banner.classList.remove("hidden");
    }
  }

  function bindLoginForm() {
    const form = document.getElementById("loginForm");
    if (!form) return;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      hideError();
      const btn = document.getElementById("loginSubmitBtn");
      const identifier = document.getElementById("identifier").value.trim();
      const password = document.getElementById("password").value;

      btn.disabled = true;
      btn.textContent = "Signing in...";

      const res = await loginUser({ identifier, password });
      if (!res.ok) {
        btn.disabled = false;
        btn.textContent = "Sign In";
        showError(res.message || "Unable to sign in.");
        return;
      }

      window.location.href = "analyze.html";
    });
  }

  function bindRegisterForm() {
    const form = document.getElementById("registerForm");
    if (!form) return;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      hideError();
      const btn = document.getElementById("registerSubmitBtn");
      const name = document.getElementById("name").value.trim();
      const username = document.getElementById("username").value.trim();
      const email = document.getElementById("email").value.trim();
      const password = document.getElementById("password").value;
      const confirmPassword = document.getElementById("confirmPassword").value;

      if (password !== confirmPassword) {
        showError("Passwords do not match.");
        return;
      }

      btn.disabled = true;
      btn.textContent = "Creating account...";

      const res = await registerUser({ name, username, email, password });
      if (!res.ok) {
        btn.disabled = false;
        btn.textContent = "Create Account";
        showError(res.message || "Registration failed.");
        return;
      }

      window.location.href = "analyze.html";
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    if (await getCurrentUser()) {
      window.location.href = "analyze.html";
      return;
    }
    initPasswordToggles();
    showPendingBanner();
    bindLoginForm();
    bindRegisterForm();
  });
})();
