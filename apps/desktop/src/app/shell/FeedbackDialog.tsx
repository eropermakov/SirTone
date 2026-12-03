import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { exportDiagnostics, type FeedbackSubmission } from "@/shared/ipc/diagnostics";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { notify } from "@/shared/ui/notify";
import { Switch } from "@/shared/ui/Switch";

const DRAFT_KEY = "sirtone.feedback-draft.v1";
const SUPPORT_EMAIL = "sir.kov.mail@gmail.com";
const FIELD =
  "t-body min-h-(--button-height) rounded-(--radius-md) border border-border bg-bg-layer px-3 text-text-primary";
const KINDS = ["bug", "suggestion", "question", "other"] as const;
type Kind = FeedbackSubmission["kind"];
type Draft = Pick<FeedbackSubmission, "kind" | "message" | "email" | "includeDiagnostics">;

const readDraft = (kind: Kind): Draft => {
  try {
    const parsed = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as Draft | null;
    if (parsed && ["bug", "suggestion", "question", "other"].includes(parsed.kind)) return parsed;
  } catch {
    // A stale browser draft must never prevent feedback.
  }
  return { kind, message: "", email: null, includeDiagnostics: false };
};

/** Prepare a draft for the system mail client. Handing off the draft never confirms delivery. */
export function FeedbackDialog({
  kind,
  onClose,
  errorCode: contextErrorCode = null,
}: {
  kind: Kind;
  onClose: () => void;
  /** Stable error code from an in-app toast; never displayed as raw diagnostic detail. */
  errorCode?: string | null;
}) {
  const { t } = useTranslation("shell");
  const [draft, setDraft] = useState<Draft>(() => readDraft(kind));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [preparedMail, setMail] = useState<{
    url: string;
    path: string | null;
    draft: Draft;
  } | null>(null);
  const mail = preparedMail?.draft === draft ? preparedMail : null;

  useEffect(() => {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }, [draft]);

  const saveReport = () => {
    setSaving(true);
    exportDiagnostics()
      .then((report) => {
        if (report) notify(t("diagnostics.saved"));
      })
      .catch(() => notify(t("diagnostics.failed")))
      .finally(() => setSaving(false));
  };

  const openMail = async () => {
    if (saving || !draft.message.trim()) return;
    setError(false);
    setMail(null);
    setSaving(true);
    try {
      const report = draft.includeDiagnostics ? await exportDiagnostics() : null;
      if (draft.includeDiagnostics && !report) throw new Error("Diagnostic report unavailable");
      const subject = `[SIRTONE] [${draft.kind.toUpperCase()}] [Windows] [${__APP_VERSION__}]${report ? ` [${report.reportId}]` : ""}`;
      const body =
        t("feedback.mailBody", {
          message: draft.message.trim(),
          email: draft.email?.trim() || t("feedback.mailNoEmail"),
        }) +
        (report && contextErrorCode
          ? `\r\n\r\n${t("feedback.mailErrorCode", { code: contextErrorCode })}`
          : "");
      const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\r?\n/g, "\r\n"))}`;
      setMail({ url, path: report?.path ?? null, draft });
      window.location.assign(url);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog title={t("feedback.title")} closeLabel={t("feedback.cancel")} onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void openMail();
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="t-caption text-text-secondary">{t("feedback.kind")}</span>
          <select
            className={FIELD}
            value={draft.kind}
            disabled={saving}
            onChange={(event) => setDraft((current) => ({ ...current, kind: event.target.value }))}
          >
            {KINDS.map((option) => (
              <option key={option} value={option}>
                {t(`feedback.kinds.${option}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="t-caption text-text-secondary">{t("feedback.description")}</span>
          <textarea
            required
            maxLength={6000}
            rows={5}
            className={`${FIELD} py-2`}
            value={draft.message}
            disabled={saving}
            placeholder={t(draft.kind === "bug" ? "feedback.bugHint" : "feedback.descriptionHint")}
            onChange={(event) =>
              setDraft((current) => ({ ...current, message: event.target.value }))
            }
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="t-caption text-text-secondary">{t("feedback.email")}</span>
          <input
            type="email"
            autoComplete="email"
            className={FIELD}
            value={draft.email ?? ""}
            disabled={saving}
            placeholder={t("feedback.emailHint")}
            onChange={(event) =>
              setDraft((current) => ({ ...current, email: event.target.value || null }))
            }
          />
        </label>
        <div className="flex items-center justify-between gap-4 rounded-(--radius-md) border border-border p-3">
          <span className="flex min-w-0 flex-col gap-1">
            <span className="t-body-strong text-text-primary">{t("feedback.attachTitle")}</span>
            <span className="t-caption text-text-secondary">{t("feedback.attachHint")}</span>
          </span>
          <Switch
            checked={draft.includeDiagnostics}
            disabled={saving}
            label={t("feedback.attachTitle")}
            onChange={(includeDiagnostics) =>
              setDraft((current) => ({ ...current, includeDiagnostics }))
            }
          />
        </div>
        {error && (
          <p role="alert" className="t-caption text-danger">
            {t("feedback.mailFailed")}
          </p>
        )}
        {mail && (
          <div
            role="status"
            className="flex select-text flex-col gap-1 t-caption text-text-secondary"
          >
            <p>{t("feedback.mailConfirm", { address: SUPPORT_EMAIL })}</p>
            {mail.path && (
              <p className="break-all">{t("feedback.mailAttachFile", { path: mail.path })}</p>
            )}
            <a className="underline" href={mail.url}>
              {t("feedback.mailRetry")}
            </a>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" type="submit" disabled={saving || !draft.message.trim()}>
            {t(saving ? "diagnostics.saving" : "feedback.openMail")}
          </Button>
          <Button variant="secondary" disabled={saving} onClick={saveReport}>
            {t(saving ? "diagnostics.saving" : "feedback.saveReport")}
          </Button>
          <Button variant="ghost" onClick={onClose}>
            {t("feedback.cancel")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
