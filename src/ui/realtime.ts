import { RealtimeClient, type RealtimeClientOptions } from "@supabase/realtime-js";

// Supabase Realtime from the browser, for the map signal (risk/useMapSignal.ts)
// and the agent board (board/useShipments.ts).
//
// The socket address must start with wss:// (ws:// locally). Chrome before
// version 125 refuses an https:// address in `new WebSocket()`, and
// realtime-js passes the address on as given, so an https:// one crashed the
// map on those phones. supabase-js makes the same http → ws swap.
export function realtimeUrl(supabaseUrl: string): string {
  const url = new URL("realtime/v1", supabaseUrl.endsWith("/") ? supabaseUrl : `${supabaseUrl}/`);
  url.protocol = url.protocol.replace(/^http/, "ws");
  return url.toString();
}

// A client, or null when it can't be made. Live updates are extra: callers
// already reload on a timer, so a failure here must never break the page.
export function openRealtime(supabaseUrl: string, options: RealtimeClientOptions): RealtimeClient | null {
  try {
    return new RealtimeClient(realtimeUrl(supabaseUrl), options);
  } catch {
    return null;
  }
}
