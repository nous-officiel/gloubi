declare module "@gloubi/shared" {
  interface Components {
    /** Forme visible. `kind` : "box" | "sphere" | "cylinder". Tailles en unités. */
    shape: { kind: string; sx: number; sy: number; sz: number; color: string };
  }
}
export {};
