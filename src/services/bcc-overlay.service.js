"use strict";

/**
 * Traz a janela do BCC para a frente do Captura Unificada quando o componente
 * de captura é acionado. O Electron maximizado segura o foco; o Windows não
 * deixa o BCC, já em execução, sobrepor a janela sozinho.
 * @module services/bcc-overlay.service
 */

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const logger = require("../utils/logger");

const AREA_MINIMA_CAPTURA = 480 * 320;
const INTERVALO_MS = 350;
const RAJADA_MS = 3000;

const SCRIPT = String.raw`
$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class BccOverlay {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr hObject);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern bool QueryFullProcessImageName(IntPtr hProcess, int dwFlags, StringBuilder lpExeName, ref int lpdwSize);
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  static EnumProc seguro;
  static bool EhBcc(uint pid) {
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return false;
    try {
      int n = 1024;
      StringBuilder sb = new StringBuilder(n);
      if (!QueryFullProcessImageName(p, 0, sb, ref n)) return false;
      string nome = sb.ToString();
      return nome.EndsWith("\\BCC.exe", StringComparison.OrdinalIgnoreCase);
    } finally { CloseHandle(p); }
  }
  public static string Listar() {
    StringBuilder saida = new StringBuilder();
    seguro = delegate (IntPtr h, IntPtr l) {
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      if (pid == 0 || !EhBcc(pid)) return true;
      RECT r;
      GetWindowRect(h, out r);
      StringBuilder titulo = new StringBuilder(512);
      GetWindowText(h, titulo, titulo.Capacity);
      string t = titulo.ToString().Replace("\r", " ").Replace("\n", " ").Replace("|", "/");
      saida.Append(h.ToInt64()).Append('|');
      saida.Append(IsWindowVisible(h) ? "1" : "0").Append('|');
      saida.Append(r.Right - r.Left).Append('|');
      saida.Append(r.Bottom - r.Top).Append('|');
      saida.Append(t).Append('\n');
      return true;
    };
    EnumWindows(seguro, IntPtr.Zero);
    if (saida.Length == 0) saida.Append('\n');
    return saida.ToString();
  }
  public static void Elevar(long id) {
    IntPtr h = new IntPtr(id);
    if (!IsWindow(h)) return;
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    if (IsIconic(h)) ShowWindow(h, 9); else ShowWindow(h, 5);
    SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040);
    SetForegroundWindow(h);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
  }
  public static void Soltar(long id) {
    IntPtr h = new IntPtr(id);
    if (!IsWindow(h)) return;
    SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0010);
  }
}
"@
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if ($line -eq "SAIR") { break }
  if ($line -eq "LIST") {
    $texto = [BccOverlay]::Listar()
    if ([string]::IsNullOrEmpty($texto.Trim())) { Write-Output "END" } else { Write-Output ($texto.TrimEnd()) ; Write-Output "END" }
    [Console]::Out.Flush()
    continue
  }
  if ($line.StartsWith("ELEVAR ")) {
    $id = 0L
    [void][long]::TryParse($line.Substring(7).Trim(), [ref]$id)
    if ($id -ne 0) { [BccOverlay]::Elevar($id) }
    continue
  }
  if ($line.StartsWith("SOLTAR ")) {
    $id = 0L
    [void][long]::TryParse($line.Substring(7).Trim(), [ref]$id)
    if ($id -ne 0) { [BccOverlay]::Soltar($id) }
  }
}
`;

function pareceCaptura(janela) {
  if (!janela || !janela.visivel) return false;
  const largura = Number(janela.largura) || 0;
  const altura = Number(janela.altura) || 0;
  if (largura * altura >= AREA_MINIMA_CAPTURA) return true;
  return /captura|digital|face|foto|assinatura|íris|iris|palma|biometr/i.test(String(janela.titulo || ""));
}

/**
 * Decide quais janelas do BCC devem cobrir o Captura Unificada.
 * A primeira leitura só memoriza o que já estava aberto.
 * @param {Map<string, {visivel: boolean, captura: boolean}>} anteriores
 * @param {Array<{hwnd: string, visivel: boolean, largura: number, altura: number, titulo: string}>} atuais
 * @param {{ inicial?: boolean, forcar?: boolean }} [opcoes]
 * @returns {{ elevar: string[], soltar: string[], proximos: Map<string, {visivel: boolean, captura: boolean}> }}
 */
