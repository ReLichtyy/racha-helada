# ❄ Racha Helada

> Adivina si la siguiente carta es más alta o más baja; tu racha vive en hielo y se derrite si dejas de jugar.

Minijuego *alto o bajo* 100 % on-chain en **Stellar Testnet** (contrato Soroban en Rust) con un frontend web que se juega desde **Freighter**.

| | |
|---|---|
| 🎮 **Jugar** | **https://relichtyy.github.io/racha-helada/** |
| 📜 **Contrato (Testnet)** | [`CC4LS6LLU5MCGYX362NPEVCQPN346URAS6DLM53PLSFOLA3IRWW2GGXE`](https://stellar.expert/explorer/testnet/contract/CC4LS6LLU5MCGYX362NPEVCQPN346URAS6DLM53PLSFOLA3IRWW2GGXE) |
| 🌐 Red | Test SDF Network ; September 2015 |

---

## Cómo conectarte

Hay dos formas de jugar. Las dos son **on-chain en Testnet** y usan el mismo contrato y las mismas reglas.

### Opción A · Rápida, sin instalar nada (modo invitado)

1. Abre **https://relichtyy.github.io/racha-helada/**.
2. Activa el switch **«Jugar sin wallet»** (arriba a la derecha).
3. Espera unos segundos: la página crea una cuenta de Testnet en tu navegador y la fondea con **Friendbot**. Verás `Invitado · GXXX…` junto al switch.
4. Pulsa **Empezar partida** y juega. No hay ventanas de firma: la cuenta invitada firma sola.

Notas:
- La clave de la cuenta invitada se guarda en el `localStorage` de tu navegador para que conserves tus puntos al volver. Es una cuenta **solo de Testnet**, sin valor real. Si borras los datos del sitio o usas modo privado, se crea una nueva.
- Si apagas el switch vuelves al modo con Freighter.

### Opción B · Con tu wallet Freighter

1. Instala la extensión **[Freighter](https://freighter.app)** (Chrome, Brave, Edge o Firefox) y crea o importa una cuenta. Guarda tu frase de recuperación.
2. En Freighter abre **⚙ Ajustes → Red** y elige **Testnet**.
3. Fondea la cuenta: en Freighter pulsa **Fund with Friendbot**, o abre `https://friendbot.stellar.org/?addr=TU_DIRECCION_G`. Recibes 10 000 XLM de prueba para pagar las comisiones.
4. Abre el juego y pulsa **Conectar Freighter**. Acepta el permiso para el sitio.
5. Arriba a la derecha aparece tu dirección (`GABC…WXYZ`). Ya puedes **Empezar partida**.
6. Cada jugada abre una ventana de Freighter: revisa y pulsa **Firmar**. La transacción tarda ~5 s (un ledger).

Problemas comunes:

| Mensaje | Solución |
|---|---|
| «No encontramos Freighter» | Instala la extensión y recarga, o usa «Jugar sin wallet». |
| «Tu Freighter no está en Testnet» | Ajustes → Red → Testnet. |
| `Account not found` / la transacción falla al enviar | La cuenta no tiene fondos en Testnet: usa Friendbot (paso 3). |
| «Firma cancelada en la wallet» | Rechazaste la firma; vuelve a pulsar la jugada. |
| «No hay partida… tu racha se derritió» | Pasó ~1 hora sin jugar y la red borró la partida. Empieza otra. |

## Cómo se juega

1. Conéctate (ver arriba): con Freighter o con el switch «Jugar sin wallet».
2. **Empezar partida**: el contrato reparte una carta al azar (A = 1 … K = 13).
3. Apuesta **▲ Más alta** o **▼ Más baja**. Debajo de cada botón ves la probabilidad real de acertar.
   - **Acierto** → tu racha sube 1 y la nueva carta queda en la mesa.
   - **Empate** (sale la misma carta) → no ganas ni pierdes.
   - **Fallo** → la racha se rompe y la partida se borra.
4. **Plántate** cuando quieras: tu racha *n* se convierte en **1 + 2 + … + n puntos** permanentes (racha 3 = 6 pts, racha 5 = 15 pts, racha 10 = 55 pts). Cuanto más arriesgas, mucho más ganas… o lo pierdes todo.
5. **El hielo**: tu partida vive en almacenamiento *temporal*. Si pasa ~1 hora sin que juegues, la red la borra sola y tu racha **se derrite**. El medidor azul te muestra en vivo cuántos ledgers le quedan, leído directamente del TTL de la entrada en la red.
6. La mejor racha plantada entra al **récord global**.

Todo lo decide el contrato: la carta se genera con el PRNG de Soroban dentro de la transacción, y las reglas (comparación, racha, puntos, récord) viven on-chain. El frontend solo muestra lo que el contrato devuelve.

## Cómo usé el TTL (y por qué)

Cada dato vive en el tipo de almacenamiento que corresponde a **cuánto debe durar** y se extiende solo cuando hace falta:

| Dato | Almacenamiento | TTL | Por qué |
|---|---|---|---|
| `Partida(jugador)` → carta en mesa, racha, ledger de inicio | **Temporary** | **720 ledgers (~1 h)**, se renueva al máximo en **cada jugada** | Es estado efímero. Si el jugador se va, no tiene sentido pagar por guardarlo: la red lo borra gratis. Ese borrado **es una mecánica del juego**: la racha "se derrite". |
| `Stats(jugador)` → puntos, mejor racha, partidas, plantadas, perdidas, jugadas | **Persistent** | Si le quedan < **14 días**, se extiende a **30 días** en cada partida/jugada | Es el progreso del jugador: no debe perderse mientras siga activo. El umbral evita pagar renta en cada transacción. Si alguien deja de jugar meses, la entrada se archiva (no se pierde: se puede restaurar). |
| `Record` y `Totales` (globales) | **Instance** | Umbral **14 días** → **30 días** en cada llamada que escribe | Viven con el contrato; sin la instancia el juego no funciona, así que cualquier jugador la mantiene viva al jugar. |

Detalles que importan:

- **720 no es un número al azar**: es el `min_temporary_ttl` de Testnet (`stellar network settings`). Una primera versión usaba 120 ledgers y el `extend_ttl` no hacía nada, porque la red ya asigna 720 a toda entrada temporal nueva. Lo detecté leyendo el TTL real desde el frontend y lo corregí (los tests usan la misma configuración de red).
- `extend_ttl(clave, PARTIDA_TTL, PARTIDA_TTL)`: umbral igual a la vida total, así **cada jugada recongela** la partida a ~1 hora completa.
- Fallar o plantarse **borra** la partida explícitamente (`remove`): no se deja basura esperando expirar.
- El frontend lee el `liveUntilLedgerSeq` de la entrada `Partida` con `getContractData` y lo convierte en el medidor de hielo; cuando llega a 0 confirma on-chain que la entrada desapareció.
- Los tests cubren: TTL inicial de partida y stats, que una jugada recongela la partida, que la partida **desaparece al expirar** (y que las stats sobreviven) y que las stats/instancia se renuevan cuando bajan del umbral.

## Contrato

`contracts/racha-helada/src/lib.rs`

| Función | Auth | Qué hace |
|---|---|---|
| `empezar(jugador) -> Partida` | jugador | Reparte la primera carta. Error `PartidaEnCurso` si ya hay una viva. |
| `adivinar(jugador, mas_alta: bool) -> Jugada` | jugador | Saca la siguiente carta y aplica la regla. Devuelve `{anterior, nueva, resultado, racha}` (`resultado`: 0 acierto, 1 empate, 2 fallo). |
| `plantarse(jugador) -> u32` | jugador | Convierte la racha en puntos y actualiza el récord. Error `RachaVacia` con racha 0. |
| `partida(jugador) -> Option<Partida>` | — | Partida viva (o `None` si no hay o se derritió). |
| `stats(jugador) -> Stats` | — | Estadísticas permanentes. |
| `record() -> Option<Record>` | — | Mejor racha plantada y quién la tiene. |
| `totales() -> Totales` | — | Partidas y cartas jugadas en total. |
| `ttl_partida() -> u32` | — | Vida de la partida en ledgers (720). |

Errores: `1 PartidaEnCurso`, `2 SinPartida`, `3 RachaVacia`. Eventos: `jugada` y `plantado`.

**Aleatoriedad y simulación.** Soroban simula antes de enviar, y el PRNG de la simulación no es el de la ejecución real. Por eso:

- todas las ramas de `adivinar` escriben las mismas claves (partida, stats, instancia), así el *footprint* simulado sirve para cualquier carta que salga;
- el frontend añade margen de CPU/bytes/fee (`conMargen` en `frontend/src/stellar.js`), porque un acierto paga renta al recongelar la partida y un fallo no;
- no se puede "simular hasta ganar": la carta real se decide al ejecutar en el ledger.

Es aleatoriedad suficiente para un juego sin dinero en Testnet; para apuestas reales haría falta commit-reveal u oráculo.

## Estructura

```
contracts/racha-helada/   contrato Soroban (lib.rs + test.rs)
frontend/                 Vite + @stellar/stellar-sdk + @stellar/freighter-api
  src/stellar.js          lecturas, invocaciones firmadas y lectura de TTL
  src/wallet.js           Freighter (conexión, red, firma)
  src/invitado.js         modo invitado: cuenta de Testnet local + Friendbot
  src/hielo.js            medidor de hielo (TTL en vivo)
  src/main.js             lógica de la interfaz
  scripts/partida-bot.mjs bot que juega en Testnet con el mismo cliente
docs/                     build publicado en GitHub Pages
scripts/deploy.sh         compilar + optimizar + desplegar
```

## Correrlo localmente

Requisitos: Rust con target `wasm32v1-none`, [Stellar CLI](https://developers.stellar.org/docs/tools/cli), Node 20+.

```bash
# Tests del contrato (11 tests)
cargo test

# Compilar y desplegar (crea un contrato nuevo)
./scripts/deploy.sh <identidad-de-stellar-cli>
#   en Windows sin MSVC: RUST_TOOLCHAIN=stable-x86_64-pc-windows-gnu ./scripts/deploy.sh

# Frontend
cd frontend
npm install
npm run dev        # http://localhost:5173
npm run build      # genera ../docs

# Bot de prueba contra Testnet
SECRET=S... npm run bot
```

Jugar desde la CLI:

```bash
C=CC4LS6LLU5MCGYX362NPEVCQPN346URAS6DLM53PLSFOLA3IRWW2GGXE
stellar contract invoke --id $C --source yo --network testnet -- empezar --jugador yo
stellar contract invoke --id $C --source yo --network testnet -- adivinar --jugador yo --mas_alta true
stellar contract invoke --id $C --source yo --network testnet -- plantarse --jugador yo
stellar contract invoke --id $C --source yo --network testnet --send=no -- stats --jugador yo
```
