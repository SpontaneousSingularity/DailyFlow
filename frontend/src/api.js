// Uses the Vite dev proxy in development and the same origin in production.
// Set VITE_API_URL only when the frontend is hosted separately from the API.
const BASE = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

export function getToken() {
  return localStorage.getItem("dailyflow_token");
}

export function setAuthToken(token) {
  if (token) localStorage.setItem("dailyflow_token", token);
  else localStorage.removeItem("dailyflow_token");
}

export async function api(path, options = {}) {
  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers || {})
  };
  if (getToken()) headers.Authorization = `Bearer ${getToken()}`;

  let res;
  try {
    res = await fetch(`${BASE}${path}`, { ...options, headers });
  } catch {
    const err = new Error("Cannot reach the server. Check your connection and try again.");
    err.status = 0;
    throw err;
  }

  if (res.status === 204) return null;

  const type = res.headers.get("content-type") || "";
  if (!res.ok) {
    let message = res.status >= 500 ? "Something went wrong on the server. Please try again." : "Request failed. Please check the form and try again.";
    try {
      const data = await res.json();
      const raw = typeof data?.message === "string" ? data.message.trim() : "";
      if (res.status < 500 && raw && raw.length <= 240 && !/[\r\n<>]/.test(raw)) message = raw;
    } catch {
      /* response was not JSON */
    }
    const err = new Error(message);
    err.status = res.status;
    if (res.status === 401 && !path.startsWith("/auth/login")) {
      window.dispatchEvent(new CustomEvent("dailyflow:unauthorized"));
    }
    throw err;
  }

  return type.includes("application/pdf") || type.includes("text/csv") ? res.blob() : res.json();
}
