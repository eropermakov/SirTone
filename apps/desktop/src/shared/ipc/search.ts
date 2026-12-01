import { isTauri } from "@tauri-apps/api/core";
import {
  commands,
  type SearchDiscoveries,
  type SearchResults,
} from "./bindings";

export type { SearchDiscoveries, SearchResults };

const EMPTY: SearchResults = {
  best: null,
  tracks: [],
  artists: [],
  albums: [],
  playlists: [],
  vibe: null,
  suggestions: [],
};

/** Lexical search (T2.13): «лучшее совпадение» + groups. Outside Tauri — nothing. */
export const search = async (query: string): Promise<SearchResults> => {
  if (!isTauri()) return EMPTY;
  const r = await commands.librarySearch(query);
  if (r.status === "error") throw r.error;
  return r.data;
};

/** Local shelves for a future empty-search layout; no visual policy is encoded here. */
export const discoveries = async (): Promise<SearchDiscoveries | null> => {
  if (!isTauri()) return null;
  const r = await commands.searchDiscoveries();
  if (r.status === "error") throw r.error;
  return r.data;
};
