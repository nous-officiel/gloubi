declare module "@gloubi/shared" {
  interface Components {
    /** Un joueur en santiag : une entité par cavalier (`cavalier` = son id de session). */
    santiagMonte: {
      /** Le joueur qui vole sur cette santiag. */
      cavalier: string;
    };
  }

  interface Inputs {
    /**
     * La santiag : `monte` = un appui sur E (monter près du tremplin, ou descendre en vol),
     * `boost` = Maj tenu (à renvoyer à chaque pas, comme tout booléen d'entrée).
     */
    santiag: { monte: boolean; boost: boolean };
  }
}
export {};
