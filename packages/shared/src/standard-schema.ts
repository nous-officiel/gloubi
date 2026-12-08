/**
 * Sous-ensemble de « Standard Schema » (https://standardschema.dev) : permet
 * de valider un message avec zod (ou valibot, arktype…) sans en dépendre ici.
 */
export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardResult<Output> | Promise<StandardResult<Output>>;
    readonly types?: { readonly input: Input; readonly output: Output } | undefined;
  };
}
export type StandardResult<O> =
  | { readonly value: O; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<{ readonly message: string }> };

export type InferOutput<S extends StandardSchemaV1> = NonNullable<S["~standard"]["types"]>["output"];

/** Valide de façon synchrone ; renvoie l'erreur sous forme de texte. */
export function validateSync<S extends StandardSchemaV1>(
  schema: S,
  value: unknown,
): { ok: true; value: InferOutput<S> } | { ok: false; error: string } {
  const r = schema["~standard"].validate(value);
  if (r instanceof Promise) return { ok: false, error: "validateur asynchrone non supporté" };
  if (r.issues) return { ok: false, error: r.issues.map((i) => i.message).join("; ") };
  return { ok: true, value: r.value as InferOutput<S> };
}
