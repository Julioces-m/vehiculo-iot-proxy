export function bindAuthentication(api, { signedIn, signedOut }) {
  const get = id => document.getElementById(id);
  const form = get("login-form");
  const submit = get("login-submit");
  const error = get("login-error");
  const logoutButton = get("logout-button");
  let busy = false;

  function announce(message) {
    error.textContent = message;
    error.hidden = !message;
  }

  function setBusy(active) {
    busy = active;
    submit.disabled = active;
    logoutButton.disabled = active;
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    announce("");
    setBusy(true);
    try {
      await api.login(get("login-email").value.trim(), get("login-password").value);
      const user = await api.getCurrentUser();
      if (user?.id_usuario == null) throw new Error("La API no devolvió una identidad válida.");
      form.reset();
      signedIn(user);
    } catch (cause) {
      announce(cause.message || "No se pudo iniciar sesión.");
    } finally {
      setBusy(false);
    }
  });

  async function endSession(message = "") {
    if (busy) return;
    setBusy(true);
    signedOut();
    try {
      await api.logout();
      announce(message);
    } catch {
      announce("La sesión local se cerró. El servidor no confirmó la revocación.");
    } finally {
      setBusy(false);
      get("login-email").focus();
    }
  }

  logoutButton.addEventListener("click", () => endSession());

  return {
    endSession,
    async restore() {
      setBusy(true);
      try {
        const user = await api.restoreSession();
        if (user?.id_usuario != null) signedIn(user);
      } catch {
        announce("No se pudo restablecer la sesión. Puedes iniciar sesión nuevamente.");
      } finally {
        setBusy(false);
      }
    }
  };
}