function decidirSobreposicao(anteriores, atuais, opcoes) {
  const inicial = Boolean(opcoes && opcoes.inicial);
  const forcar = Boolean(opcoes && opcoes.forcar);
  const proximos = new Map();
  const elevar = [];
  const soltar = [];
  const ids = new Set();
  const base = anteriores || new Map();

  for (const janela of atuais || []) {
    const hwnd = String(janela.hwnd || "");
    if (!hwnd) continue;
    ids.add(hwnd);
    const captura = pareceCaptura(janela);
    const antes = base.get(hwnd);
    proximos.set(hwnd, { visivel: Boolean(janela.visivel), captura });
    if (!captura) {
      if (antes && antes.captura) soltar.push(hwnd);
      continue;
    }
    const acabouDeAparecer = !antes || !antes.captura;
    if (!inicial && (acabouDeAparecer || forcar)) elevar.push(hwnd);
  }

  for (const hwnd of base.keys()) {
    if (!ids.has(hwnd)) soltar.push(hwnd);
  }

  return { elevar, soltar, proximos };
}

/**
 * Pedido local que abre a interface de captura, não a consulta de status.
 * @param {{ url?: string, method?: string }} details
 * @returns {boolean}
 */
function pedidoAcionaInterface(details) {
  const url = String(details && details.url || "").toLowerCase();
  const method = String(details && details.method || "GET").toUpperCase();
  if (!url) return false;
  if (/status|version|ping|health|servicestatus|service-status/.test(url) && method === "GET") return false;
  if (method === "GET" && !/captur|start|open|show|acquire|enroll|foto|face|finger|digital|assinatura/.test(url)) {
    return false;
  }
  return method !== "OPTIONS" && method !== "HEAD";
}

let processo = null;
let fila = [];
let lendo = false;
let buffer = "";
let timer = null;
let ativo = false;
let anteriores = new Map();
let primeiraLeitura = true;
let forcarAte = 0;
let elevadosNaRajada = new Set();
let falhaAvisada = false;

function caminhoScript() {
  const dir = path.join(os.tmpdir(), "captura-unificada");
  fs.mkdirSync(dir, { recursive: true });
  const arquivo = path.join(dir, "bcc-overlay.ps1");
  fs.writeFileSync(arquivo, SCRIPT.replace(/^\n/, ""), "utf8");
  return arquivo;
}

function encerrarProcesso() {
  if (!processo) return;
  const atual = processo;
  processo = null;
  fila = [];
  try { atual.stdin.write("SAIR\n"); } catch (_) {}
  setTimeout(() => {
    try { if (!atual.killed) atual.kill(); } catch (_) {}
  }, 400);
}

function garantirProcesso() {
  if (process.platform !== "win32") return null;
  if (processo && !processo.killed && processo.exitCode == null) return processo;
  let script;
  try {
    script = caminhoScript();
  } catch (err) {
    if (!falhaAvisada) {
      falhaAvisada = true;
      logger.logWarn("BCC_OVERLAY_SCRIPT", err?.message || "falha ao gravar o script de sobreposição");
    }
    return null;
  }
  const child = spawn(
    "powershell.exe",
    ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", script],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] }
  );
  processo = child;
  buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    let quebra = buffer.indexOf("\n");
    while (quebra >= 0) {
      const linha = buffer.slice(0, quebra).trim();
      buffer = buffer.slice(quebra + 1);
      const pendente = fila.shift();
      if (pendente) pendente(linha);
      quebra = buffer.indexOf("\n");
    }
  });
  child.on("exit", () => {
    if (processo === child) processo = null;
    const pendentes = fila.splice(0);
    for (const resolver of pendentes) resolver("");
    if (ativo) setTimeout(garantirProcesso, 1000);
  });
  child.stderr.on("data", (chunk) => {
    if (falhaAvisada) return;
    falhaAvisada = true;
    logger.logWarn("BCC_OVERLAY_STDERR", String(chunk || "").trim().slice(0, 300));
  });
  return child;
}

function enviar(comando) {
  const child = garantirProcesso();
  if (!child || !child.stdin || !child.stdin.writable) return Promise.resolve("");
  return new Promise((resolve) => {
    fila.push(resolve);
    try {
      child.stdin.write(`${comando}\n`);
    } catch (err) {
      fila.pop();
      resolve("");
    }
  });
}

