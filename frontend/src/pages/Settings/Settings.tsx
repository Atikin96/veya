
import { useState } from "react";
import "./Settings.css";
import {
  ShieldCheck,
  Sparkles,
  ChevronDown,
} from "lucide-react";
import {
  getCurrentMockAccount,
  logoutMockAccount,
} from "../../api/mock/mock-account.storage";

interface UserSettings {
  age: string;
  height: string;
  currentWeight: string;
  goal: string;
  targetWeight: string;
  calories: string;
  protein: string;
  fat: string;
  carbs: string;
  exclusions: string;
  workoutTime: string;
  dumbbells: boolean;
  mat: boolean;
  machines: boolean;
  reminders: boolean;
  newsletter: boolean;
}

const defaultSettings: UserSettings = {
  age: "",
  height: "",
  currentWeight: "",
  goal: "",
  targetWeight: "",
  calories: "",
  protein: "",
  fat: "",
  carbs: "",
  exclusions: "",
  workoutTime: "",
  dumbbells: false,
  mat: false,
  machines: false,
  reminders: false,
  newsletter: false,
};

function readSettings(accountId: string): UserSettings {
  try {
    const stored = localStorage.getItem(`veya.settings.v1.${accountId}`);
    return stored
      ? { ...defaultSettings, ...JSON.parse(stored) as Partial<UserSettings> }
      : defaultSettings;
  } catch {
    return defaultSettings;
  }
}

