// A module of the spec's compiler that loads the generated spec module by a dynamic import, which loads it at run time as a static one does.
export const spec = async (): Promise<unknown> => await import("../../src/protocol/spec.ts");
