import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const access = z.object({
  email: z.string().trim().min(3).max(160),
  token: z.string().min(6).max(200),
});

export const loadPrivateWallet = createServerFn({ method: "POST" })
  .validator(access)
  .handler(async ({ data }) => {
    const { readPrivateWallet } = await import("./user-wallet-send");
    return readPrivateWallet(data.email, data.token);
  });

export const savePrivateWallet = createServerFn({ method: "POST" })
  .validator(access.extend({ wallet: z.unknown() }))
  .handler(async ({ data }) => {
    const { writePrivateWallet } = await import("./user-wallet-send");
    return writePrivateWallet(data.email, data.token, data.wallet);
  });

export const loadPerpsCloud = createServerFn({ method: "POST" })
  .validator(z.object({ email: z.string().trim().max(120) }))
  .handler(async ({ data }) => {
    const { readPerpsState } = await import("./user-wallet-send");
    return readPerpsState(data.email);
  });

const perpPositionSchema = z.object({
  id: z.string(),
  coin: z.string(),
  symbol: z.string(),
  side: z.enum(["long", "short"]),
  leverage: z.number(),
  margin: z.number(),
  entry: z.number(),
  size: z.number(),
  liq: z.number(),
  openedAt: z.number(),
  status: z.enum(["open", "closed"]),
  openFee: z.number().optional(),
  closeFee: z.number().optional(),
  closedAt: z.number().optional(),
  closePrice: z.number().optional(),
  pnl: z.number().optional(),
  reason: z.enum(["closed", "liquidated"]).optional(),
});

export const savePerpsCloud = createServerFn({ method: "POST" })
  .validator(
    z.object({
      email: z.string().trim().max(120),
      balance: z.number().min(0).max(1e15),
      positions: z.array(perpPositionSchema),
    }),
  )
  .handler(async ({ data }) => {
    const { writePerpsState } = await import("./user-wallet-send");
    return writePerpsState(data.email, data.balance, data.positions);
  });
