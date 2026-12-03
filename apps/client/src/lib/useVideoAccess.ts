import { useEffect, useState } from "react";
import { HTTP_ENDPOINT } from "../RelayEnvironment";

type Access = "loading" | "unavailable" | "read-only" | "writable";

export function useVideoAccess() {
  const [access, setAccess] = useState<Access>("loading");

  useEffect(() => {
    const request = new AbortController();
    async function readAccess() {
      try {
        if (!HTTP_ENDPOINT) throw new Error("Missing video service endpoint");
        const url = new URL("/capabilities", new URL(HTTP_ENDPOINT, window.location.origin));
        const response = await fetch(url, { cache: "no-store", signal: request.signal });
        if (!response.ok) throw new Error("Capabilities unavailable");
        const capability = (await response.json()) as { videoWritesEnabled?: unknown };
        if (typeof capability?.videoWritesEnabled !== "boolean") throw new Error("Invalid capabilities");
        if (!request.signal.aborted) setAccess(capability.videoWritesEnabled ? "writable" : "read-only");
      } catch {
        if (!request.signal.aborted) setAccess("unavailable");
      }
    }
    void readAccess();
    return () => request.abort();
  }, []);

  return access;
}
