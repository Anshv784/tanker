//! A devnet stand-in for an exchange. Jupiter and the tokens paymasters earn do not exist on
//! devnet, so this sells devnet SOL for test tokens at a price the keeper copies from CoinGecko.
//! It is a constant-product curve, so bigger trades get worse prices, as on a real one.
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{instruction::Instruction, program::invoke};

declare_id!("BZDKahHkiS96xd4hnSAGNuSaxThqAnHy499VR69gnuuy");

pub const POOL_SEED: &[u8] = b"pool";
const TOKEN: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");

#[program]
pub mod practice_pool {
    use super::*;

    pub fn create_pool(ctx: Context<CreatePool>, sol_side: u64, token_side: u64, fee_bps: u16) -> Result<()> {
        require!(sol_side > 0 && token_side > 0 && fee_bps < 1_000, PoolError::BadPool);
        let pool = &mut ctx.accounts.pool;
        pool.bump = ctx.bumps.pool;
        pool.keeper = ctx.accounts.keeper.key();
        pool.mint = ctx.accounts.mint.key();
        pool.sol_side = sol_side;
        pool.token_side = token_side;
        pool.fee_bps = fee_bps;
        Ok(())
    }

    /// The keeper moves the curve to the market price.
    pub fn set_price(ctx: Context<Keep>, sol_side: u64, token_side: u64) -> Result<()> {
        require!(sol_side > 0 && token_side > 0, PoolError::BadPool);
        ctx.accounts.pool.sol_side = sol_side;
        ctx.accounts.pool.token_side = token_side;
        Ok(())
    }

    /// Sell tokens for SOL. `to` receives the SOL; the tokens go to the keeper's vault.
    pub fn sell(ctx: Context<Sell>, amount: u64, min_out: u64) -> Result<()> {
        let a = ctx.accounts;
        {
            let d = a.vault.try_borrow_data()?;
            require!(*a.vault.owner == TOKEN && d.len() == 165, PoolError::BadVault);
            require!(d[0..32] == a.pool.mint.to_bytes() && d[32..64] == a.pool.key().to_bytes(), PoolError::BadVault);
        }
        let out = a.pool.trade(amount)?;
        require!(out >= min_out, PoolError::Slippage);
        let info = a.pool.to_account_info();
        let keep = Rent::get()?.minimum_balance(info.data_len());
        require!(info.lamports().saturating_sub(keep) >= out, PoolError::Dry);

        let mut data = vec![3];
        data.extend_from_slice(&amount.to_le_bytes());
        let ix = Instruction {
            program_id: TOKEN,
            accounts: vec![
                AccountMeta::new(a.source.key(), false),
                AccountMeta::new(a.vault.key(), false),
                AccountMeta::new_readonly(a.seller.key(), true),
            ],
            data,
        };
        invoke(&ix, &[a.source.to_account_info(), a.vault.to_account_info(), a.seller.to_account_info()])?;
        info.sub_lamports(out)?;
        a.to.add_lamports(out)?;
        Ok(())
    }

    pub fn drain(ctx: Context<Keep>, lamports: u64) -> Result<()> {
        let info = ctx.accounts.pool.to_account_info();
        let keep = Rent::get()?.minimum_balance(info.data_len());
        require!(info.lamports().saturating_sub(keep) >= lamports, PoolError::Dry);
        info.sub_lamports(lamports)?;
        ctx.accounts.keeper.add_lamports(lamports)?;
        Ok(())
    }
}

#[account]
#[derive(InitSpace)]
pub struct Pool {
    pub bump: u8,
    pub keeper: Pubkey,
    pub mint: Pubkey,
    /// The curve. Only the ratio and size matter; the SOL actually held can be much less.
    pub sol_side: u64,
    pub token_side: u64,
    pub fee_bps: u16,
}

impl Pool {
    pub fn trade(&mut self, amount: u64) -> Result<u64> {
        require!(amount > 0, PoolError::BadPool);
        let after_fee = amount as u128 * (10_000 - self.fee_bps as u128) / 10_000;
        let out = (self.sol_side as u128 * after_fee / (self.token_side as u128 + after_fee)) as u64;
        require!(out > 0, PoolError::Slippage);
        self.sol_side -= out;
        self.token_side = self.token_side.saturating_add(amount);
        Ok(out)
    }
}

#[derive(Accounts)]
pub struct CreatePool<'info> {
    #[account(init, payer = keeper, space = 8 + Pool::INIT_SPACE, seeds = [POOL_SEED, keeper.key().as_ref(), mint.key().as_ref()], bump)]
    pub pool: Account<'info, Pool>,
    /// CHECK: only its address is used; the vault check ties it to a real token account
    pub mint: UncheckedAccount<'info>,
    #[account(mut)]
    pub keeper: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Keep<'info> {
    #[account(mut, has_one = keeper)]
    pub pool: Account<'info, Pool>,
    #[account(mut)]
    pub keeper: Signer<'info>,
}

#[derive(Accounts)]
pub struct Sell<'info> {
    #[account(mut)]
    pub pool: Account<'info, Pool>,
    /// CHECK: the token program moves from it with the seller's signature
    #[account(mut)]
    pub source: UncheckedAccount<'info>,
    /// CHECK: checked in the handler
    #[account(mut)]
    pub vault: UncheckedAccount<'info>,
    pub seller: Signer<'info>,
    /// CHECK: any account may receive the SOL
    #[account(mut)]
    pub to: UncheckedAccount<'info>,
    /// CHECK: the token program
    #[account(address = TOKEN)]
    pub token_program: UncheckedAccount<'info>,
}

#[error_code]
pub enum PoolError {
    #[msg("Pool settings do not make sense")]
    BadPool,
    #[msg("That is not this pool's vault")]
    BadVault,
    #[msg("The price moved past your limit")]
    Slippage,
    #[msg("This practice pool is out of SOL")]
    Dry,
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bigger_trades_get_worse_prices() {
        let mk = || Pool { bump: 0, keeper: Pubkey::default(), mint: Pubkey::default(), sol_side: 100_000_000_000, token_side: 5_700_000_000, fee_bps: 25 };
        let small = mk().trade(57_000_000).unwrap() as f64 / 57.0;
        let big = mk().trade(570_000_000).unwrap() as f64 / 570.0;
        assert!(small > big && small < 17_550_000.0);
        assert!(mk().trade(0).is_err());
    }
}
