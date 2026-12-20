import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import "./Registration.css";
import forest from "../../assets/images/forest.png";
import { authApi } from "../../api/auth.api";
import { toApiError } from "../../api/errors";
import type { ConsentDocument } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import {
  Sprout,
  Utensils,
  RefreshCw,
  ShieldCheck,
  Eye,
  EyeOff,
  CircleCheck,
  ArrowRight,
} from "lucide-react";

type FormErrors = {
  email?: string;
  password?: string;
  confirmPassword?: string;
  age?: string;
  consents?: string;
  form?: string;
};

/**
 * US-01: registration with the explicit 18+ confirmation (Q8, Q13) and every current consent document (LEG-2, AQ-4:
 * the API requires both the privacy notice and the health-data consent). The new account is signed in and continues
 * with its profile (US-02). The password is only sent to the API; nothing is stored in the browser.
 */
function Registration() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [isAdult, setIsAdult] = useState(false);
  const [documents, setDocuments] = useState<ConsentDocument[]>([]);
  const [documentsError, setDocumentsError] = useState("");
  const [accepted, setAccepted] = useState<Record<number, boolean>>({});

  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    authApi
      .getConsentDocuments()
      .then((docs) => {
        if (!active) return;
        if (Array.isArray(docs)) {
          setDocuments(docs);
        } else {
          // e.g. an HTML page from a wrong API address instead of the list of documents
          setDocumentsError(
            "The server returned an unexpected answer. Check the API address and try again.",
          );
        }
      })
      .catch((error: unknown) => {
        if (active) setDocumentsError(toApiError(error).message);
      });
    return () => {
      active = false;
    };
  }, []);

  const privacy = documents.filter((d) => d.consentType === "PRIVACY_NOTICE");
  const health = documents.filter((d) => d.consentType === "HEALTH_DATA_CONSENT");

  const toggle = (id: number, value: boolean) =>
    setAccepted((current) => ({ ...current, [id]: value }));

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const newErrors: FormErrors = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      newErrors.email = "Please enter your email.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      newErrors.email = "Please enter a valid email address.";
    }

    if (!password) {
      newErrors.password = "Please enter a password.";
    } else if (
      password.length < 8 ||
      !/[a-zA-Z]/.test(password) ||
      !/[0-9]/.test(password)
    ) {
      newErrors.password =
        "Password must contain at least 8 characters, including letters and numbers.";
    } else if (new TextEncoder().encode(password).length > 72) {
      newErrors.password = "Password must not be longer than 72 bytes.";
    }

    if (!confirmPassword) {
      newErrors.confirmPassword = "Please confirm your password.";
    } else if (password !== confirmPassword) {
      newErrors.confirmPassword = "Passwords do not match.";
    }

    if (!isAdult) {
      newErrors.age = "You must confirm that you are 18 or older.";
    }

    if (documents.length === 0) {
      newErrors.consents =
        "The consent documents could not be loaded. Please reload the page.";
    } else if (documents.some((d) => !accepted[d.consentDocumentId])) {
      newErrors.consents =
        "Please accept the privacy notice and the health data consent to use VEYA.";
    }

    setErrors(newErrors);

    if (Object.keys(newErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);

    try {
      await authApi.register({
        email: trimmedEmail,
        password,
        adultConfirmed: true,
        consentDocumentIds: documents.map((d) => d.consentDocumentId),
      });
      await login(trimmedEmail, password);
      navigate("/settings?tab=profile&welcome=1", { replace: true });
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.code === "EMAIL_ALREADY_REGISTERED") {
        setErrors({
          email: "An account with this email already exists. Sign in instead.",
        });
      } else {
        setErrors({
          email: apiError.fieldMessage("email"),
          password: apiError.fieldMessage("password"),
          consents: apiError.fieldMessage("consentDocumentIds"),
          form: apiError.fieldErrors.length > 0 ? undefined : apiError.message,
        });
      }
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
          <span>Already have an account?</span>
          <Link to="/login" className="rg-signin-btn">
            Sign in
          </Link>
        </div>
      </header>

      <main className="rg-main">
        <aside className="rg-panel">
          <div className="rg-panel-label">
            <Sprout size={14} />
            <span>YOUR SPACE FOR SELF-CARE</span>
          </div>

          <h2>Nutrition and movement. Built around your life.</h2>

          <p className="rg-panel-text">
            Build your plan with simple steps. Adjust it as your day changes.
            The decision is always yours.
          </p>

          <img src={forest} alt="Forest path" />

          <div className="rg-feature">
            <Utensils size={16} />
            <div>
              <strong>Nutrition made simple</strong>
              <span>A diary, plan and swaps for the food you have.</span>
            </div>
          </div>

          <div className="rg-feature">
            <RefreshCw size={16} />
            <div>
              <strong>Flexibility, not a fresh start</strong>
              <span>Only upcoming items, and only with your consent.</span>
            </div>
          </div>

          <div className="rg-feature">
            <ShieldCheck size={16} />
            <div>
              <strong>Control over your data</strong>
              <span>Manage consent in settings.</span>
            </div>
          </div>
        </aside>

        <form className="rg-form" onSubmit={handleSubmit} noValidate>
          <div className="rg-steps">
            <div className="rg-step active">
              <span>1</span>
              Account
            </div>
            <div className="rg-step">
              <span>2</span>
              Profile
            </div>
            <div className="rg-step">
              <span>3</span>
              My plan
            </div>
          </div>

          <h1>Create your account</h1>

          <p className="rg-subtitle">
            Start with the basics. You can add your goals and preferences in the
            next step.
          </p>

          <label htmlFor="rg-email">Email</label>
          <input
            id="rg-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            aria-invalid={Boolean(errors.email)}
          />
          {errors.email && <p className="rg-error">{errors.email}</p>}

          <div className="rg-passwords">
            <div>
              <label htmlFor="rg-password">Password</label>
              <div className="rg-input-wrap">
                <input
                  id="rg-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create a password"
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
            </div>

            <div>
              <label htmlFor="rg-confirm-password">Confirm password</label>
              <div className="rg-input-wrap">
                <input
                  id="rg-confirm-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat your password"
                  aria-invalid={Boolean(errors.confirmPassword)}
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
              {errors.confirmPassword && (
                <p className="rg-error">{errors.confirmPassword}</p>
              )}
            </div>
          </div>

          <p className="rg-hint">
            <CircleCheck size={13} />
            At least 8 characters, including letters and numbers.
          </p>

          <div className="rg-checks">
            <label className="rg-check">
              <input
                type="checkbox"
                checked={isAdult}
                onChange={(e) => setIsAdult(e.target.checked)}
              />
              I am 18 or older.
            </label>
            {errors.age && <p className="rg-error">{errors.age}</p>}

            {documentsError && (
              <p className="rg-error" role="alert">
                Consent documents unavailable: {documentsError}
              </p>
            )}
            {privacy.map((doc) => (
              <label className="rg-check" key={doc.consentDocumentId}>
                <input
                  type="checkbox"
                  checked={Boolean(accepted[doc.consentDocumentId])}
                  onChange={(e) => toggle(doc.consentDocumentId, e.target.checked)}
                />
                I have read the privacy notice (version {doc.version}). {doc.summary}
              </label>
            ))}
          </div>

          <div className="rg-consent">
            {health.map((doc) => (
              <label className="rg-check" key={doc.consentDocumentId}>
                <input
                  type="checkbox"
                  checked={Boolean(accepted[doc.consentDocumentId])}
                  onChange={(e) => toggle(doc.consentDocumentId, e.target.checked)}
                />
                I give separate, explicit consent to process my nutrition and
                activity records for personal planning in VEYA (version{" "}
                {doc.version}).
              </label>
            ))}

            <p>
              Both consents are required to use VEYA, because diary and workout
              records may be health data. You can withdraw a consent later in
              Settings.
            </p>
            {errors.consents && <p className="rg-error">{errors.consents}</p>}
          </div>

          {errors.form && (
            <p className="rg-error" role="alert">
              {errors.form}
            </p>
          )}

          <div className="rg-bottom">
            <button type="submit" className="rg-create" disabled={isSubmitting}>
              <ArrowRight size={14} />
              {isSubmitting ? "Creating account..." : "Create account"}
            </button>
            <span>Next: your profile, goals and constraints.</span>
          </div>

          <p className="rg-disclaimer">
            VEYA is an assistant for healthy adults, not a medical service. Not
            intended for diagnosis or treatment.
          </p>
        </form>
      </main>
    </div>
  );
}

export default Registration;