function Settings() {
  const account = getCurrentMockAccount();
  const [tab, setTab] = useState("profile");
  const [settings, setSettings] = useState<UserSettings>(() =>
    account ? readSettings(account.id) : defaultSettings,
  );
  const [notice, setNotice] = useState("");

  const update = <K extends keyof UserSettings>(
    key: K,
    value: UserSettings[K],
  ) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setNotice("");
  };

  const handleSave = () => {
    if (!account) return;

    localStorage.setItem(
      `veya.settings.v1.${account.id}`,
      JSON.stringify(settings),
    );
    setNotice("Your settings have been saved.");
  };

  const handleSignOut = () => {
    logoutMockAccount();
    window.location.href = "/";
  };

  const registrationDate = account
    ? new Date(account.createdAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "Not available";

  const input = (
    label: string,
    key: keyof UserSettings,
    unit?: string,
    placeholder = "Not set",
  ) => (
    <div>
      <label>{label}</label>
      <div className="st-input-wrap">
        <input
          type="text"
          value={String(settings[key])}
          placeholder={placeholder}
          onChange={(event) => update(key, event.target.value)}
        />
        {unit && <em>{unit}</em>}
      </div>
    </div>
  );

  if (!account) {
    return (
      <div className="settings">
        <div className="st-card">
          <h2>No account is signed in</h2>
          <p className="st-small">
            Sign in to view and manage your personal settings.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="settings">
      <div className="st-heading">
        <div>
          <h1>Your goals and constraints</h1>
          <p>
            Your plan reflects your preferences. Every value can be changed.
          </p>
        </div>
        <button className="st-save" onClick={handleSave} type="button">
          Save changes
        </button>
      </div>

      {notice && <p className="st-small">{notice}</p>}

      <div className="st-tabs">
        <button
          className={tab === "profile" ? "active" : ""}
          onClick={() => setTab("profile")}
          type="button"
        >
          Profile and goals
        </button>
        <button
          className={tab === "nutrition" ? "active" : ""}
          onClick={() => setTab("nutrition")}
          type="button"
        >
          Nutrition
        </button>
        <button
          className={tab === "activity" ? "active" : ""}
          onClick={() => setTab("activity")}
          type="button"
        >
          Activity
        </button>
        <button
          className={tab === "privacy" ? "active" : ""}
          onClick={() => setTab("privacy")}
          type="button"
        >
          Privacy
        </button>
      </div>

      <div className="st-layout">
        <div className="st-column">
          <div className="st-card">
            <div className="st-card-head">
              <h2>Personal profile</h2>
              <span className="st-link">Account information</span>
            </div>

            <div className="st-row st-row-2">
              <div>
                <label>Name</label>
                <input value={account.name} readOnly />
              </div>
              <div>
                <label>Email</label>
                <input value={account.email} readOnly />
              </div>
            </div>

            <div className="st-row st-row-3">
              {input("Age", "age", "years")}
              {input("Height", "height", "cm")}
              {input("Current weight", "currentWeight", "kg")}
            </div>

            <p className="st-small">
              Weight measurements are not yet available in your account.
            </p>
          </div>

          <div className="st-card">
            <h2>Goal and nutrition targets</h2>

            <div className="st-row st-row-2">
              <div>
                <label>My goal</label>
                <div className="st-input-wrap">
                  <select
                    value={settings.goal}
                    onChange={(event) => update("goal", event.target.value)}
                  >
                    <option value="">Not set</option>
                    <option value="loss">Weight loss</option>
                    <option value="maintain">Maintain weight</option>
                    <option value="gain">Weight gain</option>
                  </select>
                  <ChevronDown size={13} />
                </div>
              </div>
              {input("Target weight", "targetWeight", "kg")}
            </div>

            <div className="st-row st-row-4">
              {input("Calories", "calories", "kcal")}
              {input("Protein", "protein", "g")}
              {input("Fat", "fat", "g")}
              {input("Carbs", "carbs", "g")}
            </div>

            <p className="st-small">
              Set your own targets. These values are used as personal planning
              preferences and are not medical recommendations.
            </p>
          </div>

          <div className="st-card">
            <h2>Diet and exclusions</h2>

            <label>Foods or ingredients to exclude</label>
            <div className="st-input-wrap">
              <input
                value={settings.exclusions}
                onChange={(event) => update("exclusions", event.target.value)}
                placeholder="For example: mushrooms, peanuts"
              />
            </div>

            <p className="st-small">
              Enter ingredients separated by commas. No exclusions have been
              set unless you add them here.
            </p>
          </div>

          <div className="st-card">
            <h2>Account management</h2>

            <div className="st-account-buttons">
              <button
                className="st-text"
                onClick={handleSignOut}
                type="button"
              >
                Sign out
              </button>
            </div>

            <div className="st-danger">
              <p className="st-small">
                Account deletion is not available in this frontend mock
                version.
              </p>
              <button className="st-delete" type="button" disabled>
                Delete account
              </button>
            </div>
          </div>
        </div>

        <div className="st-column">
          <div className="st-card">
            <h2>Time and equipment</h2>

            <label>Usual workout time</label>
            <div className="st-input-wrap">
              <select
                value={settings.workoutTime}
                onChange={(event) =>
                  update("workoutTime", event.target.value)
                }
              >
                <option value="">Not set</option>
                <option value="15">15 min</option>
                <option value="30">30 min</option>
                <option value="45">45 min</option>
                <option value="60">60 min</option>
              </select>
              <ChevronDown size={13} />
            </div>

            <label className="st-label-gap">Available at home</label>
            <div className="st-checks">
              <label className="st-check">
                <input
                  type="checkbox"
                  checked={settings.dumbbells}
                  onChange={(event) =>
                    update("dumbbells", event.target.checked)
                  }
                />
                Dumbbells
              </label>
              <label className="st-check">
                <input
                  type="checkbox"
                  checked={settings.mat}
                  onChange={(event) => update("mat", event.target.checked)}
                />
                Mat
              </label>
              <label className="st-check">
                <input
                  type="checkbox"
                  checked={settings.machines}
                  onChange={(event) =>
                    update("machines", event.target.checked)
                  }
                />
                Exercise machines
              </label>
            </div>

            <p className="st-small">
              No equipment or workout duration preferences have been selected
              yet.
            </p>
          </div>

          <div className="st-card">
            <h2>Privacy</h2>

            <div className="st-consent">
              <ShieldCheck size={18} />
              <div>
                <strong>Health data consent</strong>
                <span>
                  {account.healthConsent ? "Given" : "Not given"}
                </span>
              </div>
            </div>

            <p className="st-text-small">
              Account created: {registrationDate}. Your health consent status
              is taken from the information provided during registration.
            </p>

            <div className="st-checks st-checks-top">
              <label className="st-check">
                <input
                  type="checkbox"
                  checked={settings.reminders}
                  onChange={(event) =>
                    update("reminders", event.target.checked)
                  }
                />
                Remind me about planned meals and activities
              </label>
              <label className="st-check">
                <input
                  type="checkbox"
                  checked={settings.newsletter}
                  onChange={(event) =>
                    update("newsletter", event.target.checked)
                  }
                />
                Receive VEYA news by email
              </label>
            </div>

            <p className="st-small">
              These preferences are saved locally in this account. Email
              notifications are not connected in the mock version.
            </p>
          </div>

          <div className="st-note">
            <Sparkles size={18} />
            <div>
              <strong>An assistant, not a medical service</strong>
              <p>
                VEYA is for healthy adults 18+. It does not diagnose conditions
                or prescribe treatment. If you have a medical condition, are
                pregnant or have specific needs, discuss nutrition and exercise
                with a professional.
              </p>
            </div>
          </div>
        </div>
      </div>

      <p className="st-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

export default Settings;
