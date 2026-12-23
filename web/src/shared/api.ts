
import axios from 'axios';

export const USE_MOCK =
  import.meta.env.MODE === 'test' &&
  import.meta.env.VITE_USE_MOCK === 'true';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE ?? '/api/v1',
});

if (USE_MOCK) {
  api.defaults.adapter = (cfg) =>
    import('@/mock/adapter').then((m) => m.mockAdapter(cfg));
}

// Existing helper used throughout the application.
export function errorText(error: unknown): string {
  if (axios.isAxiosError(error)) {
    return (
      error.response?.data?.message ||
      error.response?.data?.error ||
      error.message ||
      'An unexpected error occurred.'
    );
  }

  if (error instanceof Error) {
    return error.message;
  }

  return 'An unexpected error occurred.';
}

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem('ui_memo_token');

  if (token) {
    cfg.headers.Authorization = `Bearer ${token}`;
  }

  cfg.headers.Accept = 'application/json';

  return cfg;
});

export const UNAUTHORIZED_EVENT = 'university-memo:unauthorized';

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const sentAuthorization = error.config?.headers?.Authorization;
      const currentToken = localStorage.getItem('ui_memo_token');

      if (
        currentToken &&
        sentAuthorization === `Bearer ${currentToken}`
      ) {
        localStorage.removeItem('ui_memo_token');

        window.dispatchEvent(
          new Event(UNAUTHORIZED_EVENT)
        );
      }
    }

    return Promise.reject(error);
  }
);
