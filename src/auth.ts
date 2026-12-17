import { createAuthClient, type AuthSession } from "@desrius/auth-client";
import { useEffect, useState } from "react";

const authUrl = (import.meta.env.VITE_AUTH_URL as string | undefined)?.replace(/\/+$/, "")
  || "https://auth.imantas.de";

export const authClient = createAuthClient(authUrl);

export function useSession() {
  const [state, setState] = useState<{ session: AuthSession | null; pending: boolean; error: boolean }>({
    session: null,
    pending: true,
    error: false
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const session = await authClient.session();
        if (active) setState({ session, pending: false, error: false });
      } catch {
        if (active) setState({ session: null, pending: false, error: true });
      }
    };
    void load();
    window.addEventListener("imantas-auth-change", load);
    return () => {
      active = false;
      window.removeEventListener("imantas-auth-change", load);
    };
  }, []);

  return state;
}

