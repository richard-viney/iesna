// Creates a Type C IES document with the given horizontal angles, where every
// candela value in a horizontal plane is ten times that plane's 1-based index.
export function createIesDocument(horizontalAngles: number[]): string {
  return `
IESNA:LM-63-1995
TILT=NONE
1 1 1 2 ${horizontalAngles.length} 1 2 0 0 0
1 1 1
0 90
${horizontalAngles.join(" ")}
${horizontalAngles.map((_, i) => `${(i + 1) * 10} ${(i + 1) * 10}`).join("\n")}
`;
}
