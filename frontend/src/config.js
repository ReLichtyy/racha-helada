import { Networks } from "@stellar/stellar-sdk";

export const CONTRACT_ID = "CA2GSKQUIV74MTR2GKLLUMEXHCNO5MKTCTCLOMOART7FQQPU7FI2X5ET";
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const EXPLORER = "https://stellar.expert/explorer/testnet";

// Debe coincidir con PARTIDA_TTL del contrato (se confirma on-chain al cargar).
export const PARTIDA_TTL = 120;
// Segundos aproximados por ledger en testnet.
export const SEGUNDOS_POR_LEDGER = 5;
