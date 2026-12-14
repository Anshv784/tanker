/** Client for the Tanker program. Works in Node, Workers and the browser. */
import { PublicKey, SystemProgram, SYSVAR_INSTRUCTIONS_PUBKEY, TransactionInstruction, type AccountMeta } from "@solana/web3.js";
import { Buffer } from "buffer";

export const PROGRAM_ID = new PublicKey("GappfBsE2Bto52JXQHX7p3i775frbPSNh8Dxm28RWEFY");
export const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
/** Rates are lamports per base unit of the token, times this. */
export const RATE_ONE = 1_000_000_000;

const w = (k: PublicKey): AccountMeta => ({ pubkey: k, isSigner: false, isWritable: true });
const r = (k: PublicKey): AccountMeta => ({ pubkey: k, isSigner: false, isWritable: false });
const s = (k: PublicKey, isWritable = false): AccountMeta => ({ pubkey: k, isSigner: true, isWritable });
const pda = (seeds: (string | PublicKey)[], program: PublicKey) =>
  PublicKey.findProgramAddressSync(seeds.map((x) => (typeof x === "string" ? Buffer.from(x) : x.toBuffer())), program)[0];
export const u64 = (n: number | bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(typeof n === "bigint" ? n : BigInt(Math.trunc(n)));
  return b;
};
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const ix = (disc: number[], keys: AccountMeta[], ...args: Uint8Array[]) =>
  new TransactionInstruction({ programId: PROGRAM_ID, keys, data: Buffer.concat([Buffer.from(disc), ...args]) });

