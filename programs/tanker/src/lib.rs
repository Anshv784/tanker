//! Tanker: lets an agent turn a paymaster's earned tokens into SOL, and do nothing else.
//!
//! The paymaster approves a program address as delegate on its token accounts. The agent never
//! holds the paymaster's key. A refuel is one transaction:
//!
//!   begin_refuel   checks the limits, remembers the paymaster's SOL, releases the tokens
//!   ...            any swap, on any exchange
//!   end_refuel     fails unless enough SOL arrived at the paymaster
//!
//! If the swap fails or pays too little, the release is undone with it.
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{get_stack_height, TRANSACTION_LEVEL_STACK_HEIGHT};

pub mod introspect;
pub mod state;
pub mod token;
pub use state::*;

declare_id!("GappfBsE2Bto52JXQHX7p3i775frbPSNh8Dxm28RWEFY");

#[program]
pub mod tanker {
    use super::*;

    /// Both the operator and the paymaster sign, so nobody can set limits for a wallet they
    /// do not control.
    pub fn create_tank(ctx: Context<CreateTank>, limits: Limits) -> Result<()> {
        let tank = &mut ctx.accounts.tank;
        tank.version = 1;
        tank.bump = ctx.bumps.tank;
        tank.operator = ctx.accounts.operator.key();
        tank.paymaster = ctx.accounts.paymaster.key();
        tank.apply(&limits)
    }

    pub fn set_limits(ctx: Context<Operate>, limits: Limits) -> Result<()> {
        ctx.accounts.tank.apply(&limits)
    }

    /// Allow a token, or change its limits.
    pub fn set_rule(ctx: Context<SetRule>, max_per_run: u64, min_rate: u64) -> Result<()> {
        require!(max_per_run > 0 && min_rate > 0, TankerError::BadLimits);
        let rule = &mut ctx.accounts.rule;
        rule.bump = ctx.bumps.rule;
        rule.tank = ctx.accounts.tank.key();
        rule.mint = ctx.accounts.mint.key();
        rule.max_per_run = max_per_run;
        rule.min_rate = min_rate;
        Ok(())
    }

    pub fn remove_rule(_ctx: Context<RemoveRule>) -> Result<()> {
        Ok(())
    }

    pub fn close_tank(_ctx: Context<CloseTank>) -> Result<()> {
        Ok(())
    }

    pub fn begin_refuel(ctx: Context<BeginRefuel>, amount: u64, min_out: u64) -> Result<()> {
        // Called from another program, the checks on the rest of the transaction mean nothing.
        require!(get_stack_height() == TRANSACTION_LEVEL_STACK_HEIGHT, TankerError::NotTopLevel);
        let a = ctx.accounts;
        introspect::require_end_follows(&a.instructions, &a.tank.key(), &a.paymaster.key())?;

        let source = token::read(&a.source)?;
        require_keys_eq!(source.owner, a.paymaster.key(), TankerError::WrongTokenAccount);
        require_keys_eq!(source.mint, a.mint.key(), TankerError::WrongTokenAccount);
        require!(source.amount >= amount, TankerError::NotEnoughTokens);

        let now = Clock::get()?.unix_timestamp;
        a.tank.begin(&a.rule, amount, min_out, a.paymaster.lamports(), now)?;
        a.rule.sold = a.rule.sold.saturating_add(amount);

        let paymaster = a.paymaster.key();
        token::transfer_checked(
            &a.token_program,
            &a.source,
            &a.mint,
            &a.destination,
            &a.tank.to_account_info(),
            amount,
            &[&[TANK_SEED, paymaster.as_ref(), &[a.tank.bump]]],
        )
    }

    pub fn end_refuel(ctx: Context<EndRefuel>) -> Result<()> {
        let tank = &mut ctx.accounts.tank;
        let (mint, sold) = (tank.pending.mint, tank.pending.amount);
        let balance = ctx.accounts.paymaster.lamports();
        let received = tank.end(balance, Clock::get()?.unix_timestamp)?;
        emit!(Refuelled { tank: tank.key(), paymaster: tank.paymaster, mint, sold, received, balance });
        Ok(())
    }
}

