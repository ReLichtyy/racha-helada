// Conexión con Freighter (https://freighter.app).
import {
  getAddress,
  getNetworkDetails,
  isAllowed,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import { NETWORK_PASSPHRASE } from "./config.js";

export async function hayFreighter() {
  try {
    const r = await isConnected();
    return Boolean(r?.isConnected);
  } catch {
    return false;
  }
}

async function revisarRed() {
  const red = await getNetworkDetails();
  if (red?.networkPassphrase && red.networkPassphrase !== NETWORK_PASSPHRASE) {
    throw new Error("Tu Freighter no está en Testnet. Cámbiala en Ajustes → Red.");
  }
}

/** Pide acceso y devuelve la dirección G… del jugador. */
export async function conectar() {
  if (!(await hayFreighter())) {
    throw new Error("No encontramos Freighter. Instálala desde freighter.app o activa «Jugar sin wallet».");
  }
  const r = await requestAccess();
  if (r.error) throw new Error(r.error.message ?? String(r.error));
  await revisarRed();
  return r.address;
}

/** Reconecta en silencio si el sitio ya tenía permiso. */
export async function reconectar() {
  if (!(await hayFreighter())) return null;
  const permitido = await isAllowed();
  if (!permitido?.isAllowed) return null;
  const r = await getAddress();
  return r.address || null;
}

/** Devuelve una función que firma XDR con la cuenta dada. */
export function firmador(address) {
  return async (txXdr) => {
    await revisarRed();
    const r = await signTransaction(txXdr, {
      networkPassphrase: NETWORK_PASSPHRASE,
      address,
    });
    if (r.error) throw new Error(r.error.message ?? String(r.error));
    return r.signedTxXdr;
  };
}
