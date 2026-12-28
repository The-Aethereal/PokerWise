import type { MeResponse } from "../shared/api";
import type { Theme } from "../shared/config";

export class ApiError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

async function call(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(body.error ?? "server_error");
  }
  return response;
}

export async function loadMe(): Promise<MeResponse> {
  return (await call("/api/me")).json() as Promise<MeResponse>;
}

export async function saveMe(changes: { nickname?: string; theme?: Theme; language?: string }): Promise<MeResponse> {
  const init = { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(changes) };
  return (await call("/api/me", init)).json() as Promise<MeResponse>;
}

export async function signOut(): Promise<void> {
  await call("/auth/signout", { method: "POST" });
}