#[derive(Accounts)]
pub struct CreateTank<'info> {
    #[account(init, payer = operator, space = 8 + Tank::INIT_SPACE, seeds = [TANK_SEED, paymaster.key().as_ref()], bump)]
    pub tank: Account<'info, Tank>,
    pub paymaster: Signer<'info>,
    #[account(mut)]
    pub operator: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Operate<'info> {
    #[account(mut, has_one = operator @ TankerError::NotOperator)]
    pub tank: Account<'info, Tank>,
    pub operator: Signer<'info>,
}

#[derive(Accounts)]
pub struct SetRule<'info> {
    #[account(has_one = operator @ TankerError::NotOperator)]
    pub tank: Account<'info, Tank>,
    #[account(init_if_needed, payer = operator, space = 8 + Rule::INIT_SPACE, seeds = [RULE_SEED, tank.key().as_ref(), mint.key().as_ref()], bump)]
    pub rule: Account<'info, Rule>,
    /// CHECK: only its address is used here; `begin_refuel` checks the mint and its program
    pub mint: UncheckedAccount<'info>,
    #[account(mut)]
    pub operator: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RemoveRule<'info> {
    #[account(has_one = operator @ TankerError::NotOperator)]
    pub tank: Account<'info, Tank>,
    #[account(mut, close = operator, has_one = tank)]
    pub rule: Account<'info, Rule>,
    #[account(mut)]
    pub operator: Signer<'info>,
}

#[derive(Accounts)]
pub struct CloseTank<'info> {
    #[account(mut, close = operator, has_one = operator @ TankerError::NotOperator)]
    pub tank: Account<'info, Tank>,
    #[account(mut)]
    pub operator: Signer<'info>,
}

#[derive(Accounts)]
pub struct BeginRefuel<'info> {
    #[account(mut, has_one = agent @ TankerError::NotAgent, has_one = paymaster)]
    pub tank: Account<'info, Tank>,
    #[account(mut, seeds = [RULE_SEED, tank.key().as_ref(), mint.key().as_ref()], bump = rule.bump)]
    pub rule: Account<'info, Rule>,
    /// CHECK: matched against the tank; only its balance is read
    pub paymaster: UncheckedAccount<'info>,
    pub agent: Signer<'info>,
    /// CHECK: checked with its token program in `token::transfer_checked`
    pub mint: UncheckedAccount<'info>,
    /// CHECK: owner and mint are checked in the handler
    #[account(mut)]
    pub source: UncheckedAccount<'info>,
    /// CHECK: where the swap takes the tokens from. Any account: `end_refuel` is what protects the paymaster
    #[account(mut)]
    pub destination: UncheckedAccount<'info>,
    /// CHECK: one of the two token programs, checked in `token::transfer_checked`
    pub token_program: UncheckedAccount<'info>,
    /// CHECK: the instructions sysvar
    #[account(address = solana_instructions_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct EndRefuel<'info> {
    #[account(mut, has_one = paymaster)]
    pub tank: Account<'info, Tank>,
    /// CHECK: matched against the tank; only its balance is read
    pub paymaster: UncheckedAccount<'info>,
}

#[event]
pub struct Refuelled {
    pub tank: Pubkey,
    pub paymaster: Pubkey,
    pub mint: Pubkey,
    pub sold: u64,
    pub received: u64,
    pub balance: u64,
}

#[error_code]
pub enum TankerError {
    #[msg("Only the operator can change this")]
    NotOperator,
    #[msg("Only the chosen agent can refuel")]
    NotAgent,
    #[msg("The target must be above the floor, and every limit above zero")]
    BadLimits,
    #[msg("Refuelling is paused")]
    Paused,
    #[msg("A refuel is already open in this transaction")]
    AlreadyRefuelling,
    #[msg("No refuel is open")]
    NotRefuelling,
    #[msg("The paymaster still has enough SOL")]
    NotLow,
    #[msg("Too soon after the last refuel")]
    TooSoon,
    #[msg("More than the operator allows in one go")]
    TooMuch,
    #[msg("That is a worse rate than the operator accepts")]
    BelowFloorRate,
    #[msg("The daily limit has been reached")]
    DayCapReached,
    #[msg("The swap did not bring enough SOL")]
    NotEnoughSol,
    #[msg("end_refuel must follow in the same transaction")]
    MissingEnd,
    #[msg("begin_refuel cannot be called from another program")]
    NotTopLevel,
    #[msg("That is not a token account")]
    NotATokenAccount,
    #[msg("That token account is not the paymaster's account for this token")]
    WrongTokenAccount,
    #[msg("The paymaster does not hold that many tokens")]
    NotEnoughTokens,
}
