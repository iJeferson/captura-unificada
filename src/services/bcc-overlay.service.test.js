"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  decidirSobreposicao,
  pedidoAcionaInterface,
  pareceCaptura,
  interpretarLista,
} = require("./bcc-overlay.service");

const ociosa = { hwnd: "1", visivel: true, largura: 120, altura: 40, titulo: "BCC" };
const captura = { hwnd: "2", visivel: true, largura: 900, altura: 700, titulo: "Captura" };

describe("pareceCaptura", () => {
  it("ignora a janela pequena que já fica aberta com o processo", () => {
    assert.equal(pareceCaptura(ociosa), false);
  });

  it("reconhece a janela grande da captura", () => {
    assert.equal(pareceCaptura(captura), true);
  });
});

describe("decidirSobreposicao", () => {
  it("não cobre o aplicativo na primeira leitura", () => {
    const decisao = decidirSobreposicao(new Map(), [ociosa, captura], { inicial: true });
    assert.deepEqual(decisao.elevar, []);
    assert.equal(decisao.proximos.get("2").captura, true);
  });

  it("coloca na frente só a janela que apareceu para a captura", () => {
    const base = decidirSobreposicao(new Map(), [ociosa], { inicial: true }).proximos;
    const decisao = decidirSobreposicao(base, [ociosa, captura]);
    assert.deepEqual(decisao.elevar, ["2"]);
    assert.deepEqual(decisao.soltar, []);
  });

  it("não repete a sobreposição enquanto a mesma captura continua visível", () => {
    const base = decidirSobreposicao(new Map(), [captura], { inicial: true }).proximos;
    const decisao = decidirSobreposicao(base, [captura]);
    assert.deepEqual(decisao.elevar, []);
  });

  it("solta a janela quando a captura fecha", () => {
    const base = decidirSobreposicao(new Map(), [captura], { inicial: true }).proximos;
    const decisao = decidirSobreposicao(base, [{ ...captura, visivel: false }]);
    assert.deepEqual(decisao.soltar, ["2"]);
  });

  it("traz de novo a janela já aberta quando o componente é acionado", () => {
    const base = decidirSobreposicao(new Map(), [captura], { inicial: true }).proximos;
    const decisao = decidirSobreposicao(base, [captura], { forcar: true });
    assert.deepEqual(decisao.elevar, ["2"]);
  });
});

describe("interpretarLista", () => {
  it("lê a linha enviada pelo Windows", () => {
    const lista = interpretarLista("20|1|900|700|Captura de digitais\nEND");
    assert.equal(lista.length, 1);
    assert.equal(lista[0].hwnd, "20");
    assert.equal(lista[0].visivel, true);
    assert.equal(lista[0].titulo, "Captura de digitais");
  });
});

describe("pedidoAcionaInterface", () => {
  it("ignora a consulta de status", () => {
    assert.equal(pedidoAcionaInterface({
      method: "GET",
      url: "http://127.0.0.1:9000/bcc/serviceStatus",
    }), false);
  });

  it("reconhece o acionamento da captura", () => {
    assert.equal(pedidoAcionaInterface({
      method: "POST",
      url: "http://127.0.0.1:9000/bcc/capture",
    }), true);
  });
});
