import { isTauri } from "@tauri-apps/api/core";
import {
  commands,
  type SearchDiscoveries,
  type SearchHistoryItem,
  type SearchResults,
} from "./bindings";

export type { SearchDiscoveries, SearchHistoryItem, SearchResults };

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

/** Explicit-search history only — never call `recordSearchHistory` from typing debounce. */
export const searchHistory = async (): Promise<SearchHistoryItem[]> => {
  if (!isTauri()) return [];
  const r = await commands.searchHistoryList();
  if (r.status === "error") throw r.error;
  return r.data;
};

export const recordSearchHistory = async (query: string): Promise<void> => {
  if (!isTauri()) return;
  const r = await commands.searchHistoryRecord(query);
  if (r.status === "error") throw r.error;
};

export const removeSearchHistory = async (query: string): Promise<void> => {
  if (!isTauri()) return;
  const r = await commands.searchHistoryRemove(query);
  if (r.status === "error") throw r.error;
};

export const clearSearchHistory = async (): Promise<void> => {
  if (!isTauri()) return;
  const r = await commands.searchHistoryClear();
  if (r.status === "error") throw r.error;
};
