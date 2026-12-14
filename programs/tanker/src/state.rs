use crate::TankerError;
use anchor_lang::prelude::*;

pub const TANK_SEED: &[u8] = b"tank";
pub const RULE_SEED: &[u8] = b"rule";
pub const DAY: i64 = 86_400;
/// Rates are lamports per base unit of the token, times this.
pub const RATE_ONE: u128 = 1_000_000_000;

/// The limits for one paymaster.
#[account]
#[derive(InitSpace)]
pub struct Tank {
    pub version: u8,
    pub bump: u8,
    pub paused: bool,
    /// Who may change the limits.
    pub operator: Pubkey,
    /// The wallet that pays fees, holds the earned tokens and must receive the SOL.
    pub paymaster: Pubkey,
    /// The only key that may start a refuel.
    pub agent: Pubkey,
    /// Refuels are allowed only while the paymaster holds less than this.
    pub floor: u64,
    /// What the agent aims for. Kept here so anyone can check its work.
    pub target: u64,
    pub cooldown_s: u32,
    /// Most SOL that may be bought in any 24-hour window.
    pub day_cap: u64,
    pub last_refuel: i64,
    pub window_start: i64,
    pub window_lamports: u64,
    pub refuels: u64,
    pub total_lamports: u64,
    pub pending: Pending,
}

/// Set by `begin_refuel`, cleared by `end_refuel` in the same transaction.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, Debug, PartialEq)]
pub struct Pending {
    pub active: bool,
    pub mint: Pubkey,
    pub amount: u64,
    pub lamports_before: u64,
    pub min_out: u64,
}

/// One token the agent may sell.
#[account]
#[derive(InitSpace)]
pub struct Rule {
    pub bump: u8,
    pub tank: Pubkey,
    pub mint: Pubkey,
    pub max_per_run: u64,
    /// The worst rate the operator accepts: lamports per base unit, times 1e9.
    pub min_rate: u64,
    pub sold: u64,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct Limits {
    pub agent: Pubkey,
    pub floor: u64,
    pub target: u64,
    pub cooldown_s: u32,
    pub day_cap: u64,
    pub paused: bool,
}

impl Tank {
    pub fn apply(&mut self, l: &Limits) -> Result<()> {
        require!(l.floor > 0 && l.target > l.floor && l.day_cap > 0, TankerError::BadLimits);
        self.agent = l.agent;
        self.floor = l.floor;
        self.target = l.target;
        self.cooldown_s = l.cooldown_s;
        self.day_cap = l.day_cap;
        self.paused = l.paused;
        Ok(())
    }

    /// Every check that does not need the token accounts.
    pub fn begin(&mut self, rule: &Rule, amount: u64, min_out: u64, lamports: u64, now: i64) -> Result<()> {
        require!(!self.paused, TankerError::Paused);
        require!(!self.pending.active, TankerError::AlreadyRefuelling);
        require!(lamports < self.floor, TankerError::NotLow);
        require!(self.refuels == 0 || now >= self.last_refuel.saturating_add(self.cooldown_s as i64), TankerError::TooSoon);
        require!(amount > 0 && amount <= rule.max_per_run, TankerError::TooMuch);
        require!(min_out > 0 && min_out >= worst_acceptable(amount, rule.min_rate), TankerError::BelowFloorRate);
        if now >= self.window_start.saturating_add(DAY) {
            self.window_start = now;
            self.window_lamports = 0;
        }
        require!(self.window_lamports.saturating_add(min_out) <= self.day_cap, TankerError::DayCapReached);
        self.pending = Pending { active: true, mint: rule.mint, amount, lamports_before: lamports, min_out };
        Ok(())
    }

    pub fn end(&mut self, lamports: u64, now: i64) -> Result<u64> {
        let p = self.pending;
        require!(p.active, TankerError::NotRefuelling);
        let got = lamports.saturating_sub(p.lamports_before);
        require!(got >= p.min_out, TankerError::NotEnoughSol);
        self.pending = Pending::default();
        self.last_refuel = now;
        self.window_lamports = self.window_lamports.saturating_add(got);
        self.refuels = self.refuels.saturating_add(1);
        self.total_lamports = self.total_lamports.saturating_add(got);
        Ok(got)
    }
}

/// Rounded up, so rounding never favours the agent.
pub fn worst_acceptable(amount: u64, min_rate: u64) -> u64 {
    (amount as u128 * min_rate as u128).div_ceil(RATE_ONE).min(u64::MAX as u128) as u64
}

#[cfg(test)]
mod tests {
    use super::*;
    const SOL: u64 = 1_000_000_000;

