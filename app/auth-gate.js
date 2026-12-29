"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabase } from "../lib/supabase";

export function AuthGate({ children }) {
  const router = useRouter();
  const [status, setStatus] = useState("checking");

  useEffect(() => {
    let active = true;
    let signedOut = false;
    let subscription;

    async function checkUser() {
      try {
        const supabase = getSupabase();

        const { data } = supabase.auth.onAuthStateChange(
          (event) => {
            if (active && event === "SIGNED_OUT") {
              signedOut = true;
              setStatus("checking");
              router.replace("/login");
            }
          }
        );

        subscription = data.subscription;

        const { data: userData, error } =
          await supabase.auth.getUser();

        if (!active || signedOut) return;

        if (error || !userData.user) {
          router.replace("/login");
          return;
        }

        setStatus("authorized");
      } catch {
        if (active && !signedOut) {
          setStatus("error");
        }
      }
    }

    checkUser();

    return () => {
      active = false;
      subscription?.unsubscribe();
    };
  }, [router]);

  if (status !== "authorized") {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#f5f7f8",
          color: "#14594c",
          fontFamily: "Arial, sans-serif",
        }}
      >
        {status === "error"
          ? "Unable to verify your session. Please refresh and try again."
          : "Verifying your session..."}
      </div>
    );
  }

  return children;
}

export function SignOutButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  async function handleSignOut() {
    setLoading(true);
    setMessage("");

    try {
      const { error } = await getSupabase().auth.signOut({
        scope: "local",
      });

      if (error) throw error;

      router.replace("/login");
    } catch {
      setMessage("Could not complete sign out. Please try again.");
      setLoading(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleSignOut}
        disabled={loading}
        style={{
          padding: "8px 14px",
          border: "1px solid #e3e9e7",
          borderRadius: "8px",
          background: "#ffffff",
          color: "#14594c",
          fontSize: "13px",
          fontWeight: "600",
          cursor: loading ? "wait" : "pointer",
        }}
      >
        {loading ? "Signing out..." : "Sign out"}
      </button>

      {message && <p role="alert">{message}</p>}
    </div>
  );
}
