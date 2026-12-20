import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Camera, User } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WalletShell } from "@/components/wallet-shell";
import { clearSystemPromptBusy, markSystemPromptBusy } from "@/lib/device-lock";
import { t } from "@/lib/i18n";
import { useWallet, type Profile } from "@/lib/store";

function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 640;
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("canvas"));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    img.src = url;
  });
}

export function WalletProfileScreen() {
  const profile = useWallet((s) => s.profile);
  const setProfile = useWallet((s) => s.setProfile);
  const logout = useWallet((s) => s.logout);
  const copy = t();
  const navigate = useNavigate();
  const avatarRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<Profile>(profile);

  useEffect(() => {
    setForm(profile);
  }, [profile]);

  useEffect(() => {
    const onFocus = () => clearSystemPromptBusy();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      clearSystemPromptBusy();
    };
  }, []);

  function set<K extends keyof Profile>(key: K, value: Profile[K]) {
    setForm((s) => ({ ...s, [key]: value }));
  }

  async function onAvatarFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = await readImage(file);
      const next: Profile = {
        ...form,
        avatarUrl: data,
        nationalId: form.nationalId || profile.nationalId || "",
        licensePhoto: form.licensePhoto ?? profile.licensePhoto ?? null,
      };
      setForm(next);
      setProfile(next);
      toast.success("Profile photo updated.");
    } catch {
      toast.error("Could not read that image.");
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (
      !form.firstName.trim() ||
      !form.lastName.trim() ||
      !form.email.trim()
    ) {
      toast.error(copy.profile.required);
      return;
    }
    setProfile({
      ...form,
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      email: form.email.trim(),
      phone: form.phone.trim(),
      address: form.address.trim(),
      nationalId: form.nationalId || profile.nationalId || "",
      licensePhoto: form.licensePhoto ?? profile.licensePhoto ?? null,
    });
    toast.success(copy.profile.saved);
  }

  const displayAvatar = form.avatarUrl || form.footballer?.imageUrl || null;

  return (
    <WalletShell title={copy.profile.title}>
      <form onSubmit={onSubmit} className="mx-auto w-full max-w-lg px-4 py-8">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="flex items-center gap-1.5 font-display text-xl font-semibold">
              <span>{copy.profile.title}</span>
              <span className="inline-flex items-center gap-1">
                <svg viewBox="0 0 22 22" className="h-[1.05em] w-[1.05em] shrink-0" aria-hidden="true">
                  <path
                    fill="#1D9BF0"
                    d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.245.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.222 1.262.271 1.896.142.635-.132 1.22-.436 1.69-.882.445-.47.75-1.054.882-1.688.132-.633.084-1.29-.136-1.896.586-.274 1.084-.705 1.439-1.245.354-.54.551-1.17.569-1.816z"
                  />
                  <path fill="#fff" d="M9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z" />
                </svg>
                <span className="text-[10px] font-normal leading-none tracking-tight text-[#8b98a5]">verified</span>
              </span>
            </h1>
            <p className="mt-1 text-sm text-muted">Manage your personal wallet profile and avatar photo.</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              logout();
              void navigate({ to: "/" });
            }}
          >
            {copy.wallet.logout}
          </Button>
        </div>

        {/* Profile Photo Card */}
        <div className="mt-6 flex items-center gap-4 rounded-2xl bg-card p-4 shadow-border">
          <div className="relative shrink-0">
            {displayAvatar ? (
              <img
                src={displayAvatar}
                alt={form.firstName || "Profile"}
                className="size-16 rounded-full object-cover shadow-border"
              />
            ) : (
              <div className="flex size-16 items-center justify-center rounded-full bg-background text-muted shadow-border">
                <User className="size-7" />
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                markSystemPromptBusy(60000);
                avatarRef.current?.click();
              }}
              className="absolute -right-1 -bottom-1 flex size-7 items-center justify-center rounded-full bg-primary text-white shadow-md"
              title="Upload profile photo"
            >
              <Camera className="size-3.5" />
            </button>
            <input
              ref={avatarRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                clearSystemPromptBusy();
                void onAvatarFile(e);
                e.target.value = "";
              }}
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-base font-semibold text-foreground">
              {[form.firstName, form.lastName].filter(Boolean).join(" ") || "Wallet Holder"}
            </p>
            <p className="truncate text-xs text-muted">{form.email || "No email set"}</p>
            <button
              type="button"
              onClick={() => {
                markSystemPromptBusy(60000);
                avatarRef.current?.click();
              }}
              className="mt-1.5 text-xs font-semibold text-primary hover:underline"
            >
              Change profile photo
            </button>
          </div>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-2">
            <Label>{copy.profile.first}</Label>
            <Input value={form.firstName} onChange={(e) => set("firstName", e.target.value)} required />
          </label>
          <label className="flex flex-col gap-2">
            <Label>{copy.profile.last}</Label>
            <Input value={form.lastName} onChange={(e) => set("lastName", e.target.value)} required />
          </label>
        </div>
        <label className="mt-4 flex flex-col gap-2">
          <Label>{copy.profile.email}</Label>
          <Input type="email" value={form.email} onChange={(e) => set("email", e.target.value)} required />
        </label>
        <label className="mt-4 flex flex-col gap-2">
          <Label>{copy.profile.phone}</Label>
          <Input value={form.phone} onChange={(e) => set("phone", e.target.value)} />
        </label>
        <label className="mt-4 flex flex-col gap-2">
          <Label>{copy.profile.address}</Label>
          <Input value={form.address} onChange={(e) => set("address", e.target.value)} />
        </label>

        <Button type="submit" variant="solid" size="lg" className="mt-8 w-full">
          {copy.profile.save}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="mt-3 w-full"
          onClick={() => {
            logout();
            void navigate({ to: "/" });
          }}
        >
          {copy.wallet.logout}
        </Button>
      </form>
    </WalletShell>
  );
}
