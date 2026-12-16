'use client';

import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public errors?: { path: string; message: string }[]) {
    super(message);
  }
}

/** Same-origin calls to the API. The session lives in an HttpOnly cookie; the header satisfies the CSRF check. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: { 'x-requested-with': 'infraops', ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...init.headers },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') ?? '';
  const data = type.includes('json') ? await res.json() : await res.text();
  if (!res.ok) {
    const p = (typeof data === 'object' ? data : {}) as { code?: string; detail?: string; errors?: { path: string; message: string }[] };
    if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/')) window.location.href = '/login';
    throw new ApiError(res.status, p.code ?? 'error', p.detail ?? `Request failed (${res.status})`, p.errors);
  }
  return data as T;
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.errors?.length ? `${e.message}: ${e.errors.map((x) => `${x.path} ${x.message}`).join('; ')}` : e.message;
  return e instanceof Error ? e.message : 'Something went wrong';
}

/** Loads a GET endpoint; `reload` refetches after a change. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, loading, reload: load };
}

export interface Me {
  id: string;
  email: string;
  name: string;
  roles: string[];
  permissions: string[];
  clientScope: string[] | null;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  mfaEnrollmentRequired: boolean;
}

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}
