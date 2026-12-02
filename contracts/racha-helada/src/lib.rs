#![no_std]
//! # Racha Helada
//!
//! Alto o bajo con cartas (1 = A ... 13 = K). Abres una partida, el contrato te
//! reparte una carta y tú apuestas si la siguiente será más alta o más baja.
//! Cada acierto suma 1 a tu racha. Si fallas, la racha se rompe. Si te plantas,
//! la racha se convierte en puntos permanentes (n * (n + 1) / 2).
//!
//! ## TTL, el corazón del juego
//!
//! * **Temporal** – `Partida(jugador)`: la racha en curso. Solo dura
//!   `PARTIDA_TTL` ledgers (~1 hora) desde tu última jugada. Si te vas, la red
//!   la borra sola: tu racha "se derrite" y no cuesta nada mantenerla.
//! * **Persistente** – `Stats(jugador)`: tus puntos, mejor racha y partidas.
//!   Se extiende a ~30 días cada vez que juegas, para que los jugadores
//!   activos nunca pierdan su historial.
//! * **Instancia** – récord global y contadores. Se extiende en cada llamada
//!   porque sin la instancia el contrato no funciona.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, symbol_short, Address,
    Env,
};

// ~5 s por ledger en testnet.
const LEDGERS_POR_DIA: u32 = 17_280;

/// Vida de la partida en curso desde la última jugada: 720 ledgers (~1 hora).
/// Es el mínimo que Testnet permite para entradas temporales
/// (`min_temporary_ttl`), así que es el "hielo" más fino posible.
pub const PARTIDA_TTL: u32 = 720;

/// Estadísticas: si quedan menos de 14 días, se renuevan a 30 días.
pub const STATS_UMBRAL: u32 = 14 * LEDGERS_POR_DIA;
pub const STATS_TTL: u32 = 30 * LEDGERS_POR_DIA;

/// Instancia del contrato: misma política que las estadísticas.
pub const INSTANCIA_UMBRAL: u32 = 14 * LEDGERS_POR_DIA;
pub const INSTANCIA_TTL: u32 = 30 * LEDGERS_POR_DIA;

