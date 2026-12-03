"use client";

import { useEffect } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { syncPushOwner } from "@/lib/pushNotifications";

/** Stops this device getting another account's notifications after sign-out or an account switch. */
export default function PushAccountSync() {
  const { loading, user } = useAuth();
  const userId = user?.id ?? null;
  useEffect(() => {
    if (!loading) void syncPushOwner(userId);
  }, [loading, userId]);
  return null;
}