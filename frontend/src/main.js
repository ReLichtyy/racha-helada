import "./style.css";
import { CONTRACT_ID, EXPLORER } from "./config.js";
import { args, invocar, leer, mensajeError } from "./stellar.js";
import { conectar, firmador, reconectar } from "./wallet.js";
import { crearHielo } from "./hielo.js";
import { cuentaInvitado } from "./invitado.js";

const $ = (id) => document.getElementById(id);
const ui = {
  conectar: $("btn-conectar"),
  invitado: $("switch-invitado"),
  direccion: $("direccion"),
  empezar: $("btn-empezar"),
  alta: $("btn-alta"),
  baja: $("btn-baja"),
  plantarse: $("btn-plantarse"),
  accionesJuego: $("acciones-juego"),
  accionesInicio: $("acciones-inicio"),
  carta: $("carta"),
  racha: $("racha"),
  botin: $("botin"),
  mensaje: $("mensaje"),
  historial: $("historial"),
  probAlta: $("prob-alta"),
  probBaja: $("prob-baja"),
};

const estado = {
  jugador: null,
  firmar: null, // función que firma XDR (Freighter o cuenta invitada)
  partida: null, // { carta, racha, inicio } o null
  ocupado: false,
};

const hielo = crearHielo({
  caja: $("hielo"),
  texto: $("hielo-texto"),
  relleno: $("hielo-relleno"),
  alDerretirse: () => {
    const racha = estado.partida?.racha ?? 0;
    estado.partida = null;
    ui.carta.classList.add("derretida");
    pintarMesa();
    mensaje(
      racha > 0
        ? `Tu racha de ${racha} se derritió. La red borró la partida por inactividad.`
        : "Tu partida se derritió por inactividad.",
      "fallo",
    );
  },
});

const RESULTADO = { 0: "acierto", 1: "empate", 2: "fallo" };
const PALOS = ["♠", "♥", "♦", "♣"];

export const puntosPorRacha = (n) => (n * (n + 1)) / 2;
const nombreCarta = (n) => ({ 1: "A", 11: "J", 12: "Q", 13: "K" })[n] ?? String(n);
const corta = (g) => `${g.slice(0, 4)}…${g.slice(-4)}`;

function mensaje(texto, tipo = "") {
  ui.mensaje.textContent = texto;
  ui.mensaje.className = `mensaje ${tipo}`;
}

function pintarCarta(valor, animar = true) {
  const c = ui.carta;
  c.className = "carta";
  if (!valor) {
    c.classList.add("carta-vacia");
    c.querySelector(".centro").textContent = "?";
    c.querySelectorAll(".esquina").forEach((e) => (e.textContent = ""));
    return;
  }
  const palo = PALOS[(valor + (estado.partida?.racha ?? 0)) % 4];
  if (palo === "♥" || palo === "♦") c.classList.add("roja");
  c.querySelector(".centro").textContent = nombreCarta(valor);
  c.querySelectorAll(".esquina").forEach((e) => (e.textContent = `${nombreCarta(valor)}\n${palo}`));
  c.setAttribute("aria-label", `Carta en la mesa: ${nombreCarta(valor)}`);
  if (animar) {
    void c.offsetWidth;
    c.classList.add("volteo");
  }
}

function pintarMesa() {
  const p = estado.partida;
  const jugando = Boolean(p);
  ui.accionesJuego.hidden = !jugando || !estado.jugador;
  ui.accionesInicio.hidden = jugando;
  ui.racha.textContent = p ? p.racha : 0;
  ui.botin.textContent = `${puntosPorRacha(p?.racha ?? 0)} pts`;

  if (p) {
    const alta = Math.round(((13 - p.carta) / 13) * 100);
    const baja = Math.round(((p.carta - 1) / 13) * 100);
    ui.probAlta.textContent = `${alta}%`;
    ui.probBaja.textContent = `${baja}%`;
    ui.plantarse.textContent = p.racha > 0
      ? `Plantarme (+${puntosPorRacha(p.racha)})`
      : "Plantarme";
  }
  bloquear(estado.ocupado);
}

