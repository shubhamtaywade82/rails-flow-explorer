// E-LEX pure scoring, protocol v1.2 sections 4 to 6. No file, process or network access.
import { createHash } from 'node:crypto';
import { TARGETS, candidateList, gate, isTruncated, parseResponse, provenance, roundRobin } from './lib-lexical.mjs';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const textOf = (response) => (response?.result?.content ?? []).map((c) => c.text ?? '').join('\n');

// Section 6.3. `record` is the parsed record file for one step, or null when no file exists for it.
export function classify(step, record) {
  if (!record) return { status: 'missing' };
  if (record.tool !== step.tool || JSON.stringify(record.arguments) !== JSON.stringify(step.arguments)) {
    return { status: 'arguments_mismatch' };
  }
  const failure = record.error
    ?? record.response?.error?.message
    ?? (record.response?.result?.isError ? 'isError' : null)
    ?? (record.response?.result ? null : 'no result');
  if (failure) return { status: 'failed', failure: String(failure).slice(0, 200) };
  return { status: 'ok', text: textOf(record.response) };
}

// Section 6.3: the first ok attempt in run order is scored. Later attempts are retries and stay in the evidence.
// Section 6.2: the response is parsed against this step's own requested pattern.
export function scoreStep(step, attempts) {
  const base = {
    seq: step.seq,
    name: step.name,
    query: step.query,
    token: step.token,
    attempts: attempts.map(({ text: _text, ...rest }) => rest),
  };
  const ok = attempts.find((a) => a.status === 'ok');
  if (!ok) {
    return { ...base, status: 'error', count: null, empty_result: false, truncated: false, list: [], excluded: 0, static_banner: false, unparsed_lines: 0, shape_error: null };
  }
  const parsed = parseResponse(ok.text, step.arguments?.pattern);
  const { list, excluded } = candidateList(parsed.hits);
  return {
    ...base,
    status: 'ok',
    raw_bytes: Buffer.byteLength(ok.text),
    raw_sha256: sha256(ok.text),
    count: parsed.count,
    empty_result: parsed.empties > 0 || parsed.count?.total === 0,
    truncated: isTruncated(parsed.count),
    hit_lines: parsed.hits.length,
    path_only_lines: parsed.hits.filter((h) => h.kind === 'path_only').length,
    unparsed_lines: parsed.unparsed,
    shape_error: parsed.shapeError,
    static_banner: parsed.staticBanner,
    excluded,
    list,
  };
}

// Section 5.2 and 4.4: a query is complete only when every one of its token calls succeeded.
export function scoreQuery(query, rows) {
  const lists = rows.map((r) => ({ token: r.token, list: r.list }));
  return {
    query,
    status: rows.every((r) => r.status === 'ok') ? 'complete' : 'incomplete',
    truncated_tokens: rows.filter((r) => r.truncated).map((r) => r.token),
    selected: roundRobin(lists),
    prov: provenance(lists),
  };
}

const outcomeOf = (evaluable, selected, retrievals) => {
  if (!evaluable) return 'not_evaluable';
  if (selected) return 'found_in_top_30';
  if (retrievals.length > 0) return 'retrieved_outside_top_30';
  return 'not_retrieved_by_any_token';
};

// Sections 5.1, 5.4 and 5.7. A target in an incomplete query is not evaluable: it is never found and never missed.
export function scoreTargets(queries) {
  return TARGETS.map((t) => {
    const q = queries.get(t.query);
    const evaluable = q.status === 'complete';
    const selected = q.selected.find((s) => s.path === t.file) ?? null;
    const retrievals = q.prov.get(t.file) ?? [];
    return {
      id: t.id,
      query: t.query,
      file: t.file,
      evaluable,
      found: evaluable ? selected !== null : null,
      selected_position: selected?.position ?? null,
      selected_by: selected?.selected_by ?? null,
      retrievals,
      outcome: outcomeOf(evaluable, selected, retrievals),
      missed_possibly_truncated: !selected && q.truncated_tokens.length > 0,
    };
  });
}

// Section 6.6. The first matching reason wins, and every stop yields INCONCLUSIVE.
export function stopReason({ rows, manifestOk, preflightOk, postOk }) {
  if (!manifestOk) return 'manifest_mismatch';
  if (!preflightOk) return 'preflight_failed';
  if (rows.some((r) => r.status === 'error')) return 'retry_exhausted';
  if (rows.some((r) => r.static_banner)) return 'served_mode_violation';
  if (rows.some((r) => r.unparsed_lines > 0)) return 'unparsed_lines';
  const shape = rows.find((r) => r.shape_error);
  if (shape) return shape.shape_error;
  if (!postOk) return 'post_run_fixture_changed';
  return null;
}

export function decide(ctx) {
  const evaluable = ctx.targets.filter((t) => t.evaluable).length;
  const found = ctx.targets.filter((t) => t.found === true).length;
  const stop = stopReason(ctx);
  return { stop, found, evaluable, result: stop ? 'INCONCLUSIVE' : gate({ found, evaluable }) };
}
