// Bot de prueba: juega partidas reales en Testnet usando el mismo cliente
// que el frontend (src/stellar.js), firmando con una clave local.
// Uso: SECRET=S... node scripts/partida-bot.mjs [jugadas]
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE } from "../src/config.js";
import { args, invocar, leer, hieloDePartida } from "../src/stellar.js";

const kp = Keypair.fromSecret(process.env.SECRET);
const yo = kp.publicKey();
const firmar = async (x) => {
  const tx = TransactionBuilder.fromXDR(x, NETWORK_PASSPHRASE);
  tx.sign(kp);
  return tx.toXDR();
};
const N = Number(process.argv[2] ?? 6);
const nombres = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

for (let i = 0; i < N; i++) {
  let p = await leer("partida", args.jugador(yo));
  if (!p) {
    p = (await invocar(yo, firmar, "empezar", args.jugador(yo))).valor;
    console.log(`nueva partida, carta ${nombres[p.carta]}`);
  }
  const hielo = await hieloDePartida(yo);
  if (p.racha >= 3) {
    const { valor } = await invocar(yo, firmar, "plantarse", args.jugador(yo));
    console.log(`plantado con racha ${p.racha}: +${valor} pts`);
    continue;
  }
  const masAlta = p.carta <= 7;
  const { valor: j, hash } = await invocar(yo, firmar, "adivinar", args.jugador(yo), args.bool(masAlta));
  console.log(
    `${nombres[j.anterior]} -> ${nombres[j.nueva]} (${masAlta ? "alta" : "baja"}) =`,
    ["acierto", "empate", "fallo"][j.resultado], `racha ${j.racha}`,
    `| hielo ${hielo.vivaHasta - hielo.ledgerActual} ledgers | ${hash.slice(0, 8)}`,
  );
}
console.log("stats", await leer("stats", args.jugador(yo)));
console.log("record", await leer("record"));
