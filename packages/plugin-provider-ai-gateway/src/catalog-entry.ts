/** Shape of the Gateway's model list, shared by the catalog code and its generated snapshot. */

/** One entry of the Gateway's `/v1/models` list (only the fields Moxxy reads). */
export interface GatewayModelEntry {
  readonly id: string;
  readonly type?: string;
  readonly context_window?: number;
  readonly max_tokens?: number;
  readonly tags?: ReadonlyArray<string>;
  readonly modalities?: { readonly input?: ReadonlyArray<string>; readonly output?: ReadonlyArray<string> };
  readonly reasoning_options?: ReadonlyArray<{
    readonly type: string;
    readonly values?: ReadonlyArray<string>;
    readonly min?: number;
    readonly max?: number;
  }>;
}
