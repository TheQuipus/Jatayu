import { Reader } from 'protobufjs/light';
import type { TranscriptSegment } from '@/lib/agoraTranscriptApi';

type DecodedWord = {
  text: string;
  isFinal: boolean;
};

function toSafeNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value && typeof (value as { toNumber?: () => number }).toNumber === 'function') {
    return (value as { toNumber: () => number }).toNumber();
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function decodeWord(reader: Reader, length: number): DecodedWord {
  const end = reader.pos + length;
  let text = '';
  let isFinal = false;

  while (reader.pos < end) {
    const tag = reader.uint32();
    const fieldNo = tag >>> 3;
    const wireType = tag & 7;
    switch (fieldNo) {
      case 1:
        text = reader.string();
        break;
      case 2:
        reader.int32(); // startMs
        break;
      case 3:
        reader.int32(); // durationMs
        break;
      case 4:
        isFinal = reader.bool();
        break;
      case 5:
        reader.double(); // confidence
        break;
      default:
        reader.skipType(wireType);
        break;
    }
  }

  return { text, isFinal };
}

/**
 * Decodes Agora Speech-to-Text protobuf `Text` payloads using `protobufjs` `Reader`
 * directly so decoding never invokes `@protobufjs/codegen` (`new Function` / `eval`),
 * remaining 100% compatible with strict Content Security Policies (no `unsafe-eval`).
 */
export function decodeAgoraTranscript(payload: Uint8Array): TranscriptSegment | null {
  try {
    const reader = Reader.create(payload);
    let seqnum = 0;
    let uid = 0;
    let time = 0;
    let starttime = 0;
    let endOfSegment = false;
    let durationMs = 0;
    let dataType = '';
    const words: DecodedWord[] = [];

    while (reader.pos < reader.len) {
      const tag = reader.uint32();
      const fieldNo = tag >>> 3;
      const wireType = tag & 7;
      switch (fieldNo) {
        case 3:
          seqnum = reader.int32();
          break;
        case 4:
          uid = reader.uint32();
          break;
        case 6:
          time = toSafeNumber(reader.uint64());
          break;
        case 8:
          starttime = reader.int32();
          break;
        case 10:
          words.push(decodeWord(reader, reader.uint32()));
          break;
        case 11:
          endOfSegment = reader.bool();
          break;
        case 12:
          durationMs = reader.int32();
          break;
        case 13:
          dataType = reader.string();
          break;
        default:
          reader.skipType(wireType);
          break;
      }
    }

    if (dataType !== 'transcribe' || words.length === 0) return null;
    const text = words.map((word) => word.text).join('').trim();
    if (!text) return null;

    return {
      speakerUid: String(uid),
      sequence: seqnum,
      startMs: starttime,
      durationMs,
      text,
      confidence: null,
      isFinal: endOfSegment || words.every((word) => word.isFinal),
      providerTimestamp: time,
    };
  } catch {
    return null;
  }
}
