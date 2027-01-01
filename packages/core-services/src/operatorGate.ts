/**
 * `.rfe.yml` belongs to the analyzed repository, which is untrusted. It may ask for a check that runs code from that
 * repository, or require one, but only the operator's environment turns such a check on.
 */
export interface OperatorChoice {
  required: boolean | undefined;
  enabled: boolean | undefined;
}

/** Why a requested check must not start, or undefined when nothing asked for it or the operator turned it on. */
export function operatorBlock(envPrefix: string, requested: boolean, operator: OperatorChoice): string | undefined {
  if (!requested || operator.required === true || operator.enabled === true) return undefined;
  return `This check runs code from the analyzed repository, so repository config cannot turn it on; set ${envPrefix}_ENABLED=true to run it.`;
}
