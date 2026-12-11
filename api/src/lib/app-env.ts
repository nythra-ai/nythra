import type { Config, Bindings } from "./config";

export type SessionUser = {
  id: string;
  email: string;
  displayName: string | null;
  googleSub: string | null;
  createdAt: number;
};

export type CurrentSession = { idHash: string; user: SessionUser };

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    config: Config;
    /** Hashed client IP (HMAC), or "unknown". Never the raw address. */
    ipKey: string;
    session: CurrentSession | null;
    /** The browser's key (HMAC of its cookie): what owns a visitor's data. Null only without a session secret. */
    guestKey: string | null;
  };
};
