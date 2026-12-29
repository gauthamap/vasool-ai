
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabase } from "../../lib/supabase";

const fieldStyle = {
  width: "100%",
  padding: "13px 14px",
  border: "1px solid #dce4e0",
  borderRadius: "8px",
  background: "#ffffff",
  color: "#162522",
  marginBottom: "22px",
};

const labelStyle = {
  fontSize: "13px",
  fontWeight: 600,
  marginBottom: "8px",
};

export default function LoginPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleLogin(event) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const supabase = getSupabase();

      const { error: loginError } =
        await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

      if (loginError) {
        setError(
          "Unable to sign in. Please check your credentials."
        );
        return;
      }

      router.replace("/");
    } catch {
      setError(
        "Unable to connect. Please try again later."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      style={{
        minHeight: "100vh",
        display: "flex",
        flexWrap: "wrap",
        background: "#ffffff",
      }}
    >
      <section
        style={{
          flex: "1 1 340px",
          background: "#182b29",
          color: "#ffffff",
          padding: "40px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: "50px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            fontSize: "24px",
          }}
        >
          <span className="brand-mark">V</span>
          <strong>vasool AI</strong>
        </div>

        <div>
          <h1
            style={{
              fontSize: "clamp(30px, 3.5vw, 48px)",
              lineHeight: 1.2,
              color: "#ffffff",
              maxWidth: "470px",
            }}
          >
            Collect payments.
            <br />
            Build stronger businesses.
          </h1>

          <p
            style={{
              color: "#bdcdca",
              fontSize: "15px",
              lineHeight: 1.8,
              marginTop: "20px",
              maxWidth: "360px",
            }}
          >
            Manage outstanding invoices and automate
            customer follow-ups in one workspace.
          </p>
        </div>

        <small style={{ color: "#a7bab5" }}>
          AI-powered collections
        </small>
      </section>

      <section
        style={{
          flex: "1.4 1 340px",
          minHeight: "540px",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          padding: "32px",
        }}
      >
        <form
          onSubmit={handleLogin}
          style={{
            width: "100%",
            maxWidth: "380px",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <h1 style={{ fontSize: "32px" }}>
            Welcome back
          </h1>

          <p style={{ marginBottom: "32px" }}>
            Sign in to your collection workspace.
          </p>

          <label htmlFor="email" style={labelStyle}>
            Email address
          </label>

          <input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            style={fieldStyle}
            required
          />

          <label htmlFor="password" style={labelStyle}>
            Password
          </label>

          <input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            style={fieldStyle}
            required
          />

          {error && (
            <div
              role="alert"
              style={{
                background: "#fef3f2",
                border: "1px solid #fecdca",
                color: "#b42318",
                padding: "12px",
                borderRadius: "8px",
                marginBottom: "12px",
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              border: 0,
              borderRadius: "8px",
              background: "#14594c",
              color: "#ffffff",
              fontWeight: 600,
              padding: "14px 20px",
              cursor: loading ? "wait" : "pointer",
              opacity: loading ? 0.6 : 1,
            }}
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}
