/**
 * Model search for the picker: a model matches when its id holds every part
 * the person typed, in any order and case. Parts split on spaces and on the
 * separators model ids use (`/ - . _ :`), so "luna fast", "openai/luna" and
 * "haiku 5.5" all find what people expect in a Gateway list of hundreds.
 */
import { useState } from "react";

const SEPARATORS = /[\s/:_-]+/;

export function matchesModelQuery(id: string, query: string): boolean {
  const parts = query.toLowerCase().split(SEPARATORS).filter(Boolean);
  const name = id.toLowerCase();
  return parts.every((part) => name.includes(part));
}

export interface ModelSearch {
  readonly query: string;
  readonly setQuery: (query: string) => void;
  readonly matches: (id: string) => boolean;
}

/** The query belongs to one provider: browsing another starts it empty. */
export function useModelSearch(provider: string): ModelSearch {
  const [state, setState] = useState({ provider, query: "" });
  const query = state.provider === provider ? state.query : "";
  return {
    query,
    setQuery: (next) => setState({ provider, query: next }),
    matches: (id) => matchesModelQuery(id, query),
  };
}
