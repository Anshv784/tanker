//! The one token instruction this program needs, for both token programs.
use crate::TankerError;
use anchor_lang::prelude::*;
use anchor_lang::solana_program::{instruction::Instruction, program::invoke_signed};

pub const TOKEN: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

pub struct TokenAccount {
    pub mint: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
}
/// Mint, owner and amount sit at the same offsets in both token programs.
pub fn read(ai: &AccountInfo) -> Result<TokenAccount> {
    require!(*ai.owner == TOKEN || *ai.owner == TOKEN_2022, TankerError::NotATokenAccount);
    let d = ai.try_borrow_data()?;
    // 165 bytes is a plain token account. Longer ones carry a type byte: 2 means token account.
    require!(d.len() == 165 || (d.len() > 165 && d[165] == 2), TankerError::NotATokenAccount);
    Ok(TokenAccount {
        mint: Pubkey::new_from_array(d[0..32].try_into().unwrap()),
        owner: Pubkey::new_from_array(d[32..64].try_into().unwrap()),
        amount: u64::from_le_bytes(d[64..72].try_into().unwrap()),
    })
}

pub fn transfer_checked<'info>(
    program: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    mint: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    authority: &AccountInfo<'info>,
    amount: u64,
    seeds: &[&[&[u8]]],
) -> Result<()> {
    require!(*program.key == TOKEN || *program.key == TOKEN_2022, TankerError::NotATokenAccount);
    require_keys_eq!(*mint.owner, *program.key, TankerError::NotATokenAccount);
    let decimals = *mint.try_borrow_data()?.get(44).ok_or(TankerError::NotATokenAccount)?;
    let mut data = Vec::with_capacity(10);
    data.push(12);
    data.extend_from_slice(&amount.to_le_bytes());
    data.push(decimals);
    let ix = Instruction {
        program_id: *program.key,
        accounts: vec![
            AccountMeta::new(*from.key, false),
            AccountMeta::new_readonly(*mint.key, false),
            AccountMeta::new(*to.key, false),
            AccountMeta::new_readonly(*authority.key, true),
        ],
        data,
    };
    invoke_signed(&ix, &[from.clone(), mint.clone(), to.clone(), authority.clone()], seeds)?;
    Ok(())
}