pub const CARTA_MIN: u32 = 1;
pub const CARTA_MAX: u32 = 13;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// Ya tienes una partida viva: juega o plántate antes de abrir otra.
    PartidaEnCurso = 1,
    /// No hay partida (nunca abriste una o ya se derritió).
    SinPartida = 2,
    /// No puedes plantarte con racha 0.
    RachaVacia = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    /// Temporal: la partida en curso de un jugador.
    Partida(Address),
    /// Persistente: estadísticas del jugador.
    Stats(Address),
    /// Instancia: récord global.
    Record,
    /// Instancia: contadores globales.
    Totales,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Partida {
    /// Carta visible sobre la mesa.
    pub carta: u32,
    /// Aciertos seguidos.
    pub racha: u32,
    /// Ledger en que se abrió.
    pub inicio: u32,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Stats {
    pub puntos: u32,
    pub mejor_racha: u32,
    pub partidas: u32,
    pub plantadas: u32,
    pub perdidas: u32,
    pub jugadas: u32,
}

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Totales {
    pub partidas: u32,
    pub jugadas: u32,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Resultado {
    /// Acertaste: la racha sube.
    Acierto = 0,
    /// Misma carta: no ganas ni pierdes, pero la partida se recongela.
    Empate = 1,
    /// Fallaste: la racha se rompe y la partida se borra.
    Fallo = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Jugada {
    pub anterior: u32,
    pub nueva: u32,
    pub resultado: Resultado,
    pub racha: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Record {
    pub jugador: Address,
    pub racha: u32,
}

#[contract]
pub struct RachaHelada;

/// Puntos por plantarse con una racha `n`: 1 + 2 + ... + n.
/// Premia arriesgar: plantarse en 5 da 15, en 10 da 55.
pub fn puntos_por_racha(n: u32) -> u32 {
    n.saturating_mul(n.saturating_add(1)) / 2
}

fn extender_instancia(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCIA_UMBRAL, INSTANCIA_TTL);
}

fn leer_stats(env: &Env, jugador: &Address) -> Stats {
    env.storage()
        .persistent()
        .get(&DataKey::Stats(jugador.clone()))
        .unwrap_or_default()
}

fn guardar_stats(env: &Env, jugador: &Address, stats: &Stats) {
    let key = DataKey::Stats(jugador.clone());
    env.storage().persistent().set(&key, stats);
    env.storage()
        .persistent()
        .extend_ttl(&key, STATS_UMBRAL, STATS_TTL);
}

fn leer_partida(env: &Env, jugador: &Address) -> Option<Partida> {
    env.storage()
        .temporary()
        .get(&DataKey::Partida(jugador.clone()))
}

fn guardar_partida(env: &Env, jugador: &Address, partida: &Partida) {
    let key = DataKey::Partida(jugador.clone());
    env.storage().temporary().set(&key, partida);
    // Umbral = vida completa: cada jugada "recongela" la partida a ~1 hora.
    env.storage()
        .temporary()
        .extend_ttl(&key, PARTIDA_TTL, PARTIDA_TTL);
}

fn borrar_partida(env: &Env, jugador: &Address) {
    env.storage()
        .temporary()
        .remove(&DataKey::Partida(jugador.clone()));
}

fn sumar_totales(env: &Env, partidas: u32, jugadas: u32) {
    let mut t: Totales = env
        .storage()
        .instance()
        .get(&DataKey::Totales)
        .unwrap_or_default();
    t.partidas = t.partidas.saturating_add(partidas);
    t.jugadas = t.jugadas.saturating_add(jugadas);
    env.storage().instance().set(&DataKey::Totales, &t);
}

fn repartir(env: &Env) -> u32 {
    env.prng()
        .gen_range::<u64>(CARTA_MIN as u64..=CARTA_MAX as u64) as u32
}

#[contractimpl]
impl RachaHelada {
    /// Abre una partida nueva y reparte la primera carta.
    pub fn empezar(env: Env, jugador: Address) -> Partida {
        jugador.require_auth();
        if leer_partida(&env, &jugador).is_some() {
            panic_with_error!(&env, Error::PartidaEnCurso);
        }

        let partida = Partida {
            carta: repartir(&env),
            racha: 0,
            inicio: env.ledger().sequence(),
        };
        guardar_partida(&env, &jugador, &partida);

        let mut stats = leer_stats(&env, &jugador);
        stats.partidas = stats.partidas.saturating_add(1);
        guardar_stats(&env, &jugador, &stats);

        sumar_totales(&env, 1, 0);
        extender_instancia(&env);
        partida
    }

    /// Apuesta si la siguiente carta será más alta (`true`) o más baja (`false`).
    ///
    /// Todas las ramas escriben las mismas claves (partida, stats, instancia):
    /// así la huella (footprint) de la simulación sirve sea cual sea la carta
    /// que salga al ejecutar de verdad.
    pub fn adivinar(env: Env, jugador: Address, mas_alta: bool) -> Jugada {
        jugador.require_auth();
        let mut partida = match leer_partida(&env, &jugador) {
            Some(p) => p,
            None => panic_with_error!(&env, Error::SinPartida),
        };

        let anterior = partida.carta;
        let nueva = repartir(&env);
        let resultado = if nueva == anterior {
            Resultado::Empate
        } else if (nueva > anterior) == mas_alta {
            Resultado::Acierto
        } else {
            Resultado::Fallo
        };

        let mut stats = leer_stats(&env, &jugador);
        stats.jugadas = stats.jugadas.saturating_add(1);

        if resultado == Resultado::Fallo {
            partida.racha = 0;
            stats.perdidas = stats.perdidas.saturating_add(1);
            borrar_partida(&env, &jugador);
        } else {
            if resultado == Resultado::Acierto {
                partida.racha = partida.racha.saturating_add(1);
            }
            partida.carta = nueva;
            guardar_partida(&env, &jugador, &partida);
        }
        guardar_stats(&env, &jugador, &stats);
        sumar_totales(&env, 0, 1);
        extender_instancia(&env);

        env.events().publish(
            (symbol_short!("jugada"), jugador),
            (resultado, partida.racha),
        );

        Jugada {
            anterior,
            nueva,
            resultado,
            racha: partida.racha,
        }
    }

    /// Te plantas: la racha se convierte en puntos permanentes
    /// (1 + 2 + ... + n) y puede entrar al récord global.
    pub fn plantarse(env: Env, jugador: Address) -> u32 {
        jugador.require_auth();
        let partida = match leer_partida(&env, &jugador) {
            Some(p) => p,
            None => panic_with_error!(&env, Error::SinPartida),
        };
        if partida.racha == 0 {
            panic_with_error!(&env, Error::RachaVacia);
        }

        let ganados = puntos_por_racha(partida.racha);
        let mut stats = leer_stats(&env, &jugador);
        stats.puntos = stats.puntos.saturating_add(ganados);
        stats.plantadas = stats.plantadas.saturating_add(1);
        if partida.racha > stats.mejor_racha {
            stats.mejor_racha = partida.racha;
        }
        guardar_stats(&env, &jugador, &stats);
        borrar_partida(&env, &jugador);

        let supera = match Self::record(env.clone()) {
            Some(r) => partida.racha > r.racha,
            None => true,
        };
        if supera {
            env.storage().instance().set(
                &DataKey::Record,
                &Record {
                    jugador: jugador.clone(),
                    racha: partida.racha,
                },
            );
        }
        extender_instancia(&env);

        env.events().publish(
            (symbol_short!("plantado"), jugador),
            (partida.racha, ganados),
        );
        ganados
    }

    /// Mejor racha plantada de todos los tiempos.
    pub fn record(env: Env) -> Option<Record> {
        env.storage().instance().get(&DataKey::Record)
    }

    /// Contadores globales del contrato.
    pub fn totales(env: Env) -> Totales {
        env.storage()
            .instance()
            .get(&DataKey::Totales)
            .unwrap_or_default()
    }

    /// Ledgers que vive una partida sin jugar (para el reloj del frontend).
    pub fn ttl_partida(_env: Env) -> u32 {
        PARTIDA_TTL
    }

    /// Partida en curso (None si no hay o ya se derritió).
    pub fn partida(env: Env, jugador: Address) -> Option<Partida> {
        leer_partida(&env, &jugador)
    }

    /// Estadísticas permanentes del jugador.
    pub fn stats(env: Env, jugador: Address) -> Stats {
        leer_stats(&env, &jugador)
    }
}

#[cfg(test)]
mod test;
