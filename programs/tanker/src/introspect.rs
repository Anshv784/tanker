use crate::{instruction, TankerError};
use anchor_lang::prelude::*;
use anchor_lang::Discriminator;
use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};

/// Walk the rest of the transaction until `end_refuel` for this same tank turns up.
pub fn require_end_follows(sysvar: &AccountInfo, tank: &Pubkey, paymaster: &Pubkey) -> Result<()> {
    let mut i = load_current_index_checked(sysvar)? as usize + 1;
    while let Ok(ix) = load_instruction_at_checked(i, sysvar) {
        if ix.program_id == crate::ID
            && ix.data.starts_with(instruction::EndRefuel::DISCRIMINATOR)
            && ix.accounts.len() >= 2
            && ix.accounts[0].pubkey == *tank
            && ix.accounts[1].pubkey == *paymaster
        {
            return Ok(());
        }
        i += 1;
    }
    err!(TankerError::MissingEnd)
}
