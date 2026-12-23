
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
      const sentAuthorization =
        error.config?.headers?.Authorization;

      const currentToken =
        localStorage.getItem('ui_memo_token');

      // Only invalidate the token that actually failed.
      // An older request must not delete a newer login token.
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
