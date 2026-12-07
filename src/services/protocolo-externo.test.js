"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { protocoloParaAbrirNoWindows } = require("./protocolo-externo");

describe("protocoloParaAbrirNoWindows", () => {
  it("entrega ao Windows o protocolo que o Chrome usa para abrir o BCC", () => {
    assert.equal(protocoloParaAbrirNoWindows("bcc://start"), "bcc://start");
    assert.equal(protocoloParaAbrirNoWindows("gbsbcc:capture"), "gbsbcc:capture");
    assert.equal(protocoloParaAbrirNoWindows("BCC://digital"), "BCC://digital");
  });

  it("mantém a página do NIMBA dentro do aplicativo", () => {
    assert.equal(
      protocoloParaAbrirNoWindows("https://nimba.dpt.ba.gov.br:8100/captura"),
      ""
    );
    assert.equal(protocoloParaAbrirNoWindows("http://127.0.0.1:9000/status"), "");
    assert.equal(protocoloParaAbrirNoWindows("about:blank"), "");
  });

  it("não abre arquivo local nem atalho perigoso do Windows", () => {
    assert.equal(protocoloParaAbrirNoWindows("file:///C:/Griaule/BCC/BCC.exe"), "");
    assert.equal(protocoloParaAbrirNoWindows("javascript:alert(1)"), "");
    assert.equal(protocoloParaAbrirNoWindows("ms-msdt:/id"), "");
    assert.equal(protocoloParaAbrirNoWindows(""), "");
  });
});
