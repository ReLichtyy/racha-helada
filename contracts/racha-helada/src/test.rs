#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::testutils::{storage::Persistent, storage::Temporary, Address as _, Ledger};

fn setup() -> (Env, RachaHeladaClient<'static>, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| {
        l.sequence_number = 1_000;
        // Mismos valores que Testnet (stellar network settings).
        l.min_temp_entry_ttl = 720;
        l.min_persistent_entry_ttl = 120_960;
        l.max_entry_ttl = 3_110_400;
    });
    let id = env.register(RachaHelada, ());
    let client = RachaHeladaClient::new(&env, &id);
    let jugador = Address::generate(&env);
    (env, client, id, jugador)
}

fn err(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

fn avanzar(env: &Env, ledgers: u32) {
    env.ledger().with_mut(|l| l.sequence_number += ledgers);
}

#[test]
fn empezar_reparte_carta_valida() {
    let (_env, c, _id, j) = setup();
    let p = c.empezar(&j);
    assert!((CARTA_MIN..=CARTA_MAX).contains(&p.carta));
    assert_eq!(p.racha, 0);
    assert_eq!(c.partida(&j), Some(p));
    assert_eq!(c.stats(&j).partidas, 1);
    assert_eq!(c.totales().partidas, 1);
}

#[test]
fn no_se_puede_abrir_dos_partidas() {
    let (_env, c, _id, j) = setup();
    c.empezar(&j);
    assert_eq!(c.try_empezar(&j), Err(Ok(err(Error::PartidaEnCurso))));
}

#[test]
fn adivinar_sin_partida_falla() {
    let (_env, c, _id, j) = setup();
    assert_eq!(c.try_adivinar(&j, &true), Err(Ok(err(Error::SinPartida))));
}

#[test]
fn las_reglas_se_cumplen_en_muchas_jugadas() {
    let (env, c, _id, j) = setup();
    let mut aciertos = 0u32;
    let mut fallos = 0u32;
    for i in 0..300u32 {
        let mesa = match c.partida(&j) {
            Some(p) => p,
            None => c.empezar(&j),
        };
        // Estrategia sensata: si la carta es baja, apostar a alta.
        let mas_alta = mesa.carta <= 7 || i % 5 == 0;
        let r = c.adivinar(&j, &mas_alta);
        assert_eq!(r.anterior, mesa.carta);
        assert!((CARTA_MIN..=CARTA_MAX).contains(&r.nueva));
        let esperado = if r.nueva == r.anterior {
            Resultado::Empate
        } else if (r.nueva > r.anterior) == mas_alta {
            Resultado::Acierto
        } else {
            Resultado::Fallo
        };
        assert_eq!(r.resultado, esperado);
        match r.resultado {
            Resultado::Acierto => {
                aciertos += 1;
                assert_eq!(r.racha, mesa.racha + 1);
                assert_eq!(c.partida(&j).unwrap().carta, r.nueva);
            }
            Resultado::Empate => assert_eq!(r.racha, mesa.racha),
            Resultado::Fallo => {
                fallos += 1;
                assert_eq!(r.racha, 0);
                assert_eq!(c.partida(&j), None);
            }
        }
        avanzar(&env, 1);
    }
    let s = c.stats(&j);
    assert_eq!(s.jugadas, 300);
    assert_eq!(s.perdidas, fallos);
    assert!(aciertos > 0 && fallos > 0);
    assert_eq!(c.totales().jugadas, 300);
}

/// Juega hasta lograr una racha >= `objetivo` (reintenta si pierde).
fn conseguir_racha(env: &Env, c: &RachaHeladaClient, j: &Address, objetivo: u32) -> u32 {
    loop {
        let mesa = match c.partida(j) {
            Some(p) => p,
            None => c.empezar(j),
        };
        if mesa.racha >= objetivo {
            return mesa.racha;
        }
        c.adivinar(j, &(mesa.carta <= 7));
        avanzar(env, 1);
    }
}

#[test]
fn plantarse_convierte_racha_en_puntos_y_record() {
    let (env, c, _id, j) = setup();
    let racha = conseguir_racha(&env, &c, &j, 2);
    let ganados = c.plantarse(&j);
    assert_eq!(ganados, puntos_por_racha(racha));
    assert_eq!(c.partida(&j), None);
    let s = c.stats(&j);
    assert_eq!(s.puntos, ganados);
    assert_eq!(s.mejor_racha, racha);
    assert_eq!(s.plantadas, 1);
    assert_eq!(c.record(), Some(Record { jugador: j.clone(), racha }));

    // Otro jugador con racha menor no quita el récord.
    let otro = Address::generate(&env);
    conseguir_racha(&env, &c, &otro, 1);
    let r_otro = c.partida(&otro).unwrap().racha;
    c.plantarse(&otro);
    if r_otro <= racha {
        assert_eq!(c.record().unwrap().jugador, j);
    }
}

#[test]
fn no_se_planta_con_racha_cero() {
    let (_env, c, _id, j) = setup();
    c.empezar(&j);
    assert_eq!(c.try_plantarse(&j), Err(Ok(err(Error::RachaVacia))));
}

#[test]
fn puntos_triangulares() {
    assert_eq!(puntos_por_racha(0), 0);
    assert_eq!(puntos_por_racha(1), 1);
    assert_eq!(puntos_por_racha(5), 15);
    assert_eq!(puntos_por_racha(10), 55);
}

#[test]
fn ttl_partida_temporal_y_stats_persistentes() {
    let (env, c, id, j) = setup();
    c.empezar(&j);
    env.as_contract(&id, || {
        let ttl = env
            .storage()
            .temporary()
            .get_ttl(&DataKey::Partida(j.clone()));
        assert_eq!(ttl, PARTIDA_TTL);
        let ttl_stats = env
            .storage()
            .persistent()
            .get_ttl(&DataKey::Stats(j.clone()));
        assert_eq!(ttl_stats, STATS_TTL);
    });
}

#[test]
fn cada_jugada_recongela_la_partida() {
    let (env, c, id, j) = setup();
    c.empezar(&j);
    // Gastamos casi toda la vida de la partida...
    avanzar(&env, PARTIDA_TTL - 10);
    let mesa = c.partida(&j).expect("sigue viva");
    let r = c.adivinar(&j, &(mesa.carta <= 7));
    if r.resultado != Resultado::Fallo {
        // ...y la jugada la vuelve a dejar con la vida completa.
        env.as_contract(&id, || {
            let ttl = env
                .storage()
                .temporary()
                .get_ttl(&DataKey::Partida(j.clone()));
            assert_eq!(ttl, PARTIDA_TTL);
        });
    }
}

#[test]
fn la_racha_se_derrite_si_no_juegas() {
    let (env, c, _id, j) = setup();
    c.empezar(&j);
    assert!(c.partida(&j).is_some());
    avanzar(&env, PARTIDA_TTL + 1);
    // La red borró la entrada temporal: la racha se derritió.
    assert_eq!(c.partida(&j), None);
    assert_eq!(c.try_adivinar(&j, &true), Err(Ok(err(Error::SinPartida))));
    // Pero puedes volver a empezar, y tus estadísticas siguen ahí.
    c.empezar(&j);
    assert_eq!(c.stats(&j).partidas, 2);
}

#[test]
fn stats_se_renuevan_al_jugar() {
    let (env, c, id, j) = setup();
    c.empezar(&j);
    // Pasan 20 días: quedan menos de 14 de vida -> la siguiente jugada renueva.
    avanzar(&env, 20 * 17_280);
    c.empezar(&j);
    env.as_contract(&id, || {
        let ttl = env
            .storage()
            .persistent()
            .get_ttl(&DataKey::Stats(j.clone()));
        assert_eq!(ttl, STATS_TTL);
    });
}
