"use client";

import { useEffect, useRef, useState } from "react";
import { getSocket } from "@/lib/socket";
import type { NotificationLogEvent } from "@/lib/realtime-events";

/**
 * Membership of the admin delivery-log room, and nothing else.
 *
 * Two screens listen to this feed — the global log and one order's history —
 * and they do entirely different things with a row. What they share is the
 * fiddly part: joining the room, re-joining after a reconnect (rooms live on
 * the server side of a connection, so a drop loses the subscription silently),
 * and leaving on unmount. That lives here once rather than in both.
 *
 * The handler is held in a ref so a caller may pass an inline function without
 * tearing the subscription down and rebuilding it on every render.
 *
 * Admin-only on the server: the gateway refuses the room to anyone else, and
 * the rows carry recipient email addresses and phone numbers.
 */
export function useNotificationLogSocket(
  onRow: (row: NotificationLogEvent) => void,
): { live: boolean } {
  const [live, setLive] = useState(false);
  const handler = useRef(onRow);
  // In an effect, not during render: a ref written while rendering is a
  // mutation React has not committed yet. Socket rows arrive asynchronously,
  // well after the commit, so the handler is always the current one by then.
  useEffect(() => {
    handler.current = onRow;
  }, [onRow]);

  useEffect(() => {
    const socket = getSocket();

    const join = () => {
      socket.emit("notifications:subscribe");
      setLive(true);
    };
    const onDisconnect = () => setLive(false);
    const onEvent = (row: NotificationLogEvent) => handler.current(row);

    socket.on("connect", join);
    socket.on("disconnect", onDisconnect);
    socket.on("notification.log", onEvent);
    if (socket.connected) join();

    return () => {
      socket.off("connect", join);
      socket.off("disconnect", onDisconnect);
      socket.off("notification.log", onEvent);
      if (socket.connected) socket.emit("notifications:unsubscribe");
    };
  }, []);

  return { live };
}
