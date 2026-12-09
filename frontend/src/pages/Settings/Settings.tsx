import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import "./Settings.css";
import { ShieldCheck, Sparkles, ChevronDown, Download } from "lucide-react";
import { authApi } from "../../api/auth.api";
import { profileApi } from "../../api/profile.api";
import { errorMessage, toApiError } from "../../api/errors";
import type {
  CodeName,
  ConsentDocument,
  DailyConstraintsResult,
  Goal,
  ReferenceData,
  UserConsent,
} from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { todayIso } from "../../utils/date";

type Tab = "profile" | "day" | "privacy";
const TABS: { id: Tab; label: string }[] = [
  { id: "profile", label: "Profile and goals" },
  { id: "day", label: "Today's constraints" },
  { id: "privacy", label: "Privacy and account" },
];

function toggleCode(list: string[], code: string, on: boolean): string[] {
  return on ? [...new Set([...list, code])] : list.filter((c) => c !== code);
}

function CodeChecks({
  options,
  selected,
  onChange,
  disabled = [],
  name,
}: {
  options: CodeName[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: string[];
  name: string;
}) {
  return (
    <div className="st-checks" role="group" aria-label={name}>
      {options.map((o) => (
        <label className="st-check" key={o.code}>
          <input
            type="checkbox"
            checked={selected.includes(o.code)}
            disabled={disabled.includes(o.code)}
            onChange={(e) => onChange(toggleCode(selected, o.code, e.target.checked))}
          />
          {o.name}
        </label>
      ))}
    </div>
  );
}

function Settings() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab");
  const tab: Tab = requested === "day" || requested === "privacy" ? requested : "profile";
  const welcome = params.get("welcome") === "1";

  const [reference, setReference] = useState<ReferenceData | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    profileApi
      .getReferenceData()
      .then(setReference)
      .catch((e: unknown) => setLoadError(toApiError(e).message));
  }, []);

  const selectTab = (next: Tab) => setParams({ tab: next }, { replace: true });

  return (
    <div className="settings">
      <div className="st-heading">
        <div>
          <h1>Your goals and constraints</h1>
          <p>Your plan reflects your preferences. Every value can be changed.</p>
        </div>
      </div>

      {welcome && (
        <p className="st-small" role="status">
          Your account has been created. Set your goal and daily targets to start planning.
        </p>
      )}

      <div className="st-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? "active" : ""}
            onClick={() => selectTab(t.id)}
            type="button"
          >
            {t.label}
          </button>
        ))}
      </div>

      {loadError && <p className="app-error" role="alert">{loadError}</p>}

      <div className="st-layout">
        <div className="st-column">
          {tab === "profile" && reference && <ProfileForm reference={reference} />}
          {tab === "day" && reference && <ConstraintsForm reference={reference} />}
          {tab === "privacy" && <PrivacyPanel />}
          {tab !== "privacy" && !reference && !loadError && (
            <div className="st-card" aria-busy="true">Loading...</div>
          )}
        </div>

        <div className="st-column">
          <div className="st-note">
            <Sparkles size={18} />
            <div>
              <strong>An assistant, not a medical service</strong>
              <p>
                VEYA is for healthy adults 18+. It does not diagnose conditions or prescribe
                treatment. Your targets are values you choose, not calculated recommendations. If
                you have a medical condition, are pregnant or have specific needs, discuss
                nutrition and exercise with a professional.
              </p>
            </div>
          </div>
        </div>
      </div>

      <p className="st-footer">VEYA · Reach your goals at your own pace</p>
    </div>
  );
}

/* ---------- US-02: profile, goal, targets, permanent exclusions ---------- */

interface ProfileDraft {
  goal: Goal | "";
  energyTargetKcal: string;
  proteinTargetG: string;
  fatTargetG: string;
  carbsTargetG: string;
  foodExclusions: string[];
}

const EMPTY_PROFILE: ProfileDraft = {
  goal: "",
  energyTargetKcal: "",
  proteinTargetG: "",
  fatTargetG: "",
  carbsTargetG: "",
  foodExclusions: [],
};

function validateProfile(d: ProfileDraft): string[] {
  const errors: string[] = [];
  if (!d.goal) errors.push("Choose a goal.");
  const kcal = Number(d.energyTargetKcal);
  if (!d.energyTargetKcal || !Number.isInteger(kcal) || kcal < 500 || kcal > 10000) {
    errors.push("Energy target must be a whole number between 500 and 10000 kcal.");
  }
  for (const [label, value] of [
    ["Protein", d.proteinTargetG],
    ["Fat", d.fatTargetG],
    ["Carbs", d.carbsTargetG],
  ] as const) {
    const n = Number(value);
    if (value === "" || Number.isNaN(n) || n < 0 || n > 1000) {
      errors.push(`${label} target must be between 0 and 1000 g.`);
    }
  }
  return errors;
}

