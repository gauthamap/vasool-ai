
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabase } from "../../lib/supabase";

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
    <main className="login-shell">
      <section className="login-brand-panel">
        <div className="login-brand">
          <span className="brand-mark">V</span>
          <strong>vasool AI</strong>
        </div>

        <div className="login-message">
          <h1>
            Collect payments.
            <br />
            Build stronger businesses.
          </h1>
          <p>
            Manage outstanding invoices and automate
            customer follow-ups in one workspace.
          </p>
        </div>

        <small>AI-powered collections</small>
      </section>

      <section className="login-form-panel">
        <form className="login-form" onSubmit={handleLogin}>
          <h1>Welcome back</h1>
          <p>Sign in to your collection workspace.</p>

          <label htmlFor="email">Email address</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />

          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />

          {error && (
            <div className="login-error" role="alert">
              {error}
            </div>
          )}

          <button
            className="login-button"
            type="submit"
            disabled={loading}
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>
      </section>

      <style jsx>{\`
        .login-shell {
          min-height: 100vh;
          display: grid;
          grid-template-columns: 42% 58%;
          background: #ffffff;
        }

        .login-brand-panel {
          background: #182b29;
          color: white;
          padding: 48px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 40px;
        }

        .login-brand {
          display: flex;
          align-items: center;
          gap: 12px;
          font-size: 24px;
          letter-spacing: -1px;
        }

        .login-message h1 {
          font-size: clamp(30px, 3.5vw, 48px);
          line-height: 1.2;
          letter-spacing: -1.5px;
          font-weight: 600;
        }

        .login-message p {
          font-size: 15px;
          line-height: 1.8;
          color: #bdcdca;
          margin-top: 20px;
          max-width: 360px;
        }

        .login-brand-panel small {
          color: #a7bab5;
          font-size: 12px;
        }

        .login-form-panel {
          display: flex;
          justify-content: center;
          align-items: center;
          padding: 40px;
        }

        .login-form {
          width: 100%;
          max-width: 380px;
          display: flex;
          flex-direction: column;
        }

        .login-form h1 {
          font-size: 32px;
          margin-bottom: 8px;
        }

        .login-form p {
          margin-bottom: 32px;
          font-size: 14px;
        }

        .login-form label {
          font-size: 13px;
          font-weight: 600;
          margin-bottom: 8px;
        }

        .login-form input {
          border: 1px solid #dce4e0;
          border-radius: 8px;
          padding: 13px 14px;
          margin-bottom: 22px;
          background: white;
          color: #162522;
          width: 100%;
        }

        .login-button {
          border: 0;
          margin-top: 6px;
          border-radius: 8px;
          background: #14594c;
          color: white;
          font-weight: 600;
          padding: 14px 20px;
          cursor: pointer;
        }

        .login-button:hover {
          background: #0d493e;
        }

        .login-button:disabled {
          opacity: 0.6;
          cursor: wait;
        }

        .login-error {
          background: #fef3f2;
          border: 1px solid #fecdca;
          color: #b42318;
          padding: 12px;
          border-radius: 8px;
          margin-bottom: 12px;
          font-size: 13px;
        }

        @media (max-width: 768px) {
          .login-shell {
            grid-template-columns: 1fr;
          }

          .login-brand-panel {
            padding: 28px;
            gap: 28px;
          }

          .login-message h1 {
            font-size: 28px;
          }

          .login-form-panel {
            padding: 40px 24px;
          }
        }
      \`}</style>
    </main>
  );
}
