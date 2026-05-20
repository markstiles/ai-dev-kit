declare module 'culori' {
  interface Color {
    mode: string;
    r?: number;
    g?: number;
    b?: number;
    l?: number;
    c?: number;
    h?: number;
    alpha?: number;
  }

  interface Oklch extends Color {
    mode: 'oklch';
    l: number;
    c: number;
    h?: number;
    alpha?: number;
  }

  function parse(color: string): Color | undefined;
  function converter(targetMode: string): (color: Color) => Oklch;
}