function bloquear(si) {
  estado.ocupado = si;
  document.body.classList.toggle("ocupado", si);
  ui.empezar.disabled = si || !estado.jugador;
  ui.alta.disabled = si || estado.partida?.carta === 13;
  ui.baja.disabled = si || estado.partida?.carta === 1;
  ui.plantarse.disabled = si || !(estado.partida?.racha > 0);
  ui.conectar.disabled = si || ui.invitado.checked;
  ui.invitado.disabled = si;
}

function anotar(jugada) {
  const li = document.createElement("li");
  const tipo = RESULTADO[jugada.resultado];
  li.className = tipo;
  li.textContent = `${nombreCarta(jugada.anterior)}→${nombreCarta(jugada.nueva)}`;
  ui.historial.append(li);
}

async function refrescarJugador() {
  if (!estado.jugador) return;
  const [partida, stats] = await Promise.all([
    leer("partida", args.jugador(estado.jugador)),
    leer("stats", args.jugador(estado.jugador)),
  ]);
  estado.partida = partida;
  pintarStats(stats);
  pintarCarta(partida?.carta ?? null, false);
  pintarMesa();
  if (partida) {
    hielo.iniciar(estado.jugador);
    mensaje("Tienes una partida viva. ¿Más alta o más baja?");
  } else {
    hielo.parar();
    mensaje("Empieza una partida cuando quieras.");
  }
}

function pintarStats(s) {
  $("s-puntos").textContent = s.puntos;
  $("s-mejor").textContent = s.mejor_racha;
  $("s-partidas").textContent = s.partidas;
  $("s-plantadas").textContent = s.plantadas;
}

async function refrescarGlobal() {
  try {
    const [record, totales] = await Promise.all([leer("record"), leer("totales")]);
    $("record").textContent = record
      ? `Racha de ${record.racha} por ${corta(record.jugador)}${record.jugador === estado.jugador ? " (¡tú!)" : ""}`
      : "Nadie se ha plantado todavía. ¡Sé el primero!";
    $("totales").textContent = `${totales.partidas} partidas · ${totales.jugadas} cartas jugadas`;
  } catch (e) {
    $("record").textContent = "No se pudo leer el récord.";
    console.error(e);
  }
}

async function accion(metodo, texto, ...extra) {
  if (!estado.jugador) {
    mensaje("Primero conecta tu wallet.", "fallo");
    return undefined;
  }
  bloquear(true);
  mensaje(ui.invitado.checked ? `${texto}…` : `${texto} — firma en Freighter…`);
  try {
    const firmar = estado.firmar;
    const envoltorio = async (x) => {
      const firmada = await firmar(x);
      mensaje("Esperando a la red de Stellar…");
      return firmada;
    };
    const { valor } = await invocar(
      estado.jugador, envoltorio, metodo, args.jugador(estado.jugador), ...extra,
    );
    return valor;
  } catch (e) {
    mensaje(mensajeError(e), "fallo");
    console.error(e);
    await refrescarJugador().catch(() => {});
    return undefined;
  } finally {
    bloquear(false);
  }
}

async function empezar() {
  const partida = await accion("empezar", "Repartiendo carta");
  if (!partida) return;
  estado.partida = partida;
  ui.historial.replaceChildren();
  pintarCarta(partida.carta);
  pintarMesa();
  hielo.iniciar(estado.jugador);
  mensaje("¿La siguiente será más alta o más baja?");
  refrescarStats();
  refrescarGlobal();
}

