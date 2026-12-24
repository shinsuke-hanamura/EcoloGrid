// 描画スタイルの登録表。ID は <描き方>-<視点>。選んだスタイルは端末に保存し、選んだものだけ読み込む。
import type { Style } from "./style";

export interface StyleEntry {
  id: string;
  label: string;
  load: () => Promise<Style>;
}

export const DEFAULT_STYLE = "line-iso";
const STORAGE_KEY = "ecologrid.style";

export const STYLES: StyleEntry[] = [
  { id: "line-iso", label: "Line Diorama", load: () => import("./line-iso").then((m) => m.create()) },
];

/** スタイルを足す(登録表に同じ ID があれば、置き換える) */
export function registerStyle(entry: StyleEntry): void {
  const i = STYLES.findIndex((s) => s.id === entry.id);
  if (i >= 0) STYLES[i] = entry; else STYLES.push(entry);
}

/** 保存した ID のスタイル。なければ既定のもの */
export function chooseStyle(id: string | null): StyleEntry {
  return STYLES.find((s) => s.id === id) ?? STYLES.find((s) => s.id === DEFAULT_STYLE) ?? STYLES[0];
}

type KV = Pick<Storage, "getItem" | "setItem">;

export function savedStyleId(storage: KV): string | null {
  try { return storage.getItem(STORAGE_KEY); } catch { return null; }
}

export function saveStyleId(storage: KV, id: string): void {
  try { storage.setItem(STORAGE_KEY, id); } catch { /* 保存できなくても、続ける */ }
}
