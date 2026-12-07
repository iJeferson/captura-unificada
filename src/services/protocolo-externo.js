"use strict";

/**
 * Decide se uma URL deve ser entregue ao Windows, como o Chrome faz ao
 * acionar o BCC.exe pelo protocolo registrado na máquina.
 * Esquemas do próprio navegador continuam dentro do aplicativo.
 * @module services/protocolo-externo
 */

/** Esquemas que o Chromium resolve sozinho. Não são o atalho do BCC. */
const ESQUEMAS_DO_NAVEGADOR = new Set([
  "http",
  "https",
  "about",
  "blob",
  "data",
  "file",
  "javascript",
  "vbscript",
  "chrome",
  "chrome-extension",
  "chrome-untrusted",
  "chrome-error",
  "devtools",
  "ws",
  "wss",
  "filesystem",
  "view-source",
]);

/** Atalhos do Windows que não são o componente de captura. */
const ESQUEMAS_BLOQUEADOS = new Set([
  "ms-msdt",
  "search-ms",
  "ms-officecmd",
  "shell",
]);

/**
 * @param {string} url
 * @returns {string}
 */
function esquemaDaUrl(url) {
  const texto = String(url ?? "").trim();
  const match = texto.match(/^([a-z][a-z0-9+.-]*):/i);
  return match ? match[1].toLowerCase() : "";
}

/**
 * URL que o Windows deve abrir no aplicativo registrado.
 * Vazio quando a navegação deve continuar dentro do Captura Unificada.
 * @param {string} url
 * @returns {string}
 */
function protocoloParaAbrirNoWindows(url) {
  const texto = String(url ?? "").trim();
  const esquema = esquemaDaUrl(texto);
  if (!esquema || esquema.length > 64) return "";
  if (ESQUEMAS_DO_NAVEGADOR.has(esquema) || ESQUEMAS_BLOQUEADOS.has(esquema)) return "";
  return texto;
}

module.exports = {
  esquemaDaUrl,
  protocoloParaAbrirNoWindows,
};