function ProfileForm({ reference }: { reference: ReferenceData }) {
  const { refreshAccount } = useAuth();
  const [draft, setDraft] = useState<ProfileDraft>(EMPTY_PROFILE);
  const [loaded, setLoaded] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    profileApi
      .getProfile()
      .then((p) => {
        setDraft({
          goal: p.goal,
          energyTargetKcal: String(p.energyTargetKcal),
          proteinTargetG: String(p.proteinTargetG),
          fatTargetG: String(p.fatTargetG),
          carbsTargetG: String(p.carbsTargetG),
          foodExclusions: p.foodExclusions,
        });
      })
      .catch((e: unknown) => {
        const error = toApiError(e);
        if (error.code === "PROFILE_NOT_FOUND") setIsNew(true);
        else setErrors([error.message]);
      })
      .finally(() => setLoaded(true));
  }, []);

  const set = <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setNotice("");
  };

  const save = async () => {
    const problems = validateProfile(draft);
    setErrors(problems);
    if (problems.length > 0 || !draft.goal) return;
    setSaving(true);
    try {
      await profileApi.saveProfile({
        goal: draft.goal,
        energyTargetKcal: Number(draft.energyTargetKcal),
        proteinTargetG: Number(draft.proteinTargetG),
        fatTargetG: Number(draft.fatTargetG),
        carbsTargetG: Number(draft.carbsTargetG),
        foodExclusions: draft.foodExclusions,
      });
      setIsNew(false);
      setNotice("Your profile has been saved.");
      await refreshAccount();
    } catch (e) {
      setErrors([errorMessage(e)]);
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return <div className="st-card" aria-busy="true">Loading profile...</div>;

  const number = (label: string, key: keyof ProfileDraft, unit: string): ReactNode => (
    <div>
      <label htmlFor={`st-${key}`}>{label}</label>
      <div className="st-input-wrap">
        <input
          id={`st-${key}`}
          type="number"
          inputMode="decimal"
          value={draft[key] as string}
          placeholder="Not set"
          onChange={(e) => set(key, e.target.value)}
        />
        <em>{unit}</em>
      </div>
    </div>
  );

  return (
    <>
      <div className="st-card">
        <h2>Goal and nutrition targets</h2>
        {isNew && (
          <p className="st-text-small">
            You have not saved a profile yet. A plan can be created after you set your targets.
          </p>
        )}

        <div className="st-row st-row-2">
          <div>
            <label htmlFor="st-goal">My goal</label>
            <div className="st-input-wrap">
              <select
                id="st-goal"
                value={draft.goal}
                onChange={(e) => set("goal", e.target.value as Goal | "")}
              >
                <option value="">Not set</option>
                {reference.goals.map((g) => (
                  <option key={g.code} value={g.code}>
                    {g.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} />
            </div>
          </div>
          {number("Daily energy target", "energyTargetKcal", "kcal")}
        </div>

        <div className="st-row st-row-3">
          {number("Protein", "proteinTargetG", "g")}
          {number("Fat", "fatTargetG", "g")}
          {number("Carbs", "carbsTargetG", "g")}
        </div>

        <p className="st-small">
          Set your own targets. VEYA does not calculate them; they are used as personal planning
          values and are not medical recommendations.
        </p>
      </div>

      <div className="st-card">
        <h2>Permanent food exclusions</h2>
        <p className="st-text-small">
          Meals that contain these ingredients are never suggested or used in a plan.
        </p>
        <CodeChecks
          name="Permanent food exclusions"
          options={reference.ingredients}
          selected={draft.foodExclusions}
          onChange={(next) => set("foodExclusions", next)}
        />
      </div>

      {errors.length > 0 && (
        <div className="app-error" role="alert">
          {errors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      )}
      {notice && (
        <p className="st-small" role="status">
          {notice} <Link to="/plan/create">Create a plan</Link>
        </p>
      )}

      <div className="st-account-buttons">
        <button className="st-save" type="button" onClick={save} disabled={saving}>
          {saving ? "Saving..." : "Save profile"}
        </button>
      </div>
    </>
  );
}

/* ---------- US-03: constraints of a day ---------- */

interface ConstraintsDraft {
  availableTimeMin: string;
  availableEquipment: string[];
  availableIngredients: string[];
  excludedIngredients: string[];
}

function ConstraintsForm({ reference }: { reference: ReferenceData }) {
  const [date, setDate] = useState(todayIso);
  return (
    <ConstraintsOfDay
      key={date}
      reference={reference}
      date={date}
      onDateChange={setDate}
    />
  );
}

function ConstraintsOfDay({
  reference,
  date,
  onDateChange,
}: {
  reference: ReferenceData;
  date: string;
  onDateChange: (date: string) => void;
}) {
  const [draft, setDraft] = useState<ConstraintsDraft | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [result, setResult] = useState<DailyConstraintsResult | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    profileApi
      .getConstraints(date)
      .then((c) => {
        if (!active) return;
        setDraft({
          availableTimeMin: c.availableTimeMin == null ? "" : String(c.availableTimeMin),
          availableEquipment: c.availableEquipment,
          availableIngredients: c.availableIngredients,
          excludedIngredients: c.excludedIngredients,
        });
      })
      .catch((e: unknown) => {
        if (active) setErrors([toApiError(e).message]);
      });
    return () => {
      active = false;
    };
  }, [date]);

  const update = (patch: Partial<ConstraintsDraft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setResult(null);
  };

  const save = async () => {
    if (!draft) return;
    const problems: string[] = [];
    const minutes = draft.availableTimeMin === "" ? null : Number(draft.availableTimeMin);
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 0 || minutes > 1440)) {
      problems.push("Available time must be a whole number of minutes between 0 and 1440.");
    }
    setErrors(problems);
    if (problems.length > 0) return;
    setSaving(true);
    try {
      setResult(
        await profileApi.saveConstraints(date, {
          availableTimeMin: minutes,
          availableEquipment: draft.availableEquipment,
          availableIngredients: draft.availableIngredients,
          excludedIngredients: draft.excludedIngredients,
        }),
      );
    } catch (e) {
      setErrors([errorMessage(e)]);
    } finally {
      setSaving(false);
    }
  };

  const impact = result?.planImpact;

  return (
    <>
      <div className="st-card">
        <div className="st-card-head">
          <h2>Constraints of a day</h2>
          <input
            aria-label="Date"
            type="date"
            value={date}
            onChange={(e) => e.target.value && onDateChange(e.target.value)}
          />
        </div>

        {!draft && errors.length === 0 && <p aria-busy="true">Loading...</p>}

        {draft && (
          <>
            <label htmlFor="st-time" className="st-label-gap">
              Time available for activity and preparation
            </label>
            <div className="st-input-wrap">
              <input
                id="st-time"
                type="number"
                min={0}
                max={1440}
                placeholder="Not restricted"
                value={draft.availableTimeMin}
                onChange={(e) => update({ availableTimeMin: e.target.value })}
              />
              <em>min</em>
            </div>

            <label className="st-label-gap">Equipment available</label>
            <CodeChecks
              name="Equipment available"
              options={reference.equipment}
              selected={draft.availableEquipment}
              onChange={(next) => update({ availableEquipment: next })}
            />

            <label className="st-label-gap">Ingredients I have</label>
            <CodeChecks
              name="Ingredients I have"
              options={reference.ingredients}
              selected={draft.availableIngredients}
              disabled={draft.excludedIngredients}
              onChange={(next) => update({ availableIngredients: next })}
            />

            <label className="st-label-gap">Exclude for this day only</label>
            <CodeChecks
              name="Exclude for this day only"
              options={reference.ingredients}
              selected={draft.excludedIngredients}
              disabled={draft.availableIngredients}
              onChange={(next) => update({ excludedIngredients: next })}
            />

            <p className="st-small">
              Leave the ingredient lists empty if they do not matter today. An ingredient cannot be
              both available and excluded.
            </p>
          </>
        )}
      </div>

      {errors.length > 0 && (
        <div className="app-error" role="alert">
          {errors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </div>
      )}

      {result && (
        <div className="st-card" role="status">
          <p>Constraints for {date} have been saved.</p>
          {impact?.recoveryRequired && (
            <>
              <p className="app-error">
                Some upcoming items in your plan are no longer feasible:
              </p>
              <ul>
                {impact.infeasibleItems.map((i) => (
                  <li key={i.itemKey}>{i.reason}</li>
                ))}
              </ul>
              <Link to={`/recovery/${impact.planId}`}>Review plan recovery</Link>
            </>
          )}
          {impact && !impact.recoveryRequired && (
            <p className="st-small">Your plan for this day is still feasible.</p>
          )}
        </div>
      )}

      {draft && (
        <div className="st-account-buttons">
          <button className="st-save" type="button" onClick={save} disabled={saving}>
            {saving ? "Saving..." : "Save constraints"}
          </button>
        </div>
      )}
    </>
  );
}

/* ---------- LEG-2/LEG-4, US-04: consents, export, deletion ---------- */

const CONSENT_LABELS: Record<UserConsent["consentType"], string> = {
  PRIVACY_NOTICE: "Privacy notice",
  HEALTH_DATA_CONSENT: "Health data consent",
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function PrivacyPanel() {
  const { account, logout } = useAuth();
  const [consents, setConsents] = useState<UserConsent[] | null>(null);
  const [documents, setDocuments] = useState<ConsentDocument[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([authApi.listMyConsents(), authApi.getConsentDocuments()])
      .then(([mine, docs]) => {
        if (!active) return;
        setConsents(mine);
        setDocuments(docs);
      })
      .catch((e: unknown) => {
        if (active) setError(toApiError(e).message);
      });
    return () => {
      active = false;
    };
  }, [reloads]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      setReloads((n) => n + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const exportData = () =>
    run(async () => {
      const data = await authApi.exportMyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `veya-export-${todayIso()}.json`;
      link.click();
      URL.revokeObjectURL(url);
    });

  const deleteAccount = async () => {
    setBusy(true);
    setError("");
    try {
      await authApi.deleteMyAccount();
      // The cleared session sends the user to the sign-in screen.
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const active = (consents ?? []).filter((c) => c.withdrawnAt === null);
  const missing = documents.filter(
    (d) => !active.some((c) => c.consentDocumentId === d.consentDocumentId),
  );

  return (
    <>
      <div className="st-card">
        <div className="st-card-head">
          <h2>Account</h2>
        </div>
        <div className="st-row st-row-2">
          <div>
            <label htmlFor="st-email">Email</label>
            <input id="st-email" value={account?.email ?? ""} readOnly />
          </div>
          <div>
            <label htmlFor="st-created">Account created</label>
            <input
              id="st-created"
              value={account ? formatDateTime(account.createdAt) : ""}
              readOnly
            />
          </div>
        </div>
        <div className="st-account-buttons st-label-gap">
          <button className="st-outline" type="button" onClick={exportData} disabled={busy}>
            <Download size={13} /> Export my data (JSON)
          </button>
          <button className="st-text" type="button" onClick={logout}>
            Sign out
          </button>
        </div>
      </div>

      <div className="st-card">
        <h2>Privacy</h2>
        {consents === null && !error && <p aria-busy="true">Loading...</p>}
        {(consents ?? []).map((c) => (
          <div className="st-consent" key={c.consentId}>
            <ShieldCheck size={18} />
            <div>
              <strong>
                {CONSENT_LABELS[c.consentType]} (version {c.version})
              </strong>
              <span>
                Given {formatDateTime(c.grantedAt)}
                {c.withdrawnAt ? ` · withdrawn ${formatDateTime(c.withdrawnAt)}` : ""}
              </span>
              {c.withdrawnAt === null && (
                <button
                  className="st-link"
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => authApi.withdrawConsent(c.consentId))}
                >
                  Withdraw consent
                </button>
              )}
            </div>
          </div>
        ))}
        {missing.map((d) => (
          <div className="st-consent" key={d.consentDocumentId}>
            <ShieldCheck size={18} />
            <div>
              <strong>
                {CONSENT_LABELS[d.consentType]} (version {d.version}) — not given
              </strong>
              <span>{d.summary}</span>
              <button
                className="st-link"
                type="button"
                disabled={busy}
                onClick={() => run(() => authApi.grantConsent(d.consentDocumentId))}
              >
                Give consent
              </button>
            </div>
          </div>
        ))}
        <p className="st-small">
          Withdrawing a consent is recorded with its time. Your existing records are kept until you
          delete your account.
        </p>
      </div>

      <div className="st-card">
        <h2>Delete account</h2>
        <div className="st-danger">
          <p className="st-small">
            Deleting your account permanently erases your profile, consents, constraints, diary,
            plans and recovery decisions. This cannot be undone. Export your data first if you want
            a copy.
          </p>
          {!confirmDelete ? (
            <button className="st-delete" type="button" onClick={() => setConfirmDelete(true)}>
              Delete account
            </button>
          ) : (
            <div className="st-account-buttons">
              <button className="st-text" type="button" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
              <button className="st-delete" type="button" onClick={deleteAccount} disabled={busy}>
                Yes, delete permanently
              </button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <p className="app-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

export default Settings;
