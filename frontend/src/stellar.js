// Capa fina sobre Soroban RPC: lecturas simuladas, invocaciones firmadas
// con la wallet y lectura del TTL de la partida (el "hielo").
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import { CONTRACT_ID, NETWORK_PASSPHRASE, RPC_URL } from "./config.js";

export const server = new rpc.Server(RPC_URL);
const contract = new Contract(CONTRACT_ID);

// Cuenta ficticia para simular lecturas sin necesitar wallet.
const LECTOR = new Account(Keypair.random().publicKey(), "0");

const ERRORES = {
  1: "Ya tienes una partida en curso.",
  2: "No hay partida: nunca empezaste o tu racha se derritió.",
  3: "Necesitas al menos 1 acierto para plantarte.",
};

export function mensajeError(e) {
  const txt = String(e?.message ?? e);
  const m = txt.match(/Error\(Contract, #(\d+)\)/);
  if (m && ERRORES[m[1]]) return ERRORES[m[1]];
  if (/User declined|rejected/i.test(txt)) return "Firma cancelada en la wallet.";
  return txt.length > 180 ? txt.slice(0, 180) + "…" : txt;
}

const addr = (g) => new Address(g).toScVal();

function construir(fuente, metodo, args) {
  return new TransactionBuilder(fuente, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(metodo, ...args))
    .setTimeout(60)
    .build();
}

/** Llama una función de solo lectura y devuelve el valor nativo. */
export async function leer(metodo, ...args) {
  const sim = await server.simulateTransaction(construir(LECTOR, metodo, args));
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return sim.result ? scValToNative(sim.result.retval) : null;
}

/**
 * `adivinar` usa aleatoriedad: la simulación puede salir "fallo" y la
 * ejecución real "acierto" (que además paga renta por recongelar la
 * partida). Damos margen a los recursos para que ambas ramas quepan.
 */
function conMargen(sim) {
  const datos = sim.transactionData;
  const r = datos.build().resources;
  // Según la versión del XDR, los campos son propiedades o accesores.
  const v = (campo) => Number(typeof r[campo] === "function" ? r[campo]() : r[campo]);
  datos.setResources(
    Math.ceil(v("instructions") * 1.5) + 500_000,
    v("diskReadBytes") + 1_000,
    v("writeBytes") + 1_000,
  );
  datos.setResourceFee(BigInt(sim.minResourceFee) * 2n + 200_000n);
  return sim;
}

/** Invoca una función firmando con la wallet. Devuelve el valor de retorno. */
export async function invocar(jugador, firmar, metodo, ...args) {
  const cuenta = await server.getAccount(jugador);
  const tx = construir(cuenta, metodo, args);
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);

  const lista = rpc.assembleTransaction(tx, conMargen(sim)).build();
  const firmada = await firmar(lista.toXDR());
  const envio = await server.sendTransaction(
    TransactionBuilder.fromXDR(firmada, NETWORK_PASSPHRASE),
  );
  if (envio.status === "ERROR") {
    throw new Error("La red rechazó la transacción: " + envio.errorResult?.result().switch().name);
  }

  const final = await server.pollTransaction(envio.hash, { attempts: 30 });
  if (final.status !== "SUCCESS") {
    throw new Error(`Transacción ${final.status} (${envio.hash.slice(0, 8)}…)`);
  }
  return {
    valor: final.returnValue ? scValToNative(final.returnValue) : null,
    hash: envio.hash,
  };
}

export const args = {
  jugador: addr,
  bool: (b) => nativeToScVal(b, { type: "bool" }),
};

/**
 * Lee directamente la entrada temporal Partida(jugador) para saber en qué
 * ledger se derrite (liveUntilLedgerSeq) y el ledger actual.
 */
export async function hieloDePartida(jugador) {
  // DataKey::Partida(Address) se codifica como Vec[Symbol("Partida"), Address].
  const clave = nativeToScVal(["Partida", jugador], { type: ["symbol", "address"] });
  const { sequence: ledgerActual } = await server.getLatestLedger();
  try {
    const entrada = await server.getContractData(CONTRACT_ID, clave, rpc.Durability.Temporary);
    return { ledgerActual, vivaHasta: entrada.liveUntilLedgerSeq ?? null };
  } catch {
    // No existe: nunca se abrió, se perdió o ya se derritió.
    return { ledgerActual, vivaHasta: null };
  }
}
