// Modo invitado: juega sin instalar ninguna wallet.
// Crea una cuenta desechable de TESTNET en el navegador, la fondea con
// Friendbot y firma las transacciones localmente. Sigue siendo on-chain:
// el contrato aplica las mismas reglas.
import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE } from "./config.js";
import { server } from "./stellar.js";

const CLAVE = "racha-helada:invitado";
const FRIENDBOT = "https://friendbot.stellar.org";

function guardada() {
  try {
    const s = localStorage.getItem(CLAVE);
    return s ? Keypair.fromSecret(s) : null;
  } catch {
    return null;
  }
}

function guardar(kp) {
  try {
    localStorage.setItem(CLAVE, kp.secret());
  } catch {
    // Sin almacenamiento (modo privado): la cuenta dura lo que dure la pestaña.
  }
}

let enMemoria = null;

async function existe(direccion) {
  try {
    await server.getAccount(direccion);
    return true;
  } catch {
    return false;
  }
}

/**
 * Devuelve { direccion, firmar } de la cuenta invitada, creándola y
 * fondeándola en Testnet si hace falta. `avisar` recibe mensajes de progreso.
 */
export async function cuentaInvitado(avisar = () => {}) {
  let kp = enMemoria ?? guardada();
  if (!kp) {
    kp = Keypair.random();
    guardar(kp);
  }
  enMemoria = kp;

  if (!(await existe(kp.publicKey()))) {
    avisar("Creando tu cuenta de invitado en Testnet (Friendbot)…");
    const r = await fetch(`${FRIENDBOT}?addr=${encodeURIComponent(kp.publicKey())}`);
    if (!r.ok && !(await existe(kp.publicKey()))) {
      throw new Error("Friendbot no respondió. Intenta de nuevo en unos segundos.");
    }
  }

  return {
    direccion: kp.publicKey(),
    firmar: async (txXdr) => {
      const tx = TransactionBuilder.fromXDR(txXdr, NETWORK_PASSPHRASE);
      tx.sign(kp);
      return tx.toXDR();
    },
  };
}
