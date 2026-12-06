(function () {
  const apiBaseUrl = ["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? "http://localhost:3000"
    : "";
  const accessTokenKey = "customerAccessToken";
  const refreshTokenKey = "customerRefreshToken";
  const expiresAtKey = "customerExpiresAt";
  const nameKey = "customerName";
  const emailKey = "customerEmail";

  function migrateSessionStorage() {
    if (localStorage.getItem(accessTokenKey)) return;
    for (const key of [accessTokenKey, refreshTokenKey, expiresAtKey, nameKey, emailKey]) {
      const value = sessionStorage.getItem(key);
      if (value) localStorage.setItem(key, value);
      sessionStorage.removeItem(key);
    }
  }

  function save(session) {
    if (!session?.access_token || !session?.refresh_token) {
      throw new Error("A API não devolveu uma sessão persistente válida.");
    }
    localStorage.setItem(accessTokenKey, session.access_token);
    localStorage.setItem(refreshTokenKey, session.refresh_token);
    localStorage.setItem(expiresAtKey, String(session.expires_at || ""));
    if (session.utilizador?.nome) localStorage.setItem(nameKey, session.utilizador.nome);
    if (session.utilizador?.email) localStorage.setItem(emailKey, session.utilizador.email);
  }

  async function request(path, options, retry = true) {
    const requestOptions = { ...options, headers: { ...(options?.headers || {}) } };
    const token = localStorage.getItem(accessTokenKey);
    if (token) requestOptions.headers.Authorization = `Bearer ${token}`;

    const response = await fetch(`${apiBaseUrl}${path}`, requestOptions);
    if (response.status === 401 && retry && path !== "/api/customer/refresh") {
      const refreshToken = localStorage.getItem(refreshTokenKey);
      if (refreshToken) {
        const refreshResponse = await fetch(`${apiBaseUrl}/api/customer/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        const session = await refreshResponse.json();
        if (refreshResponse.ok) {
          save(session);
          return request(path, options, false);
        }
      }
      clear();
      throw new Error("A sessão expirou. Inicie sessão novamente.");
    }

    const result = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(result?.error || `A API respondeu com o estado ${response.status}.`);
    return result;
  }

  function clear() {
    for (const key of [accessTokenKey, refreshTokenKey, expiresAtKey, nameKey, emailKey]) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
  }

  migrateSessionStorage();
  window.customerSession = {
    request,
    save,
    clear,
    isSignedIn: () => Boolean(localStorage.getItem(accessTokenKey)),
    getAccessToken: () => localStorage.getItem(accessTokenKey),
    getName: () => localStorage.getItem(nameKey) || "",
    getEmail: () => localStorage.getItem(emailKey) || "",
  };
})();
