import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check, ChevronLeft, Copy, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import {
  clearSessionUnlock,
  enrollFingerprint,
  getPasscode,
  hasFingerprint,
  markSessionUnlocked,
  setPasscode,
  verifyFingerprint,
} from "@/lib/device-lock";
import { BIP39_WORDS, generateMnemonic12, validateMnemonic } from "@/lib/mnemonic";
import { useWallet } from "@/lib/store";
import { requestNotificationPermissionAndSubscribe } from "@/components/alert-scheduler";

type Step = "home" | "create" | "confirm" | "backup" | "verify_backup" | "import";

export function WelcomeScreen() {
  const navigate = useNavigate();
  const connectSeedWallet = useWallet((s) => s.connectSeedWallet);
  const [step, setStep] = useState<Step>("home");
  const [intent, setIntent] = useState<"new" | "import">("new");
  const [first, setFirst] = useState("");
  const [code, setCode] = useState("");
  const [shake, setShake] = useState(false);
  const [phrase, setPhrase] = useState("");
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verifyPicks, setVerifyPicks] = useState<Record<number, string>>({});

  useEffect(() => {
    try {
      clearSessionUnlock();
      const mode = sessionStorage.getItem("trust-welcome-mode");
      if (mode === "new" || mode === "import") {
        sessionStorage.removeItem("trust-welcome-mode");
        setIntent(mode);
        if (mode === "new") {
          setPhrase(generateMnemonic12());
          setStep(getPasscode() ? "backup" : "create");
        } else {
          setImportText("");
          setImportError("");
          setStep(getPasscode() ? "import" : "create");
        }
      }
    } catch {
      /* ignore */
    }
  }, []);

  function startNewWallet() {
    setIntent("new");
    setPhrase(generateMnemonic12());
    setCopied(false);
    setCode("");
    setFirst("");
    setStep(getPasscode() ? "backup" : "create");
  }

  function startImportWallet() {
    setIntent("import");
    setImportText("");
    setImportError("");
    setCode("");
    setFirst("");
    setStep(getPasscode() ? "import" : "create");
  }

  const finishRef = useRef<(next: string) => void>(() => undefined);

  useEffect(() => {
    if ((step !== "create" && step !== "confirm") || code.length !== 6) return;
    const completed = code;
    const timer = window.setTimeout(() => finishRef.current(completed), 120);
    return () => window.clearTimeout(timer);
  }, [code, step]);

  function press(digit: string) {
    setCode((current) => (current.length >= 6 ? current : current + digit));
  }

  function finish(next: string) {
    if (step === "create") {
      setFirst(next);
      setCode("");
      setStep("confirm");
      return;
    }
    if (next !== first) {
      setShake(true);
      setCode("");
      window.setTimeout(() => setShake(false), 400);
      toast.error("Passcodes do not match. Try again.");
      return;
    }
    setPasscode(next);
    setCode("");
    setFirst("");
    if (intent === "new") {
      if (!phrase) setPhrase(generateMnemonic12());
      setStep("backup");
    } else {
      setStep("import");
    }
  }
  finishRef.current = finish;

  async function fingerprint() {
    if (!getPasscode()) {
      toast.error("Please create and confirm a 6-digit passcode first.");
      return;
    }
    try {
      const ok = hasFingerprint() ? await verifyFingerprint() : await enrollFingerprint();
      if (!ok) {
        toast.error("Fingerprint was not accepted.");
        return;
      }
      setCode("");
      setFirst("");
      toast.success("Fingerprint verified.");
      if (intent === "new") {
        if (!phrase) setPhrase(generateMnemonic12());
        setStep("backup");
      } else {
        setStep("import");
      }
    } catch {
      toast.error("This phone has no fingerprint unlock. Use the 6-digit passcode.");
    }
  }

  async function copyPhrase() {
    if (!phrase) return;
    try {
      await navigator.clipboard.writeText(phrase);
      setCopied(true);
      toast.success("Secret phrase copied");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy phrase");
    }
  }

  async function completeWithPhrase(targetPhrase: string) {
    const check = validateMnemonic(targetPhrase);
    if (!check.ok) {
      setImportError(check.error);
      return;
    }
    setBusy(true);
    setImportError("");
    try {
      const res = await connectSeedWallet(check.normalized);
      if (!res.ok) {
        setImportError(res.error);
        toast.error(res.error);
        return;
      }
      markSessionUnlocked();
      const connectedEmail = useWallet.getState().accountEmail;
      void requestNotificationPermissionAndSubscribe(connectedEmail);
      void navigate({ to: "/wallet" });
    } catch {
      setImportError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (step === "home") {
    return (
      <main
        className="flex min-h-dvh flex-col px-6 text-white"
        style={{
          background: "linear-gradient(180deg, #07184f 0%, #0c2478 42%, #0a1c62 100%)",
          paddingTop: "calc(var(--safe-top) + 12px)",
          paddingBottom: "calc(var(--safe-bottom) + 18px)",
        }}
      >
        <img src="/welcome-cube.jpg" alt="" className="mx-auto mt-6 w-full max-w-[22rem] object-contain" />
        <div className="mt-auto">
          <h1 className="max-w-[18rem] text-[2.05rem] leading-[1.12] font-semibold tracking-tight">
            Your one-stop
            <br />
            Web3 wallet
          </h1>
          <button
            type="button"
            className="mt-8 h-14 w-full rounded-full text-[17px] font-semibold"
            style={{ background: "linear-gradient(180deg, #4b7dff 0%, #2f62f6 100%)" }}
            onClick={startNewWallet}
          >
            Create a wallet
          </button>
          <button
            type="button"
            className="mt-3 h-14 w-full rounded-full text-[17px] font-semibold"
            style={{ background: "#1d3f9e" }}
            onClick={startImportWallet}
          >
            I already have a wallet
          </button>
          <p className="mt-4 text-center text-[13px] leading-relaxed text-white/80">
            By tapping any button, you agree and consent to our{" "}
            <a href="/security" className="text-[#8eb0ff]">
              Terms of Service
            </a>{" "}
            and{" "}
            <a href="/security" className="text-[#8eb0ff]">
              Privacy Policy
            </a>
            .
          </p>
        </div>
      </main>
    );
  }

  if (step === "backup") {
    const words = phrase.split(" ").filter(Boolean);
    return (
      <main
        className="flex min-h-dvh flex-col px-5 text-white"
        style={{
          background: "linear-gradient(180deg, #08184f 0%, #0d267c 50%, #0a1d68 100%)",
          paddingTop: "calc(var(--safe-top) + 12px)",
          paddingBottom: "calc(var(--safe-bottom) + 20px)",
        }}
      >
        <div className="flex items-center justify-between">
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-full hover:bg-white/10"
            onClick={() => setStep("home")}
            aria-label="Back"
          >
            <ChevronLeft className="size-6" />
          </button>
          <h1 className="text-base font-semibold">Secret phrase</h1>
          <span className="size-10" />
        </div>

        <p className="mt-4 text-center text-sm leading-relaxed text-white/80">
          Write down or copy these 12 words in order and keep them safe. You need them to recover or restore your wallet on another device.
        </p>

        <ol className="mt-6 grid grid-cols-2 gap-2.5">
          {words.map((word, idx) => (
            <li
              key={`${idx}-${word}`}
              className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 font-mono text-sm"
            >
              <span className="w-5 text-xs text-white/55">{idx + 1}.</span>
              <span className="font-medium text-white">{word}</span>
            </li>
          ))}
        </ol>

        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => void copyPhrase()}
            className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
          >
            {copied ? <Check className="size-3.5 text-emerald-300" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy to clipboard"}
          </button>
        </div>

        <div className="mt-auto pt-6">
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl bg-[#1a337f] px-4 py-3 text-xs leading-relaxed text-[#c6d6ff]">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#8eb0ff]" />
            <span>Never share your Secret Phrase with anyone. No support team will ever ask for it.</span>
          </div>
          {importError ? <p className="mb-3 text-center text-xs text-rose-300">{importError}</p> : null}
          <button
            type="button"
            disabled={busy}
            className="h-14 w-full rounded-full text-[17px] font-semibold disabled:opacity-50"
            style={{ background: "linear-gradient(180deg, #4b7dff 0%, #2f62f6 100%)" }}
            onClick={() => {
              setVerifyPicks({});
              setStep("verify_backup");
            }}
          >
            Verify secret phrase
          </button>
          <button
            type="button"
            disabled={busy}
            className="mt-2.5 h-11 w-full rounded-full text-xs font-semibold text-white/75 hover:text-white disabled:opacity-50"
            onClick={() => void completeWithPhrase(phrase)}
          >
            {busy ? "Creating wallet…" : "Skip verification & enter wallet →"}
          </button>
        </div>
      </main>
    );
  }

  if (step === "verify_backup") {
    const words = phrase.split(" ").filter(Boolean);
    const checkPositions = [2, 6, 10]; // Word #3, #7, #11
    const allCorrect = checkPositions.every((pos) => verifyPicks[pos] === words[pos]);
    return (
      <main
        className="flex min-h-dvh flex-col px-5 text-white"
        style={{
          background: "linear-gradient(180deg, #08184f 0%, #0d267c 50%, #0a1d68 100%)",
          paddingTop: "calc(var(--safe-top) + 12px)",
          paddingBottom: "calc(var(--safe-bottom) + 20px)",
        }}
      >
        <div className="flex items-center justify-between">
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-full hover:bg-white/10"
            onClick={() => setStep("backup")}
            aria-label="Back"
          >
            <ChevronLeft className="size-6" />
          </button>
          <h1 className="text-base font-semibold">Verify secret phrase</h1>
          <span className="size-10" />
        </div>

        <p className="mt-4 text-center text-sm leading-relaxed text-white/80">
          Tap the matching word for each position below to confirm you saved your recovery phrase.
        </p>

        <div className="mt-6 space-y-4">
          {checkPositions.map((pos) => {
            const targetWord = words[pos] ?? "";
            const distractors: string[] = [];
            const seen = new Set<string>([targetWord]);
            for (let i = 0; i < words.length && distractors.length < 2; i += 1) {
              const candidate = words[(pos + i + 1) % words.length];
              if (candidate && !seen.has(candidate)) {
                seen.add(candidate);
                distractors.push(candidate);
              }
            }
            for (let i = 0; i < BIP39_WORDS.length && distractors.length < 2; i += 1) {
              const candidate = BIP39_WORDS[(pos * 17 + i) % BIP39_WORDS.length];
              if (!seen.has(candidate)) {
                seen.add(candidate);
                distractors.push(candidate);
              }
            }
            const options = [targetWord, ...distractors].sort();
            return (
              <div key={pos} className="rounded-2xl border border-white/15 bg-white/10 p-3.5">
                <p className="text-xs font-semibold text-white/80">Select Word #{pos + 1}</p>
                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  {options.map((opt) => {
                    const active = verifyPicks[pos] === opt;
                    return (
                      <button
                        key={`${pos}-${opt}`}
                        type="button"
                        onClick={() => setVerifyPicks((prev) => ({ ...prev, [pos]: opt }))}
                        className={`rounded-xl py-2.5 font-mono text-xs font-semibold transition-all ${
                          active
                            ? "bg-[#4b7dff] text-white shadow-md"
                            : "bg-white/10 text-white/85 hover:bg-white/20"
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-auto pt-6">
          {importError ? <p className="mb-3 text-center text-xs text-rose-300">{importError}</p> : null}
          <button
            type="button"
            disabled={busy || !allCorrect}
            className="h-14 w-full rounded-full text-[17px] font-semibold disabled:opacity-50"
            style={{ background: "linear-gradient(180deg, #4b7dff 0%, #2f62f6 100%)" }}
            onClick={() => void completeWithPhrase(phrase)}
          >
            {busy ? "Creating wallet…" : "Confirm & Continue"}
          </button>
          <button
            type="button"
            disabled={busy}
            className="mt-2.5 h-10 w-full rounded-full text-xs font-semibold text-white/75 hover:text-white"
            onClick={() => void completeWithPhrase(phrase)}
          >
            Skip verification →
          </button>
        </div>
      </main>
    );
  }

  if (step === "import") {
    return (
      <main
        className="flex min-h-dvh flex-col px-5 text-white"
        style={{
          background: "linear-gradient(180deg, #08184f 0%, #0d267c 50%, #0a1d68 100%)",
          paddingTop: "calc(var(--safe-top) + 12px)",
          paddingBottom: "calc(var(--safe-bottom) + 20px)",
        }}
      >
        <div className="flex items-center justify-between">
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-full hover:bg-white/10"
            onClick={() => setStep("home")}
            aria-label="Back"
          >
            <ChevronLeft className="size-6" />
          </button>
          <h1 className="text-base font-semibold">Import wallet</h1>
          <span className="size-10" />
        </div>

        <p className="mt-5 text-sm text-white/80">Secret recovery phrase</p>
        <div className="mt-2 rounded-2xl border border-white/20 bg-white/10 p-3.5">
          <textarea
            rows={4}
            value={importText}
            onChange={(e) => {
              setImportText(e.target.value);
              setImportError("");
            }}
            placeholder="Enter your 12-word or 24-word secret phrase separated by spaces"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="w-full resize-none bg-transparent font-mono text-sm leading-relaxed text-white placeholder:text-white/45 focus:outline-none"
          />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard
                  ?.readText()
                  .then((txt) => {
                    if (txt?.trim()) {
                      setImportText(txt.trim());
                      setImportError("");
                    }
                  })
                  .catch(() => undefined);
              }}
              className="rounded-full bg-[#3d6dff] px-3.5 py-1 text-xs font-semibold text-white"
            >
              Paste
            </button>
          </div>
        </div>
        <p className="mt-2 text-xs text-white/65">
          Typically 12 (sometimes 24) words separated by single spaces.
        </p>

        {importError ? <p className="mt-3 text-sm text-rose-300">{importError}</p> : null}

        <div className="mt-auto pt-6">
          <button
            type="button"
            disabled={busy || !importText.trim()}
            className="h-14 w-full rounded-full text-[17px] font-semibold disabled:opacity-50"
            style={{ background: "linear-gradient(180deg, #4b7dff 0%, #2f62f6 100%)" }}
            onClick={() => void completeWithPhrase(importText)}
          >
            {busy ? "Restoring…" : "Restore wallet"}
          </button>
        </div>
      </main>
    );
  }

  const title = step === "confirm" ? "Confirm passcode" : "Create passcode";
  const hint =
    step === "confirm"
      ? "Re-enter your passcode to confirm."
      : "Enter your passcode. Be sure to remember it so you can unlock your wallet.";

  return (
    <main
      className="flex min-h-dvh flex-col text-white"
      style={{
        background: "linear-gradient(180deg, #08184f 0%, #0d267c 50%, #0a1d68 100%)",
        paddingTop: "calc(var(--safe-top) + 8px)",
        paddingBottom: "calc(var(--safe-bottom) + 16px)",
      }}
    >
      <button type="button" className="ms-2 inline-flex size-11 items-center justify-center" onClick={() => setStep("home")} aria-label="Back">
        <ChevronLeft className="size-7" />
      </button>
      <h1 className="mt-8 text-center text-[1.65rem] font-semibold tracking-tight" style={{ textShadow: "0 0 18px rgb(255 255 255 / 0.35)" }}>
        {title}
      </h1>
      <div className={`mt-8 flex justify-center gap-2.5 px-4 ${shake ? "animate-pulse" : ""}`}>
        {Array.from({ length: 6 }, (_, i) => (
          <span
            key={i}
            className="flex size-12 items-center justify-center rounded-lg border text-xl font-semibold"
            style={{ borderColor: "rgb(170 198 255 / 0.85)" }}
          >
            {code[i] ? "•" : ""}
          </span>
        ))}
      </div>
      <p className="mx-auto mt-7 max-w-[20rem] text-center text-[15px] leading-snug font-medium">{hint}</p>
      <div className="mt-auto grid grid-cols-3 gap-y-2 px-6 pt-8 text-center text-[2rem] font-medium">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
          <button key={digit} type="button" className="h-16" style={{ textShadow: "0 0 12px rgb(255 255 255 / 0.55)" }} onClick={() => press(digit)}>
            {digit}
          </button>
        ))}
        <button type="button" className="flex h-16 items-center justify-center" onClick={() => void fingerprint()} aria-label="Fingerprint">
          <Fingerprint />
        </button>
        <button type="button" className="h-16" style={{ textShadow: "0 0 12px rgb(255 255 255 / 0.55)" }} onClick={() => press("0")}>
          0
        </button>
        <button type="button" className="flex h-16 items-center justify-center" onClick={() => setCode((c) => c.slice(0, -1))} aria-label="Delete">
          <span className="flex h-10 w-14 items-center justify-center rounded-md text-lg" style={{ background: "#3d6dff" }}>
            ⌫
          </span>
        </button>
      </div>
    </main>
  );
}

function Fingerprint() {
  return (
    <svg viewBox="0 0 48 48" className="size-10" fill="none" stroke="#7eb0ff" strokeWidth="2.2">
      <path d="M16 20c0-4.4 3.6-8 8-8s8 3.6 8 8" />
      <path d="M14 24c.4 6 2.2 10 4.6 13" />
      <path d="M24 18v14c0 3.2-1.2 6.2-2.6 8" />
      <path d="M30 20c1 6 .2 11-2 16" />
      <path d="M20 24c.3 5 .2 9-1.2 13" />
      <path d="M18 16c1.6-2.2 4-3.4 6.6-3.4 4.6 0 8.4 3.6 8.4 8.2 0 4.2-.6 7.4-1.8 11" />
    </svg>
  );
}