function interpretarLista(texto) {
  const janelas = [];
  for (const linha of String(texto || "").split(/\r?\n/)) {
    const bruto = linha.trim();
    if (!bruto || bruto === "END") continue;
    const partes = bruto.split("|");
    if (partes.length < 4) continue;
    janelas.push({
      hwnd: partes[0],
      visivel: partes[1] === "1",
      largura: Number(partes[2]) || 0,
      altura: Number(partes[3]) || 0,
      titulo: partes.slice(4).join("|"),
    });
  }
  return janelas;
}

function lerJanelas() {
  return new Promise((resolve) => {
    const child = garantirProcesso();
    if (!child || !child.stdin || !child.stdin.writable) {
      resolve([]);
      return;
    }
    const linhas = [];
    let fechado = false;
    const concluir = (lista) => {
      if (fechado) return;
      fechado = true;
      clearTimeout(timeout);
      const indice = fila.indexOf(coletar);
      if (indice >= 0) fila.splice(indice, 1);
      resolve(lista);
    };
    const coletar = (linha) => {
      if (linha === "END") {
        concluir(interpretarLista(linhas.join("\n")));
        return;
      }
      linhas.push(linha);
      fila.unshift(coletar);
    };
    const timeout = setTimeout(() => concluir(interpretarLista(linhas.join("\n"))), 2000);
    fila.push(coletar);
    try {
      child.stdin.write("LIST\n");
    } catch (_) {
      concluir([]);
    }
  });
}

async function ciclo() {
  if (!ativo || lendo) return;
  lendo = true;
  try {
    const janelas = await lerJanelas();
    const forcar = Date.now() < forcarAte;
    const decisao = decidirSobreposicao(anteriores, janelas, {
      inicial: primeiraLeitura,
      forcar,
    });
    primeiraLeitura = false;
    anteriores = decisao.proximos;
    if (!forcar) elevadosNaRajada = new Set();
    for (const hwnd of decisao.soltar) {
      elevadosNaRajada.delete(hwnd);
      await enviar(`SOLTAR ${hwnd}`);
    }
    for (const hwnd of decisao.elevar) {
      if (forcar && elevadosNaRajada.has(hwnd)) continue;
      await enviar(`ELEVAR ${hwnd}`);
      if (forcar) elevadosNaRajada.add(hwnd);
      logger.logInfo("BCC_OVERLAY", "Janela do BCC colocada à frente do Captura Unificada.");
    }
  } catch (err) {
    if (!falhaAvisada) {
      falhaAvisada = true;
      logger.logWarn("BCC_OVERLAY_FAILED", err?.message || "falha ao sobrepor o BCC");
    }
  } finally {
    lendo = false;
  }
}

function iniciar() {
  if (ativo) return;
  ativo = true;
  primeiraLeitura = true;
  anteriores = new Map();
  elevadosNaRajada = new Set();
  forcarAte = 0;
  if (process.platform !== "win32") return;
  garantirProcesso();
  if (timer) clearInterval(timer);
  timer = setInterval(() => { ciclo().catch(() => {}); }, INTERVALO_MS);
  ciclo().catch(() => {});
}

function parar() {
  ativo = false;
  forcarAte = 0;
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  const soltar = [];
  for (const [hwnd, info] of anteriores) {
    if (info && info.captura) soltar.push(hwnd);
  }
  anteriores = new Map();
  elevadosNaRajada = new Set();
  if (process.platform !== "win32") return;
  Promise.all(soltar.map((hwnd) => enviar(`SOLTAR ${hwnd}`))).finally(() => {
    if (!ativo) encerrarProcesso();
  });
}

function forcar() {
  if (!ativo) iniciar();
  forcarAte = Date.now() + RAJADA_MS;
  elevadosNaRajada = new Set();
  if (process.platform === "win32") ciclo().catch(() => {});
}

function anexarNaSessao(sess) {
  if (!sess || sess.__bccOverlay) return;
  sess.__bccOverlay = true;
  sess.webRequest.onBeforeRequest(
    { urls: ["http://127.0.0.1/*", "http://localhost/*", "https://127.0.0.1/*", "https://localhost/*"] },
    (details, callback) => {
      try {
        if (ativo && pedidoAcionaInterface(details)) forcar();
      } catch (_) {}
      if (typeof callback === "function") callback({});
    }
  );
}

function observarSistema(sistema) {
  if (sistema === "smart") iniciar();
  else parar();
}

module.exports = {
  pareceCaptura,
  decidirSobreposicao,
  pedidoAcionaInterface,
  interpretarLista,
  iniciar,
  parar,
  forcar,
  anexarNaSessao,
  observarSistema,
};
