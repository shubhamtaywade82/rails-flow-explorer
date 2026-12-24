# 12. Original-byte capture protocol

This section specifies how the acquisition side records what the server sends. It applies to the independent collector under D1. It is a specification, not an implementation.

## 12.1 Current behaviour and what it loses

- `real-stdio.mjs:17-19` reads each stdout line, parses it, and keeps only the parsed object. The original bytes are discarded.
- `real-stdio.mjs:19-20` returns silently when a line does not parse. The line leaves no trace.
- `real-execution.mjs:57-58` stores each call's `response` as a re-serialised object. The server's own byte layout, including whitespace, key order, number spelling, and any invalid UTF-8, is lost.
- `real-execution.mjs:48` takes `startedAt` from the collector's clock. Nothing records when a reply was received, and nothing records an end time.
- Stderr goes to a file through a `createWriteStream` (`real-stdio.mjs:12`), with no framing, no sequence, and no digest.

Consequences: the evidence cannot show what the server sent. Malformed output disappears. A dropped line cannot be detected. Its content cannot be verified against any digest, because none exists.

## 12.2 Principles

1. **Bytes first.** A frame is written to durable storage before any parsing is attempted.
2. **Framing before parsing.** The framer's boundaries come from the transport's delimiter, not from a parser.
3. **Nothing is removed.** A frame that fails to parse is a recorded frame with a parse status. It is never deleted or replaced.
4. **Sequence is explicit.** Every frame carries a per-stream sequence number and byte offsets, so gaps, duplicates, and reordering are visible.
5. **Fail closed.** Any blocking anomaly makes the capture incomplete, and an incomplete capture is never scored.

## 12.3 Process model

The collector spawns the server process itself, with stdin, stdout, and stderr as pipes that only the collector holds. The collector is the only writer to stdin and the only reader of stdout and stderr. It records each request in the request log before writing it to stdin, and it records the time of each write. A process that does not own the pipes cannot write into them, which is what makes replies attributable to the collector's request.

## 12.4 Frame format

Each stream has its own append-only file, `frames/stdout.bin` and `frames/stderr.bin`. A frame is:

```
<header-line>  <payload-bytes>  <terminator-bytes>
```

- **Header line.** One line of JSON, terminated by LF, written by the collector. Its members are listed below. It is parseable by any JSON parser, and it is canonical under the strict serialiser (§03.2).
- **Payload bytes.** Exactly the bytes between the transport's delimiters, with no decoding and no normalisation. The length is in the header.
- **Terminator bytes.** The delimiter as received: `LF`, `CRLF`, or empty if the stream ended without one.

Header members:

| Member | Meaning |
|---|---|
| `stream` | `stdout` or `stderr` |
| `stream_seq` | Integer, starting at 1, incremented by one for each frame on the stream |
| `byte_offset` | Offset of the first payload byte within the stream file's logical byte sequence |
| `payload_len` | Length of the payload in bytes |
| `terminator` | `LF`, `CRLF`, or `NONE` |
| `frame_sha256` | Digest of the payload bytes |
| `received_wall` | The collector's wall-clock time of receipt. A claim, subject to the anchor window (§05.3). |
| `received_mono` | The collector's monotonic time of receipt, for ordering within the run |
| `correlates_to` | For a stdout frame that answers a request: the request's `request_id`. Otherwise absent. |
| `line_kind` | Set by the collector from the parse result: `reply`, `error`, `notification`, `unparsed`, or `overflow`. A collector that cannot parse a frame sets `unparsed`, never a guessed kind. |

The header is written before the payload, and both are written before `fsync`. A crash between them leaves an incomplete frame, which the verifier refuses (§12.7).

## 12.5 Parse results are derived, never stored in place of the bytes

After a frame is durable, a separate parser reads the payload and produces a derived result: `parse_status` (`json_object`, `json_array`, `json_scalar`, `parse_error`, or `invalid_utf8`), `parse_error_offset` when relevant, and the `parsed` value when parsing succeeds. The parser is pinned by version, and its release fingerprint goes into the manifest. The derived result is stored in a separate file, `parsed/<stream>.jsonl`, that refers to each frame by `stream_seq` and `frame_sha256`.

Scoring uses the verifier's parse of the raw payloads, recomputed from the verified bytes, and never a parse supplied by the collector (§14.3).

## 12.6 Detection of defects

| Defect | Detected by | Result |
|---|---|---|
| Dropped frame | A gap in `stream_seq`, or a gap in `byte_offset` (the next offset must equal the previous offset plus its length plus its terminator length) | Blocking. Incomplete. |
| Dropped reply | A request in the request log with no correlated reply or error frame by its deadline | Blocking. Recorded as a timeout frame, never invented as a reply. |
| Truncated frame | A header whose `payload_len` runs past the end of the file, or a final frame with terminator `NONE` and no `line_kind` of a complete message | Blocking. Incomplete. |
| Truncated tail | Bytes after the last complete frame | Recorded as a frame with terminator `NONE` and `line_kind: unparsed`. Blocking if it is the final frame of a stream. |
| Duplicated frame | Two frames with the same `stream_seq`, or two identical `frame_sha256` values with the same `correlates_to` | Blocking. The second copy is kept, flagged, and never removed. |
| Reordered frame | `stream_seq` not strictly increasing, or `received_mono` not non-decreasing | Blocking |
| Malformed frame | `parse_status` other than `json_object` or `json_array` | Recorded. Blocking when the frame is a reply to a planned call. Non-blocking for a notification. |
| Invalid UTF-8 | `parse_status: invalid_utf8` | Recorded. Blocking when the frame is a planned reply. |
| Extra bytes after the final frame | The file's size exceeds the last frame's end | Blocking |
| Stderr content | Any non-empty stderr frame | Recorded. Non-blocking by default, but reported in the verdict. A policy may make specific patterns blocking. |

Every defect is recorded as a fact in the manifest. The verifier never repairs one.

## 12.7 Fail-closed completeness

A capture is complete only when all of the following hold:

1. Every planned request has exactly one correlated reply frame, or one error frame, with its deadline recorded.
2. No blocking defect in §12.6 is present on either stream.
3. The stream files end on a frame boundary, and each file's size equals the sum of its frames.
4. The manifest's frame counts equal the counts the verifier recomputes.
5. The seal is written after the last frame, and it records completeness as `complete`.

Any failure of these conditions makes the capture `incomplete` with the reasons recorded. An incomplete capture is kept and is never scored, and its existence is recorded in the log so that an attempt cannot disappear.

## 12.8 Writes, durability, and cost

- Each frame is written with `write`, then `fsync`, before the next request is sent. This costs one `fsync` per call, which is acceptable for 78 calls plus the probe.
- The header and payload are written in one `write` call where the platform allows it, and the file is never rewritten in place.
- A failed `fsync` is an error. The collector stops the run and does not continue with an unsynchronised stream.

## 12.9 Relationship between raw bytes and parsed representation

| Representation | Role | Trust |
|---|---|---|
| Raw payload bytes | The evidence. Digested, sequenced, and sealed. | Trusted once the chain and the seal verify |
| Header | Collector-written metadata about the payload | Checked against the payload. A header disagreement is a defect. |
| Parsed value | A derived view, used for scoring | Derived only from verified raw bytes, by a pinned parser |
| Collector's own parse | Recorded for diagnostics | Never used for scoring |

The rule is simple. Scoring consumes a value that the verifier derived from bytes whose digests it has checked. It never consumes a value that a collector produced and labelled as the parse of those bytes.
