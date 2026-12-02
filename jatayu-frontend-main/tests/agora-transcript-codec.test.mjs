import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import protobufLight from "protobufjs/light.js";

const { Field, Type } = protobufLight;

const WordType = new Type("Word")
  .add(new Field("text", 1, "string"))
  .add(new Field("startMs", 2, "int32"))
  .add(new Field("durationMs", 3, "int32"))
  .add(new Field("isFinal", 4, "bool"))
  .add(new Field("confidence", 5, "double"));

const TextType = new Type("Text")
  .add(new Field("vendor", 1, "int32"))
  .add(new Field("version", 2, "int32"))
  .add(new Field("seqnum", 3, "int32"))
  .add(new Field("uid", 4, "uint32"))
  .add(new Field("flag", 5, "int32"))
  .add(new Field("time", 6, "uint64"))
  .add(new Field("lang", 7, "int32"))
  .add(new Field("starttime", 8, "int32"))
  .add(new Field("offtime", 9, "int32"))
  .add(new Field("words", 10, "Word", "repeated"))
  .add(new Field("endOfSegment", 11, "bool"))
  .add(new Field("durationMs", 12, "int32"))
  .add(new Field("dataType", 13, "string"));
TextType.add(WordType);

test("decodeAgoraTranscript decodes Agora STT protobuf payloads without eval or new Function (CSP-safe)", async () => {
  const encoded = TextType.encode(
    TextType.create({
      vendor: 1,
      version: 1,
      seqnum: 42,
      uid: 2,
      time: 1733050000000,
      starttime: 12500,
      durationMs: 1800,
      endOfSegment: true,
      dataType: "transcribe",
      words: [
        { text: "Hello ", startMs: 12500, durationMs: 600, isFinal: true, confidence: 0.96 },
        { text: "world", startMs: 13100, durationMs: 700, isFinal: true, confidence: 0.98 },
      ],
    }),
  ).finish();

  const source = fs.readFileSync(
    new URL("../lib/agoraTranscriptCodec.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });

  const loaded = { exports: {} };
  const blockedFunction = () => {
    throw new EvalError("Refused to evaluate a string as JavaScript (CSP)");
  };

  vm.runInNewContext(outputText, {
    module: loaded,
    exports: loaded.exports,
    Function: blockedFunction,
    eval: blockedFunction,
    require: (id) => {
      if (id === "protobufjs/light") return protobufLight;
      throw new Error(`Unexpected import: ${id}`);
    },
  });

  const segment = loaded.exports.decodeAgoraTranscript(encoded);
  assert.deepEqual(JSON.parse(JSON.stringify(segment)), {
    speakerUid: "2",
    sequence: 42,
    startMs: 12500,
    durationMs: 1800,
    text: "Hello world",
    confidence: null,
    isFinal: true,
    providerTimestamp: 1733050000000,
  });
});

test("decodeAgoraTranscript returns null for non-transcribe payloads", async () => {
  const encoded = TextType.encode(
    TextType.create({
      seqnum: 1,
      uid: 1,
      dataType: "translate",
      words: [{ text: "Bonjour", isFinal: true }],
    }),
  ).finish();

  const source = fs.readFileSync(
    new URL("../lib/agoraTranscriptCodec.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const loaded = { exports: {} };
  vm.runInNewContext(outputText, {
    module: loaded,
    exports: loaded.exports,
    require: (id) => {
      if (id === "protobufjs/light") return protobufLight;
      throw new Error(`Unexpected import: ${id}`);
    },
  });

  assert.equal(loaded.exports.decodeAgoraTranscript(encoded), null);
});
