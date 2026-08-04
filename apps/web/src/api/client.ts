import type { LoginResponseDto } from '@pacams/shared';

import { getDeviceKind } from '@/router/device';
import { pinia } from '@/stores';
import { useAuthStore } from '@/stores/auth';
import { notifyError } from '@/utils/feedback';

interface RefreshResponseDto {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}

interface ErrorPayload {
  error?: string;
  message?: string;
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body' | 'headers'> {
  auth?: boolean;
  body?: unknown;
  headers?: HeadersInit;
  retryOnUnauthorized?: boolean;
  showError?: boolean;
}

export class ApiError extends Error {
  readonly status: number;
  readonly data: unknown;

  constructor(message: string, status: number, data: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
let refreshRequest: Promise<string> | null = null;

function buildUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

async function readResponse(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return undefined;
  }

  const text = await response.text();
  if (!text) {
    return undefined;
  }

  if (response.headers.get('content-type')?.includes('application/json')) {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }

  return text;
}

function getErrorMessage(status: number, data: unknown): string {
  if (typeof data === 'string' && data.trim()) {
    return data;
  }

  if (data && typeof data === 'object') {
    const payload = data as ErrorPayload;
    if (payload.message) {
      return payload.message;
    }
    if (payload.error) {
      return payload.error;
    }
  }

  if (status === 400) return '提交的信息有误，请检查后重试';
  if (status === 401) return '手机号或密码不正确';
  if (status === 403) return '当前账号无权执行此操作';
  if (status === 404) return '请求的内容不存在';
  if (status >= 500) return '服务暂时不可用，请稍后重试';
  return '请求失败，请稍后重试';
}

function redirectToLogin(): void {
  const loginPath = `/${getDeviceKind() === 'mobile' ? 'm' : 'pc'}/login`;
  if (window.location.pathname !== loginPath) {
    window.location.replace(loginPath);
  }
}

async function refreshAccessToken(): Promise<string> {
  const authStore = useAuthStore(pinia);
  if (!authStore.refreshToken) {
    throw new ApiError('登录状态已失效，请重新登录', 401, undefined);
  }

  const response = await fetch(buildUrl('/auth/refresh'), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ refreshToken: authStore.refreshToken }),
  });
  const data = await readResponse(response);

  if (!response.ok) {
    throw new ApiError('登录状态已失效，请重新登录', response.status, data);
  }

  const tokens = data as RefreshResponseDto;
  authStore.updateTokens(
    tokens.accessToken,
    tokens.refreshToken ?? authStore.refreshToken,
    tokens.expiresIn,
  );
  return tokens.accessToken;
}

async function request<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const authStore = useAuthStore(pinia);
  const {
    auth = true,
    body,
    headers: suppliedHeaders,
    retryOnUnauthorized = true,
    showError = true,
    ...requestOptions
  } = options;
  const headers = new Headers(suppliedHeaders);
  const usesJsonBody = body !== undefined && !(body instanceof FormData);

  headers.set('Accept', 'application/json');
  if (usesJsonBody && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (auth && authStore.accessToken) {
    headers.set('Authorization', `Bearer ${authStore.accessToken}`);
  }

  const init: RequestInit = {
    cache: 'no-store',
    credentials: 'same-origin',
    ...requestOptions,
    headers,
  };

  if (body !== undefined) {
    init.body = usesJsonBody ? JSON.stringify(body) : (body as BodyInit);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path), init);
  } catch (error) {
    const apiError = new ApiError('网络连接失败，请稍后重试', 0, error);
    if (showError) {
      notifyError(apiError.message);
    }
    throw apiError;
  }

  if (
    response.status === 401 &&
    auth &&
    retryOnUnauthorized
  ) {
    try {
      refreshRequest ??= refreshAccessToken().finally(() => {
        refreshRequest = null;
      });
      await refreshRequest;
      return request<T>(path, { ...options, retryOnUnauthorized: false });
    } catch (error) {
      authStore.clearSession();
      notifyError('登录状态已失效，请重新登录');
      redirectToLogin();
      throw error;
    }
  }

  const data = await readResponse(response);
  if (!response.ok) {
    const apiError = new ApiError(getErrorMessage(response.status, data), response.status, data);
    if (showError) {
      notifyError(apiError.message);
    }
    throw apiError;
  }

  return data as T;
}

function requestWithBody<T>(
  method: 'POST' | 'PUT' | 'PATCH',
  path: string,
  body: unknown,
  options: ApiRequestOptions,
): Promise<T> {
  const requestOptions: ApiRequestOptions = { ...options, method };
  if (body !== undefined) {
    requestOptions.body = body;
  }
  return request<T>(path, requestOptions);
}

export const apiClient = {
  get: <T>(path: string, options: ApiRequestOptions = {}) =>
    request<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options: ApiRequestOptions = {}) =>
    requestWithBody<T>('POST', path, body, options),
  put: <T>(path: string, body?: unknown, options: ApiRequestOptions = {}) =>
    requestWithBody<T>('PUT', path, body, options),
  patch: <T>(path: string, body?: unknown, options: ApiRequestOptions = {}) =>
    requestWithBody<T>('PATCH', path, body, options),
  delete: <T>(path: string, options: ApiRequestOptions = {}) =>
    request<T>(path, { ...options, method: 'DELETE' }),
};

export type AuthLoginResponseDto = LoginResponseDto & {
  mustChangePassword?: boolean;
};
