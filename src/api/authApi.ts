import { api } from './client';

/** GET /auth/config (public): whether this server wants a ModelOS session token. */
export interface AuthConfig {
  authRequired: boolean;
}

/** GET /auth/me: the user the session token belongs to. `user` is null when the server runs with authentication off. */
export interface AuthMe {
  success: boolean;
  authenticated: boolean;
  user: { id: string; email: string | null; expiresAt: number } | null;
}

export const authApi = {
  config: async (): Promise<AuthConfig> => (await api.get<AuthConfig>('/auth/config')).data,
  me: async (): Promise<AuthMe> => (await api.get<AuthMe>('/auth/me')).data,
};
