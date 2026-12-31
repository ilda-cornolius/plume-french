declare module "mespeak" {
  const engine: {
    loadConfig(config: object): void;
    loadVoice(data: object): void;
    speak(text: string, options: {
      voice: "fr";
      speed: number;
      rawdata: "buffer";
    }): ArrayBuffer | null;
  };
  export default engine;
}