    fn tank() -> Tank {
        Tank {
            version: 1, bump: 0, paused: false, operator: Pubkey::default(), paymaster: Pubkey::default(), agent: Pubkey::default(),
            floor: SOL, target: 2 * SOL, cooldown_s: 600, day_cap: 5 * SOL, last_refuel: 0, window_start: 0, window_lamports: 0,
            refuels: 0, total_lamports: 0, pending: Pending::default(),
        }
    }
    /// USDC at $57 a SOL is 17.5 lamports per base unit; this floor is 16.
    fn rule() -> Rule {
        Rule { bump: 0, tank: Pubkey::default(), mint: Pubkey::new_unique(), max_per_run: 100_000_000, min_rate: 16_000_000_000, sold: 0 }
    }
    fn code<T: core::fmt::Debug>(r: Result<T>) -> String {
        format!("{:?}", r.unwrap_err())
    }

    #[test]
    fn a_good_refuel() {
        let (mut t, r) = (tank(), rule());
        t.begin(&r, 57_000_000, 950_000_000, SOL / 2, 1_000_000).unwrap();
        assert_eq!(t.end(SOL / 2 + 990_000_000, 1_000_000).unwrap(), 990_000_000);
        assert_eq!((t.refuels, t.window_lamports, t.pending.active), (1, 990_000_000, false));
    }

    #[test]
    fn refuses_when_not_low_paused_or_nested() {
        let r = rule();
        assert!(code(tank().begin(&r, 1, SOL, SOL, 0)).contains("NotLow"));
        let mut t = tank();
        t.paused = true;
        assert!(code(t.begin(&r, 1, SOL, 0, 0)).contains("Paused"));
        let mut t = tank();
        t.begin(&r, 1, SOL, 0, 0).unwrap();
        assert!(code(t.begin(&r, 1, SOL, 0, 0)).contains("AlreadyRefuelling"));
    }

    #[test]
    fn refuses_a_bad_rate_or_size() {
        let r = rule();
        // 50 USDC must bring at least 0.8 SOL at the floor rate.
        assert_eq!(worst_acceptable(50_000_000, r.min_rate), 800_000_000);
        assert!(code(tank().begin(&r, 50_000_000, 799_999_999, 0, 0)).contains("BelowFloorRate"));
        assert!(code(tank().begin(&r, r.max_per_run + 1, 5 * SOL, 0, 0)).contains("TooMuch"));
        assert!(code(tank().begin(&r, 0, SOL, 0, 0)).contains("TooMuch"));
        assert!(code(tank().begin(&Rule { min_rate: 0, ..rule() }, 5, 0, 0, 0)).contains("BelowFloorRate"));
    }

    #[test]
    fn rounding_is_never_in_the_agents_favour() {
        assert_eq!(worst_acceptable(1, 1), 1);
        assert_eq!(worst_acceptable(3, 333_333_334), 2);
        assert_eq!(worst_acceptable(u64::MAX, u64::MAX), u64::MAX);
    }

    #[test]
    fn missing_sol_reverts() {
        let mut t = tank();
        t.begin(&rule(), 1_000_000, 20_000_000, 100, 0).unwrap();
        assert!(code(t.end(100 + 19_999_999, 0)).contains("NotEnoughSol"));
        let mut t = tank();
        assert!(code(t.end(SOL, 0)).contains("NotRefuelling"));
    }

    #[test]
    fn cooldown_and_day_cap() {
        let (mut t, r) = (tank(), rule());
        let now = 2_000_000;
        t.begin(&r, 1_000_000, 3 * SOL, 0, now).unwrap();
        t.end(3 * SOL, now).unwrap();
        assert!(code(t.begin(&r, 1_000_000, SOL, 0, now + 599)).contains("TooSoon"));
        assert!(code(t.begin(&r, 1_000_000, 2 * SOL + 1, 0, now + 600)).contains("DayCapReached"));
        assert!(t.begin(&r, 1_000_000, 2 * SOL + 1, 0, now + DAY).is_ok());
    }

    #[test]
    fn limits_must_make_sense() {
        let l = Limits { agent: Pubkey::default(), floor: 5, target: 5, cooldown_s: 0, day_cap: 1, paused: false };
        assert!(code(tank().apply(&l)).contains("BadLimits"));
        assert!(tank().apply(&Limits { target: 6, ..l }).is_ok());
    }
}
