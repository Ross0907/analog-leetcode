import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { getSupabaseConfig } from "./config.server";

/** Read-only RSC client. The proxy refreshes cookies before rendering. */
export async function createSupabaseServerClient() {
  const config = await getSupabaseConfig();
  if (!config) return null;
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: () => { /* The proxy and route handlers apply refresh writes. */ },
    },
  });
}
