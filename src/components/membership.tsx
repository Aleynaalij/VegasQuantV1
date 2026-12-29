"use client";
import { combinedViewer } from "@/lib/viewer-auth";
import { CombinedAccountContent } from "./combined-viewer";
import FollowTopics from "./follow-topics";
import AdminMembers from "./admin-members";
import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import {
  authErrorCode,
  authErrorMessage,
  CHECK_EMAIL_NOTICE,
  RESEND_COOLDOWN_SECONDS,
  retryAfterSeconds,
  signupAlreadyRegistered,
} from "@/lib/auth-messages";
import { noAccess, type Access } from "@/lib/membership";
import {
  formatPlanPrice,
  parsePlanOffers,
  type PlanOffers,
} from "@/lib/plan-offers";
import { Shell, Panel } from "./ui";
import FriendPass from "./friend-pass";
import CommunitySettings from "./community-settings";
import PickAlerts from "./pick-alerts";
import AccountDeletion from "./account-deletion";
import AgeVerificationPanel from "./age-verification-panel";
import type { AgeStatus } from "@/lib/age-verification";
import BillingAccount from "./billing-account";
import type { Session } from "@supabase/supabase-js";
export default function Membership() {
  return combinedViewer ? (
    <Shell active="account">
      <CombinedAccountContent />
    </Shell>
  ) : (
    <OrdinaryMembership />
  );
}
function OrdinaryMembership() {
  const router = useRouter();
  const [age, setAge] = useState<AgeStatus | null>(null);
  // The age read failed and no earlier answer exists for this account. Access stays
  // closed, but a failed read is never shown as "you are unverified".
  const [ageError, setAgeError] = useState(false);
  const [session, setSession] = useState<Session | null>(null),
    [access, setAccess] = useState<Access>(noAccess),
    // The status check failed: access stays closed, but the page must not say the member is on Free.
    [accessError, setAccessError] = useState(false),
    [signup, setSignup] = useState(false),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [offers, setOffers] = useState<PlanOffers | null>(null),
    [offerError, setOfferError] = useState(false),
    [offerAttempt, setOfferAttempt] = useState(0),
    [factor, setFactor] = useState(""),
    [qr, setQr] = useState(""),
    [setupKey, setSetupKey] = useState(""),
    // Address waiting on a confirmation email, and seconds until it may be resent.
    [pendingEmail, setPendingEmail] = useState(""),
    [resendWait, setResendWait] = useState(0);
  const submitting = useRef(false);
  useEffect(() => {
    if (resendWait <= 0) return;
    const t = setTimeout(() => setResendWait((w) => Math.max(0, w - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendWait]);
  const refreshGeneration = useRef(0),
    accountId = useRef<string | null>(null);
  async function refresh() {
    const current = ++refreshGeneration.current;
    const { data } = await supabase.auth.getSession();
    if (current !== refreshGeneration.current) return noAccess;
    if (accountId.current !== (data.session?.user.id || null)) {
      accountId.current = data.session?.user.id || null;
      setAge(null);
      setAgeError(false);
      setAccess(noAccess);
    }
    setSession(data.session);
    if (!data.session) {
      setFactor("");
      setQr("");
      setSetupKey("");
    }
    if (data.session) {
      const ageResult = await supabase.rpc("age_verification_status");
      if (current !== refreshGeneration.current) return noAccess;
      // A failed recheck keeps the answer this account already has.
      if (ageResult.error) setAgeError(true);
      else {
        setAge(ageResult.data);
        setAgeError(false);
      }
    } else {
      setAge(null);
      setAgeError(false);
    }
    const r = await supabase.rpc("membership_status");
    if (current !== refreshGeneration.current) return noAccess;
    setAccessError(!!r.error);
    setAccess(r.error ? noAccess : r.data);
    return r.error ? noAccess : (r.data as Access);
  }
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.get("signup") === "1") setSignup(true);
    if (query.get("account") === "deleted")
      setNotice(
        "Your account and personal app data have been deleted. Linked membership renewals were stopped. Published research remains.",
      );
    if (query.get("payment") === "received")
      setNotice(
        "Payment submitted. Access appears after payment verification. Test checkouts never unlock production research.",
      );
    void refresh();
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      refreshGeneration.current++;
      if (accountId.current !== (next?.user.id || null)) {
        setAge(null);
        setAgeError(false);
        setAccess(noAccess);
      }
      setTimeout(() => void refresh(), 0);
    });
    const timer = setInterval(() => void refresh(), 30000);
    return () => {
      refreshGeneration.current++;
      data.subscription.unsubscribe();
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    const request = new AbortController();
    fetch("/api/billing/quote", { signal: request.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Pricing unavailable");
        return parsePlanOffers(await response.json());
      })
      .then((result) => {
        if (!request.signal.aborted) setOffers(result);
      })
      .catch(() => {
        if (!request.signal.aborted) setOfferError(true);
      });
    return () => request.abort();
  }, [offerAttempt]);
  async function auth(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // A double tap must not send two sign-ups: each one emails a new link and voids the last.
    if (submitting.current) return;
    const f = new FormData(e.currentTarget);
    if (signup && f.get("legal_consent") !== "on") {
      setNotice(
        "Confirm that you are 21 or older and accept the Terms of Use before registering.",
      );
      return;
    }
    submitting.current = true;
    setBusy(true);
    setNotice("");
    const credentials = {
      email: String(f.get("email")),
      password: String(f.get("password")),
    };
    try {
      const r = signup
        ? await supabase.auth.signUp({
            ...credentials,
            options: {
              emailRedirectTo: location.origin,
              data: {
                vq_terms_version: "2026-10-14",
                vq_terms_accepted_at: new Date().toISOString(),
                vq_age_21_self_attested: true,
              },
            },
          })
        : await supabase.auth.signInWithPassword(credentials);
      if (r.error) throw r.error;
      if (signup && signupAlreadyRegistered(r.data.user)) {
        setPendingEmail("");
        setSignup(false);
        setNotice(
          "This email already has an account. Sign in, or use Forgot password if you don’t remember it.",
        );
        return;
      }
      if (signup) {
        setPendingEmail(credentials.email);
        setResendWait(RESEND_COOLDOWN_SECONDS);
      } else setPendingEmail("");
      // Confirmation and age verification come before the optional welcome tour.
      const friendsCode = String(f.get("friends_code") || "").trim();
      if (signup && friendsCode) {
        try {
          sessionStorage.setItem("vq-friend-code", friendsCode);
        } catch {}
      }
      setNotice(signup ? CHECK_EMAIL_NOTICE : "Signed in.");
      await refresh();
      if (!signup) {
        const gate = await supabase.rpc("age_verification_status");
        router.replace(
          gate.error || (gate.data.required && !gate.data.verified)
            ? "/account/verify-age"
            : "/",
        );
      }
    } catch (e) {
      const code = authErrorCode(e);
      if (
        code === "email_not_confirmed" ||
        (signup && code === "over_email_send_rate_limit")
      )
        setPendingEmail(credentials.email);
      if (code === "over_email_send_rate_limit")
        setResendWait(retryAfterSeconds(e) ?? RESEND_COOLDOWN_SECONDS);
      setNotice(
        authErrorMessage(
          e,
          signup ? "Registration failed." : "Sign in failed.",
        ),
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  async function resendConfirmation() {
    if (!pendingEmail || resendWait > 0 || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: pendingEmail,
        options: { emailRedirectTo: location.origin },
      });
      if (error) throw error;
      setResendWait(RESEND_COOLDOWN_SECONDS);
      setNotice(
        "Confirmation email sent again. Use this newest email — the link in any earlier one no longer works. Check spam or junk.",
      );
    } catch (e) {
      if (authErrorCode(e) === "over_email_send_rate_limit")
        setResendWait(retryAfterSeconds(e) ?? RESEND_COOLDOWN_SECONDS);
      setNotice(
        authErrorMessage(
          e,
          "Couldn’t resend the email. Please wait a minute and try again.",
        ),
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  async function recover(form: HTMLFormElement) {
    const email = String(new FormData(form).get("email") || "").trim();
    if (
      !email ||
      !form
        .querySelector<HTMLInputElement>('input[name="email"]')
        ?.checkValidity()
    ) {
      setNotice("Enter your account email first.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${location.origin}/account/recovery`,
      });
      if (error) throw error;
      setNotice(
        "If an account exists for this email, a reset link will arrive. Check spam and use the newest link. Allow a few minutes before requesting another.",
      );
    } catch {
      setNotice(
        "Couldn’t send a reset link. Please wait a few minutes and retry.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function checkout(plan: "full" | "monthly", amount: number) {
    setBusy(true);
    setNotice("");
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) throw new Error("Sign in first.");
      const r = await fetch("/api/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.session.access_token}`,
        },
        body: JSON.stringify({ plan, amount }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error || "Checkout unavailable.");
      location.assign(body.url);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Checkout failed.");
    } finally {
      setBusy(false);
    }
  }
  async function prepareMfa() {
    setBusy(true);
    try {
      const r = await supabase.auth.mfa.listFactors();
      if (r.error) throw r.error;
      const existing = r.data.totp.find((f) => f.status === "verified");
      if (existing) {
        setFactor(existing.id);
        setQr("");
        setSetupKey("");
      } else {
        if (factor && setupKey) return;
        // Unverified enrollments cannot be recovered after leaving this page.
        // Remove only incomplete setup attempts; never remove a verified factor.
        for (const pending of r.data.all.filter(
          (f) => f.factor_type === "totp" && f.status === "unverified",
        )) {
          const removed = await supabase.auth.mfa.unenroll({
            factorId: pending.id,
          });
          if (removed.error) throw removed.error;
        }
        const enrolled = await supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: `Vegas Quant admin ${Date.now()}`,
        });
        if (enrolled.error) throw enrolled.error;
        setFactor(enrolled.data.id);
        setQr(enrolled.data.totp.qr_code);
        setSetupKey(enrolled.data.totp.secret);
      }
      setNotice("Use your authenticator app to provide the six-digit code.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "MFA setup failed");
    } finally {
      setBusy(false);
    }
  }
  async function verifyMfa(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const code = String(new FormData(e.currentTarget).get("code"));
      const r = await supabase.auth.mfa.challengeAndVerify({
        factorId: factor,
        code,
      });
      if (r.error) throw r.error;
      setQr("");
      setFactor("");
      setSetupKey("");
      const current = await refresh();
      if (current.admin) router.replace("/");
      else setNotice("Verification completed. Refresh to check your access.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Verification failed");
    } finally {
      setBusy(false);
    }
  }
  const supportLink = (
    <p className="muted">
      For account access, billing or refund questions,{" "}
      <Link className="text-link" href="/support">contact support</Link>.
    </p>
  );
  if (session && !age)
    return (
      <Shell active="account">
        <div className="page-heading">
          <span className="eyebrow">ACCOUNT SECURITY</span>
          <h1>
            {ageError
              ? "We couldn’t check your account"
              : "Checking your account…"}
          </h1>
        </div>
        <Panel title="Account controls">
          {ageError && (
            <p data-age-check="error">
              Your age-verification status didn’t load. Nothing has changed on
              your account. Try again in a moment.
            </p>
          )}
          <p>{session.user.email}</p>
          {ageError && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setAgeError(false);
                void refresh();
              }}
            >
              Try again
            </button>
          )}{" "}
          <button
            type="button"
            className="secondary"
            onClick={() => void supabase.auth.signOut()}
          >
            Sign out
          </button>
        </Panel>
        {/* Renewals and deletion are checked server-side and never wait on the age read. */}
        {ageError && supportLink}
        {ageError && <BillingAccount token={session.access_token} />}
        {ageError && <AccountDeletion uid={session.user.id} />}
      </Shell>
    );
  if (session && age && age.required && !age.verified)
    return (
      <Shell active="account">
        <div className="page-heading">
          <span className="eyebrow">ACCOUNT SECURITY</span>
          <h1>Verify your age to continue</h1>
        </div>
        <AgeVerificationPanel
          key={`age-${session.user.id}`}
          uid={session.user.id}
        />
        <Panel title="Account controls">
          <p>{session.user.email}</p>
          <button
            type="button"
            className="secondary"
            onClick={() => void supabase.auth.signOut()}
          >
            Sign out
          </button>
        </Panel>
        {supportLink}
        <BillingAccount token={session.access_token} />
        <AccountDeletion uid={session.user.id} />
      </Shell>
    );
  return (
    <Shell active="account">
      <div className="heading">
        <div>
          <div className="eyebrow">VEGAS QUANT ACCOUNT</div>
          <h1>{session ? "Your account." : "Join the desk."}</h1>
          <p>
            {session
              ? "Private to you: membership, billing, alerts and the public profile members see."
              : "Create your profile. Explore the research. Follow at your pace."}
          </p>
          <button
            type="button"
            className="vq-welcome-about"
            onClick={() => window.dispatchEvent(new Event("vq:welcome"))}
          >
            What is Vegas Quant?
          </button>
        </div>
      </div>
      {session && (
        <nav className="account-wayfinding" aria-label="Account sections">
          <Link href="#community-settings">
            Public profile<small>What members see</small>
          </Link>
          <Link href="#access-settings">
            Access<small>Trial & membership</small>
          </Link>
          <Link href="#notification-settings">
            Alerts<small>Update preferences</small>
          </Link>
          {/* Lays left the bottom tabs (Mike, Dec 28); saved and tailed slips stay one tap away here. */}
          <Link href="/parlays">
            Your lays<small>Saved, built &amp; tailed</small>
          </Link>
        </nav>
      )}
      {notice && (
        <p className="member-notice" role="status">
          {notice}
        </p>
      )}
      {supportLink}
      {access.admin && <AdminMembers />}
      {session ? (
        <Panel
          id="access-settings"
          title="Your account"
          className="access-settings"
        >
          <div className="notebook">
            <p>{session.user.email}</p>
            {accessError ? (
              <p role="alert">
                We couldn&rsquo;t check your membership right now. Your access
                hasn&rsquo;t changed.{" "}
                <button className="text-link" onClick={() => void refresh()}>
                  Retry
                </button>
              </p>
            ) : (
              <p>
                {access.admin_account
                  ? access.admin
                    ? "Administrator · Full access"
                    : "Administrator · Complete verification to open your board. No paid pass needed."
                  : access.allowed
                    ? access.complimentary_premium
                      ? "Complimentary Premium active · Existing member"
                      : access.trial_active
                        ? "Premium research active · 14-day signup trial included"
                        : "Premium research active"
                    : "Free Community · Published picks and personal tracking included"}
                {access.expires_at
                  ? ` · Expires ${new Date(access.expires_at).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} ET`
                  : ""}
              </p>
            )}
            {access.admin && (
              <nav className="account-tools">
                <Link href="/admin">Publishing desk →</Link>
                <Link href="/admin/accounts">Accounts & tail activity →</Link>
                <Link href="/admin/intelligence">
                  Private Data Intelligence →
                </Link>
              </nav>
            )}
            <Link className="primary" href="/">
              Open the sports desk →
            </Link>{" "}
            <button
              className="research-more"
              onClick={() => void supabase.auth.signOut()}
            >
              Sign out
            </button>
          </div>
        </Panel>
      ) : (
        <Panel title={signup ? "Create your free account" : "Sign in"}>
          {signup && (
            <p className="desk-fine">
              No card required. Your 14-day Premium trial starts when you
              register. Confirm your email, then complete age verification if
              prompted. The trial never converts to a paid plan automatically.
            </p>
          )}
          <form className="member-form" onSubmit={auth}>
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
              {signup && (
                <small>
                  We’ll email you a confirmation link. It can land in spam or
                  junk, so check there if you don’t see it within a few minutes.
                </small>
              )}
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                minLength={8}
                autoComplete={signup ? "new-password" : "current-password"}
                required
              />
            </label>
            {signup && (
              <label>
                Friends promo code (optional)
                <input
                  name="friends_code"
                  maxLength={100}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                <small>
                  Confirm your email, then activate your code after signing in.
                  A place is used only after successful redemption.
                </small>
              </label>
            )}
            {signup ? (
              <label className="vq-legal-consent">
                <input type="checkbox" name="legal_consent" required />
                <span>
                  I am 21 or older and agree to the{" "}
                  <Link href="/terms" target="_blank">
                    Terms of Use
                  </Link>
                  . I have read the{" "}
                  <Link href="/privacy" target="_blank">
                    Privacy Notice
                  </Link>{" "}
                  and understand that selections can lose. This is a
                  self-declaration. Independent ID-and-selfie age verification
                  is being introduced for new and existing accounts; this
                  checkbox does not complete it.
                </span>
              </label>
            ) : null}
            <button className="primary" disabled={busy}>
              {signup ? "Register" : "Sign in"}
            </button>
            <button
              type="button"
              className="research-more"
              onClick={() => setSignup(!signup)}
            >
              {signup
                ? "Already registered? Sign in"
                : "New here? Create an account"}
            </button>
            {pendingEmail && (
              <button
                type="button"
                className="research-more"
                disabled={busy || resendWait > 0}
                onClick={() => void resendConfirmation()}
              >
                {resendWait > 0
                  ? `Resend confirmation email (${resendWait}s)`
                  : "Resend confirmation email"}
              </button>
            )}
            {!signup && (
              <button
                type="button"
                className="text-link"
                disabled={busy}
                onClick={(e) => {
                  const form = e.currentTarget.closest("form");
                  if (form) void recover(form);
                }}
              >
                Forgot password?
              </button>
            )}
          </form>
        </Panel>
      )}
      {session && (
        <AgeVerificationPanel
          key={`age-${session.user.id}`}
          uid={session.user.id}
        />
      )}
      {session && (
        <Panel title="Settings · Community profile">
          <CommunitySettings
            key={`profile-${session.user.id}`}
            uid={session.user.id}
          />
        </Panel>
      )}
      {session && (
        <Panel
          id="notification-settings"
          title="App notifications"
          className="notification-settings"
        >
          <PickAlerts />
          <FollowTopics />
          <Link className="text-link" href="/saved">
            Your saved legs →
          </Link>
          <button
            className="text-link"
            onClick={() => window.dispatchEvent(new Event("vq:phone-settings"))}
          >
            Mobile number &amp; future text alerts →
          </button>
        </Panel>
      )}
      {session && !access.allowed && !access.admin_account && <FriendPass />}
      {access.admin_account && !access.admin && (
        <Panel title="Admin security · Two-step verification">
          <div className="notebook">
            <p>
              Your admin account is recognized. Two-step verification protects
              your research and publishing tools. Complete it below to open the
              board.
            </p>
            {!factor && (
              <button className="primary" disabled={busy} onClick={prepareMfa}>
                Continue with authenticator
              </button>
            )}
            {setupKey && (
              <div className="mfa-setup">
                <h3>Setting up on this phone?</h3>
                <p>
                  Copy the setup key. In your authenticator app, add an account
                  using a setup key (manual entry), choose Time-based, and name
                  it Vegas Quant. Return here and enter its six-digit code.
                </p>
                <label>
                  Setup key
                  <input
                    aria-label="Authenticator setup key"
                    readOnly
                    value={setupKey}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
                <button
                  type="button"
                  className="primary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(setupKey);
                      setNotice(
                        "Setup key copied. Add it in your authenticator app, then return here.",
                      );
                    } catch {
                      setNotice(
                        "Press and hold the setup key to copy it manually.",
                      );
                    }
                  }}
                >
                  Copy setup key
                </button>
                <p className="muted">
                  Keep this key private. It is shown only during setup.
                </p>
              </div>
            )}
            {qr && (
              <details className="mfa-alternative">
                <summary>Using another device? Show QR code</summary>
                <img
                  className="mfa-qr"
                  src={qr}
                  alt="Scan with your authenticator app"
                />
              </details>
            )}
            {factor && (
              <form className="member-form" onSubmit={verifyMfa}>
                <label>
                  Authenticator code
                  <input
                    name="code"
                    aria-label="Authenticator code"
                    maxLength={6}
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    autoComplete="one-time-code"
                    required
                  />
                </label>
                <button className="primary" disabled={busy}>
                  Verify & open board
                </button>
              </form>
            )}
          </div>
        </Panel>
      )}
      {access.admin && (
        <p>
          <Link className="text-link" href="/admin">
            Open private publishing desk →
          </Link>
          {" · "}
          <Link className="text-link" href="/admin/accounts">
            Accounts & friends passes →
          </Link>
        </p>
      )}
      {session && <BillingAccount token={session.access_token} />}
      {session && (
        <AccountDeletion
          key={`delete-${session.user.id}`}
          uid={session.user.id}
        />
      )}
      {session && access.allowed ? (
        <Panel
          title={
            access.complimentary_premium
              ? "Your complimentary Premium access"
              : "Your Premium research access"
          }
        >
          <div className="notebook">
            <p>
              {access.complimentary_premium
                ? "You’re an existing Vegas Quant member. Your account has complimentary Premium access with no trial expiration or paid pass required."
                : "Premium research is active on your account."}
            </p>
            <p>
              Full matchup analysis, injury and weather research, target boards,
              market history and research exports are included. Official
              history, performance and tailed-pick records are currently
              restricted to administrators. Administrator tools remain
              restricted to administrators.
            </p>
          </div>
        </Panel>
      ) : (
        <Panel title="Free to follow. Premium to go deeper.">
          <div className="notebook">
            <h3>14 days of Premium, on us</h3>
            <p>
              Every new account gets a free Premium trial for 14 days from
              signup. No card required and no automatic charge. After the trial,
              keep using Free Community or choose a paid Premium plan.
            </p>
            <h3>Free Community</h3>
            <p>
              Published picks and research cards, decision alerts, Community
              profiles and share cards. Official history, performance and
              tailed-pick records are currently restricted to administrators.
            </p>
            <h3>Premium research</h3>
            <p>
              Full every-game matchup analysis, potential target boards, injury
              and weather research, market history, timestamped analysis
              versions and research exports.
            </p>
            <p>
              No daily pick is promised. If no qualifying edge exists, the
              decision is WAIT/PASS. Admin intelligence and other members’
              financial details remain private.
            </p>
          </div>
        </Panel>
      )}
      {!access.allowed && !access.admin_account && (
        <section
          aria-label="Current Premium prices"
          aria-busy={!offers && !offerError}
        >
          {!offers && !offerError && (
            <p role="status">Checking current prices…</p>
          )}
          {offerError && (
            <p role="status">
              Current prices couldn’t be loaded. You can still create a free
              account.{" "}
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  setOfferError(false);
                  setOfferAttempt((attempt) => attempt + 1);
                }}
              >
                Retry prices
              </button>
            </p>
          )}
          {offers?.enabled && (
            <div className="pass-grid">
              {offers.quotes.map((q) => (
                <div key={q.plan}>
                  <strong>{formatPlanPrice(q.amount)}</strong>
                  <h2>
                    {q.plan === "full"
                      ? "2026 Premium Season Pass"
                      : "Monthly Premium Research"}
                  </h2>
                  <p>
                    {q.recurring
                      ? "Per month · renews automatically until canceled."
                      : "One payment · includes playoffs and the Super Bowl."}
                  </p>
                  <p>
                    {q.expires_at
                      ? `Access through ${new Date(q.expires_at).toLocaleDateString("en-US", { timeZone: "America/New_York" })}.`
                      : "Cancel in Account. Access continues through your paid billing period."}
                  </p>
                  <button
                    className="primary"
                    disabled={!session || busy || accessError}
                    onClick={() => checkout(q.plan, q.amount)}
                  >
                    {!session
                      ? "Sign in to continue"
                      : accessError
                        ? "Check your access before checkout"
                        : offers.mode === "test"
                          ? "Try test checkout"
                          : "Continue to secure checkout"}
                  </button>
                </div>
              ))}
            </div>
          )}
          {offers && (
            <p className="muted">
              {!offers.enabled
                ? "Paid checkout is currently unavailable. Free registration is open."
                : offers.mode === "test"
                  ? "Test mode only. No real payments. Test purchases do not grant production access."
                  : "Payments are processed securely by Stripe."}
            </p>
          )}
        </section>
      )}
      {!access.allowed && !access.admin_account && (
        <Panel title="How season access works">
          <div className="notebook">
            <p>
              Monthly access renews until canceled. If a season pass is offered,
              it is a one-time payment with an end date shown above. Both
              include the same Premium research. Community, published picks and
              basic tracking are free. Existing passes keep their original
              expiration dates. No number of picks or result is guaranteed;
              passing is a valid decision.
            </p>
            <p>
              Access is personal and includes account-specific watermarks.
              Unauthorized sharing may result in account removal after review.
              We cannot detect or prevent screenshots.
            </p>
            <p>
              You are buying sports analysis and tracking, not a wager or entry
              into a prize pool. No outcome is guaranteed. Cancellation stops
              future monthly renewals; it is separate from a refund request.
            </p>
          </div>
        </Panel>
      )}
    </Shell>
  );
}
