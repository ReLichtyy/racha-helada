#![no_std]
//! Racha Helada: alto o bajo con cartas, la racha vive en almacenamiento temporal.

use soroban_sdk::{contract, contractimpl, Env};

#[contract]
pub struct RachaHelada;

#[contractimpl]
impl RachaHelada {
    pub fn version(_env: Env) -> u32 {
        1
    }
}
