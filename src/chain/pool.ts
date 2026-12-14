/** The practice exchange on devnet: a constant-product curve whose price the keeper copies from CoinGecko. */
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { ata, TOKEN_PROGRAM, u64 } from "./tanker";

export const POOL_PROGRAM = new PublicKey("BZDKahHkiS96xd4hnSAGNuSaxThqAnHy499VR69gnuuy");
export interface Pool {
  solSide: number;
  tokenSide: number;
  feeBps: number;
}
export const poolAddress = (keeper: PublicKey, mint: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("pool"), keeper.toBuffer(), mint.toBuffer()], POOL_PROGRAM)[0];
const key = (pubkey: PublicKey, isSigner: boolean, isWritable: boolean) => ({ pubkey, isSigner, isWritable });
const ix = (disc: number[], keys: ReturnType<typeof key>[], ...args: Uint8Array[]) =>
  new TransactionInstruction({ programId: POOL_PROGRAM, keys, data: Buffer.concat([Buffer.from(disc), ...args]) });

export const createPoolIx = (keeper: PublicKey, mint: PublicKey, p: Pool) =>
  ix(
    [233, 146, 209, 142, 207, 104, 64, 188],
    [key(poolAddress(keeper, mint), false, true), key(mint, false, false), key(keeper, true, true), key(SystemProgram.programId, false, false)],
    u64(p.solSide), u64(p.tokenSide), Buffer.from([p.feeBps & 255, p.feeBps >> 8]),
  );
export const setPriceIx = (keeper: PublicKey, mint: PublicKey, p: Omit<Pool, "feeBps">) =>
  ix([16, 19, 182, 8, 149, 83, 72, 181], [key(poolAddress(keeper, mint), false, true), key(keeper, true, true)], u64(p.solSide), u64(p.tokenSide));
export function sellIx(keeper: PublicKey, mint: PublicKey, seller: PublicKey, to: PublicKey, amount: bigint, minOut: number) {
  const pool = poolAddress(keeper, mint);
  return ix(
    [51, 230, 133, 164, 1, 127, 131, 173],
    [key(pool, false, true), key(ata(seller, mint), false, true), key(ata(pool, mint), false, true), key(seller, true, false), key(to, false, true), key(TOKEN_PROGRAM, false, false)],
    u64(amount), u64(minOut),
  );
}
export function decodePool(bytes: Uint8Array): Pool {
  const b = Buffer.from(bytes);
  if (!b.subarray(0, 8).equals(Buffer.from([241, 154, 109, 4, 17, 177, 109, 188]))) throw new Error("Not a practice pool");
  return { solSide: Number(b.readBigUInt64LE(73)), tokenSide: Number(b.readBigUInt64LE(81)), feeBps: b.readUInt16LE(89) };
}
/** Exactly what the program will pay, in lamports. */
export function quote(p: Pool, amount: bigint): number {
  const afterFee = (amount * BigInt(10_000 - p.feeBps)) / 10_000n;
  return Number((BigInt(p.solSide) * afterFee) / (BigInt(p.tokenSide) + afterFee));
}
export const POOL_ERRORS: Record<number, string> = { 6000: "Pool settings do not make sense.", 6001: "That is not this pool's vault.", 6002: "The price moved past the limit.", 6003: "This practice pool is out of SOL." };
