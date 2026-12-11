import React, { useState } from "react";
import { VoxdevLogo } from "../components/VoxdevLogo";
import "./LoginPage.css";

interface LoginPageProps {
  onLoginSuccess: (user: { id: string; name: string; email: string }) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess }) => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password.trim()) {
      setError("Please enter both email and password.");
      return;
    }

    setIsLoading(true);
    try {
      if (window.electronAPI?.login) {
        const res = await window.electronAPI.login({ email, password, rememberMe });
        if (res.success && res.user) {
          onLoginSuccess(res.user);
        } else {
          setError(res.error || "Invalid credentials. Please try again.");
        }
      } else {
        // Development fallback jab Electron preload abhi connect na ho
        await new Promise((r) => setTimeout(r, 800));
        onLoginSuccess({
          id: "dev_user_01",
          name: email.split("@")[0],
          email,
        });
      }
    } catch (err) {
      setError("Unable to connect to authentication service.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleOAuth = async (provider: "github" | "google") => {
    setError(null);
    setIsLoading(true);
    try {
      if (window.electronAPI?.oauthLogin) {
        const res = await window.electronAPI.oauthLogin(provider);
        if (res.success && res.user) {
          onLoginSuccess(res.user);
        } else {
          setError(res.error || `${provider} sign-in failed.`);
        }
      } else {
        await new Promise((r) => setTimeout(r, 600));
        onLoginSuccess({
          id: `${provider}_dev_01`,
          name: `VOXDEV ${provider} User`,
          email: `user@${provider}.local`,
        });
      }
    } catch {
      setError(`Failed to launch ${provider} authentication.`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOfflineMode = async () => {
    if (window.electronAPI?.continueOffline) {
      await window.electronAPI.continueOffline();
    }
    onLoginSuccess({
      id: "local_offline",
      name: "Local Developer",
      email: "offline@voxdev.local",
    });
  };

  return (
    <div className="login-shell">
      {/* Electron Frameless Window Drag Bar */}
      <div className="login-dragbar" />

      {/* Subtle Ambient Background Glow */}
      <div className="login-glow login-glow--top" />
      <div className="login-glow login-glow--bottom" />

      <main className="login-card">
        <header className="login-header">
          <VoxdevLogo size="md" showWordmark={true} />
          <p className="login-subtitle">Sign in to your AI workspace</p>
        </header>

        {error && (
          <div className="login-error" role="alert">
            {error}
          </div>
        )}

        <form className="login-form" onSubmit={handleSubmit}>
          <div className="login-field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              placeholder="you@domain.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isLoading}
              autoComplete="email"
              autoFocus
            />
          </div>

          <div className="login-field">
            <label htmlFor="password">Password</label>
            <div className="login-password-wrap">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLoading}
                autoComplete="current-password"
              />
              <button
                type="button"
                className="login-toggle-pw"
                onClick={() => setShowPassword((prev) => !prev)}
                tabIndex={-1}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          <div className="login-options">
            <label className="login-checkbox">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                disabled={isLoading}
              />
              <span>Keep me signed in</span>
            </label>
          </div>

          <button type="submit" className="login-btn login-btn--primary" disabled={isLoading}>
            {isLoading ? <span className="login-spinner" /> : "Sign In"}
          </button>
        </form>

        <div className="login-divider">
          <span>OR CONTINUE WITH</span>
        </div>

        <div className="login-oauth">
          <button
            type="button"
            className="login-btn login-btn--secondary"
            onClick={() => handleOAuth("github")}
            disabled={isLoading}
          >
            GitHub
          </button>
          <button
            type="button"
            className="login-btn login-btn--secondary"
            onClick={() => handleOAuth("google")}
            disabled={isLoading}
          >
            Google
          </button>
        </div>

        <footer className="login-footer">
          <button
            type="button"
            className="login-offline-link"
            onClick={handleOfflineMode}
            disabled={isLoading}
          >
            Continue in Private Offline Mode →
          </button>
        </footer>
      </main>
    </div>
  );
};

export default LoginPage;
