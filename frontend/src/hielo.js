// Medidor de hielo: muestra cuánto le queda a la partida antes de que la
// red borre la entrada temporal. Usa el TTL real (liveUntilLedgerSeq) que
// devuelve getLedgerEntries, y entre consultas interpola con ~5 s/ledger.
import { PARTIDA_TTL, SEGUNDOS_POR_LEDGER } from "./config.js";
import { hieloDePartida } from "./stellar.js";

const CONSULTA_MS = 20_000;

export function crearHielo({ caja, texto, relleno, alDerretirse }) {
  let jugador = null;
  let restanteBase = 0;
  let medidoEn = 0;
  let tic = null;
  let consulta = null;

  function pintar() {
    const transcurridos = (Date.now() - medidoEn) / 1000 / SEGUNDOS_POR_LEDGER;
    const restante = Math.max(0, restanteBase - transcurridos);
    const segundos = Math.round(restante * SEGUNDOS_POR_LEDGER);
    const mm = Math.floor(segundos / 60);
    const ss = String(segundos % 60).padStart(2, "0");
    texto.textContent = `${Math.ceil(restante)} ledgers · ~${mm}:${ss}`;
    relleno.style.width = `${Math.min(100, (restante / PARTIDA_TTL) * 100)}%`;
    caja.classList.toggle("critico", restante < PARTIDA_TTL * 0.25);
    if (restante <= 0) consultar();
  }

  async function consultar() {
    if (!jugador) return;
    try {
      const { ledgerActual, vivaHasta } = await hieloDePartida(jugador);
      if (!jugador) return;
      if (vivaHasta === null || vivaHasta < ledgerActual) {
        parar();
        alDerretirse();
        return;
      }
      restanteBase = vivaHasta - ledgerActual + 1;
      medidoEn = Date.now();
      pintar();
    } catch (e) {
      console.warn("No se pudo leer el TTL", e);
    }
  }

  function iniciar(cuenta) {
    parar();
    jugador = cuenta;
    caja.hidden = false;
    // Optimista: una jugada recién hecha deja el hielo completo.
    restanteBase = PARTIDA_TTL;
    medidoEn = Date.now();
    pintar();
    tic = setInterval(pintar, 1000);
    consulta = setInterval(consultar, CONSULTA_MS);
    consultar();
  }

  function parar() {
    jugador = null;
    clearInterval(tic);
    clearInterval(consulta);
    caja.hidden = true;
  }

  return { iniciar, parar };
}
