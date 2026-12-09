import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "../Registration/Registration.css";
import "./Login.css";
import { Sprout, Eye, EyeOff, ArrowRight } from "lucide-react";
import { useAuth } from "../../auth/AuthContext";
import { toApiError } from "../../api/errors";

type LoginErrors = {
  email?: string;
  password?: string;
  form?: string;
};

/** US-01: sign-in against POST /api/v1/auth/login; the same message for unknown e-mail and wrong password. */
function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const newErrors: LoginErrors = {};

    if (!email.trim()) {
      newErrors.email = "Please enter your email.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      newErrors.email = "Please enter a valid email address.";
    }

    if (!password) {
      newErrors.password = "Please enter your password.";
    }

    setErrors(newErrors);

    if (Object.keys(newErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);

    try {
      await login(email.trim(), password);
      navigate(from === "/login" ? "/" : from, { replace: true });
    } catch (error) {
      const apiError = toApiError(error);
      setErrors({
        form:
          apiError.code === "INVALID_CREDENTIALS"
            ? "Incorrect email or password."
            : apiError.message,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="registration">
      <header className="rg-header">
        <div className="rg-logo">
          <span className="rg-logo-icon">
            <Sprout size={20} />
          </span>
          <span className="rg-logo-text">veya</span>
        </div>

        <div className="rg-signin">
          <span>New to VEYA?</span>
          <Link to="/register" className="rg-signin-btn">
            Create account
          </Link>
        </div>
      </header>

      <main className="lg-main">
        <form className="rg-form" onSubmit={handleSubmit} noValidate>
          <h1>Welcome back</h1>

          <p className="rg-subtitle">
            Sign in to continue with your plan.
          </p>

          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setErrors((prev) => ({ ...prev, email: undefined, form: undefined }));
            }}
            placeholder="you@example.com"
            aria-invalid={Boolean(errors.email)}
          />

          {errors.email && <p className="rg-error">{errors.email}</p>}

          <label htmlFor="login-password">Password</label>

          <div className="rg-input-wrap">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setErrors((prev) => ({ ...prev, password: undefined, form: undefined }));
              }}
              aria-invalid={Boolean(errors.password)}
            />

            <button
              type="button"
              className="rg-eye"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>

          {errors.password && (
            <p className="rg-error">{errors.password}</p>
          )}

          {errors.form && (
            <p className="rg-error" role="alert">
              {errors.form}
            </p>
          )}

          <div className="rg-bottom">
            <button type="submit" className="rg-create" disabled={isSubmitting}>
              <ArrowRight size={14} />
              {isSubmitting ? "Signing in..." : "Sign in"}
            </button>

            <Link to="/register" className="lg-link">
              Create an account
            </Link>
          </div>

          <p className="rg-disclaimer">
            VEYA is an assistant for healthy adults, not a medical service.
          </p>
        </form>
      </main>
    </div>
  );
}

export default Login;
