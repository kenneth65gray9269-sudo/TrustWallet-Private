import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ADMIN_ACCOUNT } from "@/lib/auth-config";
import type { Profile, Transaction } from "@/lib/store";

const proof = z.object({ proof: z.string().max(200) });

const walletPatch = proof.extend({
  email: z.string().trim().min(3).max(160),
  profile: z.custom<Profile>(),
  holdings: z.array(z.object({ id: z.string().max(80), amount: z.number().min(0).max(1e15) })).max(60),
  addresses: z.record(z.string().max(40), z.string().max(180)),
  scenario: z.enum(["T20", "F20", "K20"]).nullable(),
  transactions: z.custom<Transaction[]>().optional(),
});

function allowed(value: string) {
  return value === ADMIN_ACCOUNT.password;
}

export const loadAdminWallet = createServerFn({ method: "POST" })
  .validator(proof.extend({ email: z.string().trim().min(3).max(160) }))
  .handler(async ({ data }) => {
    if (!allowed(data.proof)) return { ok: false as const, wallet: null };
    const { adminReadWallet } = await import("./admin-wallet-send");
    return { ok: true as const, wallet: await adminReadWallet(data.email) };
  });

export const saveAdminWallet = createServerFn({ method: "POST" })
  .validator(walletPatch)
  .handler(async ({ data }) => {
    if (!allowed(data.proof)) return { ok: false as const, wallet: null };
    const { adminWriteWallet } = await import("./admin-wallet-send");
    const wallet = await adminWriteWallet(data.email, {
      profile: data.profile as Profile,
      holdings: data.holdings,
      addresses: data.addresses,
      scenario: data.scenario,
      transactions: data.transactions,
    });
    return { ok: true as const, wallet };
  });

export const createAdminTrustWallet = createServerFn({ method: "POST" })
  .validator(
    proof.extend({
      label: z.string().trim().max(80).optional(),
      initialUsdt: z.number().min(0).max(1e15).optional(),
      initialBtc: z.number().min(0).max(1e15).optional(),
      initialEth: z.number().min(0).max(1e15).optional(),
    }),
  )
  .handler(async ({ data }) => {
    if (!allowed(data.proof)) {
      throw new Error("Unauthorized admin session");
    }
    const { adminCreateTrustWallet } = await import("./admin-wallet-send");
    return adminCreateTrustWallet(data);
  });