export const tankAddress = (paymaster: PublicKey) => pda(["tank", paymaster], PROGRAM_ID);
export const ruleAddress = (tank: PublicKey, mint: PublicKey) => pda(["rule", tank, mint], PROGRAM_ID);
export const ata = (owner: PublicKey, mint: PublicKey, program = TOKEN_PROGRAM) =>
  PublicKey.findProgramAddressSync([owner.toBuffer(), program.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];

export interface Limits {
  agent: PublicKey;
  /** Lamports. The agent may act only while the paymaster holds less than this. */
  floor: number;
  target: number;
  cooldownS: number;
  dayCap: number;
  paused: boolean;
}
const limits = (l: Limits) => Buffer.concat([l.agent.toBuffer(), u64(l.floor), u64(l.target), u32(l.cooldownS), u64(l.dayCap), Buffer.from([l.paused ? 1 : 0])]);

export const createTankIx = (paymaster: PublicKey, operator: PublicKey, l: Limits) =>
  ix([58, 234, 232, 65, 170, 119, 145, 98], [w(tankAddress(paymaster)), s(paymaster), s(operator, true), r(SystemProgram.programId)], limits(l));
export const setLimitsIx = (paymaster: PublicKey, operator: PublicKey, l: Limits) =>
  ix([207, 50, 250, 67, 211, 33, 70, 91], [w(tankAddress(paymaster)), s(operator)], limits(l));
export function setRuleIx(paymaster: PublicKey, operator: PublicKey, mint: PublicKey, maxPerRun: number | bigint, minRate: number | bigint) {
  const tank = tankAddress(paymaster);
  return ix([237, 148, 178, 172, 127, 70, 114, 103], [r(tank), w(ruleAddress(tank, mint)), r(mint), s(operator, true), r(SystemProgram.programId)], u64(maxPerRun), u64(minRate));
}
export function removeRuleIx(paymaster: PublicKey, operator: PublicKey, mint: PublicKey) {
  const tank = tankAddress(paymaster);
  return ix([208, 2, 212, 252, 142, 122, 159, 232], [r(tank), w(ruleAddress(tank, mint)), s(operator, true)]);
}
export const closeTankIx = (paymaster: PublicKey, operator: PublicKey) => ix([209, 139, 80, 32, 2, 7, 121, 196], [w(tankAddress(paymaster)), s(operator, true)]);

export interface Refuel {
  paymaster: PublicKey;
  agent: PublicKey;
  mint: PublicKey;
  /** Where the swap will take the tokens from. */
  destination: PublicKey;
  amount: bigint;
  minOut: number;
  tokenProgram?: PublicKey;
}
export function beginRefuelIx(a: Refuel) {
  const tank = tankAddress(a.paymaster);
  const tp = a.tokenProgram ?? TOKEN_PROGRAM;
  return ix(
    [217, 226, 101, 242, 112, 22, 74, 106],
    [w(tank), w(ruleAddress(tank, a.mint)), r(a.paymaster), s(a.agent), r(a.mint), w(ata(a.paymaster, a.mint, tp)), w(a.destination), r(tp), r(SYSVAR_INSTRUCTIONS_PUBKEY)],
    u64(a.amount),
    u64(a.minOut),
  );
}
export const endRefuelIx = (paymaster: PublicKey) => ix([189, 228, 21, 29, 30, 4, 47, 251], [w(tankAddress(paymaster)), r(paymaster)]);

// ---------------------------------------------------------------- SPL Token, the few we need
const tok = (keys: AccountMeta[], ...data: (number | Uint8Array)[]) =>
  new TransactionInstruction({ programId: TOKEN_PROGRAM, keys, data: Buffer.concat(data.map((d) => (typeof d === "number" ? Buffer.from([d]) : d))) });
/** Lets the tank's address move this token, and nothing else. */
export const approveIx = (owner: PublicKey, mint: PublicKey, delegate: PublicKey, amount: bigint = 2n ** 64n - 1n) =>
  tok([w(ata(owner, mint)), r(delegate), s(owner)], 4, u64(amount));
export const revokeIx = (owner: PublicKey, mint: PublicKey) => tok([w(ata(owner, mint)), s(owner)], 5);
export const burnIx = (mint: PublicKey, owner: PublicKey, amount: bigint) => tok([w(ata(owner, mint)), w(mint), s(owner)], 8, u64(amount));
/** Hands the account's rent to `to`. The account must be empty. */
export const closeAccountIx = (mint: PublicKey, owner: PublicKey, to: PublicKey) => tok([w(ata(owner, mint)), w(to), s(owner)], 9);
export const mintToIx = (mint: PublicKey, owner: PublicKey, authority: PublicKey, amount: bigint) => tok([w(mint), w(ata(owner, mint)), s(authority)], 7, u64(amount));
export const initMintIx = (mint: PublicKey, decimals: number, authority: PublicKey) => tok([w(mint)], 20, Buffer.from([decimals]), authority.toBuffer(), Buffer.from([0]));
export const createAtaIx = (payer: PublicKey, owner: PublicKey, mint: PublicKey) =>
  new TransactionInstruction({ programId: ATA_PROGRAM, keys: [s(payer, true), w(ata(owner, mint)), r(owner), r(mint), r(SystemProgram.programId), r(TOKEN_PROGRAM)], data: Buffer.from([1]) });

// ---------------------------------------------------------------- reading
export interface Tank extends Omit<Limits, "agent"> {
  agent: string;
  operator: string;
  paymaster: string;
  lastRefuel: number;
  windowStart: number;
  windowLamports: number;
  refuels: number;
  totalLamports: number;
}
export interface Rule {
  mint: string;
  maxPerRun: bigint;
  minRate: number;
  sold: bigint;
}
const TANK = Buffer.from([12, 71, 143, 138, 17, 162, 90, 12]);
const RULE = Buffer.from([82, 10, 53, 40, 250, 61, 143, 130]);

export function decodeTank(bytes: Uint8Array): Tank {
  const b = Buffer.from(bytes);
  if (!b.subarray(0, 8).equals(TANK)) throw new Error("Not a tank account");
  let o = 10; // discriminator, version, bump
  const key = () => new PublicKey(b.subarray(o, (o += 32))).toBase58();
  const n = () => Number(b.readBigUInt64LE((o += 8) - 8));
  const paused = b[o++] === 1;
  const [operator, paymaster, agent] = [key(), key(), key()];
  const [floor, target] = [n(), n()];
  const cooldownS = b.readUInt32LE((o += 4) - 4);
  return { paused, operator, paymaster, agent, floor, target, cooldownS, dayCap: n(), lastRefuel: n(), windowStart: n(), windowLamports: n(), refuels: n(), totalLamports: n() };
}
export function decodeRule(bytes: Uint8Array): Rule {
  const b = Buffer.from(bytes);
  if (!b.subarray(0, 8).equals(RULE)) throw new Error("Not a rule account");
  return { mint: new PublicKey(b.subarray(41, 73)).toBase58(), maxPerRun: b.readBigUInt64LE(73), minRate: Number(b.readBigUInt64LE(81)), sold: b.readBigUInt64LE(89) };
}

export const ERRORS: Record<number, string> = {
  6000: "Only the operator can change this.",
  6001: "Only the chosen agent can refuel.",
  6002: "The target must be above the floor, and every limit above zero.",
  6003: "Refuelling is paused.",
  6004: "A refuel is already open in this transaction.",
  6005: "No refuel is open.",
  6006: "The paymaster still has enough SOL.",
  6007: "Too soon after the last refuel.",
  6008: "More than the operator allows in one go.",
  6009: "Worse than the operator's floor rate.",
  6010: "The daily limit has been reached.",
  6011: "The swap did not bring enough SOL.",
  6012: "end_refuel must follow in the same transaction.",
  6013: "begin_refuel cannot be called from another program.",
  6014: "That is not a token account.",
  6015: "That token account is not the paymaster's account for this token.",
  6016: "The paymaster does not hold that many tokens.",
};
export function failure(err: unknown): { at: number; code: number } | null {
  const e = (err as { InstructionError?: [number, { Custom?: number } | string] } | null)?.InstructionError;
  const code = e && typeof e[1] === "object" ? e[1].Custom : undefined;
  return e && code !== undefined ? { at: e[0], code } : null;
}
