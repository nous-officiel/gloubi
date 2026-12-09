// Le paquet zzfx n'a pas de types : seul ce que ce plugin utilise.
declare module "zzfx" {
  export const ZZFX: {
    sampleRate: number;
    buildSamples(...params: (number | undefined)[]): number[];
  };
}
