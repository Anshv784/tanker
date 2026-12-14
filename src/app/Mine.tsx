import { Keypair, PublicKey, SystemProgram, Transaction, type TransactionInstruction } from "@solana/web3.js";
import bs58 from "bs58";
import { Buffer } from "buffer";
import { useCallback, useEffect, useState } from "react";
import { api, type HangarStatus, type TankView } from "../api";
import { build, getAccount, land, rpc } from "../chain/send";
import * as T from "../chain/tanker";
import { BASE_RPC } from "../devnet";
import { short, sol } from "../format";
import { askToConnect, disconnect, useAccount, walletError, type Account } from "../kit/wallet";
import { Control, type Burst } from "./Control";

/** The visitor's test paymaster. Its key never leaves this browser. */
const SAVED = "tanker:paymaster";
const load = () => {
  const s = localStorage.getItem(SAVED);
  return s ? Keypair.fromSecretKey(bs58.decode(s)) : null;
};
const COST = 0.0185e9;

export function Mine({ status }: { status: HangarStatus | null }) {
  const account = useAccount();
  const [key, setKey] = useState<Keypair | null>(load);
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    if (!key) return setReady(false);
    let dead = false;
    getAccount(BASE_RPC, T.tankAddress(key.publicKey)).then(
      async (a) => {
        if (a) await api("/adopt", { paymaster: key.publicKey.toBase58() }).catch(() => {});
        if (!dead) setReady(!!a);
      },
      () => !dead && setReady(false),
    );
    return () => void (dead = true);
  }, [key]);
  const finish = useCallback(
    async (b: Burst) => {
      const tx = Transaction.from(Buffer.from(b.tx!, "base64"));
      tx.partialSign(key!);
      const r = await land(BASE_RPC, tx.serialize());
      if (r.err) throw new Error("Devnet turned that transaction down.");
      return r.sig;
    },
    [key],
  );
  if (!status || ready === null) return <div className="wait" aria-label="Loading"><i /></div>;
  if (!key || !ready) return <Setup status={status} account={account} done={(k) => (setReady(true), setKey(k))} />;
  return (
    <Control status={status} paymaster={key.publicKey.toBase58()} title="Your paymaster" finish={finish}>
      {(view, again) => (
        <Manage
          view={view}
          account={account}
          paymaster={key}
          again={again}
          closed={() => {
            localStorage.removeItem(SAVED);
            setKey(null);
          }}
        />
      )}
    </Control>
  );
}

function useBalance(account: Account | null, bump: number) {
  const [b, set] = useState<number | null>(null);
  const k = account?.publicKey.toBase58();
  useEffect(() => {
    set(null);
    if (!k) return;
    let dead = false;
    const get = () => rpc<{ value: number }>(BASE_RPC, "getBalance", [k, { commitment: "confirmed" }]).then((r) => !dead && set(r.value), () => {});
    void get();
    const t = setInterval(get, 6_000);
    return () => ((dead = true), clearInterval(t));
  }, [k, bump]);
  return b;
}