async function adivinar(masAlta) {
  const j = await accion("adivinar", masAlta ? "Apostando a más alta" : "Apostando a más baja", args.bool(masAlta));
  if (!j) return;
  anotar(j);
  const tipo = RESULTADO[j.resultado];
  if (tipo === "fallo") {
    estado.partida = null;
    hielo.parar();
    pintarCarta(j.nueva);
    mensaje(`Salió ${nombreCarta(j.nueva)}. ¡Se rompió la racha! Inténtalo de nuevo.`, "fallo");
  } else {
    estado.partida = { ...estado.partida, carta: j.nueva, racha: j.racha };
    hielo.iniciar(estado.jugador); // cada jugada recongela la partida
    pintarCarta(j.nueva);
    mensaje(
      tipo === "acierto"
        ? `¡Salió ${nombreCarta(j.nueva)}! Racha de ${j.racha}.`
        : `Salió ${nombreCarta(j.nueva)} otra vez: empate, tu racha sigue en ${j.racha}.`,
      tipo,
    );
  }
  pintarMesa();
  refrescarStats();
  refrescarGlobal();
}

async function plantarse() {
  const racha = estado.partida?.racha ?? 0;
  const ganados = await accion("plantarse", "Plantándote");
  if (ganados === undefined) return;
  estado.partida = null;
  hielo.parar();
  pintarCarta(null, false);
  pintarMesa();
  mensaje(`Te plantaste con racha ${racha}: +${ganados} puntos guardados para siempre (bueno, ~30 días renovables).`, "acierto");
  refrescarStats();
  refrescarGlobal();
}

async function refrescarStats() {
  if (!estado.jugador) return;
  try {
    pintarStats(await leer("stats", args.jugador(estado.jugador)));
  } catch (e) {
    console.error(e);
  }
}

async function alConectar(direccion, firmar = firmador(direccion), invitado = false) {
  hielo.parar();
  estado.jugador = direccion;
  estado.firmar = firmar;
  estado.partida = null;
  ui.historial.replaceChildren();
  ui.direccion.classList.toggle("invitado", invitado);
  ui.direccion.textContent = corta(direccion);
  ui.direccion.title = direccion;
  ui.direccion.hidden = false;
  ui.conectar.textContent = invitado ? "Conectar Freighter" : "Cambiar cuenta";
  await refrescarJugador();
  refrescarGlobal();
}

ui.conectar.addEventListener("click", async () => {
  try {
    await alConectar(await conectar());
  } catch (e) {
    mensaje(mensajeError(e), "fallo");
  }
});
function desconectar() {
  hielo.parar();
  Object.assign(estado, { jugador: null, firmar: null, partida: null });
  ui.direccion.hidden = true;
  ui.conectar.textContent = "Conectar Freighter";
  ui.historial.replaceChildren();
  pintarCarta(null, false);
  ["s-puntos", "s-mejor", "s-partidas", "s-plantadas"].forEach((id) => ($(id).textContent = "—"));
  pintarMesa();
}

ui.invitado.addEventListener("change", async () => {
  if (!ui.invitado.checked) {
    desconectar();
    mensaje("Modo invitado apagado. Conecta Freighter para jugar con tu cuenta.");
    const d = await reconectar().catch(() => null);
    if (d) await alConectar(d);
    return;
  }
  bloquear(true);
  try {
    const cuenta = await cuentaInvitado((t) => mensaje(t));
    bloquear(false);
    await alConectar(cuenta.direccion, cuenta.firmar, true);
    if (!estado.partida) mensaje("Modo invitado listo: juegas con una cuenta de Testnet creada para ti.");
  } catch (e) {
    ui.invitado.checked = false;
    mensaje(mensajeError(e), "fallo");
  } finally {
    bloquear(false);
  }
});
ui.empezar.addEventListener("click", empezar);
ui.alta.addEventListener("click", () => adivinar(true));
ui.baja.addEventListener("click", () => adivinar(false));
ui.plantarse.addEventListener("click", plantarse);

const link = $("link-contrato");
link.href = `${EXPLORER}/contract/${CONTRACT_ID}`;
link.textContent = corta(CONTRACT_ID);

pintarMesa();
refrescarGlobal();
reconectar()
  .then((d) => d && alConectar(d))
  .catch(() => {});
