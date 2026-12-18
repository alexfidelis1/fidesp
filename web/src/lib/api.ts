const TOKEN_KEY = 'fidesp_token';
const USER_KEY = 'fidesp_user';
const API_URL_KEY = 'fidesp_api_url';

export function getApiBaseUrl(): string {
  const saved = (localStorage.getItem(API_URL_KEY) || '').trim();
  const envUrl = ((import.meta as any).env?.VITE_API_URL || '').trim();
  const base = saved || envUrl;
  return base.replace(/\/+$/, '');
}

export function setApiBaseUrl(url: string) {
  const clean = url.trim().replace(/\/+$/, '');
  if (!clean) {
    localStorage.removeItem(API_URL_KEY);
  } else {
    localStorage.setItem(API_URL_KEY, clean);
  }
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthSession(token: string, user: any) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export class ServerOfflineError extends Error {
  constructor(message = 'Servidor indisponível no momento.') {
    super(message);
    this.name = 'ServerOfflineError';
  }
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers as Record<string, string> | undefined),
  };

  let res: Response;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    res = await fetch(resolveApiUrl(path), { ...options, headers, signal: controller.signal });
    clearTimeout(timeoutId);
  } catch {
    throw new ServerOfflineError();
  }

  // 502 / 503 / 504 indicam que o servidor/banco está fora do ar
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    throw new ServerOfflineError();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Erro HTTP ${res.status}`);
  }
  return data as T;
}

export async function checkServerAlive(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(resolveApiUrl('/api/health'), { signal: controller.signal, cache: 'no-store' });
    clearTimeout(id);
    return res.ok;
  } catch {
    return false;
  }
}