function Setup({ status, account, done }: { status: HangarStatus; account: Account | null; done: (k: Keypair) => void }) {
  const [floor, setFloor] = useState("0.004");
  const [target, setTarget] = useState("0.008");
  const [mints, setMints] = useState(() => status.coins.slice(0, 3).map((c) => c.mint));
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bump, setBump] = useState(0);
  const balance = useBalance(account, bump);
  const f = Number(floor);
  const t = Number(target);
  const wrong = !(f >= 0.002 && f <= 0.05) ? "The floor can be 0.002 to 0.05 SOL." : !(t > f && t <= 0.1) ? "The target has to be above the floor, up to 0.1 SOL." : !mints.length ? "Pick at least one token." : null;
  const cost = f * 1e9 + COST;
  const short_ = balance !== null && balance < cost;

  const toggle = (m: string) => setMints((s) => (s.includes(m) ? s.filter((x) => x !== m) : s.length < 3 ? [...s, m] : s));
  const drip = async () => {
    setError(null);
    setStep("Sending you devnet SOL");
    try {
      await api("/drip", { address: account!.publicKey.toBase58() });
      setBump((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    }
    setStep(null);
  };
  const go = async () => {
    setError(null);
    try {
      setStep("Preparing the transaction");
      const key = load() ?? Keypair.generate();
      localStorage.setItem(SAVED, bs58.encode(key.secretKey));
      const { tx } = await api<{ tx: string }>("/setup", { operator: account!.publicKey.toBase58(), paymaster: key.publicKey.toBase58(), floor: Math.round(f * 1e9), target: Math.round(t * 1e9), mints });
      setStep(account!.practice ? "Signing" : "Approve it in your wallet");
      const signed = await account!.sign(Transaction.from(Buffer.from(tx, "base64")));
      signed.partialSign(key);
      setStep("Waiting for devnet");
      const r = await land(BASE_RPC, signed.serialize());
      if (r.err) throw new Error(T.ERRORS[T.failure(r.err)?.code ?? -1] ?? "Devnet turned the transaction down. Do you have enough devnet SOL?");
      setStep("Telling the agent");
      await api("/adopt", { paymaster: key.publicKey.toBase58() });
      done(key);
    } catch (e) {
      setError(walletError(e));
      setStep(null);
    }
  };
  return (
    <main className="setup">
      <div className="pitch">
        <h1>Put a tanker on your own paymaster</h1>
        <p>This makes a new test paymaster, gives it some tokens, and lets the hosted agent sell them within the limits you set here.</p>
        <ol>
          <li><b>You</b> are the operator. Only your wallet can change the limits or close the tank.</li>
          <li><b>The paymaster</b> is a new key, kept in this browser.</li>
          <li><b>The agent</b> can only refuel. It can’t move tokens any other way.</li>
        </ol>
      </div>
      <form onSubmit={(e) => (e.preventDefault(), void go())}>
        <fieldset disabled={!!step}>
          <div className="pair">
            <label>Refuel below<span><input inputMode="decimal" value={floor} onChange={(e) => setFloor(e.target.value)} /> SOL</span></label>
            <label>Fill up to<span><input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /> SOL</span></label>
          </div>
          <p className="lab" id="pick">Tokens it may sell, up to three</p>
          <div className="coins" role="group" aria-labelledby="pick">
            {status.coins.map((c) => (
              <button type="button" key={c.mint} aria-pressed={mints.includes(c.mint)} disabled={!mints.includes(c.mint) && mints.length >= 3} onClick={() => toggle(c.mint)}>
                {c.image && <img src={c.image} alt="" width="24" height="24" />}
                {c.symbol}
              </button>
            ))}
          </div>
          <p className="hint">Your floor price is set to 60% of today’s CoinGecko price, or 90% for USDC. The program refuses anything lower.</p>
          {account ? (
            <button className="btn main wide" disabled={!!wrong || short_ || balance === null}>{step ?? "Set up the tank"}</button>
          ) : (
            <button type="button" className="btn main wide" onClick={() => askToConnect()}>Connect a wallet</button>
          )}
        </fieldset>
        {wrong ? <p className="bad">{wrong}</p> : account && balance !== null && (
          <p className="hint">
            It costs about {sol(cost, 3)} devnet SOL, and closing the tank returns nearly all of it. {account.practice ? "Your practice wallet" : account.name} has {sol(balance, 3)}.
            {short_ && <> <button type="button" className="link" disabled={!!step} onClick={drip}>Get some devnet SOL</button></>}
          </p>
        )}
        {error && <p className="bad" role="alert">{error}</p>}
        {account && <p className="hint"><button type="button" className="link" onClick={() => void disconnect()}>Disconnect {short(account.publicKey.toBase58())}</button></p>}
      </form>
    </main>
  );
}

function Manage({ view, account, paymaster, again, closed }: { view: TankView; account: Account | null; paymaster: Keypair; again: () => Promise<void>; closed: () => void }) {
  const t = view.tank;
  const [floor, setFloor] = useState(String(t.floor / 1e9));
  const [target, setTarget] = useState(String(t.target / 1e9));
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mine = account?.publicKey.toBase58() === t.operator;
  if (!mine)
    return (
      <div className="manage">
        <p>Only the wallet that set this tank up can change it: <span className="num">{short(t.operator)}</span>.</p>
        <button className="btn plain" onClick={() => askToConnect()}>{account ? "Switch wallet" : "Connect it"}</button>
      </div>
    );
  const op = account!.publicKey;
  const P = paymaster.publicKey;
  const sign = async (what: string, ixs: TransactionInstruction[], withPaymaster = false) => {
    setError(null);
    setStep(what);
    try {
      const tx = await build(BASE_RPC, ixs, op);
      const signed = await account!.sign(tx);
      if (withPaymaster) signed.partialSign(paymaster);
      const r = await land(BASE_RPC, signed.serialize());
      if (r.err) throw new Error(T.ERRORS[T.failure(r.err)?.code ?? -1] ?? "Devnet turned the transaction down.");
      setStep(null);
      return true;
    } catch (e) {
      setError(walletError(e));
      setStep(null);
      return false;
    }
  };
  const limits = (o: Partial<T.Limits>): T.Limits => ({ agent: new PublicKey(t.agent), floor: t.floor, target: t.target, cooldownS: t.cooldownS, dayCap: t.dayCap, paused: t.paused, ...o });
  const save = async () => {
    const [f, g] = [Math.round(Number(floor) * 1e9), Math.round(Number(target) * 1e9)];
    if (!(f >= 2e6 && g > f && g <= 100e6)) return setError("The floor starts at 0.002 SOL, and the target has to be above it, up to 0.1.");
    if (await sign("save", [T.setLimitsIx(P, op, limits({ floor: f, target: g }))])) await again();
  };
  const close = async () => {
    setStep("close");
    const [seen, bal] = await Promise.all([api<TankView>(`/tank/${P.toBase58()}`), rpc<{ value: number }>(BASE_RPC, "getBalance", [P.toBase58(), { commitment: "confirmed" }])]);
    const ixs = [
      ...seen.tokens.flatMap((x) => {
        const m = new PublicKey(x.mint);
        return [...(x.amount === "0" ? [] : [T.burnIx(m, P, BigInt(x.amount))]), T.closeAccountIx(m, P, op), ...(x.rule ? [T.removeRuleIx(P, op, m)] : [])];
      }),
      T.closeTankIx(P, op),
      SystemProgram.transfer({ fromPubkey: P, toPubkey: op, lamports: bal.value }),
    ];
    if (await sign("close", ixs, true)) closed();
  };
  return (
    <div className="manage">
      <div className="pair">
        <label>Refuel below<span><input inputMode="decimal" value={floor} onChange={(e) => setFloor(e.target.value)} /> SOL</span></label>
        <label>Fill up to<span><input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /> SOL</span></label>
      </div>
      <button className="btn main" disabled={!!step} onClick={save}>{step === "save" ? "Saving" : "Save limits"}</button>
      <button className="btn plain" disabled={!!step} onClick={async () => (await sign("pause", [T.setLimitsIx(P, op, limits({ paused: !t.paused }))])) && again()}>{step === "pause" ? "Working" : t.paused ? "Resume" : "Pause the agent"}</button>
      <button className="btn plain" disabled={!!step} onClick={close}>{step === "close" ? "Closing" : "Close and take the SOL back"}</button>
      {error && <p className="bad" role="alert">{error}</p>}
    </div>
  );
}
